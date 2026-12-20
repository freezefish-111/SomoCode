import type { ReasoningEffort } from '../../shared/types';

export interface LlmToolCall {
  id: string;
  name: string;
  arguments: string;
}

export interface LlmMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content?: string;
  tool_calls?: LlmToolCall[];
  tool_call_id?: string;
  name?: string;
}

export interface LlmTool {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export interface LlmUsage {
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
}

export interface StreamChatOptions {
  kind: 'openai' | 'anthropic';
  baseUrl: string;
  apiKey?: string;
  model: string;
  /** True when talking to the bundled llama.cpp server (supports chat_template_kwargs). */
  llamaCpp?: boolean;
  messages: LlmMessage[];
  tools: LlmTool[];
  temperature: number;
  topP: number;
  maxTokens: number;
  reasoningEffort?: ReasoningEffort;
  signal: AbortSignal;
  onText: (delta: string) => void;
  onReasoning: (delta: string) => void;
}

export interface StreamChatResult {
  text: string;
  reasoning: string;
  toolCalls: LlmToolCall[];
  finishReason?: string;
  usage?: LlmUsage;
}

function trimSlash(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

function endpoint(baseUrl: string, suffix: string): string {
  const base = trimSlash(baseUrl);
  if (base.endsWith(suffix)) return base;
  return `${base}${suffix}`;
}

export function friendlyHttpError(status: number, detail: string): string {
  const trimmed = detail.trim().slice(0, 1200);
  if (status === 401 || status === 403) {
    return `Authentication failed (HTTP ${status}). Check your API key in Models → API Providers.${trimmed ? `\n${trimmed}` : ''}`;
  }
  if (status === 404) {
    return `Endpoint or model not found (HTTP 404). Check the provider Base URL and model name.${trimmed ? `\n${trimmed}` : ''}`;
  }
  if (status === 429) {
    return `Rate limit or quota exceeded (HTTP 429). Wait a moment or check your provider billing.${trimmed ? `\n${trimmed}` : ''}`;
  }
  if (status >= 500) {
    return `The provider returned a server error (HTTP ${status}).${trimmed ? `\n${trimmed}` : ''}`;
  }
  return `Request failed (HTTP ${status}).${trimmed ? `\n${trimmed}` : ''}`;
}

async function extractError(res: Response): Promise<string> {
  let text = '';
  try {
    text = await res.text();
  } catch {
    /* ignore */
  }
  try {
    const data = JSON.parse(text) as { error?: { message?: string } | string; message?: string; detail?: string };
    const msg =
      (typeof data.error === 'string' ? data.error : data.error?.message) || data.message || data.detail || text;
    return String(msg || text);
  } catch {
    return text;
  }
}

function combineSystemMessages(messages: LlmMessage[]): string {
  return messages
    .filter((m) => m.role === 'system')
    .map((m) => m.content || '')
    .filter(Boolean)
    .join('\n\n');
}

// ────────────────────────────── OpenAI-compatible ──────────────────────────────

function toOpenAiMessages(messages: LlmMessage[]): Record<string, unknown>[] {
  return messages.map((m) => {
    if (m.role === 'assistant') {
      const msg: Record<string, unknown> = { role: 'assistant', content: m.content ?? '' };
      if (m.tool_calls && m.tool_calls.length > 0) {
        msg.tool_calls = m.tool_calls.map((tc) => ({
          id: tc.id,
          type: 'function',
          function: { name: tc.name, arguments: tc.arguments || '{}' },
        }));
      }
      return msg;
    }
    if (m.role === 'tool') {
      return { role: 'tool', tool_call_id: m.tool_call_id, content: m.content ?? '' };
    }
    return { role: m.role, content: m.content ?? '' };
  });
}

function extractContentText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === 'string') return part;
        if (part && typeof part === 'object') {
          const p = part as Record<string, unknown>;
          if (typeof p.text === 'string') return p.text;
          if (typeof p.content === 'string') return p.content;
        }
        return '';
      })
      .join('');
  }
  return '';
}

async function streamOpenAi(options: StreamChatOptions): Promise<StreamChatResult> {
  const url = endpoint(options.baseUrl, '/chat/completions');
  const body: Record<string, unknown> = {
    model: options.model,
    messages: toOpenAiMessages(options.messages),
    stream: true,
    temperature: options.temperature,
    top_p: options.topP,
    max_tokens: options.maxTokens,
  };
  if (options.tools.length > 0) {
    body.tools = options.tools.map((t) => ({
      type: 'function',
      function: { name: t.name, description: t.description, parameters: t.parameters },
    }));
    body.tool_choice = 'auto';
  }
  if (options.reasoningEffort && options.reasoningEffort !== 'off' && /api\.openai\.com/i.test(options.baseUrl)) {
    body.reasoning_effort = options.reasoningEffort;
  }
  if (options.llamaCpp) {
    // Enable the bundled model's thinking pass only at High; it is very slow on CPU at lower settings.
    body.chat_template_kwargs = { enable_thinking: options.reasoningEffort === 'high' };
  }
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'text/event-stream',
    'X-Title': 'SomoCode',
  };
  if (options.apiKey) headers.Authorization = `Bearer ${options.apiKey}`;

  let res: Response;
  try {
    res = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body), signal: options.signal });
  } catch (err) {
    if (options.signal.aborted) throw new DOMException('Aborted', 'AbortError');
    const cause = (err as { cause?: { code?: string; message?: string } })?.cause;
    throw new Error(
      `Could not reach ${url}. ${cause?.message || cause?.code || (err instanceof Error ? err.message : String(err))}`,
    );
  }
  if (!res.ok) throw new Error(friendlyHttpError(res.status, await extractError(res)));

  const result: StreamChatResult = { text: '', reasoning: '', toolCalls: [] };
  const contentType = res.headers.get('content-type') || '';

  // Some compatible servers ignore stream=true and return a plain JSON response.
  if (contentType.includes('application/json') && !contentType.includes('event-stream')) {
    const data = (await res.json()) as Record<string, any>;
    if (data.error) throw new Error(String(data.error.message || data.error));
    const msg = data.choices?.[0]?.message || {};
    const text = extractContentText(msg.content);
    const reasoning = extractContentText(msg.reasoning_content ?? msg.reasoning);
    if (reasoning) options.onReasoning(reasoning);
    if (text) options.onText(text);
    result.text = text;
    result.reasoning = reasoning;
    result.finishReason = data.choices?.[0]?.finish_reason;
    if (Array.isArray(msg.tool_calls)) {
      result.toolCalls = msg.tool_calls.map((tc: any, i: number) => ({
        id: tc.id || `call_${Date.now()}_${i}`,
        name: tc.function?.name || tc.name || '',
        arguments: typeof tc.function?.arguments === 'string' ? tc.function.arguments : JSON.stringify(tc.function?.arguments ?? tc.arguments ?? {}),
      }));
    }
    if (data.usage) {
      result.usage = {
        promptTokens: data.usage.prompt_tokens,
        completionTokens: data.usage.completion_tokens,
        totalTokens: data.usage.total_tokens,
      };
    }
    return result;
  }

  if (!res.body) throw new Error('The provider returned an empty response body.');
  const reader = res.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  const toolAcc = new Map<number, { id: string; name: string; arguments: string }>();
  let streamError: Error | null = null;

  const handleData = (payload: string) => {
    const trimmed = payload.trim();
    if (!trimmed || trimmed === '[DONE]') return;
    let data: Record<string, any>;
    try {
      data = JSON.parse(trimmed);
    } catch {
      return;
    }
    if (data.error) {
      const e = data.error;
      streamError = new Error(typeof e === 'string' ? e : e.message || JSON.stringify(e));
      return;
    }
    if (data.usage) {
      result.usage = {
        promptTokens: data.usage.prompt_tokens ?? result.usage?.promptTokens,
        completionTokens: data.usage.completion_tokens ?? result.usage?.completionTokens,
        totalTokens: data.usage.total_tokens ?? result.usage?.totalTokens,
      };
    }
    const choice = data.choices?.[0];
    if (!choice) return;
    if (choice.finish_reason) result.finishReason = choice.finish_reason;
    const delta = choice.delta || choice.message || {};
    const reasoning = delta.reasoning_content ?? delta.reasoning;
    if (typeof reasoning === 'string' && reasoning.length > 0) {
      result.reasoning += reasoning;
      options.onReasoning(reasoning);
    }
    const text = extractContentText(delta.content);
    if (text.length > 0) {
      result.text += text;
      options.onText(text);
    }
    if (Array.isArray(delta.tool_calls)) {
      for (const tc of delta.tool_calls) {
        const idx = typeof tc.index === 'number' ? tc.index : 0;
        let entry = toolAcc.get(idx);
        if (!entry) {
          entry = { id: '', name: '', arguments: '' };
          toolAcc.set(idx, entry);
        }
        if (tc.id) entry.id = String(tc.id);
        const fn = tc.function || tc;
        if (typeof fn.name === 'string' && fn.name) {
          if (!entry.name) entry.name = fn.name;
          else if (entry.name !== fn.name) entry.name += fn.name;
        }
        if (typeof fn.arguments === 'string') entry.arguments += fn.arguments;
        else if (fn.arguments && typeof fn.arguments === 'object') entry.arguments += JSON.stringify(fn.arguments);
      }
    }
  };

  const processBuffer = () => {
    let newlineIndex: number;
    while ((newlineIndex = buffer.indexOf('\n')) >= 0) {
      const rawLine = buffer.slice(0, newlineIndex);
      buffer = buffer.slice(newlineIndex + 1);
      const line = rawLine.replace(/\r$/, '').trim();
      if (!line.startsWith('data:')) continue;
      handleData(line.slice(5).trimStart());
    }
  };

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      processBuffer();
      if (streamError) throw streamError;
    }
    buffer += decoder.decode();
    processBuffer();
    if (buffer.trim().startsWith('data:')) handleData(buffer.trim().slice(5).trimStart());
    if (streamError) throw streamError;
  } catch (err) {
    try {
      await reader.cancel();
    } catch {
      /* ignore */
    }
    throw err;
  }

  const sorted = Array.from(toolAcc.entries()).sort((a, b) => a[0] - b[0]);
  result.toolCalls = sorted
    .map(([idx, tc]) => ({
      id: tc.id || `call_${Date.now().toString(36)}_${idx}`,
      name: tc.name,
      arguments: tc.arguments || '{}',
    }))
    .filter((tc) => tc.name);
  return result;
}

// ────────────────────────────── Anthropic ──────────────────────────────

function parseJsonObject(text: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(text || '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function toAnthropicMessages(messages: LlmMessage[]): Record<string, unknown>[] {
  const out: Record<string, any>[] = [];
  for (const m of messages) {
    if (m.role === 'system') continue;
    if (m.role === 'user') {
      const text = m.content ?? '';
      if (out.length > 0 && out[out.length - 1].role === 'user' && Array.isArray(out[out.length - 1].content)) {
        out[out.length - 1].content.push({ type: 'text', text: text || '(empty)' });
      } else {
        out.push({ role: 'user', content: text || '(empty)' });
      }
    } else if (m.role === 'assistant') {
      const blocks: Record<string, unknown>[] = [];
      if (m.content) blocks.push({ type: 'text', text: m.content });
      for (const tc of m.tool_calls || []) {
        blocks.push({ type: 'tool_use', id: tc.id, name: tc.name, input: parseJsonObject(tc.arguments) });
      }
      if (blocks.length === 0) blocks.push({ type: 'text', text: '(no content)' });
      // Anthropic requires alternating roles; merge consecutive assistant messages.
      if (out.length > 0 && out[out.length - 1].role === 'assistant') {
        const prev = out[out.length - 1];
        prev.content = Array.isArray(prev.content) ? [...prev.content, ...blocks] : [{ type: 'text', text: prev.content }, ...blocks];
      } else {
        out.push({ role: 'assistant', content: blocks });
      }
    } else if (m.role === 'tool') {
      const block = { type: 'tool_result', tool_use_id: m.tool_call_id, content: m.content || '(no output)' };
      const last = out[out.length - 1];
      if (last && last.role === 'user' && Array.isArray(last.content)) {
        last.content.push(block);
      } else if (last && last.role === 'user') {
        last.content = [{ type: 'text', text: last.content }, block];
      } else {
        out.push({ role: 'user', content: [block] });
      }
    }
  }
  return out;
}

async function streamAnthropic(options: StreamChatOptions): Promise<StreamChatResult> {
  const url = endpoint(options.baseUrl, '/messages');
  const system = combineSystemMessages(options.messages);
  const body: Record<string, unknown> = {
    model: options.model,
    max_tokens: Math.max(256, options.maxTokens),
    temperature: Math.min(1, options.temperature),
    top_p: options.topP,
    messages: toAnthropicMessages(options.messages),
    stream: true,
  };
  if (system) body.system = system;
  if (options.tools.length > 0) {
    body.tools = options.tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.parameters }));
  }
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'text/event-stream',
    'anthropic-version': '2023-06-01',
  };
  if (options.apiKey) headers['x-api-key'] = options.apiKey;

  let res: Response;
  try {
    res = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body), signal: options.signal });
  } catch (err) {
    if (options.signal.aborted) throw new DOMException('Aborted', 'AbortError');
    throw new Error(`Could not reach ${url}. ${err instanceof Error ? err.message : String(err)}`);
  }
  if (!res.ok) throw new Error(friendlyHttpError(res.status, await extractError(res)));
  if (!res.body) throw new Error('Anthropic returned an empty response body.');

  const result: StreamChatResult = { text: '', reasoning: '', toolCalls: [] };
  const reader = res.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  const toolBlocks = new Map<number, { id: string; name: string; json: string }>();
  let streamError: Error | null = null;

  const handleEvent = (eventName: string, payload: string) => {
    if (!payload.trim()) return;
    let data: Record<string, any>;
    try {
      data = JSON.parse(payload);
    } catch {
      return;
    }
    const type = data.type || eventName;
    switch (type) {
      case 'message_start': {
        const usage = data.message?.usage;
        if (usage) {
          result.usage = {
            promptTokens: usage.input_tokens,
            completionTokens: usage.output_tokens,
            totalTokens: (usage.input_tokens || 0) + (usage.output_tokens || 0),
          };
        }
        break;
      }
      case 'content_block_start': {
        const idx = data.index ?? 0;
        const block = data.content_block || {};
        if (block.type === 'tool_use') {
          toolBlocks.set(idx, { id: block.id || `toolu_${Date.now()}_${idx}`, name: block.name || '', json: '' });
        } else if (block.type === 'text' && typeof block.text === 'string' && block.text) {
          result.text += block.text;
          options.onText(block.text);
        } else if (block.type === 'thinking' && typeof block.thinking === 'string' && block.thinking) {
          result.reasoning += block.thinking;
          options.onReasoning(block.thinking);
        }
        break;
      }
      case 'content_block_delta': {
        const idx = data.index ?? 0;
        const delta = data.delta || {};
        if (delta.type === 'text_delta' && typeof delta.text === 'string') {
          result.text += delta.text;
          options.onText(delta.text);
        } else if (delta.type === 'thinking_delta' && typeof delta.thinking === 'string') {
          result.reasoning += delta.thinking;
          options.onReasoning(delta.thinking);
        } else if (delta.type === 'input_json_delta' && typeof delta.partial_json === 'string') {
          const tool = toolBlocks.get(idx);
          if (tool) tool.json += delta.partial_json;
        }
        break;
      }
      case 'content_block_stop': {
        const idx = data.index ?? 0;
        const tool = toolBlocks.get(idx);
        if (tool) {
          result.toolCalls.push({ id: tool.id, name: tool.name, arguments: tool.json || '{}' });
          toolBlocks.delete(idx);
        }
        break;
      }
      case 'message_delta': {
        if (data.delta?.stop_reason) result.finishReason = data.delta.stop_reason;
        if (data.usage?.output_tokens !== undefined) {
          result.usage = {
            ...result.usage,
            completionTokens: data.usage.output_tokens,
            totalTokens: (result.usage?.promptTokens || 0) + data.usage.output_tokens,
          };
        }
        break;
      }
      case 'error': {
        streamError = new Error(data.error?.message || 'Anthropic stream error');
        break;
      }
      default:
        break;
    }
  };

  const processBuffer = () => {
    let sep: number;
    while ((sep = buffer.indexOf('\n\n')) >= 0) {
      const rawEvent = buffer.slice(0, sep);
      buffer = buffer.slice(sep + 2);
      let eventName = '';
      const dataLines: string[] = [];
      for (const line of rawEvent.split(/\r?\n/)) {
        if (line.startsWith('event:')) eventName = line.slice(6).trim();
        else if (line.startsWith('data:')) dataLines.push(line.slice(5).trimStart());
      }
      if (dataLines.length > 0) handleEvent(eventName, dataLines.join('\n'));
    }
  };

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');
      processBuffer();
      if (streamError) throw streamError;
    }
    buffer += decoder.decode().replace(/\r\n/g, '\n');
    if (buffer.trim()) {
      buffer += '\n\n';
      processBuffer();
    }
    if (streamError) throw streamError;
  } catch (err) {
    try {
      await reader.cancel();
    } catch {
      /* ignore */
    }
    throw err;
  }
  return result;
}

export async function streamChat(options: StreamChatOptions): Promise<StreamChatResult> {
  if (options.kind === 'anthropic') return streamAnthropic(options);
  return streamOpenAi(options);
}

// ────────────────────────────── Provider helpers ──────────────────────────────

export async function fetchProviderModels(input: {
  kind: 'openai' | 'anthropic';
  baseUrl: string;
  apiKey?: string;
}): Promise<string[]> {
  const url = endpoint(input.baseUrl, '/models');
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (input.kind === 'anthropic') {
    headers['anthropic-version'] = '2023-06-01';
    if (input.apiKey) headers['x-api-key'] = input.apiKey;
  } else if (input.apiKey) {
    headers.Authorization = `Bearer ${input.apiKey}`;
  }
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(friendlyHttpError(res.status, await extractError(res)));
  const data = (await res.json()) as { data?: { id?: string; name?: string }[]; models?: { id?: string; name?: string }[] };
  const list = Array.isArray(data.data) ? data.data : Array.isArray(data.models) ? data.models : [];
  return Array.from(
    new Set(
      list
        .map((m) => m.id || m.name || '')
        .filter((id): id is string => typeof id === 'string' && id.length > 0),
    ),
  ).sort((a, b) => a.localeCompare(b));
}

export async function testProviderConnection(input: {
  kind: 'openai' | 'anthropic';
  baseUrl: string;
  apiKey?: string;
  model?: string;
}): Promise<{ ok: boolean; message: string; latencyMs?: number }> {
  const started = Date.now();
  try {
    if (input.kind === 'anthropic') {
      const model = input.model || 'claude-haiku-4-5';
      const res = await fetch(endpoint(input.baseUrl, '/messages'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'anthropic-version': '2023-06-01',
          ...(input.apiKey ? { 'x-api-key': input.apiKey } : {}),
        },
        body: JSON.stringify({ model, max_tokens: 1, messages: [{ role: 'user', content: 'ping' }] }),
        signal: AbortSignal.timeout(25_000),
      });
      if (!res.ok) return { ok: false, message: friendlyHttpError(res.status, await extractError(res)) };
      return { ok: true, message: `Connected to ${model}`, latencyMs: Date.now() - started };
    }
    const model = input.model || 'gpt-4o-mini';
    const res = await fetch(endpoint(input.baseUrl, '/chat/completions'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(input.apiKey ? { Authorization: `Bearer ${input.apiKey}` } : {}),
      },
      body: JSON.stringify({ model, messages: [{ role: 'user', content: 'ping' }], max_tokens: 1, stream: false }),
      signal: AbortSignal.timeout(25_000),
    });
    if (!res.ok) return { ok: false, message: friendlyHttpError(res.status, await extractError(res)) };
    return { ok: true, message: `Connected to ${model}`, latencyMs: Date.now() - started };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      message: /abort|timeout/i.test(msg) ? 'Connection timed out after 25 seconds.' : `Connection failed: ${msg}`,
    };
  }
}
