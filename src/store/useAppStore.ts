import { create } from 'zustand';
import type {
  AppInfo,
  ApprovalRequest,
  ChatEvent,
  MessagePart,
  ModelInfo,
  ModelsPayload,
  OllamaStatus,
  ProjectInfo,
  ProviderConfig,
  RuntimeStatus,
  ScanProgress,
  Session,
  SessionsPatch,
  Settings,
  Skill,
  UpdateInfo,
} from '@shared/types';
import { parseModelRef } from '@shared/defaults';

export type View = 'chat' | 'models' | 'skills' | 'settings';
export type SettingsSection = 'general' | 'appearance' | 'models' | 'backends' | 'permissions' | 'data';
export type ModelsTab = 'local' | 'api';

export interface Toast {
  id: string;
  kind: 'info' | 'success' | 'warning' | 'error';
  message: string;
}

interface StreamingState {
  sessionId: string;
  messageId: string;
  parts: MessagePart[];
}

interface AppState {
  booted: boolean;
  appInfo: AppInfo | null;
  settings: Settings | null;
  providers: ProviderConfig[];
  models: ModelInfo[];
  ollama: OllamaStatus;
  scanProgress: ScanProgress;
  runtime: RuntimeStatus;
  skills: Skill[];
  sessions: Session[];
  projects: ProjectInfo[];
  activeSessionId: string | null;
  view: View;
  settingsSection: SettingsSection;
  modelsTab: ModelsTab;
  selectedModelRef: string;
  streaming: StreamingState | null;
  approvals: Record<string, ApprovalRequest>;
  toasts: Toast[];
  scanning: boolean;
  sidebarCollapsed: boolean;
  lastUpdate: UpdateInfo | null;
  checkingUpdates: boolean;
  onboardingOpen: boolean;

  init: () => Promise<void>;
  pushToast: (kind: Toast['kind'], message: string) => void;
  dismissToast: (id: string) => void;
  applyAppearance: (settings: Settings) => void;
  updateSettings: (patch: Partial<Settings>, silent?: boolean) => Promise<Settings | null>;
  resetSettings: () => Promise<void>;
  completeOnboarding: (projectPath: string) => Promise<void>;
  refreshProviders: () => Promise<void>;
  refreshSkills: () => Promise<void>;
  refreshSessions: () => Promise<Session[]>;
  refreshProjects: () => Promise<void>;
  scanModels: (deep?: boolean) => Promise<void>;
  scanOllamaOnly: () => Promise<void>;
  setView: (view: View) => void;
  setSettingsSection: (section: SettingsSection) => void;
  setModelsTab: (tab: ModelsTab) => void;
  setSidebarCollapsed: (collapsed: boolean) => void;
  setActiveSession: (id: string) => void;
  newSession: (projectPath?: string) => Promise<Session | null>;
  deleteSession: (id: string) => Promise<void>;
  renameSession: (id: string, title: string) => Promise<void>;
  updateSession: (id: string, patch: SessionsPatch) => Promise<void>;
  togglePinSession: (id: string) => Promise<void>;
  setSelectedModel: (ref: string) => Promise<void>;
  updateSessionSkills: (skills: string[] | null) => Promise<void>;
  sendMessage: (text: string) => Promise<boolean>;
  stopGeneration: () => Promise<void>;
  respondApproval: (approvalId: string, decision: 'allow' | 'deny', always?: boolean) => Promise<void>;
  clearAllSessions: () => Promise<void>;
  checkUpdates: (manual?: boolean) => Promise<void>;
  setOnboardingOpen: (open: boolean) => void;
}

const errMsg = (err: unknown): string => (err instanceof Error ? err.message : String(err));

let eventsBound = false;
let toastCounter = 0;

function resolveTheme(theme: Settings['theme']): 'dark' | 'light' {
  if (theme === 'system') {
    try {
      return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    } catch {
      return 'dark';
    }
  }
  return theme;
}

function applyAppearance(settings: Settings): void {
  const root = document.documentElement;
  root.dataset.theme = resolveTheme(settings.theme);
  root.dataset.accent = settings.accent;
  root.dataset.compact = settings.compactMode ? 'true' : 'false';
  root.lang = settings.language;
  root.style.setProperty('--font-scale', String(settings.fontScale));
}

function splitError(error: string): { title: string; detail: string } {
  const idx = error.indexOf('\n');
  if (idx === -1) return { title: error, detail: '' };
  return { title: error.slice(0, idx), detail: error.slice(idx + 1).trim() };
}
export { splitError };

export const useAppStore = create<AppState>((set, get) => {
  const pushToast = (kind: Toast['kind'], message: string) => {
    const id = `t_${++toastCounter}_${Date.now()}`;
    set((s) => ({ toasts: [...s.toasts.slice(-3), { id, kind, message }] }));
    window.setTimeout(() => {
      set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
    }, kind === 'error' ? 7000 : 4200);
  };

  const handleChatEvent = (event: ChatEvent) => {
    const state = get();
    switch (event.type) {
      case 'turn:start': {
        set((s) => {
          const sessions = s.sessions.map((sess) =>
            sess.id === event.sessionId
              ? {
                  ...sess,
                  title: event.title || sess.title,
                  modelRef: event.modelRef,
                  updatedAt: Date.now(),
                  messages: [...sess.messages, event.userMessage],
                }
              : sess,
          );
          const approvals = { ...s.approvals };
          for (const [id, ap] of Object.entries(approvals)) if (ap.sessionId === event.sessionId) delete approvals[id];
          return {
            sessions,
            streaming: { sessionId: event.sessionId, messageId: event.assistantMessageId, parts: [] },
            approvals,
          };
        });
        break;
      }
      case 'delta': {
        set((s) => {
          if (!s.streaming || s.streaming.sessionId !== event.sessionId) return {};
          const parts = [...s.streaming.parts];
          const last = parts[parts.length - 1];
          if (event.kind === 'text') {
            if (last && last.type === 'text') parts[parts.length - 1] = { ...last, text: last.text + event.delta };
            else parts.push({ type: 'text', text: event.delta });
          } else {
            if (last && last.type === 'reasoning') parts[parts.length - 1] = { ...last, text: last.text + event.delta };
            else parts.push({ type: 'reasoning', text: event.delta });
          }
          return { streaming: { ...s.streaming, parts } };
        });
        break;
      }
      case 'tool:add': {
        set((s) => {
          if (!s.streaming || s.streaming.sessionId !== event.sessionId) return {};
          return { streaming: { ...s.streaming, parts: [...s.streaming.parts, event.part] } };
        });
        break;
      }
      case 'tool:update': {
        set((s) => {
          if (!s.streaming || s.streaming.sessionId !== event.sessionId) return {};
          const parts = s.streaming.parts.map((p) =>
            p.type === 'tool' && p.toolCallId === event.toolCallId ? { ...p, ...event.patch } : p,
          );
          return { streaming: { ...s.streaming, parts } };
        });
        break;
      }
      case 'approval:request': {
        set((s) => ({
          approvals: { ...s.approvals, [event.approval.id]: event.approval },
          streaming:
            s.streaming && s.streaming.sessionId === event.sessionId
              ? {
                  ...s.streaming,
                  parts: s.streaming.parts.map((p) =>
                    p.type === 'tool' && p.toolCallId === event.approval.toolCallId ? { ...p, status: 'awaiting_approval' } : p,
                  ),
                }
              : s.streaming,
        }));
        break;
      }
      case 'approval:resolved': {
        set((s) => {
          const approvals = { ...s.approvals };
          const resolved = approvals[event.approvalId];
          delete approvals[event.approvalId];
          let streaming = s.streaming;
          if (resolved && streaming && streaming.sessionId === event.sessionId) {
            streaming = {
              ...streaming,
              parts: streaming.parts.map((p) =>
                p.type === 'tool' && p.toolCallId === resolved.toolCallId && p.status === 'awaiting_approval'
                  ? { ...p, status: event.decision === 'allow' ? 'running' : 'denied' }
                  : p,
              ),
            };
          }
          return { approvals, streaming };
        });
        break;
      }
      case 'turn:end': {
        set((s) => {
          const exists = s.sessions.some((sess) => sess.id === event.sessionId);
          const sessions = exists
            ? s.sessions.map((sess) => (sess.id === event.sessionId ? event.session : sess))
            : s.sessions;
          const approvals = { ...s.approvals };
          for (const [id, ap] of Object.entries(approvals)) if (ap.sessionId === event.sessionId) delete approvals[id];
          const streaming = s.streaming && s.streaming.sessionId === event.sessionId ? null : s.streaming;
          return { sessions, approvals, streaming };
        });
        break;
      }
      case 'notice': {
        pushToast(event.level === 'error' ? 'error' : event.level === 'warning' ? 'warning' : 'info', event.message);
        break;
      }
      default:
        break;
    }
    if (!state.booted) return;
  };

  const bindEvents = () => {
    if (eventsBound) return;
    eventsBound = true;
    window.somo.chat.onEvent(handleChatEvent);
    window.somo.models.onModelsChanged((payload: ModelsPayload) => {
      set({ models: payload.models, ollama: payload.ollama, scanProgress: payload.progress });
    });
    window.somo.models.onScanProgress((progress: ScanProgress) => set({ scanProgress: progress }));
    window.somo.models.onOllamaStatus((ollama: OllamaStatus) => set({ ollama }));
    window.somo.models.onRuntimeStatus((runtime: RuntimeStatus) => set({ runtime }));
    try {
      const mq = window.matchMedia('(prefers-color-scheme: dark)');
      mq.addEventListener('change', () => {
        const s = get().settings;
        if (s && s.theme === 'system') applyAppearance(s);
      });
    } catch {
      /* ignore */
    }
  };

  return {
    booted: false,
    appInfo: null,
    settings: null,
    providers: [],
    models: [],
    ollama: { reachable: false, url: '', scanning: false },
    scanProgress: { phase: 'idle', dirsScanned: 0, ggufFound: 0, deepDone: false },
    runtime: { status: 'stopped', binaryAvailable: false },
    skills: [],
    sessions: [],
    projects: [],
    activeSessionId: null,
    view: 'chat',
    settingsSection: 'general',
    modelsTab: 'local',
    selectedModelRef: 'bundled:somacoder-4b',
    streaming: null,
    approvals: {},
    toasts: [],
    scanning: false,
    sidebarCollapsed: (() => {
      try {
        return localStorage.getItem('somo.sidebarCollapsed') === '1';
      } catch {
        return false;
      }
    })(),
    lastUpdate: null,
    checkingUpdates: false,
    onboardingOpen: false,

    init: async () => {
      if (get().booted) return;
      set({ booted: true });
      bindEvents();
      try {
        const [appInfo, settings, providers, modelPayload, skills, sessions, projects] = await Promise.all([
          window.somo.app.getInfo(),
          window.somo.app.getSettings(),
          window.somo.providers.list(),
          window.somo.models.list(),
          window.somo.skills.list(),
          window.somo.sessions.list(),
          window.somo.sessions.projects(),
        ]);
        applyAppearance(settings);
        let activeId: string | null = null;
        try {
          activeId = localStorage.getItem('somo.activeSession');
        } catch {
          activeId = null;
        }
        const active = sessions.find((s) => s.id === activeId) || sessions[0] || null;
        set({
          appInfo,
          settings,
          providers,
          models: modelPayload.models,
          ollama: modelPayload.ollama,
          scanProgress: modelPayload.progress,
          runtime: modelPayload.runtime,
          skills,
          sessions,
          projects,
          onboardingOpen: !settings.onboardingDone,
          activeSessionId: active?.id ?? null,
          selectedModelRef: active?.modelRef || settings.defaultModelRef,
        });
        if (!active) {
          await get().newSession();
        } else {
          set({ selectedModelRef: active.modelRef || settings.defaultModelRef });
        }
      } catch (err) {
        console.error('[store] init failed', err);
        pushToast('error', `Failed to initialize SomoCode: ${errMsg(err)}`);
      }
    },

    pushToast,
    dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
    applyAppearance,

    updateSettings: async (patch, silent = false) => {
      try {
        const next = await window.somo.app.updateSettings(patch);
        set({ settings: next });
        applyAppearance(next);
        if (!silent) return next;
        return next;
      } catch (err) {
        pushToast('error', errMsg(err));
        return null;
      }
    },

    resetSettings: async () => {
      try {
        const next = await window.somo.app.resetSettings();
        set({ settings: next });
        applyAppearance(next);
        pushToast('success', translateRaw(next.language, 'settings.resetDoneToast'));
      } catch (err) {
        pushToast('error', errMsg(err));
      }
    },

    completeOnboarding: async (projectPath) => {
      const next = await get().updateSettings({ onboardingDone: true });
      set({ onboardingOpen: false });
      if (next) {
        const active = get().sessions.find((s) => s.id === get().activeSessionId);
        if (active && active.messages.length === 0) {
          await get().updateSession(active.id, { projectPath });
        } else {
          await get().newSession(projectPath);
        }
        await get().refreshProjects();
        await get().refreshSessions();
      }
    },

    refreshProviders: async () => {
      try {
        set({ providers: await window.somo.providers.list() });
      } catch (err) {
        pushToast('error', errMsg(err));
      }
    },

    refreshSkills: async () => {
      try {
        set({ skills: await window.somo.skills.list() });
      } catch (err) {
        pushToast('error', errMsg(err));
      }
    },

    refreshSessions: async () => {
      try {
        const sessions = await window.somo.sessions.list();
        set((s) => ({
          sessions,
          activeSessionId: sessions.some((x) => x.id === s.activeSessionId) ? s.activeSessionId : sessions[0]?.id ?? null,
        }));
        return sessions;
      } catch (err) {
        pushToast('error', errMsg(err));
        return get().sessions;
      }
    },

    refreshProjects: async () => {
      try {
        set({ projects: await window.somo.sessions.projects() });
      } catch {
        /* ignore */
      }
    },

    scanModels: async (deep = false) => {
      if (get().scanning) return;
      set({ scanning: true });
      try {
        const payload = await window.somo.models.scan(deep);
        set({ models: payload.models, ollama: payload.ollama, scanProgress: payload.progress });
        const runtime = await window.somo.models.runtimeStatus();
        set({ runtime });
      } catch (err) {
        pushToast('error', errMsg(err));
      } finally {
        set({ scanning: false });
      }
    },

    scanOllamaOnly: async () => {
      try {
        const ollama = await window.somo.models.scanOllama();
        set({ ollama });
      } catch (err) {
        pushToast('error', errMsg(err));
      }
    },

    setView: (view) => set({ view }),
    setSettingsSection: (settingsSection) => set({ settingsSection }),
    setModelsTab: (modelsTab) => set({ modelsTab }),
    setSidebarCollapsed: (collapsed) => {
      try {
        localStorage.setItem('somo.sidebarCollapsed', collapsed ? '1' : '0');
      } catch {
        /* ignore */
      }
      set({ sidebarCollapsed: collapsed });
    },

    setActiveSession: (id) => {
      const session = get().sessions.find((s) => s.id === id);
      if (!session) return;
      try {
        localStorage.setItem('somo.activeSession', id);
      } catch {
        /* ignore */
      }
      set({ activeSessionId: id, view: 'chat', selectedModelRef: session.modelRef || get().settings?.defaultModelRef || 'bundled:somacoder-4b' });
    },

    newSession: async (projectPath) => {
      try {
        const state = get();
        const current = state.sessions.find((s) => s.id === state.activeSessionId);
        const targetProject = projectPath || current?.projectPath || state.projects[0]?.path;
        const created = await window.somo.sessions.create({
          projectPath: targetProject,
          modelRef: state.settings?.defaultModelRef || 'bundled:somacoder-4b',
        });
        try {
          localStorage.setItem('somo.activeSession', created.id);
        } catch {
          /* ignore */
        }
        set((s) => ({
          sessions: [created, ...s.sessions],
          activeSessionId: created.id,
          selectedModelRef: created.modelRef,
          view: 'chat',
        }));
        void get().refreshProjects();
        return created;
      } catch (err) {
        pushToast('error', errMsg(err));
        return null;
      }
    },

    deleteSession: async (id) => {
      try {
        await window.somo.sessions.delete(id);
        const remaining = get().sessions.filter((s) => s.id !== id);
        let activeId = get().activeSessionId;
        if (activeId === id) {
          activeId = remaining[0]?.id ?? null;
          set({ activeSessionId: activeId, streaming: get().streaming?.sessionId === id ? null : get().streaming });
          if (activeId) {
            const next = remaining.find((s) => s.id === activeId)!;
            set({ selectedModelRef: next.modelRef, view: 'chat' });
            try {
              localStorage.setItem('somo.activeSession', activeId);
            } catch {
              /* ignore */
            }
          }
        }
        set({ sessions: remaining });
        if (!activeId) await get().newSession();
        void get().refreshProjects();
      } catch (err) {
        pushToast('error', errMsg(err));
      }
    },

    renameSession: async (id, title) => {
      const trimmed = title.trim();
      if (!trimmed) return;
      try {
        const updated = await window.somo.sessions.update(id, { title: trimmed });
        if (updated) set((s) => ({ sessions: s.sessions.map((x) => (x.id === id ? updated : x)) }));
      } catch (err) {
        pushToast('error', errMsg(err));
      }
    },

    updateSession: async (id, patch) => {
      try {
        const updated = await window.somo.sessions.update(id, patch);
        if (updated) set((s) => ({ sessions: s.sessions.map((x) => (x.id === id ? updated : x)) }));
      } catch (err) {
        pushToast('error', errMsg(err));
      }
    },

    togglePinSession: async (id) => {
      const session = get().sessions.find((s) => s.id === id);
      if (!session) return;
      try {
        await window.somo.sessions.update(id, { pinned: !session.pinned });
        await get().refreshSessions();
      } catch (err) {
        pushToast('error', errMsg(err));
      }
    },

    setSelectedModel: async (ref) => {
      const parsed = parseModelRef(ref);
      if (parsed.source === 'api') {
        const provider = get().providers.find((p) => p.id === parsed.providerId);
        if (!provider?.enabled) {
          pushToast('warning', 'This provider is disabled. Enable it in Models → API Providers.');
          return;
        }
      }
      if (parsed.source === 'web' && !get().settings?.webBridgeEnabled) {
        pushToast('warning', 'The web chat bridge is disabled. Enable it in Settings → Cloud & Web.');
        return;
      }
      set({ selectedModelRef: ref });
      const activeId = get().activeSessionId;
      if (activeId) await get().updateSession(activeId, { modelRef: ref });
    },

    updateSessionSkills: async (skills) => {
      const activeId = get().activeSessionId;
      if (activeId) await get().updateSession(activeId, { skills });
    },

    sendMessage: async (text) => {
      const trimmed = text.trim();
      if (!trimmed) return false;
      const s = get();
      if (s.streaming) {
        if (s.streaming.sessionId !== s.activeSessionId) {
          pushToast('warning', translateRaw(s.settings?.language ?? 'en', 'toast.busy'));
          return false;
        }
        return false;
      }
      let session = s.sessions.find((x) => x.id === s.activeSessionId);
      if (!session) {
        session = (await get().newSession()) || undefined;
        if (!session) return false;
      }
      const modelRef = get().selectedModelRef || session.modelRef;
      try {
        const res = await window.somo.chat.send({ sessionId: session.id, text: trimmed, modelRef });
        if (!res.ok) {
          pushToast('error', res.error || 'Could not send message.');
          return false;
        }
        if (session.modelRef !== modelRef) {
          set((st) => ({
            sessions: st.sessions.map((x) => (x.id === session!.id ? { ...x, modelRef } : x)),
          }));
        }
        return true;
      } catch (err) {
        pushToast('error', errMsg(err));
        return false;
      }
    },

    stopGeneration: async () => {
      const id = get().activeSessionId;
      if (id) {
        try {
          await window.somo.chat.abort(id);
        } catch (err) {
          pushToast('error', errMsg(err));
        }
      }
    },

    respondApproval: async (approvalId, decision, always = false) => {
      set((s) => {
        const approvals = { ...s.approvals };
        delete approvals[approvalId];
        return { approvals };
      });
      try {
        await window.somo.chat.respondApproval(approvalId, decision, always);
      } catch (err) {
        pushToast('error', errMsg(err));
      }
    },

    clearAllSessions: async () => {
      const s = get();
      if (s.streaming) {
        try {
          await window.somo.chat.abort(s.streaming.sessionId);
        } catch {
          /* ignore */
        }
      }
      try {
        await Promise.all(s.sessions.map((sess) => window.somo.sessions.delete(sess.id)));
        set({ sessions: [], activeSessionId: null, streaming: null, approvals: {} });
        await get().newSession();
        await get().refreshProjects();
        await get().refreshSessions();
        pushToast('success', translateRaw(s.settings?.language ?? 'en', 'settings.clearedToast'));
      } catch (err) {
        pushToast('error', errMsg(err));
      }
    },

    checkUpdates: async (manual = true) => {
      if (get().checkingUpdates) return;
      set({ checkingUpdates: true });
      try {
        const info = await window.somo.app.checkUpdates();
        set({ lastUpdate: info });
        if (manual && info.error) pushToast('warning', info.error);
        if (manual && !info.error && info.hasUpdate) pushToast('info', `SomoCode ${info.latestVersion} is available.`);
      } catch (err) {
        if (manual) pushToast('error', errMsg(err));
      } finally {
        set({ checkingUpdates: false });
      }
    },

    setOnboardingOpen: (open) => set({ onboardingOpen: open }),
  };
});

// Avoid a hard import cycle in store helpers: lazy import is unnecessary, we can import translate directly.
import { translate as translateRaw } from '@/i18n';
