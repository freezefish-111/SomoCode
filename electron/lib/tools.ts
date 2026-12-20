import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import type { PermissionMode, Settings } from '../../shared/types';
import { summarizeToolCall } from '../../shared/tools-summary';

export { summarizeToolCall };

export type ToolCategory = 'read' | 'write' | 'shell';

export interface ToolDefinition {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export interface ToolContext {
  workspace: string;
  settings: Settings;
  signal: AbortSignal;
  registerKill?: (kill: () => void) => void;
}

export interface ToolResult {
  ok: boolean;
  result: string;
}

const IGNORED_DIRS = new Set(['node_modules', '.git', '.svn', '.hg', '__pycache__', '.venv', 'venv', '.idea', '.vs', '.next', '.turbo']);

export const TOOL_DEFINITIONS: ToolDefinition[] = [
  {
    name: 'read_file',
    description:
      'Read a text file from the workspace. Returns numbered lines. Use start_line and end_line (1-based, inclusive) to page through large files. Always read a file before editing it.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'File path, relative to the workspace or absolute if allowed.' },
        start_line: { type: 'integer', description: 'First line to read (1-based). Default 1.' },
        end_line: { type: 'integer', description: 'Last line to read (1-based, inclusive). Default start_line + 399.' },
      },
      required: ['path'],
    },
  },
  {
    name: 'write_file',
    description:
      'Create a new file or completely overwrite an existing file in the workspace. Provide the full final content. Prefer edit_file for small changes to existing files.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'File path relative to the workspace.' },
        content: { type: 'string', description: 'The complete UTF-8 text content of the file.' },
      },
      required: ['path', 'content'],
    },
  },
  {
    name: 'edit_file',
    description:
      'Replace exact text in an existing file. old_text must match the file content exactly (including whitespace) and be unique unless replace_all is true. Read the file first.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'File path relative to the workspace.' },
        old_text: { type: 'string', description: 'Exact text to find.' },
        new_text: { type: 'string', description: 'Replacement text.' },
        replace_all: { type: 'boolean', description: 'Replace every occurrence instead of requiring a unique match.' },
      },
      required: ['path', 'old_text', 'new_text'],
    },
  },
  {
    name: 'list_files',
    description: 'List files and folders in the workspace (or a sub-folder) as a compact tree. Useful for exploring a project.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Optional sub-folder relative to the workspace. Defaults to the workspace root.' },
        depth: { type: 'integer', description: 'How many folder levels to show (1-4). Default 2.' },
      },
    },
  },
  {
    name: 'search_files',
    description:
      'Search text files in the workspace for a regular expression and return matching lines with file paths and line numbers. Skips node_modules, .git and binary files.',
    parameters: {
      type: 'object',
      properties: {
        pattern: { type: 'string', description: 'Regular expression or literal text to search for.' },
        path: { type: 'string', description: 'Optional sub-folder to search in.' },
        glob: { type: 'string', description: 'Optional filename filter such as *.ts, *.tsx, *.py or *.md.' },
        case_sensitive: { type: 'boolean', description: 'Match case when true. Default false.' },
      },
      required: ['pattern'],
    },
  },
  {
    name: 'run_command',
    description:
      'Run a shell command in the workspace using PowerShell on Windows (or sh on Unix). Use it to run tests, builds, linters, git, or inspect the environment. Requires user approval depending on permissions.',
    parameters: {
      type: 'object',
      properties: {
        command: { type: 'string', description: 'Shell command to execute.' },
        timeout_sec: { type: 'integer', description: 'Optional timeout in seconds (bounded by the app setting).' },
      },
      required: ['command'],
    },
  },
];

export function toolCategory(name: string): ToolCategory {
  if (name === 'write_file' || name === 'edit_file') return 'write';
  if (name === 'run_command') return 'shell';
  return 'read';
}

/** Returns 'allow', 'ask' or 'deny' for a tool under the given permission mode. */
export function permissionForTool(name: string, mode: PermissionMode): 'allow' | 'ask' | 'deny' {
  const category = toolCategory(name);
  if (category === 'read') return 'allow';
  if (mode === 'readonly') return 'deny';
  if (mode === 'full-auto') return 'allow';
  if (mode === 'auto-edit') return category === 'write' ? 'allow' : 'ask';
  return 'ask';
}

function isInside(root: string, target: string): boolean {
  const rel = path.relative(root, target);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

function resolveTarget(rawPath: unknown, ctx: ToolContext): string {
  const workspace = path.resolve(ctx.workspace);
  let input = typeof rawPath === 'string' ? rawPath.trim() : '';
  if (!input || input === '.') return workspace;
  if (input === '~') input = os.homedir();
  else if (input.startsWith('~/') || input.startsWith('~\\')) input = path.join(os.homedir(), input.slice(2));
  const target = path.resolve(workspace, input);
  if (!ctx.settings.allowOutsideWorkspace && !isInside(workspace, target)) {
    throw new Error(
      `Path "${input}" is outside the workspace. Work inside ${workspace}, or enable "Allow access outside workspace" in Settings → Permissions.`,
    );
  }
  return target;
}

function relPath(workspace: string, target: string): string {
  const rel = path.relative(workspace, target);
  return rel === '' ? '.' : rel.replace(/\\/g, '/');
}

function clip(text: string, max: number): string {
  if (text.length <= max) return text;
  return `${text.slice(0, max)}\n...[truncated ${text.length - max} chars]`;
}

function readTextPrefix(file: string, maxBytes: number): { text: string; truncated: boolean; size: number } {
  const stat = fs.statSync(file);
  if (!stat.isFile()) throw new Error(`Not a file: ${file}`);
  const fd = fs.openSync(file, 'r');
  try {
    const len = Math.min(stat.size, maxBytes);
    const buf = Buffer.alloc(len);
    fs.readSync(fd, buf, 0, len, 0);
    if (buf.subarray(0, Math.min(len, 4096)).includes(0)) throw new Error('File appears to be binary and cannot be read as text.');
    return { text: buf.toString('utf8'), truncated: stat.size > maxBytes, size: stat.size };
  } finally {
    fs.closeSync(fd);
  }
}

async function readFileTool(args: Record<string, unknown>, ctx: ToolContext): Promise<ToolResult> {
  const target = resolveTarget(args.path, ctx);
  const { text, truncated } = readTextPrefix(target, 2 * 1024 * 1024);
  const lines = text.split(/\r?\n/);
  const start = Math.max(1, Number(args.start_line) || 1);
  const endRaw = Number(args.end_line);
  const maxLines = 400;
  const end = Math.min(lines.length, Number.isFinite(endRaw) && endRaw > 0 ? endRaw : start + maxLines - 1, start + 2000);
  if (start > lines.length) {
    return { ok: true, result: `File has ${lines.length} lines; start_line ${start} is past the end.` };
  }
  const slice = lines.slice(start - 1, end);
  const numbered = slice.map((line, i) => `${start + i}\t${line}`).join('\n');
  let note = '';
  if (end < lines.length) note += `\n\n[File continues: showing lines ${start}-${end} of ${lines.length}${truncated ? '+' : ''}. Read more with start_line/end_line.]`;
  if (truncated) note += '\n[Note: file is larger than 2 MB and was only partially loaded.]';
  return { ok: true, result: `${relPath(ctx.workspace, target)} (${lines.length}${truncated ? '+' : ''} lines)\n${clip(numbered, 32000)}${note}` };
}

async function writeFileTool(args: Record<string, unknown>, ctx: ToolContext): Promise<ToolResult> {
  const target = resolveTarget(args.path, ctx);
  const content = typeof args.content === 'string' ? args.content : '';
  if (content.length > 2 * 1024 * 1024) throw new Error('Content is too large (limit 2 MB per write).');
  if (fs.existsSync(target) && fs.statSync(target).isDirectory()) throw new Error(`Target is a directory: ${target}`);
  await fsp.mkdir(path.dirname(target), { recursive: true });
  await fsp.writeFile(target, content, 'utf8');
  const lines = content.length === 0 ? 0 : content.split(/\r?\n/).length;
  return { ok: true, result: `Wrote ${Buffer.byteLength(content, 'utf8')} bytes (${lines} lines) to ${relPath(ctx.workspace, target)}.` };
}

async function editFileTool(args: Record<string, unknown>, ctx: ToolContext): Promise<ToolResult> {
  const target = resolveTarget(args.path, ctx);
  const oldText = typeof args.old_text === 'string' ? args.old_text : '';
  const newText = typeof args.new_text === 'string' ? args.new_text : '';
  if (!oldText) throw new Error('old_text must not be empty. Use write_file to create or fully overwrite a file.');
  if (oldText === newText) throw new Error('old_text and new_text are identical; nothing to change.');
  if (!fs.existsSync(target)) throw new Error(`File not found: ${relPath(ctx.workspace, target)}`);
  const stat = fs.statSync(target);
  if (stat.size > 4 * 1024 * 1024) throw new Error('File is larger than 4 MB; use a more targeted tool or script.');
  const original = await fsp.readFile(target, 'utf8');
  const eol = original.includes('\r\n') ? '\r\n' : '\n';
  const normalize = (s: string) => s.replace(/\r\n/g, '\n');
  const oldNorm = normalize(oldText);
  const newNorm = normalize(newText);
  const haystack = normalize(original);
  const parts = haystack.split(oldNorm);
  const occurrences = parts.length - 1;
  if (occurrences === 0) {
    throw new Error(
      `old_text was not found in ${relPath(ctx.workspace, target)}. Read the file again and copy the exact text, including whitespace.`,
    );
  }
  const replaceAll = args.replace_all === true;
  if (occurrences > 1 && !replaceAll) {
    throw new Error(
      `old_text matches ${occurrences} places in ${relPath(ctx.workspace, target)}. Include more surrounding context so it is unique, or set replace_all to true.`,
    );
  }
  const replaced = replaceAll ? parts.join(newNorm) : parts.join(newNorm);
  const finalText = eol === '\r\n' ? replaced.replace(/\n/g, '\r\n') : replaced;
  await fsp.writeFile(target, finalText, 'utf8');
  return {
    ok: true,
    result: `Edited ${relPath(ctx.workspace, target)}: replaced ${replaceAll ? occurrences : 1} occurrence(s).`,
  };
}

async function listFilesTool(args: Record<string, unknown>, ctx: ToolContext): Promise<ToolResult> {
  const root = resolveTarget(args.path, ctx);
  if (!fs.existsSync(root)) throw new Error(`Directory not found: ${relPath(ctx.workspace, root)}`);
  if (!fs.statSync(root).isDirectory()) throw new Error(`Not a directory: ${relPath(ctx.workspace, root)}`);
  const maxDepth = Math.min(4, Math.max(1, Math.round(Number(args.depth) || 2)));
  const lines: string[] = [];
  const limit = 300;
  let truncated = false;
  async function walk(dir: string, depth: number, prefix: string): Promise<void> {
    if (lines.length >= limit) {
      truncated = true;
      return;
    }
    let entries: fs.Dirent[];
    try {
      entries = await fsp.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => {
      if (a.isDirectory() !== b.isDirectory()) return a.isDirectory() ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
    for (const entry of entries) {
      if (lines.length >= limit) {
        truncated = true;
        return;
      }
      if (entry.name === '.DS_Store' || entry.name === 'Thumbs.db') continue;
      if (entry.isDirectory() && IGNORED_DIRS.has(entry.name)) {
        lines.push(`${prefix}${entry.name}/`);
        continue;
      }
      if (entry.isSymbolicLink()) continue;
      lines.push(`${prefix}${entry.isDirectory() ? `${entry.name}/` : entry.name}`);
      if (entry.isDirectory() && depth < maxDepth) {
        await walk(path.join(dir, entry.name), depth + 1, `${prefix}  `);
      }
    }
  }
  await walk(root, 1, '');
  const header = `${relPath(ctx.workspace, root)}/\n`;
  return {
    ok: true,
    result: `${header}${lines.join('\n') || '(empty directory)'}${truncated ? `\n...[truncated at ${limit} entries]` : ''}`,
  };
}

function globToRegExp(glob: string): RegExp {
  const escaped = glob.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.');
  return new RegExp(`^${escaped}$`, 'i');
}

async function searchFilesTool(args: Record<string, unknown>, ctx: ToolContext): Promise<ToolResult> {
  const root = resolveTarget(args.path, ctx);
  const pattern = typeof args.pattern === 'string' ? args.pattern : '';
  if (!pattern) throw new Error('pattern is required.');
  let regex: RegExp;
  try {
    regex = new RegExp(pattern, args.case_sensitive === true ? '' : 'i');
  } catch {
    regex = new RegExp(pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), args.case_sensitive === true ? '' : 'i');
  }
  const glob = typeof args.glob === 'string' && args.glob.trim() ? args.glob.trim() : '';
  const globRe = glob ? globToRegExp(glob.includes('/') ? glob : `*${glob.startsWith('*') ? '' : '*'}${glob}`) : null;
  const globBase = glob && glob.includes('/') ? globToRegExp(glob.split('/').pop() || '*') : null;
  const matches: string[] = [];
  let filesScanned = 0;
  let truncated = false;
  const maxMatches = 100;
  const maxFiles = 2500;
  async function walk(dir: string): Promise<void> {
    if (truncated || filesScanned >= maxFiles) {
      truncated = true;
      return;
    }
    let entries: fs.Dirent[];
    try {
      entries = await fsp.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (truncated || filesScanned >= maxFiles) {
        truncated = true;
        return;
      }
      const full = path.join(dir, entry.name);
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        if (IGNORED_DIRS.has(entry.name) || entry.name === 'dist' || entry.name === 'build' || entry.name === 'coverage') continue;
        if (ctx.signal.aborted) return;
        await walk(full);
        continue;
      }
      if (!entry.isFile()) continue;
      const rel = relPath(ctx.workspace, full);
      if (glob && globBase && !globBase.test(entry.name)) continue;
      if (glob && globRe && glob.includes('/') && !globRe.test(rel)) continue;
      if (glob && globRe && !glob.includes('/') && !globBase && !globRe.test(entry.name)) continue;
      filesScanned++;
      let size = 0;
      try {
        size = fs.statSync(full).size;
      } catch {
        continue;
      }
      if (size > 1024 * 1024) continue;
      let text: string;
      try {
        const buf = await fsp.readFile(full);
        if (buf.subarray(0, Math.min(buf.length, 4096)).includes(0)) continue;
        text = buf.toString('utf8');
      } catch {
        continue;
      }
      if (text.length > 512 * 1024) text = text.slice(0, 512 * 1024);
      const lines = text.split(/\r?\n/);
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (line.length > 2000) continue;
        regex.lastIndex = 0;
        if (regex.test(line)) {
          matches.push(`${rel}:${i + 1}: ${line.trim().slice(0, 240)}`);
          if (matches.length >= maxMatches) {
            truncated = true;
            return;
          }
        }
      }
    }
  }
  if (fs.existsSync(root) && fs.statSync(root).isFile()) {
    throw new Error('search_files expects a directory path. Use read_file for a single file.');
  }
  await walk(root);
  if (matches.length === 0) return { ok: true, result: `No matches for /${pattern}/ in ${relPath(ctx.workspace, root)}.` };
  return {
    ok: true,
    result: `${matches.length} match(es) in ${filesScanned} file(s)${truncated ? ' (truncated)' : ''}:\n${clip(matches.join('\n'), 24000)}`,
  };
}

async function runCommandTool(args: Record<string, unknown>, ctx: ToolContext): Promise<ToolResult> {
  const command = typeof args.command === 'string' ? args.command.trim() : '';
  if (!command) throw new Error('command is required.');
  const maxTimeout = Math.max(5, ctx.settings.commandTimeoutSec);
  const requested = Number(args.timeout_sec);
  const timeoutSec = Number.isFinite(requested) && requested > 0 ? Math.min(maxTimeout, Math.max(1, Math.round(requested))) : maxTimeout;
  const workspace = path.resolve(ctx.workspace);
  await fsp.mkdir(workspace, { recursive: true });

  return new Promise<ToolResult>((resolve, reject) => {
    let settled = false;
    let output = '';
    let truncated = false;
    const isWin = process.platform === 'win32';
    const shell = isWin ? 'powershell.exe' : '/bin/sh';
    const shellArgs = isWin
      ? [
          '-NoLogo',
          '-NoProfile',
          '-NonInteractive',
          '-ExecutionPolicy',
          'Bypass',
          '-Command',
          `[Console]::OutputEncoding=[System.Text.Encoding]::UTF8; $OutputEncoding=[System.Text.Encoding]::UTF8; $ProgressPreference='SilentlyContinue'; ${command}`,
        ]
      : ['-c', command];
    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(shell, shellArgs, {
        cwd: workspace,
        windowsHide: true,
        env: { ...process.env, NO_COLOR: '1', FORCE_COLOR: '0', PYTHONIOENCODING: 'utf-8' },
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (err) {
      reject(new Error(`Failed to start shell: ${err instanceof Error ? err.message : String(err)}`));
      return;
    }
    const kill = () => {
      if (child.pid && isWin) {
        const taskkill = spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
        taskkill.on('error', () => {
          try {
            child.kill();
          } catch {
            /* ignore */
          }
        });
      } else {
        try {
          child.kill('SIGKILL');
        } catch {
          /* ignore */
        }
      }
    };
    ctx.registerKill?.(kill);
    const append = (chunk: Buffer) => {
      if (truncated) return;
      output += chunk.toString('utf8');
      if (output.length > 48000) {
        output = output.slice(0, 48000);
        truncated = true;
      }
    };
    child.stdout?.on('data', append);
    child.stderr?.on('data', append);
    const timer = setTimeout(() => {
      if (settled) return;
      kill();
      finish(null, `Command timed out after ${timeoutSec}s and was stopped.`);
    }, timeoutSec * 1000 + 500);
    const onAbort = () => {
      if (settled) return;
      kill();
      finish(null, 'Command was cancelled by the user.', true);
    };
    ctx.signal.addEventListener('abort', onAbort, { once: true });
    function finish(code: number | null, note?: string, aborted = false): void {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      ctx.signal.removeEventListener('abort', onAbort);
      const text = output.trimEnd();
      const body = [note, `Exit code: ${code === null ? 'n/a' : code}`, text || '(no output)'].filter(Boolean).join('\n');
      const result = clip(body, 40000);
      if (aborted) resolve({ ok: false, result: `Cancelled.\n${result}` });
      else resolve({ ok: code === 0 && !note, result });
    }
    child.on('error', (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      ctx.signal.removeEventListener('abort', onAbort);
      reject(new Error(`Shell error: ${err.message}`));
    });
    child.on('close', (code) => finish(code));
  });
}

export async function executeTool(name: string, rawArgs: Record<string, unknown>, ctx: ToolContext): Promise<ToolResult> {
  const args = rawArgs && typeof rawArgs === 'object' ? rawArgs : {};
  if (ctx.signal.aborted) return { ok: false, result: 'Cancelled before execution.' };
  try {
    switch (name) {
      case 'read_file':
        return await readFileTool(args, ctx);
      case 'write_file':
        return await writeFileTool(args, ctx);
      case 'edit_file':
        return await editFileTool(args, ctx);
      case 'list_files':
        return await listFilesTool(args, ctx);
      case 'search_files':
        return await searchFilesTool(args, ctx);
      case 'run_command':
        return await runCommandTool(args, ctx);
      default:
        return { ok: false, result: `Unknown tool: ${name}` };
    }
  } catch (err) {
    return { ok: false, result: `Error: ${err instanceof Error ? err.message : String(err)}` };
  }
}
