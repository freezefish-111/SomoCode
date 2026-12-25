import type { Locale, ProviderConfig, Settings } from './types';

export const APP_NAME = 'SomoCode';
export const APP_VERSION = '1.0.0';
export const BUNDLED_MODEL_ID = 'bundled:somacoder-4b';
export const BUNDLED_MODEL_FILE = 'SomaCoder-4B-Q4_K_M.gguf';
export const BUNDLED_MODEL_SIZE = 2740937888;
export const BUNDLED_MODEL_DIR = 'SomaCoder-4B';

export const LOCALES: { id: Locale; label: string; english: string; flag: string }[] = [
  { id: 'zh-CN', label: '简体中文', english: 'Simplified Chinese', flag: '简' },
  { id: 'zh-TW', label: '繁體中文', english: 'Traditional Chinese', flag: '繁' },
  { id: 'ja', label: '日本語', english: 'Japanese', flag: '日' },
  { id: 'en', label: 'English', english: 'English', flag: 'EN' },
  { id: 'ko', label: '한국어', english: 'Korean', flag: '한' },
  { id: 'de', label: 'Deutsch', english: 'German', flag: 'DE' },
];

export function normalizeLocale(input: string | undefined | null): Locale {
  if (!input) return 'en';
  const v = input.toLowerCase().replace('_', '-');
  if (v.startsWith('zh-tw') || v.startsWith('zh-hk') || v.startsWith('zh-hant') || v === 'zh-mo') return 'zh-TW';
  if (v.startsWith('zh')) return 'zh-CN';
  if (v.startsWith('ja')) return 'ja';
  if (v.startsWith('ko')) return 'ko';
  if (v.startsWith('de')) return 'de';
  return 'en';
}

export const DEFAULT_SETTINGS: Settings = {
  version: 1,
  language: 'en',
  theme: 'dark',
  accent: 'amber',
  fontScale: 1,
  compactMode: false,
  showReasoning: true,
  autoTitle: true,
  sendShortcut: 'enter',
  defaultModelRef: BUNDLED_MODEL_ID,
  permissionMode: 'ask',
  maxAgentSteps: 12,
  commandTimeoutSec: 60,
  temperature: 0.4,
  topP: 0.9,
  maxTokens: 4096,
  reasoningEffort: 'medium',
  contextSize: 8192,
  gpuLayers: 0,
  threads: 0,
  ollamaUrl: 'http://127.0.0.1:11434',
  webBridgeEnabled: false,
  webBridgeUrl: 'https://chat.deepseek.com',
  webBridgeBrowserPath: '',
  webBridgePort: 47391,
  webBridgeProfileDir: '',
  webBridgeTimeoutSec: 240,
  webBridgeSendDelayMs: 800,
  scanOnStartup: true,
  ollamaAutoRefreshSec: 30,
  deepScanOnStartup: true,
  ggufDirs: [],
  ggufScanDepth: 6,
  runtimePath: '',
  keepModelLoadedMin: 20,
  allowOutsideWorkspace: false,
  autoApproveRead: true,
  onboardingDone: false,
  checkUpdates: true,
  telemetry: false,
};

export function providerPresets(): ProviderConfig[] {
  return [
    {
      id: 'openai',
      name: 'OpenAI',
      kind: 'openai',
      baseUrl: 'https://api.openai.com/v1',
      models: ['gpt-5.2', 'gpt-5.2-mini'],
      enabled: true,
      builtin: true,
      docsUrl: 'https://platform.openai.com/docs',
      keyUrl: 'https://platform.openai.com/api-keys',
      description: 'GPT models via the official OpenAI API.',
    },
    {
      id: 'anthropic',
      name: 'Anthropic',
      kind: 'anthropic',
      baseUrl: 'https://api.anthropic.com/v1',
      models: ['claude-sonnet-4-5', 'claude-opus-4-5', 'claude-haiku-4-5'],
      enabled: true,
      builtin: true,
      docsUrl: 'https://docs.anthropic.com',
      keyUrl: 'https://console.anthropic.com/settings/keys',
      description: 'Claude models with native Messages API streaming & tool use.',
    },
    {
      id: 'google',
      name: 'Google Gemini',
      kind: 'openai',
      baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
      models: ['gemini-2.5-pro', 'gemini-2.5-flash'],
      enabled: true,
      builtin: true,
      docsUrl: 'https://ai.google.dev/gemini-api/docs/openai',
      keyUrl: 'https://aistudio.google.com/apikey',
      description: 'Gemini models through Google’s OpenAI-compatible endpoint.',
    },
    {
      id: 'deepseek',
      name: 'DeepSeek',
      kind: 'openai',
      baseUrl: 'https://api.deepseek.com/v1',
      models: ['deepseek-chat', 'deepseek-reasoner'],
      enabled: true,
      builtin: true,
      docsUrl: 'https://api-docs.deepseek.com',
      keyUrl: 'https://platform.deepseek.com/api_keys',
      description: 'DeepSeek V3 / R series coding and reasoning models.',
    },
    {
      id: 'openrouter',
      name: 'OpenRouter',
      kind: 'openai',
      baseUrl: 'https://openrouter.ai/api/v1',
      models: ['anthropic/claude-sonnet-4.5', 'openai/gpt-5.2', 'google/gemini-2.5-pro'],
      enabled: true,
      builtin: true,
      docsUrl: 'https://openrouter.ai/docs',
      keyUrl: 'https://openrouter.ai/keys',
      description: 'One key for hundreds of hosted models.',
    },
    {
      id: 'groq',
      name: 'Groq',
      kind: 'openai',
      baseUrl: 'https://api.groq.com/openai/v1',
      models: ['llama-3.3-70b-versatile', 'openai/gpt-oss-120b'],
      enabled: true,
      builtin: true,
      docsUrl: 'https://console.groq.com/docs',
      keyUrl: 'https://console.groq.com/keys',
      description: 'Ultra-low-latency inference on open models.',
    },
    {
      id: 'xai',
      name: 'xAI',
      kind: 'openai',
      baseUrl: 'https://api.x.ai/v1',
      models: ['grok-4', 'grok-code-fast-1'],
      enabled: true,
      builtin: true,
      docsUrl: 'https://docs.x.ai',
      keyUrl: 'https://console.x.ai',
      description: 'Grok models from xAI.',
    },
    {
      id: 'mistral',
      name: 'Mistral AI',
      kind: 'openai',
      baseUrl: 'https://api.mistral.ai/v1',
      models: ['devstral-medium-latest', 'mistral-large-latest', 'codestral-latest'],
      enabled: true,
      builtin: true,
      docsUrl: 'https://docs.mistral.ai',
      keyUrl: 'https://console.mistral.ai/api-keys',
      description: 'Mistral & Devstral coding models.',
    },
  ];
}

export function refBundled(): string {
  return BUNDLED_MODEL_ID;
}

export function refOllama(name: string): string {
  return `ollama:${name}`;
}

export function refGguf(path: string): string {
  return `gguf:${encodeURIComponent(path)}`;
}

export function refApi(providerId: string, model: string): string {
  return `api:${providerId}:${model}`;
}

export const WEB_MODEL_ID = 'deepseek';

export function refWeb(id = WEB_MODEL_ID): string {
  return `web:${id}`;
}

/** Provider id used by the "My Cloud API" card in Settings. */
export const MY_CLOUD_PROVIDER_ID = 'my-cloud-api';
export const MY_CLOUD_PROVIDER_NAME = 'My Cloud API';

export type ParsedModelRef =
  | { source: 'bundled' }
  | { source: 'ollama'; name: string }
  | { source: 'gguf'; path: string }
  | { source: 'api'; providerId: string; model: string }
  | { source: 'web'; id: string }
  | { source: 'invalid' };

export function parseModelRef(ref: string): ParsedModelRef {
  if (!ref) return { source: 'invalid' };
  if (ref === BUNDLED_MODEL_ID) return { source: 'bundled' };
  if (ref.startsWith('ollama:')) return { source: 'ollama', name: ref.slice(7) };
  if (ref.startsWith('gguf:')) {
    try {
      return { source: 'gguf', path: decodeURIComponent(ref.slice(5)) };
    } catch {
      return { source: 'invalid' };
    }
  }
  if (ref.startsWith('api:')) {
    const rest = ref.slice(4);
    const idx = rest.indexOf(':');
    if (idx <= 0) return { source: 'invalid' };
    return { source: 'api', providerId: rest.slice(0, idx), model: rest.slice(idx + 1) };
  }
  if (ref.startsWith('web:')) {
    const id = ref.slice(4);
    return id ? { source: 'web', id } : { source: 'invalid' };
  }
  return { source: 'invalid' };
}

export function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return '—';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let i = 0;
  while (value >= 1024 && i < units.length - 1) {
    value /= 1024;
    i++;
  }
  return `${value >= 100 ? value.toFixed(0) : value >= 10 ? value.toFixed(1) : value.toFixed(2)} ${units[i]}`;
}

export function formatParams(count?: number): string {
  if (!count || count <= 0) return '';
  if (count >= 1e12) return `${(count / 1e12).toFixed(1)}T`;
  if (count >= 1e9) return `${(count / 1e9).toFixed(count >= 1e10 ? 0 : 1)}B`;
  if (count >= 1e6) return `${(count / 1e6).toFixed(0)}M`;
  return `${count}`;
}
