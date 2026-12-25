import { app, safeStorage } from 'electron';
import fs from 'node:fs';
import { JsonStore } from './jsonStore';
import { providersFile, secretsFile, settingsFile } from './paths';
import { DEFAULT_SETTINGS, normalizeLocale, providerPresets } from '../../shared/defaults';
import type { ProviderConfig, Settings } from '../../shared/types';

function clamp(n: number, min: number, max: number): number {
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, n));
}

function sanitizeSettings(input: Partial<Settings>, base: Settings): Settings {
  const merged: Settings = { ...base, ...input };
  merged.language = normalizeLocale(merged.language);
  merged.theme = ['dark', 'light', 'system'].includes(merged.theme) ? merged.theme : base.theme;
  merged.accent = ['amber', 'orange', 'teal', 'blue', 'violet', 'rose'].includes(merged.accent) ? merged.accent : base.accent;
  merged.fontScale = clamp(Number(merged.fontScale), 0.85, 1.2);
  merged.temperature = clamp(Number(merged.temperature), 0, 2);
  merged.topP = clamp(Number(merged.topP), 0.05, 1);
  merged.maxTokens = Math.round(clamp(Number(merged.maxTokens), 256, 32768));
  merged.maxAgentSteps = Math.round(clamp(Number(merged.maxAgentSteps), 1, 40));
  merged.commandTimeoutSec = Math.round(clamp(Number(merged.commandTimeoutSec), 5, 600));
  merged.contextSize = Math.round(clamp(Number(merged.contextSize), 4096, 131072));
  merged.gpuLayers = Math.round(clamp(Number(merged.gpuLayers), -1, 200));
  merged.threads = Math.round(clamp(Number(merged.threads), 0, 128));
  merged.ollamaAutoRefreshSec = Math.round(clamp(Number(merged.ollamaAutoRefreshSec), 0, 600));
  merged.ggufScanDepth = Math.round(clamp(Number(merged.ggufScanDepth), 1, 12));
  merged.keepModelLoadedMin = Math.round(clamp(Number(merged.keepModelLoadedMin), 0, 1440));
  merged.sendShortcut = merged.sendShortcut === 'ctrl-enter' ? 'ctrl-enter' : 'enter';
  merged.permissionMode = ['ask', 'auto-edit', 'full-auto', 'readonly'].includes(merged.permissionMode)
    ? merged.permissionMode
    : 'ask';
  merged.reasoningEffort = ['off', 'low', 'medium', 'high'].includes(merged.reasoningEffort)
    ? merged.reasoningEffort
    : 'medium';
  if (!Array.isArray(merged.ggufDirs)) merged.ggufDirs = [];
  merged.ggufDirs = merged.ggufDirs.filter((d) => typeof d === 'string' && d.trim()).map((d) => d.trim());
  if (typeof merged.ollamaUrl !== 'string' || !merged.ollamaUrl.trim()) merged.ollamaUrl = DEFAULT_SETTINGS.ollamaUrl;
  merged.ollamaUrl = merged.ollamaUrl.trim().replace(/\/+$/, '');
  if (typeof merged.runtimePath !== 'string') merged.runtimePath = '';
  merged.webBridgeEnabled = merged.webBridgeEnabled === true;
  if (typeof merged.webBridgeUrl !== 'string' || !/^https?:\/\//i.test(merged.webBridgeUrl.trim())) {
    merged.webBridgeUrl = DEFAULT_SETTINGS.webBridgeUrl;
  }
  merged.webBridgeUrl = merged.webBridgeUrl.trim();
  if (typeof merged.webBridgeBrowserPath !== 'string') merged.webBridgeBrowserPath = '';
  merged.webBridgeBrowserPath = merged.webBridgeBrowserPath.trim();
  const webPort = Number(merged.webBridgePort);
  merged.webBridgePort = Number.isFinite(webPort)
    ? Math.round(clamp(webPort, 1024, 65535))
    : DEFAULT_SETTINGS.webBridgePort;
  if (typeof merged.webBridgeProfileDir !== 'string') merged.webBridgeProfileDir = '';
  merged.webBridgeProfileDir = merged.webBridgeProfileDir.trim();
  const webTimeout = Number(merged.webBridgeTimeoutSec);
  merged.webBridgeTimeoutSec = Number.isFinite(webTimeout)
    ? Math.round(clamp(webTimeout, 30, 1800))
    : DEFAULT_SETTINGS.webBridgeTimeoutSec;
  const webDelay = Number(merged.webBridgeSendDelayMs);
  merged.webBridgeSendDelayMs = Number.isFinite(webDelay)
    ? Math.round(clamp(webDelay, 0, 10000))
    : DEFAULT_SETTINGS.webBridgeSendDelayMs;
  merged.autoApproveRead = merged.autoApproveRead !== false;
  merged.checkUpdates = merged.checkUpdates !== false;
  merged.telemetry = false;
  merged.version = 1;
  return merged;
}

export class SettingsStore {
  private store: JsonStore<Settings>;
  private firstRun = false;

  constructor() {
    this.store = new JsonStore<Settings>(settingsFile(), () => {
      this.firstRun = true;
      const locale = normalizeLocale(app.getLocale());
      return { ...DEFAULT_SETTINGS, language: locale };
    });
  }

  get(): Settings {
    const current = this.store.get();
    return sanitizeSettings({}, current);
  }

  update(patch: Partial<Settings>): Settings {
    const next = sanitizeSettings(patch, this.get());
    return this.store.set(next);
  }

  wasFirstRun(): boolean {
    this.store.get();
    return this.firstRun;
  }
}

interface SecretsData {
  [key: string]: string;
}

export class SecretsVault {
  private store = new JsonStore<SecretsData>(secretsFile(), () => ({}));

  private encrypt(value: string): string {
    try {
      if (safeStorage.isEncryptionAvailable()) {
        return `enc:${safeStorage.encryptString(value).toString('base64')}`;
      }
    } catch (err) {
      console.error('[secrets] encryption failed, using local obfuscation', err);
    }
    return `b64:${Buffer.from(value, 'utf8').toString('base64')}`;
  }

  private decrypt(payload: string | undefined): string | undefined {
    if (!payload) return undefined;
    try {
      if (payload.startsWith('enc:')) {
        return safeStorage.decryptString(Buffer.from(payload.slice(4), 'base64'));
      }
      if (payload.startsWith('b64:')) {
        return Buffer.from(payload.slice(4), 'base64').toString('utf8');
      }
    } catch (err) {
      console.error('[secrets] decryption failed', err);
    }
    return undefined;
  }

  set(key: string, value: string): void {
    this.store.update((data) => {
      const next = { ...data };
      if (value) next[key] = this.encrypt(value);
      else delete next[key];
      return next;
    });
  }

  get(key: string): string | undefined {
    const value = this.decrypt(this.store.get()[key]);
    return value && value.length > 0 ? value : undefined;
  }

  has(key: string): boolean {
    return this.get(key) !== undefined;
  }

  delete(key: string): void {
    this.store.update((data) => {
      const next = { ...data };
      delete next[key];
      return next;
    });
  }
}

function normalizeProvider(raw: Partial<ProviderConfig>, id: string): ProviderConfig | null {
  if (!raw || typeof raw !== 'object') return null;
  const name = typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : 'Custom Provider';
  const baseUrl = typeof raw.baseUrl === 'string' ? raw.baseUrl.trim().replace(/\/+$/, '') : '';
  if (!baseUrl) return null;
  const models = Array.isArray(raw.models)
    ? Array.from(new Set(raw.models.map((m) => String(m).trim()).filter(Boolean)))
    : [];
  return {
    id,
    name,
    kind: raw.kind === 'anthropic' ? 'anthropic' : 'openai',
    baseUrl,
    models,
    enabled: raw.enabled !== false,
    builtin: !!raw.builtin,
    docsUrl: raw.docsUrl,
    keyUrl: raw.keyUrl,
    description: raw.description,
    availableModels: Array.isArray(raw.availableModels)
      ? Array.from(new Set(raw.availableModels.map((m) => String(m).trim()).filter(Boolean)))
      : undefined,
  };
}

export class ProviderStore {
  private store: JsonStore<ProviderConfig[]>;

  constructor(private readonly vault: SecretsVault) {
    this.store = new JsonStore<ProviderConfig[]>(providersFile(), () => providerPresets(), (raw) => {
      const stored = Array.isArray(raw) ? (raw as Partial<ProviderConfig>[]) : [];
      const byId = new Map(stored.map((p) => [String(p.id), p]));
      const presets = providerPresets();
      const merged: ProviderConfig[] = [];
      for (const preset of presets) {
        const saved = byId.get(preset.id);
        if (saved) {
          const normalized = normalizeProvider({ ...preset, ...saved, builtin: true, id: preset.id }, preset.id);
          if (normalized) merged.push(normalized);
        } else {
          merged.push(preset);
        }
        byId.delete(preset.id);
      }
      for (const [id, saved] of byId) {
        const normalized = normalizeProvider({ ...saved, id, builtin: false }, id);
        if (normalized) merged.push(normalized);
      }
      return merged;
    });
  }

  list(withKeyState = true): ProviderConfig[] {
    const providers = this.store.get();
    return providers.map((p) => ({ ...p, hasKey: withKeyState ? this.vault.has(this.secretKey(p.id)) : undefined }));
  }

  get(id: string): ProviderConfig | undefined {
    return this.store.get().find((p) => p.id === id);
  }

  upsert(input: ProviderConfig): ProviderConfig {
    const id = (input.id || `custom-${Date.now().toString(36)}`).trim();
    const existing = this.get(id);
    const normalized = normalizeProvider({ ...input, id, builtin: existing?.builtin ?? input.builtin ?? false }, id);
    if (!normalized) throw new Error('Provider requires a valid base URL.');
    this.store.update((list) => {
      const idx = list.findIndex((p) => p.id === id);
      if (idx >= 0) {
        const next = [...list];
        next[idx] = normalized;
        return next;
      }
      return [...list, normalized];
    });
    return { ...normalized, hasKey: this.vault.has(this.secretKey(id)) };
  }

  remove(id: string): void {
    const existing = this.get(id);
    if (!existing) return;
    if (existing.builtin) throw new Error('Built-in providers cannot be removed.');
    this.store.update((list) => list.filter((p) => p.id !== id));
    this.vault.delete(this.secretKey(id));
  }

  secretKey(id: string): string {
    return `provider:${id}`;
  }

  hasKey(id: string): boolean {
    return this.vault.has(this.secretKey(id));
  }

  setKey(id: string, key: string): void {
    if (!this.get(id)) throw new Error(`Unknown provider: ${id}`);
    this.vault.set(this.secretKey(id), key.trim());
  }

  deleteKey(id: string): void {
    this.vault.delete(this.secretKey(id));
  }

  getKey(id: string): string | undefined {
    return this.vault.get(this.secretKey(id));
  }
}

export function writeLogLine(file: string, line: string): void {
  try {
    fs.mkdirSync(require('node:path').dirname(file), { recursive: true });
    fs.appendFileSync(file, `${new Date().toISOString()} ${line}\n`, 'utf8');
  } catch {
    /* ignore */
  }
}
