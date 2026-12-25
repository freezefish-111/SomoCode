// EAgent-style web chat bridge, independently implemented for SomoCode.
//
// It launches a dedicated Chromium-based browser window (Edge or Chrome) with a
// remote debugging port and talks to a logged-in consumer web chat over CDP:
// navigate to a fresh chat, type the prompt into the page's textarea, send it,
// and read the streamed assistant answer back out of the DOM.
//
// The web chat cannot call functions natively, so the agent injects a small
// fenced-block tool protocol into the prompt and parses those blocks from the
// reply. No third-party source code is used here.
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import type { WebBridgeStatus, WebBridgeTestResult } from '../../shared/types';
import { DEFAULT_SETTINGS } from '../../shared/defaults';
import { webBridgeProfileDir } from './paths';
import type { SettingsStore } from './settings';
import type { LlmMessage, LlmTool, LlmToolCall } from './llm';

export interface WebBridgeConfig {
  enabled: boolean;
  url: string;
  browserPath: string;
  port: number;
  profileDir: string;
  timeoutSec: number;
  sendDelayMs: number;
}

export interface WebChatOptions {
  prompt: string;
  signal?: AbortSignal;
  onText?: (delta: string) => void;
}

export interface WebChatResult {
  raw: string;
}

export interface ParsedWebReply {
  text: string;
  toolCalls: LlmToolCall[];
  errors: string[];
}

interface CdpTarget {
  id: string;
  type: string;
  title?: string;
  url: string;
  webSocketDebuggerUrl?: string;
}

interface PageState {
  url: string;
  title: string;
  hasInput: boolean;
  inputKind: string;
  inputLen: number;
  assistantCount: number;
  text: string;
  generating: boolean;
  loginVisible: boolean;
}

const TOOL_FENCE_LANGS = 'somo-tool|somocode-tool|tool';
const CLOSED_FENCE_RE = new RegExp('```(?:' + TOOL_FENCE_LANGS + ')[^\\n`]*\\n[\\s\\S]*?```', 'gi');
const OPEN_TAIL_FENCE_RE = new RegExp(
  '```(?:' + TOOL_FENCE_LANGS + ')[^\\n`]*\\n[\\s\\S]*$|```(?:' + TOOL_FENCE_LANGS + ')$',
  'i',
);
const CLOSED_TAG_RE = /<(somo-tool|tool_call)>[\s\S]*?<\/\1>/gi;
const OPEN_TAIL_TAG_RE = /<(?:somo-tool|tool_call)>[\s\S]*$/i;

// ────────────────────────────── Prompt & reply helpers ──────────────────────────────

/** Text that is safe to show while a web reply is still streaming (tool blocks removed). */
export function visibleWebText(raw: string): string {
  let out = raw.replace(CLOSED_FENCE_RE, '');
  out = out.replace(CLOSED_TAG_RE, '');
  out = out.replace(OPEN_TAIL_FENCE_RE, '');
  out = out.replace(OPEN_TAIL_TAG_RE, '');
  return out;
}

function normalizeArgs(raw: unknown): string {
  if (raw == null) return '{}';
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return '{}';
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return JSON.stringify(parsed);
    } catch {
      /* let the agent report the parse error */
    }
    return trimmed;
  }
  if (typeof raw === 'object' && !Array.isArray(raw)) return JSON.stringify(raw);
  return '{}';
}

function toToolCall(raw: unknown, allowed: Set<string> | null, index: number): LlmToolCall | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const rec = raw as Record<string, unknown>;
  const fn = rec.function && typeof rec.function === 'object' ? (rec.function as Record<string, unknown>) : null;
  const rawName = rec.name ?? rec.tool ?? rec.tool_name ?? fn?.name;
  const name = typeof rawName === 'string' ? rawName.trim() : '';
  if (!name) return null;
  if (allowed && !allowed.has(name)) return null;
  const rawArgs = rec.arguments ?? rec.args ?? rec.parameters ?? rec.input ?? rec.params ?? fn?.arguments;
  return {
    id: `call_web_${Date.now().toString(36)}_${index}_${Math.random().toString(36).slice(2, 6)}`,
    name,
    arguments: normalizeArgs(rawArgs),
  };
}

function collectToolCalls(payload: string, allowed: Set<string> | null, calls: LlmToolCall[]): { ok: boolean; error?: string } {
  const trimmed = payload.trim();
  if (!trimmed) return { ok: false, error: 'Empty tool block.' };
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    // Tolerate a stray sentence around the JSON object.
    const start = trimmed.indexOf('{');
    const end = trimmed.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        parsed = JSON.parse(trimmed.slice(start, end + 1));
      } catch {
        return { ok: false, error: 'Tool block is not valid JSON.' };
      }
    } else {
      return { ok: false, error: 'Tool block is not valid JSON.' };
    }
  }

  const items: unknown[] = [];
  const pushTarget = (value: unknown) => {
    if (Array.isArray(value)) {
      for (const item of value) pushTarget(item);
    } else if (value && typeof value === 'object') {
      const rec = value as Record<string, unknown>;
      if (Array.isArray(rec.tool_calls)) {
        for (const item of rec.tool_calls) pushTarget(item);
      } else {
        items.push(value);
      }
    }
  };
  pushTarget(parsed);

  let added = 0;
  for (const item of items) {
    const call = toToolCall(item, allowed, calls.length);
    if (call) {
      calls.push(call);
      added++;
    }
  }
  if (added === 0) {
    return { ok: false, error: allowed ? 'Tool call did not match an available tool.' : 'Tool block needs a "name" and optional "arguments".' };
  }
  return { ok: true };
}

/**
 * Split a finished web reply into visible Markdown and SomoCode tool calls.
 * Explicit `somo-tool` blocks are always consumed; other fenced blocks are only
 * treated as tool calls when their name is in `allowedToolNames`.
 */
export function parseWebReply(raw: string, allowedToolNames?: Iterable<string>): ParsedWebReply {
  const allowed = allowedToolNames ? new Set(Array.from(allowedToolNames)) : null;
  const calls: LlmToolCall[] = [];
  const errors: string[] = [];

  const explicitFence = new RegExp('```(?:' + TOOL_FENCE_LANGS + ')[^\\n`]*\\n([\\s\\S]*?)```', 'gi');
  let text = raw.replace(explicitFence, (full, body: string) => {
    const res = collectToolCalls(body, null, calls);
    if (res.ok) return '';
    if (res.error) errors.push(res.error);
    return full;
  });

  text = text.replace(CLOSED_TAG_RE, (full: string) => {
    const body = full.replace(/^<[^>]+>/, '').replace(/<\/[^>]+>$/, '');
    const res = collectToolCalls(body, null, calls);
    if (res.ok) return '';
    if (res.error) errors.push(res.error);
    return full;
  });

  // Fallback for models that forget the somo-tool tag: accept JSON tool calls in
  // any fenced block or as the entire reply, but only for real tool names.
  if (calls.length === 0 && errors.length === 0 && allowed) {
    const anyFence = /```([^\n`]*)\n([\s\S]*?)```/g;
    text = text.replace(anyFence, (full, _lang, body: string) => {
      const before = calls.length;
      collectToolCalls(body, allowed, calls);
      return calls.length > before ? '' : full;
    });
    if (calls.length === 0) {
      const trimmed = text.trim();
      if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
        const before = calls.length;
        collectToolCalls(trimmed, allowed, calls);
        if (calls.length > before) text = '';
      }
    }
  }

  return { text: visibleWebText(text).trim(), toolCalls: calls, errors };
}

/** Extra system-prompt section that teaches the web model how to call SomoCode tools. */
export function buildWebToolProtocol(tools: LlmTool[]): string {
  if (tools.length === 0) {
    return '\n\n# Web chat tool protocol\nNo tools are available in this turn. Answer directly in Markdown.';
  }
  const schemas = tools
    .map((tool) => `- ${tool.name}: ${tool.description.replace(/\s+/g, ' ').trim()}\n  Parameters (JSON Schema): ${JSON.stringify(tool.parameters)}`)
    .join('\n');
  return `

# Web chat tool protocol
You are accessed through a web chat page that cannot call tools natively. To use a tool, output a fenced code block whose language tag is somo-tool, exactly like this:

\`\`\`somo-tool
{"name": "read_file", "arguments": {"path": "src/index.ts"}}
\`\`\`

Rules:
- Use only the tools listed below, with their exact names and argument names.
- Each somo-tool block must contain one JSON object: {"name": string, "arguments": object}.
- You may emit several somo-tool blocks in one reply when the calls are independent.
- Put any short message for the user outside the block. Tool results are sent back to you in the next message.
- When no tool is needed, answer normally in Markdown without a somo-tool block.

Available tools:
${schemas}`;
}

/** Serialize the agent transcript into a single self-contained web chat prompt. */
export function flattenWebMessages(messages: LlmMessage[]): string {
  const sections: string[] = [];
  const toolNames = new Map<string, string>();
  for (const message of messages) {
    if (message.role === 'assistant' && message.tool_calls) {
      for (const call of message.tool_calls) toolNames.set(call.id, call.name);
    }
  }
  for (const message of messages) {
    if (message.role === 'system') {
      if (message.content?.trim()) sections.push(`===== SYSTEM INSTRUCTIONS =====\n${message.content.trim()}`);
    } else if (message.role === 'user') {
      sections.push(`===== USER =====\n${message.content || ''}`);
    } else if (message.role === 'assistant') {
      const parts: string[] = [];
      const body = (message.content || '').trim();
      if (body) parts.push(body);
      if (message.tool_calls?.length) {
        for (const call of message.tool_calls) {
          let argsValue: string;
          try {
            argsValue = JSON.stringify(JSON.parse(call.arguments || '{}'));
          } catch {
            argsValue = JSON.stringify(call.arguments || '{}');
          }
          parts.push('```somo-tool\n' + `{"name": ${JSON.stringify(call.name)}, "arguments": ${argsValue}}` + '\n```');
        }
      }
      if (parts.length > 0) sections.push(`===== ASSISTANT =====\n${parts.join('\n\n')}`);
    } else if (message.role === 'tool') {
      const label = message.name || (message.tool_call_id ? toolNames.get(message.tool_call_id) : '') || message.tool_call_id || 'tool';
      sections.push(`===== TOOL RESULT (${label}) =====\n${message.content || '(no output)'}`);
    }
  }
  sections.push(
    '===== YOUR TURN =====\nReply now as the assistant. Follow the system instructions above and use somo-tool blocks only when you need to call a tool.',
  );
  return sections.join('\n\n');
}

// ────────────────────────────── CDP plumbing ──────────────────────────────

class CdpConnection {
  private nextId = 1;
  private pending = new Map<number, { resolve: (value: any) => void; reject: (err: Error) => void; timer: NodeJS.Timeout }>();
  private closed = false;

  private constructor(private readonly ws: any) {
    ws.addEventListener('message', (ev: any) => this.onMessage(ev));
    ws.addEventListener('close', () => this.onClose(new Error('The browser debugging connection closed.')));
    ws.addEventListener('error', () => this.onClose(new Error('The browser debugging connection failed.')));
  }

  static connect(url: string, timeoutMs = 8000): Promise<CdpConnection> {
    const WsCtor = (globalThis as any).WebSocket;
    if (typeof WsCtor !== 'function') {
      return Promise.reject(new Error('WebSocket support is required for the web chat bridge.'));
    }
    return new Promise((resolve, reject) => {
      let ws: any;
      try {
        ws = new WsCtor(url);
      } catch (err) {
        reject(err instanceof Error ? err : new Error(String(err)));
        return;
      }
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        try {
          ws.close();
        } catch {
          /* ignore */
        }
        reject(new Error('Timed out connecting to the browser debugger.'));
      }, timeoutMs);
      ws.addEventListener('open', () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(new CdpConnection(ws));
      });
      ws.addEventListener('error', () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(new Error('Could not connect to the browser debugger WebSocket.'));
      });
    });
  }

  private onMessage(ev: any) {
    let text = '';
    try {
      text = typeof ev.data === 'string' ? ev.data : Buffer.from(ev.data).toString('utf8');
    } catch {
      return;
    }
    let msg: any;
    try {
      msg = JSON.parse(text);
    } catch {
      return;
    }
    if (typeof msg.id !== 'number') return;
    const entry = this.pending.get(msg.id);
    if (!entry) return;
    this.pending.delete(msg.id);
    clearTimeout(entry.timer);
    if (msg.error) entry.reject(new Error(msg.error.message || `Browser command failed (${msg.error.code ?? 'error'}).`));
    else entry.resolve(msg.result);
  }

  private onClose(err: Error) {
    if (this.closed) return;
    this.closed = true;
    for (const entry of this.pending.values()) {
      clearTimeout(entry.timer);
      entry.reject(err);
    }
    this.pending.clear();
  }

  send(method: string, params?: Record<string, unknown>, timeoutMs = 15000): Promise<any> {
    if (this.closed) return Promise.reject(new Error('The browser debugging connection is closed.'));
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`Browser command timed out: ${method}`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      try {
        this.ws.send(JSON.stringify({ id, method, params: params || {} }));
      } catch (err) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    });
  }

  close() {
    if (this.closed) {
      try {
        this.ws.close();
      } catch {
        /* ignore */
      }
      return;
    }
    this.closed = true;
    for (const entry of this.pending.values()) {
      clearTimeout(entry.timer);
      entry.reject(new Error('Connection closed.'));
    }
    this.pending.clear();
    try {
      this.ws.close();
    } catch {
      /* ignore */
    }
  }
}

// ────────────────────────────── In-page scripts ──────────────────────────────

const STATE_JS = String.raw`(() => {
  const textarea = document.querySelector('textarea');
  let editable = null;
  if (!textarea) {
    const eds = Array.from(document.querySelectorAll('[contenteditable="true"]'));
    editable = eds.find((el) => !el.closest('header, nav')) || eds[0] || null;
  }
  const input = textarea || editable;
  const sample = String((document.body && document.body.innerText) || '').slice(0, 4000);
  const loginVisible = !input && /(log\s*in|sign\s*in|登录|登入|登錄)/i.test(sample);
  const assistantSets = [
    '.ds-assistant-message-main-content',
    '[class*="ds-assistant-message-main-content"]',
    '[class*="assistant-message"] .ds-markdown',
    '[class*="assistant"] .ds-markdown',
  ];
  let assistants = [];
  for (const sel of assistantSets) {
    const found = Array.from(document.querySelectorAll(sel));
    if (found.length) { assistants = found; break; }
  }
  if (!assistants.length) assistants = Array.from(document.querySelectorAll('.ds-markdown'));
  let text = '';
  if (assistants.length) {
    const el = assistants[assistants.length - 1];
    const clone = el.cloneNode(true);
    clone.querySelectorAll('button, [role="button"], svg, style, script, .ds-think-content, [class*="ds-think"], [class*="thinking"]').forEach((n) => n.remove());
    text = String(clone.innerText || clone.textContent || '');
  }
  let generating = false;
  const controls = document.querySelectorAll('button, [role="button"]');
  for (const n of controls) {
    const label = String(n.getAttribute('aria-label') || '') + ' ' + String(n.getAttribute('title') || '');
    if (/(stop|停止|中止|中断)/i.test(label)) { generating = true; break; }
    const cls = typeof n.className === 'string' ? n.className : '';
    if (/(stop-button|btn-stop|is-stop)/i.test(cls)) { generating = true; break; }
    const paths = n.querySelectorAll ? n.querySelectorAll('svg path') : [];
    for (const p of paths) {
      const d = p.getAttribute('d') || '';
      if (d.indexOf('M2 4.88C2 3.68009') === 0) { generating = true; break; }
    }
    if (generating) break;
  }
  return {
    url: location.href,
    title: document.title,
    hasInput: !!input,
    inputKind: textarea ? 'textarea' : editable ? 'editable' : '',
    inputLen: textarea ? String(textarea.value || '').length : editable ? String(editable.innerText || '').length : 0,
    assistantCount: assistants.length,
    text: text.trim(),
    generating,
    loginVisible,
  };
})()`;

const CLICK_SEND_JS = String.raw`(() => {
  const ta = document.querySelector('textarea');
  if (ta) ta.focus();
  const controls = Array.from(document.querySelectorAll('button, [role="button"]'));
  const cands = controls.filter((b) => {
    const label = String(b.getAttribute('aria-label') || '') + ' ' + String(b.getAttribute('title') || '');
    const cls = typeof b.className === 'string' ? b.className : '';
    if (/(stop|停止|中止)/i.test(label)) return false;
    if (/(send|发送)/i.test(label)) return true;
    if (/ds-button--primary/.test(cls) && /circle/.test(cls)) return true;
    if (/send-button/i.test(cls)) return true;
    return false;
  });
  for (const b of cands) {
    if (b.getAttribute('aria-disabled') === 'true' || b.disabled === true) continue;
    const r = b.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) continue;
    const opts = { bubbles: true, cancelable: true, view: window, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, button: 0 };
    try {
      for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) {
        const Ev = type.indexOf('pointer') === 0 ? PointerEvent : MouseEvent;
        b.dispatchEvent(new Ev(type, opts));
      }
    } catch (e) {
      try { b.click(); } catch (e2) {}
    }
    return true;
  }
  return false;
})()`;

const FOCUS_INPUT_JS = String.raw`(() => {
  const ta = document.querySelector('textarea');
  if (ta) { ta.focus(); return true; }
  const eds = Array.from(document.querySelectorAll('[contenteditable="true"]'));
  const ed = eds.find((el) => !el.closest('header, nav')) || eds[0];
  if (ed) { ed.focus(); return true; }
  return false;
})()`;

const NEW_CHAT_JS = String.raw`(() => {
  const nodes = Array.from(document.querySelectorAll('button, [role="button"], a'));
  for (const el of nodes) {
    const label = String(el.getAttribute('aria-label') || '') + ' ' + String(el.getAttribute('title') || '') + ' ' + String(el.textContent || '').slice(0, 40);
    if (/(new\s*chat|new\s*conversation|新建对话|开启新对话|新对话|新會話|新しいチャット|새 대화)/i.test(label)) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) continue;
      try {
        el.click();
        return true;
      } catch (e) {}
    }
  }
  return false;
})()`;

const STOP_JS = String.raw`(() => {
  const controls = Array.from(document.querySelectorAll('button, [role="button"]'));
  for (const n of controls) {
    const label = String(n.getAttribute('aria-label') || '') + ' ' + String(n.getAttribute('title') || '');
    const cls = typeof n.className === 'string' ? n.className : '';
    let hit = /(stop|停止|中止|中断)/i.test(label) || /(stop-button|btn-stop|is-stop)/i.test(cls);
    if (!hit) {
      const paths = n.querySelectorAll ? n.querySelectorAll('svg path') : [];
      for (const p of paths) {
        if ((p.getAttribute('d') || '').indexOf('M2 4.88C2 3.68009') === 0) { hit = true; break; }
      }
    }
    if (hit) {
      try { n.click(); } catch (e) {}
      return true;
    }
  }
  return false;
})()`;

function buildSetInputExpression(prompt: string): string {
  return `(() => {
  const value = ${JSON.stringify(prompt)};
  const ta = document.querySelector('textarea');
  if (ta) {
    ta.focus();
    try {
      const desc = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value');
      if (desc && desc.set) desc.set.call(ta, value); else ta.value = value;
    } catch (e) { ta.value = value; }
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    ta.dispatchEvent(new Event('change', { bubbles: true }));
    return { ok: true, kind: 'textarea', len: String(ta.value || '').length };
  }
  const eds = Array.from(document.querySelectorAll('[contenteditable="true"]'));
  const ed = eds.find((el) => !el.closest('header, nav')) || eds[0];
  if (ed) {
    ed.focus();
    ed.innerText = value;
    try { ed.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: value })); } catch (e) { ed.dispatchEvent(new Event('input', { bubbles: true })); }
    return { ok: true, kind: 'editable', len: String(ed.innerText || '').length };
  }
  return { ok: false, error: 'No chat input was found on the page.' };
})()`;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function abortError(): Error {
  return new DOMException('Aborted', 'AbortError');
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function browserCandidates(): string[] {
  if (process.platform === 'win32') {
    const pf = process.env.ProgramFiles || 'C:\\Program Files';
    const pf86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
    const local = process.env.LOCALAPPDATA || '';
    return [
      path.join(pf86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      path.join(pf, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      local ? path.join(local, 'Microsoft', 'Edge', 'Application', 'msedge.exe') : '',
      path.join(pf, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(pf86, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      local ? path.join(local, 'Google', 'Chrome', 'Application', 'chrome.exe') : '',
    ].filter(Boolean);
  }
  if (process.platform === 'darwin') {
    return [
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
      '/Applications/Chromium.app/Contents/MacOS/Chromium',
    ];
  }
  return ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/microsoft-edge'];
}

function detectBrowser(): string | undefined {
  for (const candidate of browserCandidates()) {
    try {
      if (fs.existsSync(candidate)) return candidate;
    } catch {
      /* ignore */
    }
  }
  return undefined;
}

function siteKey(host: string): string {
  const h = host.toLowerCase();
  if (!h || h === 'localhost' || /^[\d.:[\]]+$/.test(h)) return h;
  const parts = h.split('.');
  return parts.length > 2 ? parts.slice(-2).join('.') : h;
}

function findPageTarget(targets: CdpTarget[], url: string): CdpTarget | undefined {
  const pages = targets.filter(
    (t) => t.type === 'page' && typeof t.webSocketDebuggerUrl === 'string' && !String(t.url || '').startsWith('devtools://'),
  );
  if (pages.length === 0) return undefined;
  let host = '';
  try {
    host = new URL(url).host;
  } catch {
    /* ignore */
  }
  const hostMatch = pages.find((t) => {
    try {
      return new URL(t.url).host === host;
    } catch {
      return false;
    }
  });
  if (hostMatch) return hostMatch;
  const site = siteKey(host);
  return pages.find((t) => {
    try {
      return siteKey(new URL(t.url).host) === site;
    } catch {
      return false;
    }
  });
}

const OWNER_STORAGE_KEY = 'somo.webBridge.owner';
const OWNER_STORAGE_VALUE = 'somo-web-bridge-v1';
const MARK_OWNER_JS = `(() => { try { localStorage.setItem(${JSON.stringify(OWNER_STORAGE_KEY)}, ${JSON.stringify(OWNER_STORAGE_VALUE)}); return true; } catch (e) { return false; } })()`;
const CHECK_OWNER_JS = `(() => { try { return localStorage.getItem(${JSON.stringify(OWNER_STORAGE_KEY)}) === ${JSON.stringify(OWNER_STORAGE_VALUE)}; } catch (e) { return false; } })()`;

function killTree(pid: number): void {
  if (!pid || pid <= 0) return;
  try {
    if (process.platform === 'win32') {
      spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
    } else {
      process.kill(pid, 'SIGTERM');
    }
  } catch {
    /* already gone */
  }
}

// ────────────────────────────── Service ──────────────────────────────

export class WebBridgeService {
  private busy = false;
  private childPid: number | undefined;
  private lastSendAt = 0;

  constructor(
    private readonly settings: SettingsStore,
    private readonly onStatus?: (status: WebBridgeStatus) => void,
  ) {}

  private config(): WebBridgeConfig {
    const s = { ...DEFAULT_SETTINGS, ...this.settings.get() };
    return {
      enabled: s.webBridgeEnabled === true,
      url: s.webBridgeUrl || DEFAULT_SETTINGS.webBridgeUrl,
      browserPath: (s.webBridgeBrowserPath || '').trim(),
      port: Number.isFinite(s.webBridgePort) ? s.webBridgePort : DEFAULT_SETTINGS.webBridgePort,
      profileDir: webBridgeProfileDir(s.webBridgeProfileDir),
      timeoutSec: s.webBridgeTimeoutSec,
      sendDelayMs: s.webBridgeSendDelayMs,
    };
  }

  private resolveBrowser(configured: string): string | undefined {
    if (configured) {
      if (fs.existsSync(configured)) return configured;
      throw new Error(`Browser executable not found at "${configured}". Update it in Settings → Cloud & Web.`);
    }
    const detected = detectBrowser();
    if (!detected) {
      throw new Error('No Chromium-based browser was found. Install Microsoft Edge or Google Chrome, or set the browser path in Settings → Cloud & Web.');
    }
    return detected;
  }

  private async fetchJson(url: string, timeoutMs = 1500): Promise<any | null> {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs), headers: { Accept: 'application/json' } });
      if (!res.ok) return null;
      return await res.json();
    } catch {
      return null;
    }
  }

  private async isPortUp(port: number): Promise<boolean> {
    const version = await this.fetchJson(`http://127.0.0.1:${port}/json/version`, 1200);
    return !!(version && version.webSocketDebuggerUrl);
  }

  private async listTargets(port: number): Promise<CdpTarget[]> {
    const list = await this.fetchJson(`http://127.0.0.1:${port}/json/list`, 2000);
    return Array.isArray(list) ? (list as CdpTarget[]) : [];
  }

  private async browserWsUrl(port: number): Promise<string | undefined> {
    const version = await this.fetchJson(`http://127.0.0.1:${port}/json/version`, 2000);
    return typeof version?.webSocketDebuggerUrl === 'string' ? version.webSocketDebuggerUrl : undefined;
  }

  private childAlive(): boolean {
    if (!this.childPid) return false;
    try {
      process.kill(this.childPid, 0);
      return true;
    } catch {
      return false;
    }
  }

  /** True only when the debugging port belongs to a browser launched by the SomoCode bridge. */
  private async portOwnedByUs(cfg: WebBridgeConfig): Promise<boolean> {
    if (!(await this.isPortUp(cfg.port))) return false;
    const targets = await this.listTargets(cfg.port);
    const pages = targets.filter((t) => t.type === 'page' && typeof t.webSocketDebuggerUrl === 'string');
    for (const target of pages) {
      let conn: CdpConnection | null = null;
      try {
        conn = await CdpConnection.connect(target.webSocketDebuggerUrl!, 2500);
        const owned = await this.evalInPage<boolean>(conn, CHECK_OWNER_JS, 2500);
        if (owned === true) return true;
      } catch {
        /* not a page we can inspect */
      } finally {
        conn?.close();
      }
    }
    return this.childAlive();
  }

  private async markOwnerOnAnyPage(cfg: WebBridgeConfig): Promise<boolean> {
    const targets = await this.listTargets(cfg.port);
    const pages = targets.filter((t) => t.type === 'page' && typeof t.webSocketDebuggerUrl === 'string');
    const preferred = findPageTarget(targets, cfg.url);
    const ordered = preferred ? [preferred, ...pages.filter((p) => p !== preferred)] : pages;
    for (const target of ordered) {
      let conn: CdpConnection | null = null;
      try {
        conn = await CdpConnection.connect(target.webSocketDebuggerUrl!, 2500);
        const ok = await this.evalInPage<boolean>(conn, MARK_OWNER_JS, 2500);
        if (ok === true) return true;
      } catch {
        /* page still loading */
      } finally {
        conn?.close();
      }
    }
    return false;
  }

  private async markOwnerOnPage(conn: CdpConnection): Promise<void> {
    try {
      await this.evalInPage<boolean>(conn, MARK_OWNER_JS, 3000);
    } catch {
      /* page still loading; the next status/chat call marks it again */
    }
  }

  private async ensureBrowser(cfg: WebBridgeConfig): Promise<void> {
    if (await this.isPortUp(cfg.port)) {
      if (await this.portOwnedByUs(cfg)) return;
      throw new Error(
        `Debug port ${cfg.port} is already in use by another browser window that SomoCode did not launch. Close it or choose a different debugging port in Settings → Cloud & Web.`,
      );
    }
    const browserPath = this.resolveBrowser(cfg.browserPath);
    if (!browserPath) throw new Error('No Chromium-based browser was found.');
    fs.mkdirSync(cfg.profileDir, { recursive: true });
    const args = [
      `--remote-debugging-port=${cfg.port}`,
      `--user-data-dir=${cfg.profileDir}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-popup-blocking',
      '--disable-background-timer-throttling',
      '--disable-backgrounding-occluded-windows',
      '--disable-renderer-backgrounding',
      '--disable-features=CalculateNativeWinOcclusion',
      '--disable-blink-features=AutomationControlled',
      '--remote-allow-origins=*',
      '--test-type',
      '--window-size=1200,900',
    ];
    if (process.env.SOMO_WEB_BRIDGE_HEADLESS === '1') args.push('--headless=new', '--disable-gpu');
    args.push(`--app=${cfg.url}`);
    const child = spawn(browserPath, args, { detached: true, stdio: 'ignore', windowsHide: false });
    child.on('error', () => {
      /* reported by the port wait below */
    });
    child.unref();
    if (child.pid) this.childPid = child.pid;

    const deadline = Date.now() + 30_000;
    while (Date.now() < deadline) {
      await delay(350);
      if (await this.isPortUp(cfg.port)) {
        // Store an ownership marker in the dedicated profile so a later launch can
        // recognise its own browser and never touch a foreign debugging session.
        const markDeadline = Date.now() + 15_000;
        while (Date.now() < markDeadline) {
          if (await this.markOwnerOnAnyPage(cfg)) return;
          await delay(300);
        }
        return;
      }
    }
    throw new Error(
      `The browser did not open its debugging port ${cfg.port} within 30 seconds. Close any window using the bridge profile folder and try again.`,
    );
  }

  private async ensurePageTarget(cfg: WebBridgeConfig, create: boolean): Promise<CdpTarget> {
    let targets = await this.listTargets(cfg.port);
    let page = findPageTarget(targets, cfg.url);
    if (page) return page;
    if (!create) throw new Error('No web chat page is open in the bridge browser.');
    const browserWs = await this.browserWsUrl(cfg.port);
    if (!browserWs) throw new Error('The bridge browser does not expose a debugging WebSocket.');
    const browserConn = await CdpConnection.connect(browserWs, 6000);
    try {
      await browserConn.send('Target.createTarget', { url: cfg.url }, 8000);
    } finally {
      browserConn.close();
    }
    const deadline = Date.now() + 20_000;
    while (Date.now() < deadline) {
      await delay(400);
      targets = await this.listTargets(cfg.port);
      page = findPageTarget(targets, cfg.url);
      if (page) return page;
    }
    throw new Error('The web chat page did not open in the bridge browser.');
  }

  private async evalInPage<T = any>(conn: CdpConnection, expression: string, timeoutMs = 12000): Promise<T> {
    const res = await conn.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: false }, timeoutMs);
    if (res?.exceptionDetails) {
      const desc = res.exceptionDetails.exception?.description || res.exceptionDetails.text || 'Page script error.';
      throw new Error(String(desc));
    }
    return res?.result?.value as T;
  }

  private async readState(conn: CdpConnection, timeoutMs = 8000): Promise<PageState | null> {
    try {
      return await this.evalInPage<PageState>(conn, STATE_JS, timeoutMs);
    } catch {
      return null;
    }
  }

  private async computeStatus(): Promise<WebBridgeStatus> {
    const cfg = this.config();
    let browserPath: string | undefined;
    try {
      browserPath = cfg.browserPath ? (fs.existsSync(cfg.browserPath) ? cfg.browserPath : undefined) : detectBrowser();
    } catch {
      browserPath = undefined;
    }
    const status: WebBridgeStatus = {
      enabled: cfg.enabled,
      running: false,
      ready: false,
      browserPath,
      port: cfg.port,
      profileDir: cfg.profileDir,
      url: cfg.url,
    };
    if (!(await this.isPortUp(cfg.port))) {
      if (cfg.enabled && cfg.browserPath && !browserPath) {
        status.error = `Browser executable not found at "${cfg.browserPath}".`;
      }
      return status;
    }
    if (!(await this.portOwnedByUs(cfg))) {
      status.error = `Debug port ${cfg.port} is already in use by another browser. Close it or choose a different port.`;
      return status;
    }
    status.running = true;
    try {
      const targets = await this.listTargets(cfg.port);
      const target = findPageTarget(targets, cfg.url);
      if (!target) return status;
      status.pageUrl = target.url;
      const conn = await CdpConnection.connect(target.webSocketDebuggerUrl!, 4000);
      try {
        await this.markOwnerOnPage(conn);
        const state = await this.readState(conn, 5000);
        if (state) {
          status.pageUrl = state.url || target.url;
          status.ready = !!state.hasInput;
        }
      } finally {
        conn.close();
      }
    } catch (err) {
      status.error = errorMessage(err);
    }
    return status;
  }

  async status(): Promise<WebBridgeStatus> {
    return this.computeStatus();
  }

  private emitStatus(status: WebBridgeStatus): WebBridgeStatus {
    try {
      this.onStatus?.(status);
    } catch {
      /* ignore listener errors */
    }
    return status;
  }

  async openChat(): Promise<WebBridgeStatus> {
    const cfg = this.config();
    if (!cfg.enabled) throw new Error('The web chat bridge is disabled. Enable it in Settings → Cloud & Web.');
    await this.ensureBrowser(cfg);
    const target = await this.ensurePageTarget(cfg, true);
    try {
      const conn = await CdpConnection.connect(target.webSocketDebuggerUrl!, 5000);
      try {
        await this.markOwnerOnPage(conn);
        await conn.send('Page.bringToFront', {}, 4000);
      } finally {
        conn.close();
      }
    } catch {
      /* the window is already open */
    }
    return this.emitStatus(await this.computeStatus());
  }

  async test(): Promise<WebBridgeTestResult> {
    const cfg = this.config();
    let status = await this.computeStatus();
    if (!cfg.enabled) {
      return { ok: false, message: 'The web chat bridge is disabled. Enable it in Settings → Cloud & Web.', status };
    }
    try {
      await this.ensureBrowser(cfg);
      const target = await this.ensurePageTarget(cfg, true);
      if (!status.ready) {
        const conn = await CdpConnection.connect(target.webSocketDebuggerUrl!, 6000);
        try {
          await this.markOwnerOnPage(conn);
          const state = await this.readState(conn, 6000);
          if (!state?.hasInput) await conn.send('Page.navigate', { url: cfg.url }, 8000).catch(() => undefined);
        } finally {
          conn.close();
        }
      }
      for (let i = 0; i < 30; i++) {
        await delay(500);
        status = await this.computeStatus();
        if (status.ready || status.error) break;
      }
    } catch (err) {
      const message = errorMessage(err);
      status = { ...status, error: message };
      this.emitStatus(status);
      return { ok: false, message, status };
    }
    this.emitStatus(status);
    if (status.ready) return { ok: true, message: 'Web chat is ready.', status };
    const message = status.pageUrl
      ? 'The web chat input was not found. Sign in to the web chat in the opened browser window, then check again.'
      : 'The web chat page could not be opened in the bridge browser.';
    return { ok: false, message, status };
  }

  async stop(): Promise<WebBridgeStatus> {
    const cfg = this.config();
    let closed = false;
    const owned = await this.portOwnedByUs(cfg);
    if (owned) {
      try {
        const version = await this.fetchJson(`http://127.0.0.1:${cfg.port}/json/version`, 1200);
        if (version?.webSocketDebuggerUrl) {
          const conn = await CdpConnection.connect(version.webSocketDebuggerUrl, 3000);
          try {
            await conn.send('Browser.close', {}, 3000);
            closed = true;
          } catch {
            /* fall back to killing the spawned process */
          } finally {
            conn.close();
          }
        }
      } catch {
        /* not running or unreachable */
      }
      if (!closed && this.childPid) killTree(this.childPid);
      this.childPid = undefined;
    }
    const deadline = Date.now() + 4000;
    while (Date.now() < deadline) {
      await delay(300);
      if (!(await this.isPortUp(cfg.port))) break;
    }
    return this.emitStatus(await this.computeStatus());
  }

  /** Called on app quit: close the dedicated browser synchronously when we spawned it. */
  shutdownSync(): void {
    if (this.childPid) {
      killTree(this.childPid);
      this.childPid = undefined;
    }
  }

  async chat(options: WebChatOptions): Promise<WebChatResult> {
    const cfg = this.config();
    if (!cfg.enabled) throw new Error('The web chat bridge is disabled. Enable it in Settings → Cloud & Web.');
    if (!options.prompt.trim()) throw new Error('Cannot send an empty prompt to the web chat.');
    if (this.busy) throw new Error('The web chat bridge is already handling another request. Wait for it to finish.');
    this.busy = true;
    let conn: CdpConnection | null = null;

    try {
      await this.ensureBrowser(cfg);
      const target = await this.ensurePageTarget(cfg, true);
      conn = await CdpConnection.connect(target.webSocketDebuggerUrl!, 8000);
      await this.markOwnerOnPage(conn);

      // Start each request in a fresh conversation; the full transcript is in the prompt.
      await conn.send('Page.navigate', { url: cfg.url }, 8000).catch(() => undefined);
      const inputDeadline = Date.now() + 25_000;
      let state: PageState | null = null;
      while (Date.now() < inputDeadline) {
        if (options.signal?.aborted) throw abortError();
        await delay(500);
        state = await this.readState(conn, 6000);
        if (state?.hasInput) break;
      }
      if (!state?.hasInput) {
        if (state?.loginVisible) {
          throw new Error('The web chat is not signed in. Sign in to the web chat in the opened browser window, then send the message again.');
        }
        throw new Error('Could not find the web chat input. Make sure the web chat page is loaded and signed in, then try again.');
      }

      // Start from a clean conversation when the page restores the previous one.
      await this.evalInPage<boolean>(conn, NEW_CHAT_JS, 4000).catch(() => false);
      await delay(450);

      const minGap = Math.min(cfg.sendDelayMs, 10_000);
      const sinceLast = Date.now() - this.lastSendAt;
      if (sinceLast < minGap) await delay(minGap - sinceLast);
      if (options.signal?.aborted) throw abortError();

      await delay(250);
      const setRes = await this.evalInPage<{ ok: boolean; error?: string }>(conn, buildSetInputExpression(options.prompt), 12000);
      if (!setRes?.ok) throw new Error(setRes?.error || 'Could not fill the web chat input.');
      await delay(300);

      const before = await this.readState(conn, 6000);
      const baseAssistantCount = before?.assistantCount ?? 0;
      let sent = false;

      const clicked = await this.evalInPage<boolean>(conn, CLICK_SEND_JS, 6000).catch(() => false);
      if (clicked) {
        const probeStart = Date.now();
        while (Date.now() - probeStart < 2500) {
          await delay(250);
          const st = await this.readState(conn, 5000);
          if (st && (st.inputLen === 0 || st.generating || st.assistantCount > baseAssistantCount)) {
            sent = true;
            break;
          }
        }
      }

      if (!sent) {
        await this.evalInPage<boolean>(conn, FOCUS_INPUT_JS, 4000).catch(() => false);
        await delay(120);
        await conn.send('Input.dispatchKeyEvent', {
          type: 'keyDown',
          key: 'Enter',
          code: 'Enter',
          windowsVirtualKeyCode: 13,
          nativeVirtualKeyCode: 13,
          text: '\r',
          unmodifiedText: '\r',
        });
        await conn.send('Input.dispatchKeyEvent', {
          type: 'keyUp',
          key: 'Enter',
          code: 'Enter',
          windowsVirtualKeyCode: 13,
          nativeVirtualKeyCode: 13,
        });
        const probeStart = Date.now();
        while (Date.now() - probeStart < 2500) {
          await delay(250);
          const st = await this.readState(conn, 5000);
          if (st && (st.inputLen === 0 || st.generating || st.assistantCount > baseAssistantCount)) {
            sent = true;
            break;
          }
        }
      }

      if (!sent) {
        throw new Error(
          'The web chat did not accept the message. The page layout may have changed, or the chat may be rate-limiting requests.',
        );
      }
      this.lastSendAt = Date.now();

      const startedAt = Date.now();
      const deadline = startedAt + Math.max(30, cfg.timeoutSec) * 1000;
      const notFoundDeadline = startedAt + Math.min(45_000, Math.max(20_000, cfg.timeoutSec * 1000));
      let raw = '';
      let lastVisible = '';
      let lastGrowthAt = 0;
      let sawAssistant = false;

      while (Date.now() < deadline) {
        if (options.signal?.aborted) {
          await this.evalInPage(conn, STOP_JS, 4000).catch(() => false);
          throw abortError();
        }
        await delay(450);
        const st = await this.readState(conn, 8000);
        if (!st) continue;
        const hasReply = st.assistantCount > baseAssistantCount || (st.assistantCount > 0 && st.text.length > 0);
        if (hasReply && st.text) {
          if (!sawAssistant) {
            sawAssistant = true;
            lastGrowthAt = Date.now();
          }
          if (st.text !== raw) {
            raw = st.text;
            lastGrowthAt = Date.now();
            const visible = visibleWebText(raw);
            if (visible.startsWith(lastVisible)) {
              const delta = visible.slice(lastVisible.length);
              if (delta) {
                lastVisible = visible;
                options.onText?.(delta);
              }
            }
          }
        }
        if (sawAssistant && raw) {
          const stableFor = Date.now() - lastGrowthAt;
          if (!st.generating && stableFor >= 1400) break;
          if (st.generating && stableFor >= 12_000) break;
          if (!st.generating && stableFor >= 4000) break;
        }
        if (!sawAssistant && !st.generating && Date.now() > notFoundDeadline) {
          if (st.loginVisible) {
            throw new Error('The web chat is not signed in. Sign in to the web chat in the opened browser window, then send the message again.');
          }
          throw new Error(
            'No reply appeared in the web chat. Check the browser window — the page may be rate-limiting requests, showing a captcha, or asking you to sign in.',
          );
        }
      }

      if (!sawAssistant || !raw) {
        await this.evalInPage(conn, STOP_JS, 4000).catch(() => false);
        const seconds = Math.round((Date.now() - startedAt) / 1000);
        throw new Error(`Timed out waiting for the web chat reply after ${seconds}s. Check the browser window, then try again.`);
      }

      const finalVisible = visibleWebText(raw);
      if (finalVisible.startsWith(lastVisible)) {
        const delta = finalVisible.slice(lastVisible.length);
        if (delta) {
          lastVisible = finalVisible;
          options.onText?.(delta);
        }
      }

      return { raw };
    } finally {
      this.busy = false;
      conn?.close();
    }
  }
}
