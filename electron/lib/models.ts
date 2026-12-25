import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { app } from 'electron';
import type { ModelInfo, OllamaStatus, ScanProgress, Settings } from '../../shared/types';
import { BUNDLED_MODEL_ID, refApi, refGguf, refOllama, refWeb, parseModelRef } from '../../shared/defaults';
import { bundledModelPath, resourcesRoot, userDataDir } from './paths';
import { readGgufMetadata, quantFromFilename, paramsFromFilename } from './gguf';
import type { ProviderStore, SettingsStore } from './settings';

type Emit = (channel: string, payload: unknown) => void;

interface OllamaTag {
  name: string;
  model?: string;
  modified_at?: string;
  size?: number;
  digest?: string;
  details?: {
    parent_model?: string;
    format?: string;
    family?: string;
    families?: string[];
    parameter_size?: string;
    quantization_level?: string;
  };
}

interface GgufEntry {
  model: ModelInfo;
  mtimeMs: number;
  size: number;
}

const PRUNE_DIRS = new Set([
  'windows',
  'program files',
  'program files (x86)',
  'programdata',
  '$recycle.bin',
  'system volume information',
  'recovery',
  'perflogs',
  'config.msi',
  'node_modules',
  '.git',
  'appdata',
  'windowsapps',
  'msocache',
  '$windows.~bt',
  '$windows.~ws',
  'documents and settings',
  'onedrivetemp',
  '.venv',
  'venv',
  '__pycache__',
  '.gradle',
  '.m2',
  'site-packages',
]);

function parseParamLabel(label?: string): number | undefined {
  if (!label) return undefined;
  const m = label.match(/(\d+(?:\.\d+)?)\s*([BM])/i);
  if (!m) return undefined;
  return Math.round(Number(m[1]) * (m[2].toUpperCase() === 'B' ? 1e9 : 1e6));
}

export class ModelsService {
  private ollamaModels: ModelInfo[] = [];
  private ollama: OllamaStatus = { reachable: false, url: '', scanning: false };
  private gguf = new Map<string, GgufEntry>();
  private scanToken = 0;
  private quickDirsScanned = new Set<string>();
  private timer: NodeJS.Timeout | undefined;
  private deepScanRunning = false;
  private scanningOllama = false;
  progress: ScanProgress = { phase: 'idle', dirsScanned: 0, ggufFound: 0, deepDone: false };

  constructor(
    private readonly settings: SettingsStore,
    private readonly providers: ProviderStore,
    private readonly emit: Emit,
  ) {}

  startTimers(): void {
    this.restartOllamaTimer();
  }

  restartOllamaTimer(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
    const sec = this.settings.get().ollamaAutoRefreshSec;
    if (sec > 0) {
      this.timer = setInterval(() => {
        if (!this.scanningOllama) void this.scanOllama(false);
      }, sec * 1000);
      this.timer.unref?.();
    }
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
    this.scanToken++;
  }

  private get ollamaUrl(): string {
    return this.settings.get().ollamaUrl;
  }

  private bundledModel(): ModelInfo | null {
    const p = bundledModelPath();
    try {
      const stat = fs.statSync(p);
      const meta = readGgufMetadata(p);
      const quant = quantFromFilename(path.basename(p)) || (meta.ok ? meta.quantization : undefined);
      return {
        id: BUNDLED_MODEL_ID,
        source: 'bundled',
        name: 'SomaCoder-4B',
        path: p,
        sizeBytes: stat.size,
        quantization: quant,
        architecture: meta.architectureLabel || 'Qwen3.5 (hybrid)',
        parameterCount: meta.parameterCount || 4_000_000_000,
        contextLength: meta.contextLength || 262144,
        description: `Bundled local coding model: Qwen3.5-4B${quant ? ` (${quant})` : ''} with a SomoCode agent prompt.`,
        tags: ['bundled', 'local', 'tools', 'reasoning'],
      };
    } catch {
      return null;
    }
  }

  private apiModels(): ModelInfo[] {
    const result: ModelInfo[] = [];
    for (const p of this.providers.list(true)) {
      if (!p.enabled) continue;
      const local = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(?::|\/|$)/i.test(p.baseUrl);
      if (!p.hasKey && !local) continue;
      for (const model of p.models) {
        result.push({
          id: refApi(p.id, model),
          source: 'api',
          name: model,
          providerId: p.id,
          providerName: p.name,
          providerModel: model,
          description: p.description,
          hasKey: !!p.hasKey,
        });
      }
    }
    return result;
  }

  private webModels(): ModelInfo[] {
    if (!this.settings.get().webBridgeEnabled) return [];
    return [
      {
        id: refWeb(),
        source: 'web',
        name: 'DeepSeek Web',
        providerName: 'Web Chat Bridge',
        providerModel: 'deepseek',
        description: 'EAgent-style web chat bridge: drives the DeepSeek web chat in a dedicated browser window through CDP.',
        tags: ['web', 'deepseek', 'bridge', 'eagent'],
      },
    ];
  }

  private ggufModels(): ModelInfo[] {
    return Array.from(this.gguf.values())
      .map((e) => e.model)
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  list(): ModelInfo[] {
    const bundled = this.bundledModel();
    return [...(bundled ? [bundled] : []), ...this.webModels(), ...this.ollamaModels, ...this.ggufModels(), ...this.apiModels()];
  }

  getOllamaStatus(): OllamaStatus {
    return { ...this.ollama, url: this.ollamaUrl };
  }

  getProgress(): ScanProgress {
    return { ...this.progress };
  }

  getModel(ref: string): ModelInfo | null {
    const parsed = parseModelRef(ref);
    if (parsed.source === 'bundled') return this.bundledModel();
    const found = this.list().find((m) => m.id === ref);
    if (found) return found;
    if (parsed.source === 'gguf') {
      return {
        id: ref,
        source: 'gguf',
        name: path.basename(parsed.path).replace(/\.gguf$/i, ''),
        path: parsed.path,
      };
    }
    if (parsed.source === 'ollama') return { id: ref, source: 'ollama', name: parsed.name, ollamaName: parsed.name };
    if (parsed.source === 'api') {
      const provider = this.providers.get(parsed.providerId);
      return {
        id: ref,
        source: 'api',
        name: parsed.model,
        providerId: parsed.providerId,
        providerName: provider?.name,
        providerModel: parsed.model,
        hasKey: this.providers.hasKey(parsed.providerId),
      };
    }
    if (parsed.source === 'web') {
      return { id: refWeb(parsed.id), source: 'web', name: 'DeepSeek Web', providerName: 'Web Chat Bridge', providerModel: parsed.id };
    }
    return null;
  }

  emitChanged(): void {
    this.emit('models:changed', { models: this.list(), ollama: this.getOllamaStatus(), progress: this.getProgress() });
  }

  private emitProgress(phase: ScanProgress['phase'], extra?: Partial<ScanProgress>): void {
    this.progress = { ...this.progress, ...extra, phase };
    this.emit('models:scan-progress', this.getProgress());
  }

  async scanOllama(emit = true): Promise<OllamaStatus> {
    if (this.scanningOllama) return this.getOllamaStatus();
    this.scanningOllama = true;
    const base = this.ollamaUrl;
    this.ollama = { ...this.ollama, url: base, scanning: true };
    if (emit) this.emit('ollama:status', this.getOllamaStatus());
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 3500);
      const [tagsRes, verRes] = await Promise.all([
        fetch(`${base}/api/tags`, { signal: controller.signal }),
        fetch(`${base}/api/version`, { signal: controller.signal }).catch(() => null),
      ]);
      clearTimeout(timeout);
      if (!tagsRes.ok) throw new Error(`Ollama responded with HTTP ${tagsRes.status}`);
      const data = (await tagsRes.json()) as { models?: OllamaTag[] };
      let version: string | undefined;
      if (verRes && verRes.ok) {
        try {
          version = ((await verRes.json()) as { version?: string }).version;
        } catch {
          /* ignore */
        }
      }
      const tags = Array.isArray(data.models) ? data.models : [];
      this.ollamaModels = tags.map((tag) => {
        const name = tag.name || tag.model || 'unknown';
        const details = tag.details || {};
        const family = details.family || details.families?.[0] || '';
        return {
          id: refOllama(name),
          source: 'ollama',
          name,
          ollamaName: name,
          sizeBytes: tag.size,
          quantization: details.quantization_level,
          architecture: family || undefined,
          parameterCount: parseParamLabel(details.parameter_size),
          description: [family, details.parameter_size, details.quantization_level].filter(Boolean).join(' · '),
          tags: ['ollama', ...(family ? [family] : []), ...(details.parameter_size ? [details.parameter_size] : [])],
          path: name,
        } satisfies ModelInfo;
      });
      this.ollama = {
        reachable: true,
        url: base,
        version,
        scanning: false,
        lastScanAt: Date.now(),
      };
    } catch (err) {
      this.ollamaModels = [];
      const message = err instanceof Error ? err.message : String(err);
      this.ollama = {
        reachable: false,
        url: base,
        error: /abort/i.test(message) ? 'Connection timed out' : message,
        scanning: false,
        lastScanAt: Date.now(),
      };
    } finally {
      this.scanningOllama = false;
    }
    if (emit) {
      this.emit('ollama:status', this.getOllamaStatus());
      this.emitChanged();
    }
    return this.getOllamaStatus();
  }

  private quickDirs(): string[] {
    const s = this.settings.get();
    const home = os.homedir();
    const candidates = [
      ...s.ggufDirs,
      path.join(home, 'Downloads'),
      path.join(home, 'Documents'),
      path.join(home, 'Desktop'),
      path.join(home, 'models'),
      path.join(home, '.lmstudio', 'models'),
      path.join(home, '.cache', 'lm-studio', 'models'),
      path.join(home, '.cache', 'huggingface', 'hub'),
      path.join(userDataDir(), 'models'),
    ];
    const seen = new Set<string>();
    const out: string[] = [];
    for (const dir of candidates) {
      if (!dir) continue;
      const resolved = path.resolve(dir);
      const key = resolved.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      try {
        if (fs.statSync(resolved).isDirectory()) out.push(resolved);
      } catch {
        /* skip missing directory */
      }
    }
    return out;
  }

  private async scanGgufRoots(roots: string[], maxDepth: number, token: number, onFound?: () => void): Promise<string[]> {
    const found: string[] = [];
    const queue: { dir: string; depth: number }[] = roots.map((dir) => ({ dir, depth: 0 }));
    const visited = new Set<string>();
    let dirsScanned = 0;
    let lastEmit = 0;

    while (queue.length > 0 && token === this.scanToken) {
      const batch = queue.splice(0, 12);
      const results = await Promise.all(
        batch.map(async (item) => {
          try {
            const entries = await fsp.readdir(item.dir, { withFileTypes: true });
            return { item, entries };
          } catch {
            return { item, entries: [] as fs.Dirent[] };
          }
        }),
      );
      for (const { item, entries } of results) {
        dirsScanned++;
        for (const entry of entries) {
          const full = path.join(item.dir, entry.name);
          const lower = entry.name.toLowerCase();
          if (entry.isDirectory()) {
            if (lower === 'node_modules' || PRUNE_DIRS.has(lower) || entry.name.startsWith('$')) continue;
            if (item.depth >= maxDepth) continue;
            const key = full.toLowerCase();
            if (visited.has(key)) continue;
            visited.add(key);
            queue.push({ dir: full, depth: item.depth + 1 });
          } else if (entry.isFile() && lower.endsWith('.gguf')) {
            found.push(full);
          }
        }
      }
      const now = Date.now();
      if (now - lastEmit > 180 || queue.length === 0) {
        lastEmit = now;
        this.progress = {
          ...this.progress,
          phase: 'deep',
          dirsScanned: this.progress.dirsScanned + dirsScanned,
          currentPath: batch[batch.length - 1]?.dir,
          ggufFound: found.length,
        };
        if (onFound) onFound();
        this.emit('models:scan-progress', this.getProgress());
      }
    }
    return found;
  }

  private async addGgufPaths(paths: string[], token: number): Promise<number> {
    let added = 0;
    const bundled = bundledModelPath().toLowerCase();
    for (let i = 0; i < paths.length; i += 4) {
      if (token !== this.scanToken) break;
      const chunk = paths.slice(i, i + 4);
      const parsed = await Promise.all(
        chunk.map(async (filePath) => {
          try {
            const stat = await fsp.stat(filePath);
            if (!stat.isFile() || stat.size < 1024) return null;
            return { filePath, stat };
          } catch {
            return null;
          }
        }),
      );
      for (const item of parsed) {
        if (!item) continue;
        const { filePath, stat } = item;
        if (filePath.toLowerCase() === bundled) continue;
        const existing = this.gguf.get(filePath);
        if (existing && existing.mtimeMs === stat.mtimeMs && existing.size === stat.size) continue;
        const meta = readGgufMetadata(filePath);
        const fileName = path.basename(filePath);
        const quant = meta.quantization || quantFromFilename(fileName);
        const params = meta.parameterCount || paramsFromFilename(fileName);
        const displayName = fileName.replace(/\.gguf$/i, '');
        const model: ModelInfo = {
          id: refGguf(filePath),
          source: 'gguf',
          name: displayName,
          path: filePath,
          sizeBytes: stat.size,
          quantization: quant,
          architecture: meta.architectureLabel || meta.architecture,
          parameterCount: params,
          contextLength: meta.contextLength,
          description: [meta.architectureLabel || meta.architecture, meta.sizeLabel, quant].filter(Boolean).join(' · ') || 'Local GGUF model',
          tags: ['gguf', ...(quant ? [quant] : [])],
        };
        this.gguf.set(filePath, { model, mtimeMs: stat.mtimeMs, size: stat.size });
        added++;
      }
    }
    return added;
  }

  async scanAll(options?: { deep?: boolean }): Promise<{ ollama: OllamaStatus; models: ModelInfo[] }> {
    const s = this.settings.get();
    const token = ++this.scanToken;
    this.progress = { phase: 'quick', dirsScanned: 0, ggufFound: this.gguf.size, deepDone: false };
    this.emit('models:scan-progress', this.getProgress());

    const ollamaPromise = this.scanOllama(true);
    const quickRoots = this.quickDirs();
    this.emitProgress('quick', { currentPath: quickRoots[0] });
    const quickFound = await this.scanGgufRoots(quickRoots, s.ggufScanDepth + 1, token);
    await this.addGgufPaths(quickFound, token);

    // Drop cached entries for user GGUF files that no longer exist (only for quick-scanned paths, keep it simple: check all).
    for (const filePath of Array.from(this.gguf.keys())) {
      try {
        if (!fs.existsSync(filePath)) this.gguf.delete(filePath);
      } catch {
        this.gguf.delete(filePath);
      }
    }
    this.emitChanged();

    const shouldDeep = options?.deep ?? s.deepScanOnStartup;
    if (shouldDeep) {
      void this.runDeepScan(token, quickFound);
    } else {
      this.progress = { ...this.progress, phase: 'done', deepDone: false, dirsScanned: 0 };
      this.emit('models:scan-progress', this.getProgress());
    }

    const ollama = await ollamaPromise;
    return { ollama, models: this.list() };
  }

  private driveRoots(): string[] {
    if (process.platform !== 'win32') return ['/'];
    const roots: string[] = [];
    for (const letter of ['C', 'D', 'E', 'F', 'G', 'H']) {
      const root = `${letter}:\\`;
      try {
        if (fs.existsSync(root)) roots.push(root);
      } catch {
        /* ignore */
      }
    }
    return roots;
  }

  private async runDeepScan(token: number, alreadyFound: string[]): Promise<void> {
    if (this.deepScanRunning && token !== this.scanToken) return;
    this.deepScanRunning = true;
    const maxDepth = this.settings.get().ggufScanDepth + 2;
    try {
      // On the first pass only scan drive roots that quick scan did not fully cover. We scan all roots with pruning.
      const roots = this.driveRoots();
      this.progress = { ...this.progress, phase: 'deep', dirsScanned: 0, ggufFound: alreadyFound.length, deepDone: false };
      this.emit('models:scan-progress', this.getProgress());
      const found: string[] = [];
      const seen = new Set(alreadyFound.map((p) => p.toLowerCase()));
      const queue: { dir: string; depth: number }[] = roots.map((dir) => ({ dir, depth: 0 }));
      const visited = new Set<string>();
      let dirsScanned = 0;
      let lastEmit = Date.now();
      let lastChanged = Date.now();

      while (queue.length > 0 && token === this.scanToken) {
        const batch = queue.splice(0, 16);
        const results = await Promise.all(
          batch.map(async (item) => {
            try {
              const entries = await fsp.readdir(item.dir, { withFileTypes: true });
              return { item, entries };
            } catch {
              return { item, entries: [] as fs.Dirent[] };
            }
          }),
        );
        const newPaths: string[] = [];
        for (const { item, entries } of results) {
          dirsScanned++;
          for (const entry of entries) {
            const full = path.join(item.dir, entry.name);
            const lower = entry.name.toLowerCase();
            if (entry.isDirectory()) {
              if (lower === 'node_modules' || PRUNE_DIRS.has(lower) || entry.name.startsWith('$')) continue;
              if (item.depth >= maxDepth) continue;
              const key = full.toLowerCase();
              if (visited.has(key)) continue;
              visited.add(key);
              queue.push({ dir: full, depth: item.depth + 1 });
            } else if (entry.isFile() && lower.endsWith('.gguf')) {
              const key = full.toLowerCase();
              if (skipBundledPath(full)) continue;
              if (!seen.has(key)) {
                seen.add(key);
                newPaths.push(full);
                found.push(full);
              }
            }
          }
        }
        if (newPaths.length > 0) {
          await this.addGgufPaths(newPaths, token);
        }
        const now = Date.now();
        if (now - lastEmit > 250) {
          lastEmit = now;
          this.progress = {
            ...this.progress,
            phase: 'deep',
            dirsScanned,
            currentPath: batch[batch.length - 1]?.dir,
            ggufFound: found.length,
            deepDone: false,
          };
          this.emit('models:scan-progress', this.getProgress());
        }
        if (newPaths.length > 0 && now - lastChanged > 700) {
          lastChanged = now;
          this.emitChanged();
        }
      }
      if (token === this.scanToken) {
        this.progress = { ...this.progress, phase: 'done', dirsScanned, ggufFound: found.length, deepDone: true };
        this.emit('models:scan-progress', this.getProgress());
        this.emitChanged();
      }
    } catch (err) {
      console.error('[models] deep scan failed', err);
    } finally {
      this.deepScanRunning = false;
    }
  }

  /** Quick custom scan used for tests/automation. */
  async scanGgufOnly(dirs: string[], depth = 6): Promise<ModelInfo[]> {
    const token = ++this.scanToken;
    const found = await this.scanGgufRoots(
      dirs.filter((d) => {
        try {
          return fs.statSync(d).isDirectory();
        } catch {
          return false;
        }
      }),
      depth,
      token,
    );
    await this.addGgufPaths(found, token);
    this.emitChanged();
    return this.ggufModels();
  }
}

function skipBundledPath(full: string): boolean {
  const bundled = bundledModelPath().toLowerCase();
  const lower = full.toLowerCase();
  if (lower === bundled) return true;
  // Skip any resource folder installed with the app.
  const appRes = path.join(resourcesRoot(), 'models').toLowerCase();
  if (lower.startsWith(appRes + path.sep)) return true;
  try {
    const userRes = path.join(app.getAppPath(), 'resources', 'models').toLowerCase();
    if (lower.startsWith(userRes + path.sep)) return true;
  } catch {
    /* ignore */
  }
  return false;
}
