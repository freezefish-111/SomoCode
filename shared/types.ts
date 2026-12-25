// Shared types used by the Electron main process, preload bridge and React renderer.

export type Locale = 'zh-CN' | 'zh-TW' | 'ja' | 'en' | 'ko' | 'de';
export type ThemeMode = 'dark' | 'light' | 'system';
export type AccentColor = 'amber' | 'orange' | 'teal' | 'blue' | 'violet' | 'rose';
export type PermissionMode = 'ask' | 'auto-edit' | 'full-auto' | 'readonly';
export type ReasoningEffort = 'off' | 'low' | 'medium' | 'high';
/** Conversation mode: "plan" restricts the agent to read-only research tools; "build" lets it edit and run commands. */
export type ChatMode = 'build' | 'plan';

export interface Settings {
  version: number;
  language: Locale;
  theme: ThemeMode;
  accent: AccentColor;
  fontScale: number;
  compactMode: boolean;
  showReasoning: boolean;
  autoTitle: boolean;
  sendShortcut: 'enter' | 'ctrl-enter';
  defaultModelRef: string;
  permissionMode: PermissionMode;
  maxAgentSteps: number;
  commandTimeoutSec: number;
  temperature: number;
  topP: number;
  maxTokens: number;
  reasoningEffort: ReasoningEffort;
  contextSize: number;
  /** 0 = CPU only, -1 = auto, >0 = layers offloaded to GPU (needs a GPU-enabled runtime). */
  gpuLayers: number;
  threads: number;
  ollamaUrl: string;
  /** EAgent-style web chat bridge: drives a logged-in consumer web chat in a dedicated browser via CDP. */
  webBridgeEnabled: boolean;
  webBridgeUrl: string;
  webBridgeBrowserPath: string;
  webBridgePort: number;
  webBridgeProfileDir: string;
  webBridgeTimeoutSec: number;
  webBridgeSendDelayMs: number;
  scanOnStartup: boolean;
  ollamaAutoRefreshSec: number;
  deepScanOnStartup: boolean;
  ggufDirs: string[];
  ggufScanDepth: number;
  runtimePath: string;
  keepModelLoadedMin: number;
  allowOutsideWorkspace: boolean;
  autoApproveRead: boolean;
  onboardingDone: boolean;
  checkUpdates: boolean;
  telemetry: boolean;
}

export interface ProviderConfig {
  id: string;
  name: string;
  kind: 'openai' | 'anthropic';
  baseUrl: string;
  models: string[];
  enabled: boolean;
  builtin: boolean;
  docsUrl?: string;
  keyUrl?: string;
  description?: string;
  /** Model ids returned by the provider's /models endpoint (not necessarily enabled). */
  availableModels?: string[];
  /** Never contains the secret itself — only whether a secret is stored. Filled by main process. */
  hasKey?: boolean;
}

export interface WebBridgeStatus {
  enabled: boolean;
  running: boolean;
  ready: boolean;
  browserPath?: string;
  port: number;
  profileDir: string;
  url: string;
  pageUrl?: string;
  error?: string;
}

export interface WebBridgeTestResult {
  ok: boolean;
  message: string;
  status: WebBridgeStatus;
}

export interface ModelInfo {
  id: string;
  source: 'bundled' | 'ollama' | 'gguf' | 'api' | 'web';
  name: string;
  providerId?: string;
  providerName?: string;
  providerModel?: string;
  path?: string;
  ollamaName?: string;
  sizeBytes?: number;
  quantization?: string;
  architecture?: string;
  parameterCount?: number;
  contextLength?: number;
  description?: string;
  tags?: string[];
  hasKey?: boolean;
}

export interface OllamaStatus {
  reachable: boolean;
  url: string;
  version?: string;
  error?: string;
  scanning: boolean;
  lastScanAt?: number;
}

export interface ScanProgress {
  phase: 'idle' | 'ollama' | 'quick' | 'deep' | 'gguf' | 'done';
  currentPath?: string;
  dirsScanned: number;
  ggufFound: number;
  deepDone: boolean;
}

export interface RuntimeStatus {
  status: 'stopped' | 'starting' | 'running' | 'error';
  modelId?: string;
  modelName?: string;
  port?: number;
  pid?: number;
  error?: string;
  startedAt?: number;
  binaryPath?: string;
  binaryAvailable: boolean;
}

export interface Skill {
  id: string;
  name: string;
  description: string;
  enabled: boolean;
  tags: string[];
  content: string;
  fileName: string;
  builtin?: boolean;
  createdAt?: number;
  updatedAt?: number;
}

export interface ProjectInfo {
  path: string;
  name: string;
  addedAt: number;
  lastOpenedAt: number;
}

export interface ToolPart {
  type: 'tool';
  toolCallId: string;
  name: string;
  args: Record<string, unknown>;
  status: 'pending' | 'awaiting_approval' | 'running' | 'success' | 'error' | 'denied';
  result?: string;
  error?: string;
  durationMs?: number;
}

export interface TextPart {
  type: 'text';
  text: string;
}

export interface ReasoningPart {
  type: 'reasoning';
  text: string;
}

export interface ErrorPart {
  type: 'error';
  message: string;
}

export type MessagePart = TextPart | ReasoningPart | ToolPart | ErrorPart;

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  createdAt: number;
  parts: MessagePart[];
  modelRef?: string;
  aborted?: boolean;
}

export interface Session {
  id: string;
  title: string;
  projectPath: string;
  createdAt: number;
  updatedAt: number;
  modelRef: string;
  /** null = inherit globally enabled skills; array = explicit per-session set. */
  skills: string[] | null;
  /** Plan mode keeps the agent read-only and focused on producing an implementation plan. */
  mode: ChatMode;
  messages: ChatMessage[];
  pinned?: boolean;
}

export interface SnapshotMeta {
  id: string;
  label: string;
  workspace: string;
  createdAt: number;
  totalFiles: number;
  totalBytes: number;
}

export type SnapshotChangeStatus = 'added' | 'modified' | 'deleted';

export interface SnapshotDiffLine {
  kind: 'ctx' | 'add' | 'del' | 'hunk';
  text: string;
}

export interface SnapshotFileChange {
  path: string;
  status: SnapshotChangeStatus;
  added: number;
  removed: number;
  binary?: boolean;
  truncated?: boolean;
  diff?: SnapshotDiffLine[];
}

export interface SnapshotCompareResult {
  snapshotId: string;
  workspace: string;
  changes: SnapshotFileChange[];
  unchanged: number;
  /** True when some change previews were omitted or clipped to keep the response manageable. */
  truncated?: boolean;
}

export interface SnapshotRestoreResult {
  restored: number;
  removed: number;
}

export interface ApprovalRequest {
  id: string;
  sessionId: string;
  toolCallId: string;
  toolName: string;
  args: Record<string, unknown>;
  summary: string;
}

export type ChatEvent =
  | { type: 'turn:start'; sessionId: string; assistantMessageId: string; userMessage: ChatMessage; title: string; modelRef: string }
  | { type: 'delta'; sessionId: string; kind: 'text' | 'reasoning'; delta: string }
  | { type: 'tool:add'; sessionId: string; part: ToolPart }
  | { type: 'tool:update'; sessionId: string; toolCallId: string; patch: Partial<ToolPart> }
  | { type: 'approval:request'; sessionId: string; approval: ApprovalRequest }
  | { type: 'approval:resolved'; sessionId: string; approvalId: string; decision: 'allow' | 'deny' }
  | { type: 'turn:end'; sessionId: string; session: Session; aborted?: boolean; error?: string }
  | { type: 'notice'; sessionId?: string; level: 'info' | 'warning' | 'error'; message: string };

export interface AppInfo {
  version: string;
  platform: string;
  resourcesPath: string;
  userDataPath: string;
  skillsPath: string;
  sessionsPath: string;
  snapshotsPath: string;
  isPackaged: boolean;
  hasBundledRuntime: boolean;
  hasBundledModel: boolean;
  bundledModelPath: string;
  modelSizeBytes?: number;
}

export interface UpdateInfo {
  checkedAt: number;
  currentVersion: string;
  latestVersion?: string;
  hasUpdate: boolean;
  releaseUrl?: string;
  notes?: string;
  error?: string;
}

export interface SendMessagePayload {
  sessionId: string;
  text: string;
  modelRef: string;
}

export interface CreateSessionPayload {
  projectPath?: string;
  modelRef?: string;
}

export interface ChatApi {
  onEvent(callback: (event: ChatEvent) => void): () => void;
  send(payload: SendMessagePayload): Promise<{ ok: boolean; error?: string }>;
  abort(sessionId: string): Promise<void>;
  respondApproval(approvalId: string, decision: 'allow' | 'deny', always?: boolean): Promise<void>;
}

export interface ModelsPayload {
  models: ModelInfo[];
  ollama: OllamaStatus;
  progress: ScanProgress;
}

export interface SaveSkillInput {
  id?: string;
  name: string;
  description: string;
  enabled: boolean;
  tags: string[];
  content: string;
}

export interface SessionsPatch {
  title?: string;
  projectPath?: string;
  modelRef?: string;
  skills?: string[] | null;
  mode?: ChatMode;
  pinned?: boolean;
}

export interface FileFilter {
  name: string;
  extensions: string[];
}

export interface SomoApi {
  app: {
    getInfo(): Promise<AppInfo>;
    getSettings(): Promise<Settings>;
    updateSettings(patch: Partial<Settings>): Promise<Settings>;
    resetSettings(): Promise<Settings>;
    openExternal(url: string): Promise<void>;
    openPath(target: string): Promise<string>;
    showItemInFolder(target: string): Promise<void>;
    selectDirectory(title?: string, defaultPath?: string): Promise<string | null>;
    selectFiles(title?: string, filters?: FileFilter[]): Promise<string[]>;
    selectSavePath(title: string, defaultName: string, filters?: FileFilter[]): Promise<string | null>;
    writeTextFile(target: string, content: string): Promise<boolean>;
    exportSessions(): Promise<string | null>;
    checkUpdates(): Promise<UpdateInfo>;
    openLogs(): Promise<void>;
    relaunch(): Promise<void>;
  };
  providers: {
    list(): Promise<ProviderConfig[]>;
    save(provider: ProviderConfig): Promise<ProviderConfig>;
    remove(id: string): Promise<void>;
    setKey(id: string, key: string): Promise<{ hasKey: boolean }>;
    deleteKey(id: string): Promise<void>;
    test(id: string, model?: string): Promise<{ ok: boolean; message: string; latencyMs?: number }>;
    fetchModels(id: string): Promise<string[]>;
  };
  models: {
    list(): Promise<ModelsPayload & { runtime: RuntimeStatus }>;
    scan(deep?: boolean): Promise<ModelsPayload>;
    scanOllama(): Promise<OllamaStatus>;
    startRuntime(modelRef: string): Promise<{ ok: boolean; status: RuntimeStatus; error?: string }>;
    stopRuntime(): Promise<RuntimeStatus>;
    runtimeStatus(): Promise<RuntimeStatus>;
    onModelsChanged(cb: (payload: ModelsPayload) => void): () => void;
    onScanProgress(cb: (progress: ScanProgress) => void): () => void;
    onOllamaStatus(cb: (status: OllamaStatus) => void): () => void;
    onRuntimeStatus(cb: (status: RuntimeStatus) => void): () => void;
  };
  skills: {
    list(): Promise<Skill[]>;
    save(input: SaveSkillInput): Promise<Skill>;
    delete(id: string): Promise<void>;
    toggle(id: string, enabled: boolean): Promise<Skill | undefined>;
    importFiles(): Promise<Skill[]>;
    restoreBuiltins(): Promise<Skill[]>;
    openFolder(): Promise<void>;
  };
  snapshots: {
    list(workspacePath: string): Promise<SnapshotMeta[]>;
    create(workspacePath: string, label?: string): Promise<SnapshotMeta>;
    compare(id: string): Promise<SnapshotCompareResult>;
    restore(id: string): Promise<SnapshotRestoreResult>;
    remove(id: string): Promise<void>;
    openFolder(): Promise<void>;
  };
  sessions: {
    list(): Promise<Session[]>;
    get(id: string): Promise<Session | undefined>;
    create(payload: CreateSessionPayload): Promise<Session>;
    update(id: string, patch: SessionsPatch): Promise<Session | undefined>;
    delete(id: string): Promise<void>;
    projects(): Promise<ProjectInfo[]>;
    addProject(projectPath: string): Promise<ProjectInfo[]>;
    removeProject(projectPath: string): Promise<ProjectInfo[]>;
  };
  webBridge: {
    status(): Promise<WebBridgeStatus>;
    openChat(): Promise<WebBridgeStatus>;
    test(): Promise<WebBridgeTestResult>;
    stop(): Promise<WebBridgeStatus>;
  };
  chat: ChatApi;
  window: {
    minimize(): void;
    toggleMaximize(): void;
    close(): void;
    isMaximized(): Promise<boolean>;
    onMaximizedChange(cb: (maximized: boolean) => void): () => void;
  };
}
