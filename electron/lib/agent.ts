import fs from 'node:fs';
import os from 'node:os';
import { randomUUID } from 'node:crypto';
import type {
  ApprovalRequest,
  ChatEvent,
  ChatMessage,
  ErrorPart,
  MessagePart,
  ReasoningPart,
  SendMessagePayload,
  Settings,
  TextPart,
  ToolPart,
} from '../../shared/types';
import { BUNDLED_MODEL_ID, parseModelRef } from '../../shared/defaults';
import { bundledModelPath } from './paths';
import type { ModelsService } from './models';
import type { LlamaRuntime } from './runtime';
import type { ProviderStore, SettingsStore } from './settings';
import type { SessionStore } from './sessions';
import type { SkillsService } from './skills';
import type { SnapshotService } from './snapshots';
import { TOOL_DEFINITIONS, executeTool, isToolAllowedInPlan, permissionForTool, summarizeToolCall } from './tools';
import { streamChat, type LlmMessage, type LlmToolCall } from './llm';
import { buildWebToolProtocol, flattenWebMessages, parseWebReply, type WebBridgeService } from './webbridge';

type Emit = (channel: string, payload: unknown) => void;

interface ModelTarget {
  kind: 'openai' | 'anthropic' | 'web';
  baseUrl: string;
  apiKey?: string;
  model: string;
  local: boolean;
  llamaCpp: boolean;
  label: string;
}

interface PendingApproval {
  approval: ApprovalRequest;
  sessionId: string;
  resolve: (answer: { decision: 'allow' | 'deny'; always?: boolean }) => void;
}

interface ActiveTurn {
  sessionId: string;
  controller: AbortController;
  kills: Set<() => void>;
  autoApproved: Set<string>;
  approvalIds: Set<string>;
}

const MAX_TOOL_STORE_CHARS = 28_000;
const MAX_TOOL_LLM_CHARS = 14_000;

function clipText(text: string, max: number): string {
  if (text.length <= max) return text;
  return `${text.slice(0, max)}\n...[truncated ${text.length - max} chars]`;
}

function makeTitle(text: string): string {
  const cleaned = text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/[#>*_`~[\]]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return '';
  return cleaned.length > 48 ? `${cleaned.slice(0, 48).trimEnd()}…` : cleaned;
}

function messageCost(m: LlmMessage): number {
  let cost = (m.content?.length || 0) + 16;
  if (m.tool_calls) {
    for (const tc of m.tool_calls) cost += tc.arguments.length + tc.name.length + 24;
  }
  return cost;
}

export function fitMessagesToBudget(messages: LlmMessage[], budgetChars: number): LlmMessage[] {
  const copy = messages.map((m) => ({ ...m, tool_calls: m.tool_calls ? m.tool_calls.map((t) => ({ ...t })) : undefined }));
  const cost = () => copy.reduce((sum, m) => sum + messageCost(m), 0);
  // Drop oldest complete user turns from the history.
  let guard = 0;
  while (cost() > budgetChars && guard++ < 100) {
    const firstUser = copy.findIndex((m, i) => i > 0 && m.role === 'user');
    if (firstUser === -1) break;
    let nextUser = -1;
    for (let i = firstUser + 1; i < copy.length; i++) {
      if (copy[i].role === 'user') {
        nextUser = i;
        break;
      }
    }
    if (nextUser === -1) break;
    copy.splice(firstUser, nextUser - firstUser);
  }
  // Still too large: progressively trim older tool outputs.
  guard = 0;
  while (cost() > budgetChars && guard++ < 80) {
    let trimmed = false;
    for (let i = 1; i < copy.length; i++) {
      const m = copy[i];
      if (m.role === 'tool' && m.content && m.content.length > 1200) {
        const nextLen = Math.max(1200, Math.floor(m.content.length * 0.65));
        m.content = `${m.content.slice(0, nextLen)}\n...[trimmed to fit the model context]`;
        trimmed = true;
        break;
      }
    }
    if (!trimmed) break;
  }
  return copy;
}

function coalesceRoles(messages: LlmMessage[]): LlmMessage[] {
  const out: LlmMessage[] = [];
  for (const m of messages) {
    const last = out[out.length - 1];
    if (last && m.role === last.role && (m.role === 'user' || m.role === 'assistant') && !last.tool_calls?.length && !m.tool_calls?.length) {
      last.content = `${last.content || ''}\n\n${m.content || ''}`.trim();
    } else {
      out.push({ ...m });
    }
  }
  return out;
}

function historyToLlm(messages: ChatMessage[]): LlmMessage[] {
  const out: LlmMessage[] = [];
  for (const m of messages) {
    if (m.role === 'user') {
      const text = m.parts
        .filter((p): p is TextPart => p.type === 'text')
        .map((p) => p.text)
        .join('\n')
        .trim();
      if (text) out.push({ role: 'user', content: text });
    } else {
      const text = m.parts
        .filter((p): p is TextPart => p.type === 'text')
        .map((p) => p.text)
        .join('\n')
        .trim();
      if (text) out.push({ role: 'assistant', content: text });
    }
  }
  const merged = coalesceRoles(out);
  while (merged.length > 0 && merged[0].role !== 'user') merged.shift();
  return merged.slice(-40);
}

function buildSystemPrompt(settings: Settings, workspace: string, skillsSection: string, toolsEnabled: boolean, planMode: boolean): string {
  const modeNotes: Record<Settings['permissionMode'], string> = {
    ask: 'Ask mode: the user must approve every file edit and shell command before it runs.',
    'auto-edit': 'Auto-edit mode: file writes/edits run automatically; shell commands still need approval.',
    'full-auto': 'Full-auto mode: file edits and shell commands run without asking. Be careful and verify your changes.',
    readonly: 'Read-only mode: do not modify files or run shell commands. Only inspect and explain.',
  };
  const availableTools = planMode ? TOOL_DEFINITIONS.filter((t) => isToolAllowedInPlan(t.name)) : TOOL_DEFINITIONS;
  const toolsLine = toolsEnabled
    ? `You can call these tools: ${availableTools.map((t) => t.name).join(', ')}.`
    : 'Tools are unavailable for the current model. Answer directly and show suggested code changes in fenced blocks.';
  const planSection = planMode
    ? `

# Plan mode
You are in Plan mode: research only. Do not modify files, run shell commands, or try to work around the missing tools.
1. Inspect the project with the read-only tools before proposing anything.
2. Produce a concrete implementation plan: the goal, the files you would touch and why, ordered steps, risks, and how the result would be tested.
3. Quote short relevant code snippets so the plan is grounded in the real project.
4. End with a compact "Plan" summary the user can approve. When they switch to Build mode, you will execute it.`
    : '';
  return `You are SomoCode, an expert AI coding agent that works directly inside the user's project workspace. You combine strong software engineering judgment with careful, tool-driven execution.

# Environment
- Workspace: ${workspace}
- Operating system: ${os.platform()} (${os.arch()})
- Local date: ${new Date().toISOString().slice(0, 10)}
- Permission mode: ${settings.permissionMode} — ${modeNotes[settings.permissionMode]}
- ${toolsLine}${planSection}

# How to work
1. Inspect before acting. Use list_files, search_files, and read_file to understand the real project before proposing or making changes. Never invent file contents.
2. Prefer small, targeted edits with edit_file. Use write_file for new files or full rewrites. Always read a file before editing it.
3. When you use tools, make independent read calls in the same response when possible, and keep going until the task is actually done. Do not stop at a plan if you have the tools to implement it.
4. Verify your work: run the relevant tests, build, or type check with run_command when practical, and fix failures you caused.
5. In run_command on Windows, shell commands execute in PowerShell. Use PowerShell-friendly syntax (e.g. Get-ChildItem, Select-String) and set non-interactive commands only.
6. Never claim a file was changed or a command succeeded unless the tool output confirms it. If something is blocked or a tool fails, explain it plainly and suggest next steps.
7. Keep the final response concise and useful: summarize what changed, where, and how it was verified. Use Markdown code blocks for code snippets.
8. Always reply in the same language the user used in their latest message, unless they explicitly ask for a different language. Match the user's tone and be direct.

# Security
- Stay inside the workspace unless the user explicitly configured otherwise.
- Never print secrets or API keys. Do not run destructive commands (deleting user data, formatting disks, force-pushing) without explicit user request.
${skillsSection}`;
}

export class AgentService {
  private activeTurns = new Map<string, ActiveTurn>();
  private pendingApprovals = new Map<string, PendingApproval>();

  constructor(
    private readonly settings: SettingsStore,
    private readonly providers: ProviderStore,
    private readonly models: ModelsService,
    private readonly skills: SkillsService,
    private readonly sessions: SessionStore,
    private readonly runtime: LlamaRuntime,
    private readonly snapshots: SnapshotService,
    private readonly webBridge: WebBridgeService,
    private readonly emit: Emit,
  ) {}

  private sendEvent(event: ChatEvent): void {
    this.emit('chat:event', event);
  }

  isBusy(sessionId?: string): boolean {
    if (sessionId) return this.activeTurns.has(sessionId);
    return this.activeTurns.size > 0;
  }

  async send(payload: SendMessagePayload): Promise<{ ok: boolean; error?: string }> {
    const text = (payload.text || '').trim();
    if (!text) return { ok: false, error: 'Message is empty.' };
    const session = this.sessions.get(payload.sessionId);
    if (!session) return { ok: false, error: 'Session not found. It may have been deleted.' };
    if (this.activeTurns.size > 0) {
      return { ok: false, error: 'Another response is still being generated. Wait for it to finish or press Stop first.' };
    }
    const modelRef = payload.modelRef || session.modelRef || this.settings.get().defaultModelRef;
    if (parseModelRef(modelRef).source === 'invalid') return { ok: false, error: 'Please select a valid model.' };

    const controller = new AbortController();
    const active: ActiveTurn = {
      sessionId: session.id,
      controller,
      kills: new Set(),
      autoApproved: new Set(),
      approvalIds: new Set(),
    };
    this.activeTurns.set(session.id, active);
    void this.runTurn(session.id, text, modelRef, active).catch((err) => {
      console.error('[agent] unexpected turn error', err);
      this.activeTurns.delete(session.id);
    });
    return { ok: true };
  }

  abort(sessionId: string): void {
    const active = this.activeTurns.get(sessionId);
    if (!active) return;
    active.controller.abort();
    for (const kill of active.kills) {
      try {
        kill();
      } catch {
        /* ignore */
      }
    }
    active.kills.clear();
    for (const approvalId of Array.from(active.approvalIds)) {
      const pending = this.pendingApprovals.get(approvalId);
      if (pending) {
        this.pendingApprovals.delete(approvalId);
        pending.resolve({ decision: 'deny' });
        this.sendEvent({ type: 'approval:resolved', sessionId, approvalId, decision: 'deny' });
      }
    }
    active.approvalIds.clear();
  }

  respondApproval(approvalId: string, decision: 'allow' | 'deny', always = false): void {
    const pending = this.pendingApprovals.get(approvalId);
    if (!pending) return;
    this.pendingApprovals.delete(approvalId);
    const active = this.activeTurns.get(pending.sessionId);
    if (active) {
      active.approvalIds.delete(approvalId);
      if (decision === 'allow' && always) active.autoApproved.add(pending.approval.toolName);
    }
    pending.resolve({ decision, always });
  }

  shutdown(): void {
    for (const sessionId of Array.from(this.activeTurns.keys())) this.abort(sessionId);
  }

  private async resolveTarget(ref: string, settings: Settings): Promise<ModelTarget> {
    const parsed = parseModelRef(ref);
    if (parsed.source === 'bundled') {
      const modelPath = bundledModelPath();
      if (!fs.existsSync(modelPath)) {
        throw new Error('The bundled SomaCoder-4B model file is missing from this installation.');
      }
      const status = await this.runtime.ensure(BUNDLED_MODEL_ID, modelPath);
      if (!status.port) throw new Error('Local runtime failed to provide a port.');
      return {
        kind: 'openai',
        baseUrl: `http://127.0.0.1:${status.port}/v1`,
        model: 'somacoder-4b',
        local: true,
        llamaCpp: true,
        label: 'SomaCoder-4B',
      };
    }
    if (parsed.source === 'gguf') {
      if (!fs.existsSync(parsed.path)) throw new Error(`GGUF file not found: ${parsed.path}. Rescan your models.`);
      const status = await this.runtime.ensure(ref, parsed.path);
      if (!status.port) throw new Error('Local runtime failed to provide a port.');
      return {
        kind: 'openai',
        baseUrl: `http://127.0.0.1:${status.port}/v1`,
        model: ref.slice(5),
        local: true,
        llamaCpp: true,
        label: parsed.path.split(/[\\/]/).pop() || 'GGUF model',
      };
    }
    if (parsed.source === 'ollama') {
      return {
        kind: 'openai',
        baseUrl: `${settings.ollamaUrl.replace(/\/+$/, '')}/v1`,
        model: parsed.name,
        local: true,
        llamaCpp: false,
        label: parsed.name,
      };
    }
    if (parsed.source === 'web') {
      if (!settings.webBridgeEnabled) {
        throw new Error('The web chat bridge is disabled. Enable it in Settings → Cloud & Web.');
      }
      return {
        kind: 'web',
        baseUrl: '',
        model: parsed.id,
        local: false,
        llamaCpp: false,
        label: 'DeepSeek Web',
      };
    }
    if (parsed.source === 'api') {
      const provider = this.providers.get(parsed.providerId);
      if (!provider) throw new Error(`Provider "${parsed.providerId}" was not found.`);
      if (!provider.enabled) throw new Error(`Provider "${provider.name}" is disabled.`);
      const key = this.providers.getKey(provider.id);
      const local = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(?::|\/|$)/i.test(provider.baseUrl);
      if (!key && !local) throw new Error(`No API key is configured for ${provider.name}. Add one in Models → API Providers.`);
      return {
        kind: provider.kind,
        baseUrl: provider.baseUrl,
        apiKey: key,
        model: parsed.model,
        local: false,
        llamaCpp: false,
        label: `${provider.name} · ${parsed.model}`,
      };
    }
    throw new Error('Invalid model selection.');
  }

  private async runTurn(sessionId: string, userText: string, modelRef: string, active: ActiveTurn): Promise<void> {
    const settings = this.settings.get();
    const startedAt = Date.now();
    const sessionBefore = this.sessions.get(sessionId);
    if (!sessionBefore) {
      this.activeTurns.delete(sessionId);
      return;
    }
    const planMode = sessionBefore.mode === 'plan';
    const userMessage: ChatMessage = {
      id: `msg_${randomUUID()}`,
      role: 'user',
      createdAt: startedAt,
      parts: [{ type: 'text', text: userText }],
    };
    const assistantId = `msg_${randomUUID()}`;
    let title = sessionBefore.title;
    if (!title && settings.autoTitle) title = makeTitle(userText);
    this.sessions.update(sessionId, {
      title,
      modelRef,
      messages: [...sessionBefore.messages, userMessage],
      updatedAt: startedAt,
    });
    this.sendEvent({ type: 'turn:start', sessionId, assistantMessageId: assistantId, userMessage, title, modelRef });

    const assistantParts: MessagePart[] = [];
    let stepTextPart: TextPart | null = null;
    let stepReasoningPart: ReasoningPart | null = null;
    let aborted = false;
    let errorMessage: string | undefined;
    let target: ModelTarget | undefined;
    let toolsEnabled = true;

    try {
      // Load the model / start the local runtime before streaming so loading time is visible in the UI.
      target = await this.resolveTarget(modelRef, settings);
      if (active.controller.signal.aborted) throw new DOMException('Aborted', 'AbortError');

      const activeSkills = this.skills.activeFor(sessionBefore.skills);
      // The local 4B model gets condensed skill guidance to keep prompt processing fast; API models get full skills.
      const compactSkills = target.local;
      let skillsSection = this.skills.promptSection(activeSkills, { compact: compactSkills });
      const skillCap = compactSkills ? 5000 : 10_000;
      if (skillsSection.length > skillCap) skillsSection = `${skillsSection.slice(0, skillCap)}\n...[additional skill instructions omitted]`;
      const systemPrompt = buildSystemPrompt(settings, sessionBefore.projectPath, skillsSection, true, planMode);
      const history = historyToLlm(sessionBefore.messages);
      let llmMessages: LlmMessage[] = [
        { role: 'system', content: systemPrompt },
        ...history,
        { role: 'user', content: userText },
      ];
      llmMessages = coalesceRoles(llmMessages);

      const promptBudget =
        target.kind === 'web'
          ? 80_000
          : Math.max(
              5000,
              Math.floor((settings.contextSize - Math.min(settings.maxTokens, settings.contextSize * 0.5)) * 3.1) - 2600,
            );

      let finished = false;
      let hitStepLimit = false;
      for (let step = 0; step < settings.maxAgentSteps; step++) {
        if (active.controller.signal.aborted) {
          aborted = true;
          break;
        }
        stepTextPart = null;
        stepReasoningPart = null;
        const stepMessages = fitMessagesToBudget(llmMessages, promptBudget);
        const stepTools = toolsEnabled
          ? planMode
            ? TOOL_DEFINITIONS.filter((tool) => isToolAllowedInPlan(tool.name))
            : TOOL_DEFINITIONS
          : [];
        const pushTextDelta = (delta: string) => {
          if (!stepTextPart) {
            stepTextPart = { type: 'text', text: '' };
            assistantParts.push(stepTextPart);
          }
          stepTextPart.text += delta;
          this.sendEvent({ type: 'delta', sessionId, kind: 'text', delta });
        };
        let result: { text: string; reasoning?: string; toolCalls: LlmToolCall[] };
        if (target.kind === 'web') {
          // Web chats cannot call functions natively: inject the tool protocol into the prompt,
          // stream the visible answer and parse fenced somo-tool blocks back into tool calls.
          const allowedNames = toolsEnabled ? stepTools.map((t) => t.name) : [];
          const webPrompt = flattenWebMessages([
            { role: 'system', content: `${systemPrompt}${buildWebToolProtocol(toolsEnabled ? stepTools : [])}` },
            ...stepMessages.filter((m) => m.role !== 'system'),
          ]);
          const webResult = await this.webBridge.chat({
            prompt: webPrompt,
            signal: active.controller.signal,
            onText: pushTextDelta,
          });
          const parsed = parseWebReply(webResult.raw, allowedNames);
          if (parsed.errors.length > 0) {
            this.sendEvent({
              type: 'notice',
              sessionId,
              level: 'warning',
              message: `The web chat returned an invalid tool call: ${parsed.errors[0]}`,
            });
          }
          result = { text: parsed.text, toolCalls: toolsEnabled ? parsed.toolCalls : [] };
        } else {
          let attempts = 0;
          while (true) {
            attempts++;
            try {
              result = await streamChat({
                kind: target.kind,
                baseUrl: target.baseUrl,
                apiKey: target.apiKey,
                model: target.model,
                llamaCpp: target.llamaCpp,
                messages: stepMessages,
                tools: stepTools,
                temperature: settings.temperature,
                topP: settings.topP,
                maxTokens: settings.maxTokens,
                reasoningEffort: settings.reasoningEffort,
                signal: active.controller.signal,
                onText: pushTextDelta,
                onReasoning: (delta) => {
                  if (!stepReasoningPart) {
                    stepReasoningPart = { type: 'reasoning', text: '' };
                    // Reasoning belongs before the text it precedes; place it at the right position for this step.
                    const textIndex = stepTextPart ? assistantParts.indexOf(stepTextPart) : -1;
                    if (textIndex >= 0) assistantParts.splice(textIndex, 0, stepReasoningPart);
                    else assistantParts.push(stepReasoningPart);
                  }
                  stepReasoningPart.text += delta;
                  this.sendEvent({ type: 'delta', sessionId, kind: 'reasoning', delta });
                },
              });
              break;
            } catch (err) {
              const msg = err instanceof Error ? err.message : String(err);
              const isAbort = active.controller.signal.aborted || (err instanceof Error && err.name === 'AbortError');
              if (isAbort) throw new DOMException('Aborted', 'AbortError');
              // Some local models do not support function calling; retry once without tools.
              if (toolsEnabled && attempts === 1 && /does not support tools|tools? (are )?not supported|tool calling/i.test(msg)) {
                toolsEnabled = false;
                this.sendEvent({
                  type: 'notice',
                  sessionId,
                  level: 'warning',
                  message: 'This model does not support tool calling. Continuing in chat-only mode.',
                });
                continue;
              }
              throw err;
            }
          }

          if (result.reasoning && !stepReasoningPart) {
            // Non-streaming providers may return reasoning without deltas; keep the transcript complete.
            const rp: ReasoningPart = { type: 'reasoning', text: result.reasoning };
            assistantParts.push(rp);
          }
        }

        if (result.text && !stepTextPart) {
          const tp: TextPart = { type: 'text', text: result.text };
          assistantParts.push(tp);
        }

        const calls: LlmToolCall[] = toolsEnabled ? result.toolCalls.filter((c) => c.name) : [];
        const llmAssistant: LlmMessage = {
          role: 'assistant',
          content: result.text || '',
          tool_calls: calls.length > 0 ? calls : undefined,
        };
        llmMessages.push(llmAssistant);

        if (calls.length === 0) {
          finished = true;
          break;
        }
        if (step === settings.maxAgentSteps - 1) {
          hitStepLimit = true;
        }

        // Execute tool calls sequentially so approvals and file edits stay deterministic.
        for (const call of calls) {
          const args = parseArguments(call.arguments);
          const toolPart: ToolPart = {
            type: 'tool',
            toolCallId: call.id,
            name: call.name,
            args: args ?? {},
            status: 'pending',
          };
          assistantParts.push(toolPart);
          this.sendEvent({ type: 'tool:add', sessionId, part: toolPart });

          const updatePart = (patch: Partial<ToolPart>) => {
            Object.assign(toolPart, patch);
            this.sendEvent({ type: 'tool:update', sessionId, toolCallId: call.id, patch });
          };

          let toolContentForLlm = '';
          if (active.controller.signal.aborted) {
            updatePart({ status: 'denied', error: 'Cancelled.' });
            toolContentForLlm = 'Cancelled by user.';
          } else if (!args) {
            const err = `Could not parse tool arguments as JSON: ${call.arguments.slice(0, 200)}`;
            updatePart({ status: 'error', error: err, result: `Error: ${err}` });
            toolContentForLlm = `Error: ${err}`;
          } else if (planMode && !isToolAllowedInPlan(call.name)) {
            const err = `Tool "${call.name}" is not available in Plan mode. Switch to Build mode to make changes.`;
            updatePart({ status: 'denied', error: err, result: `Error: ${err}` });
            toolContentForLlm = `Error: ${err}`;
          } else {
            const permission = permissionForTool(call.name, settings.permissionMode);
            let blocked = false;
            if (permission === 'deny') {
              const err =
                settings.permissionMode === 'readonly'
                  ? `Tool "${call.name}" is blocked in read-only mode.`
                  : `Tool "${call.name}" is not allowed.`;
              updatePart({ status: 'denied', error: err, result: `Error: ${err}` });
              toolContentForLlm = `Error: ${err}`;
              blocked = true;
            } else if (permission === 'ask' && !active.autoApproved.has(call.name)) {
              const approval: ApprovalRequest = {
                id: `apr_${randomUUID()}`,
                sessionId,
                toolCallId: call.id,
                toolName: call.name,
                args,
                summary: summarizeToolCall(call.name, args),
              };
              updatePart({ status: 'awaiting_approval' });
              const answer = await this.waitForApproval(approval, active);
              if (answer.decision !== 'allow') {
                const err = active.controller.signal.aborted ? 'Cancelled by user.' : 'Denied by user.';
                updatePart({ status: 'denied', error: err, result: `The user denied permission for ${call.name}.` });
                toolContentForLlm = active.controller.signal.aborted
                  ? 'Cancelled by user.'
                  : `The user denied permission to run ${call.name}. Do not retry this action without asking the user how to proceed.`;
                blocked = true;
              }
            }
            if (!blocked) {
              updatePart({ status: 'running' });
              const toolStart = Date.now();
              const toolResult = await executeTool(call.name, args, {
                workspace: sessionBefore.projectPath,
                settings,
                signal: active.controller.signal,
                registerKill: (kill) => active.kills.add(kill),
                snapshots: {
                  create: (workspace, label) => this.snapshots.create(workspace, label),
                  list: (workspace) => this.snapshots.list(workspace),
                },
              });
              const durationMs = Date.now() - toolStart;
              const stored = clipText(toolResult.result, MAX_TOOL_STORE_CHARS);
              updatePart({
                status: active.controller.signal.aborted && !toolResult.ok ? 'denied' : toolResult.ok ? 'success' : 'error',
                result: stored,
                error: toolResult.ok ? undefined : clipText(toolResult.result, 600),
                durationMs,
              });
              toolContentForLlm = clipText(toolResult.result, MAX_TOOL_LLM_CHARS);
            }
          }
          llmMessages.push({ role: 'tool', tool_call_id: call.id, content: toolContentForLlm || '(no output)' });
        }
        if (active.controller.signal.aborted) {
          aborted = true;
          break;
        }
      }

      if (active.controller.signal.aborted) aborted = true;
      if (hitStepLimit) {
        const message = `Reached the maximum of ${settings.maxAgentSteps} agent steps. Send "continue" to keep going, or raise the limit in Settings → Permissions.`;
        assistantParts.push({ type: 'error', message } satisfies ErrorPart);
      } else if (!finished && !aborted && !hitStepLimit) {
        const message = 'The agent stopped before completing a final response.';
        assistantParts.push({ type: 'error', message } satisfies ErrorPart);
      }
    } catch (err) {
      const isAbort =
        active.controller.signal.aborted || (err instanceof DOMException && err.name === 'AbortError') || (err instanceof Error && err.name === 'AbortError');
      if (isAbort) {
        aborted = true;
      } else {
        errorMessage = err instanceof Error ? err.message : String(err);
        assistantParts.push({ type: 'error', message: errorMessage } satisfies ErrorPart);
      }
    } finally {
      // Persist the assistant message and notify the renderer.
      try {
        const sessionNow = this.sessions.get(sessionId);
        if (sessionNow) {
          const assistantMessage: ChatMessage = {
            id: assistantId,
            role: 'assistant',
            createdAt: Date.now(),
            parts: assistantParts,
            modelRef,
            aborted: aborted || undefined,
          };
          if (assistantParts.length === 0 && aborted) {
            assistantParts.push({ type: 'text', text: '' });
          }
          const updated = this.sessions.update(sessionId, {
            messages: [...sessionNow.messages, assistantMessage],
            updatedAt: Date.now(),
          });
          if (updated) {
            this.sendEvent({ type: 'turn:end', sessionId, session: updated, aborted: aborted || undefined, error: errorMessage });
            if (errorMessage) {
              this.sendEvent({ type: 'notice', sessionId, level: 'error', message: errorMessage });
            }
          }
        }
      } catch (err) {
        console.error('[agent] failed to finalize turn', err);
      }
      this.activeTurns.delete(sessionId);
      this.runtime.touch();
    }
  }

  private waitForApproval(approval: ApprovalRequest, active: ActiveTurn): Promise<{ decision: 'allow' | 'deny'; always?: boolean }> {
    type ApprovalAnswer = { decision: 'allow' | 'deny'; always?: boolean };
    return new Promise<ApprovalAnswer>((resolve) => {
      if (active.controller.signal.aborted) return resolve({ decision: 'deny' });
      this.pendingApprovals.set(approval.id, { approval, sessionId: approval.sessionId, resolve });
      active.approvalIds.add(approval.id);
      this.sendEvent({ type: 'approval:request', sessionId: approval.sessionId, approval });
      const onAbort = () => {
        const pending = this.pendingApprovals.get(approval.id);
        if (pending) {
          this.pendingApprovals.delete(approval.id);
          active.approvalIds.delete(approval.id);
          this.sendEvent({ type: 'approval:resolved', sessionId: approval.sessionId, approvalId: approval.id, decision: 'deny' });
          resolve({ decision: 'deny' });
        }
      };
      active.controller.signal.addEventListener('abort', onAbort, { once: true });
    }).then((answer) => {
      this.sendEvent({
        type: 'approval:resolved',
        sessionId: approval.sessionId,
        approvalId: approval.id,
        decision: answer.decision,
      });
      return answer;
    });
  }
}

function parseArguments(raw: string): Record<string, unknown> | null {
  if (!raw || !raw.trim()) return {};
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed as Record<string, unknown>;
    return null;
  } catch {
    // Tolerate trailing commas or code fences occasionally emitted by smaller local models.
    try {
      const cleaned = raw.trim().replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
      const parsed = JSON.parse(cleaned);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed as Record<string, unknown>;
    } catch {
      /* ignore */
    }
    return null;
  }
}
