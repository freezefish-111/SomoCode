import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import type {
  SnapshotCompareResult,
  SnapshotDiffLine,
  SnapshotFileChange,
  SnapshotMeta,
  SnapshotRestoreResult,
} from '../../shared/types';
import { snapshotsDir } from './paths';

const IGNORED_DIRS = new Set([
  'node_modules',
  '.git',
  '.svn',
  '.hg',
  '__pycache__',
  '.venv',
  'venv',
  '.idea',
  '.vs',
  '.next',
  '.turbo',
  'dist',
  'build',
  'coverage',
  'release',
  '.cache',
]);

const MAX_FILES = 20_000;
const MAX_FILE_BYTES = 64 * 1024 * 1024;
const MAX_TOTAL_BYTES = 2 * 1024 * 1024 * 1024;
const MAX_DIFF_FILE_BYTES = 1024 * 1024;
const MAX_CHANGES = 300;
const MAX_PREVIEWS = 80;
const MAX_DIFF_LINES = 400;

interface SnapshotFileEntry {
  path: string;
  size: number;
  sha1: string;
}

interface SnapshotManifest extends SnapshotMeta {
  files: SnapshotFileEntry[];
  truncated?: boolean;
}

function sha1(data: Buffer | string): string {
  return createHash('sha1').update(data).digest('hex');
}

function workspaceKey(workspace: string): string {
  return sha1(path.resolve(workspace).toLowerCase()).slice(0, 16);
}

/** Joins a manifest-relative path onto the workspace, refusing anything that escapes it. */
function safeJoin(root: string, rel: string): string {
  const normalized = rel.replace(/\\/g, '/');
  if (!normalized || normalized.startsWith('/') || /^[a-zA-Z]:/.test(normalized) || normalized.split('/').includes('..')) {
    throw new Error(`Unsafe snapshot path: ${rel}`);
  }
  const target = path.resolve(root, normalized);
  const base = path.resolve(root);
  if (target !== base && !target.startsWith(base + path.sep)) throw new Error(`Unsafe snapshot path: ${rel}`);
  return target;
}

function toRel(workspace: string, file: string): string {
  return path.relative(workspace, file).split(path.sep).join('/');
}

/** Walks a workspace and returns regular files relative to its root, skipping caches and symlinks. */
export function walkWorkspace(workspace: string): string[] {
  const root = path.resolve(workspace);
  const out: string[] = [];
  const stack = [root];
  while (stack.length > 0 && out.length < MAX_FILES) {
    const dir = stack.pop()!;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (out.length >= MAX_FILES) break;
      if (entry.isSymbolicLink()) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (IGNORED_DIRS.has(entry.name)) continue;
        stack.push(full);
      } else if (entry.isFile()) {
        if (entry.name === '.DS_Store' || entry.name === 'Thumbs.db') continue;
        out.push(toRel(root, full));
      }
    }
  }
  return out.sort();
}

interface DiffResult {
  lines: SnapshotDiffLine[];
  added: number;
  removed: number;
  truncated: boolean;
}

/** Line diff with a small LCS table, grouped into hunks with two lines of context. */
export function diffLines(oldText: string, newText: string, maxLines = MAX_DIFF_LINES): DiffResult {
  const a = oldText.split(/\r?\n/);
  const b = newText.split(/\r?\n/);
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }
  const midA = a.slice(start, endA);
  const midB = b.slice(start, endB);

  const context = 2;
  type Op = { kind: 'ctx' | 'add' | 'del'; text: string };
  let ops: Op[];
  if (midA.length * midB.length > 4_000_000) {
    ops = [...midA.map((text): Op => ({ kind: 'del', text })), ...midB.map((text): Op => ({ kind: 'add', text }))];
  } else {
    const n = midA.length;
    const m = midB.length;
    const dp: Uint32Array[] = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        dp[i][j] = midA[i] === midB[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
    ops = [];
    let i = 0;
    let j = 0;
    while (i < n && j < m) {
      if (midA[i] === midB[j]) {
        ops.push({ kind: 'ctx', text: midA[i] });
        i++;
        j++;
      } else if (dp[i + 1][j] >= dp[i][j + 1]) {
        ops.push({ kind: 'del', text: midA[i] });
        i++;
      } else {
        ops.push({ kind: 'add', text: midB[j] });
        j++;
      }
    }
    while (i < n) ops.push({ kind: 'del', text: midA[i++] });
    while (j < m) ops.push({ kind: 'add', text: midB[j++] });
  }

  // Re-attach the common lines just before/after the changed region so hunks show context.
  const prefix = a.slice(Math.max(0, start - context), start);
  const suffix = a.slice(endA, Math.min(a.length, endA + context));
  ops = [
    ...prefix.map((text): Op => ({ kind: 'ctx', text })),
    ...ops,
    ...suffix.map((text): Op => ({ kind: 'ctx', text })),
  ];

  let added = 0;
  let removed = 0;
  for (const op of ops) {
    if (op.kind === 'add') added++;
    else if (op.kind === 'del') removed++;
  }

  const keep = new Uint8Array(ops.length);
  ops.forEach((op, idx) => {
    if (op.kind === 'ctx') return;
    for (let k = Math.max(0, idx - context); k <= Math.min(ops.length - 1, idx + context); k++) keep[k] = 1;
  });

  const lines: SnapshotDiffLine[] = [];
  let run: SnapshotDiffLine[] = [];
  let runOldStart = 0;
  let runNewStart = 0;
  let runOldCount = 0;
  let runNewCount = 0;
  let oldNo = start - prefix.length + 1;
  let newNo = start - prefix.length + 1;
  let truncated = false;

  const flush = () => {
    if (run.length === 0) return;
    lines.push({ kind: 'hunk', text: `@@ -${runOldStart},${runOldCount} +${runNewStart},${runNewCount} @@` });
    lines.push(...run);
    run = [];
    runOldCount = 0;
    runNewCount = 0;
  };

  for (let idx = 0; idx < ops.length; idx++) {
    const op = ops[idx];
    if (keep[idx]) {
      if (run.length === 0) {
        runOldStart = oldNo;
        runNewStart = newNo;
      }
      run.push({ kind: op.kind, text: op.text });
      if (op.kind !== 'add') runOldCount++;
      if (op.kind !== 'del') runNewCount++;
      // +1 reserves room for the hunk header that precedes this run.
      if (lines.length + run.length + 1 >= maxLines) {
        truncated = idx < ops.length - 1;
        flush();
        break;
      }
    } else {
      flush();
    }
    if (op.kind !== 'add') oldNo++;
    if (op.kind !== 'del') newNo++;
  }
  flush();

  return { lines, added, removed, truncated };
}

function isBinary(buf: Buffer): boolean {
  return buf.subarray(0, Math.min(buf.length, 4096)).includes(0);
}

function readManifest(dir: string): SnapshotManifest | null {
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8')) as SnapshotManifest;
    if (!raw || typeof raw.id !== 'string' || !Array.isArray(raw.files)) return null;
    return raw;
  } catch {
    return null;
  }
}

function findManifestIn(root: string, id: string): { dir: string; manifest: SnapshotManifest } {
  if (!/^snap_[A-Za-z0-9_-]+$/.test(id)) throw new Error('Invalid snapshot id.');
  let workspaces: string[];
  try {
    workspaces = fs.readdirSync(root, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name);
  } catch {
    workspaces = [];
  }
  for (const ws of workspaces) {
    const dir = path.join(root, ws, id);
    const manifest = readManifest(dir);
    if (manifest) return { dir, manifest };
  }
  throw new Error(`Snapshot not found: ${id}`);
}

function manifestToMeta(manifest: SnapshotManifest): SnapshotMeta {
  return {
    id: manifest.id,
    label: manifest.label,
    workspace: manifest.workspace,
    createdAt: manifest.createdAt,
    totalFiles: manifest.totalFiles,
    totalBytes: manifest.totalBytes,
  };
}

export function defaultSnapshotLabel(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export class SnapshotService {
  /** rootDir is injectable so the service can be unit-tested outside Electron. */
  constructor(private readonly rootDir: () => string = snapshotsDir) {}

  private root(): string {
    return this.rootDir();
  }

  private snapshotRoot(workspace: string): string {
    return path.join(this.root(), workspaceKey(workspace));
  }

  private findManifest(id: string): { dir: string; manifest: SnapshotManifest } {
    return findManifestIn(this.root(), id);
  }

  async create(workspacePath: string, label?: string): Promise<SnapshotMeta> {
    if (typeof workspacePath !== 'string' || !workspacePath.trim()) throw new Error('Workspace path is required.');
    const workspace = path.resolve(workspacePath);
    const stat = await fsp.stat(workspace).catch(() => null);
    if (!stat || !stat.isDirectory()) throw new Error(`Workspace folder not found: ${workspace}`);

    const now = Date.now();
    const id = `snap_${new Date(now).toISOString().replace(/[-:TZ.]/g, '').slice(0, 14)}_${randomUUID().slice(0, 6)}`;
    const root = this.snapshotRoot(workspace);
    const dir = path.join(root, id);
    const filesDir = path.join(dir, 'files');
    await fsp.mkdir(filesDir, { recursive: true });

    const files: SnapshotFileEntry[] = [];
    let totalBytes = 0;
    let truncated = false;
    for (const rel of walkWorkspace(workspace)) {
      const source = safeJoin(workspace, rel);
      let fileStat: fs.Stats;
      try {
        fileStat = await fsp.stat(source);
      } catch {
        continue;
      }
      if (!fileStat.isFile()) continue;
      if (fileStat.size > MAX_FILE_BYTES || totalBytes + fileStat.size > MAX_TOTAL_BYTES || files.length >= MAX_FILES) {
        truncated = true;
        continue;
      }
      const target = path.join(filesDir, ...rel.split('/'));
      await fsp.mkdir(path.dirname(target), { recursive: true });
      await fsp.copyFile(source, target);
      const data = await fsp.readFile(target);
      files.push({ path: rel, size: data.length, sha1: sha1(data) });
      totalBytes += data.length;
    }

    const manifest: SnapshotManifest = {
      id,
      label: (label || '').trim() || defaultSnapshotLabel(new Date(now)),
      workspace,
      createdAt: now,
      totalFiles: files.length,
      totalBytes,
      files,
      truncated: truncated || undefined,
    };
    // The manifest is written last so a half-copied snapshot is never listed.
    await fsp.writeFile(path.join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');
    return manifestToMeta(manifest);
  }

  list(workspacePath: string): SnapshotMeta[] {
    const workspace = path.resolve(workspacePath);
    const root = this.snapshotRoot(workspace);
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(root, { withFileTypes: true });
    } catch {
      return [];
    }
    const out: SnapshotMeta[] = [];
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const manifest = readManifest(path.join(root, entry.name));
      if (manifest && path.resolve(manifest.workspace).toLowerCase() === workspace.toLowerCase()) out.push(manifestToMeta(manifest));
    }
    return out.sort((a, b) => b.createdAt - a.createdAt);
  }

  async compare(id: string): Promise<SnapshotCompareResult> {
    const { dir, manifest } = this.findManifest(id);
    const workspace = path.resolve(manifest.workspace);
    const known = new Map(manifest.files.map((f) => [f.path, f]));
    const changes: SnapshotFileChange[] = [];
    let unchanged = 0;
    let previewBudget = MAX_PREVIEWS;

    const currentFiles = (await fsp.stat(workspace).catch(() => null))?.isDirectory() ? walkWorkspace(workspace) : [];

    for (const entry of manifest.files) {
      if (changes.length >= MAX_CHANGES) break;
      const target = safeJoin(workspace, entry.path);
      try {
        await fsp.stat(target);
      } catch {
        const oldSource = safeJoin(path.join(dir, 'files'), entry.path);
        const oldData = await fsp.readFile(oldSource).catch(() => null);
        const removed = oldData && !isBinary(oldData) ? oldData.toString('utf8').split(/\r?\n/).length : entry.size > 0 ? 1 : 0;
        changes.push({ path: entry.path, status: 'deleted', added: 0, removed });
        continue;
      }
      let data: Buffer;
      try {
        data = await fsp.readFile(target);
      } catch {
        continue;
      }
      if (data.length === entry.size && sha1(data) === entry.sha1) {
        unchanged++;
        continue;
      }
      const change: SnapshotFileChange = { path: entry.path, status: 'modified', added: 0, removed: 0 };
      if (previewBudget > 0 && data.length <= MAX_DIFF_FILE_BYTES) {
        previewBudget--;
        const oldData = await fsp.readFile(safeJoin(path.join(dir, 'files'), entry.path)).catch(() => null);
        if (oldData && (isBinary(oldData) || isBinary(data))) {
          change.binary = true;
        } else if (oldData) {
          const diff = diffLines(oldData.toString('utf8'), data.toString('utf8'));
          change.diff = diff.lines;
          change.added = diff.added;
          change.removed = diff.removed;
          change.truncated = diff.truncated || undefined;
        }
      } else {
        change.truncated = true;
      }
      changes.push(change);
    }

    for (const rel of currentFiles) {
      if (changes.length >= MAX_CHANGES) break;
      if (known.has(rel)) continue;
      const change: SnapshotFileChange = { path: rel, status: 'added', added: 0, removed: 0 };
      if (previewBudget > 0) {
        previewBudget--;
        const data = await fsp.readFile(safeJoin(workspace, rel)).catch(() => null);
        if (data && (isBinary(data) || data.length > MAX_DIFF_FILE_BYTES)) {
          change.binary = !!data && isBinary(data);
          change.truncated = !change.binary;
        } else if (data) {
          const diff = diffLines('', data.toString('utf8'));
          change.diff = diff.lines;
          change.added = diff.added;
          change.truncated = diff.truncated || undefined;
        }
      } else {
        change.truncated = true;
      }
      changes.push(change);
    }

    changes.sort((a, b) => a.path.localeCompare(b.path));
    return {
      snapshotId: id,
      workspace,
      changes,
      unchanged,
      truncated: manifest.truncated || changes.length >= MAX_CHANGES || undefined,
    };
  }

  async restore(id: string): Promise<SnapshotRestoreResult> {
    const { dir, manifest } = this.findManifest(id);
    const workspace = path.resolve(manifest.workspace);
    if (!(await fsp.stat(workspace).catch(() => null))?.isDirectory()) throw new Error(`Workspace folder not found: ${workspace}`);

    // Safety net: snapshot the current state before overwriting anything.
    await this.create(workspace, `Before restore · ${manifest.label}`);

    let restored = 0;
    for (const entry of manifest.files) {
      const source = safeJoin(path.join(dir, 'files'), entry.path);
      const target = safeJoin(workspace, entry.path);
      try {
        await fsp.mkdir(path.dirname(target), { recursive: true });
        await fsp.copyFile(source, target);
        restored++;
      } catch {
        /* keep restoring the rest */
      }
    }

    // Files created after the snapshot are removed so the workspace matches the checkpoint.
    const known = new Set(manifest.files.map((f) => f.path));
    let removed = 0;
    for (const rel of walkWorkspace(workspace)) {
      if (known.has(rel)) continue;
      try {
        await fsp.unlink(safeJoin(workspace, rel));
        removed++;
      } catch {
        /* ignore locked files */
      }
    }
    return { restored, removed };
  }

  async remove(id: string): Promise<void> {
    const { dir } = this.findManifest(id);
    await fsp.rm(dir, { recursive: true, force: true });
    try {
      const root = path.dirname(dir);
      if ((await fsp.readdir(root)).length === 0) await fsp.rmdir(root);
    } catch {
      /* ignore */
    }
  }
}
