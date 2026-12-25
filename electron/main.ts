import { app, BrowserWindow, dialog, ipcMain, Menu, shell, screen } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { APP_VERSION, BUNDLED_MODEL_ID, DEFAULT_SETTINGS, parseModelRef } from '../shared/defaults';
import type {
  AppInfo,
  ModelsPayload,
  ProviderConfig,
  SaveSkillInput,
  SessionsPatch,
  Settings,
  UpdateInfo,
} from '../shared/types';
import { SettingsStore, SecretsVault, ProviderStore } from './lib/settings';
import { ModelsService } from './lib/models';
import { LlamaRuntime } from './lib/runtime';
import { SkillsService } from './lib/skills';
import { SessionStore } from './lib/sessions';
import { AgentService } from './lib/agent';
import { SnapshotService } from './lib/snapshots';
import { WebBridgeService } from './lib/webbridge';
import { fetchProviderModels, testProviderConnection } from './lib/llm';
import {
  bundledModelPath,
  bundledRuntimeExe,
  bundledSkillsDir,
  defaultWorkspaceDir,
  ensureDir,
  logsDir,
  resourcesRoot,
  sessionsFile,
  settingsFile,
  snapshotsDir,
  userDataDir,
  userSkillsDir,
} from './lib/paths';

const UPDATE_REPO = 'freezefish-111/SomoCode';

app.setName('SomoCode');
if (process.platform === 'win32') app.setAppUserModelId('com.somocode.desktop');

let mainWindow: BrowserWindow | null = null;
let settingsStore: SettingsStore;
let vault: SecretsVault;
let providers: ProviderStore;
let models: ModelsService;
let runtime: LlamaRuntime;
let skills: SkillsService;
let sessions: SessionStore;
let snapshots: SnapshotService;
let webBridge: WebBridgeService;
let agent: AgentService;

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });
}

function sendToWindows(channel: string, payload: unknown): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(channel, payload);
  }
}

interface WindowState {
  width: number;
  height: number;
  x?: number;
  y?: number;
  maximized?: boolean;
}

function windowStatePath(): string {
  return path.join(userDataDir(), 'window-state.json');
}

function loadWindowState(): WindowState {
  try {
    const raw = JSON.parse(fs.readFileSync(windowStatePath(), 'utf8')) as WindowState;
    if (raw && raw.width >= 1000 && raw.height >= 650 && raw.width <= 6000 && raw.height <= 4000) {
      // Make sure the saved position is still on a connected display.
      if (typeof raw.x === 'number' && typeof raw.y === 'number') {
        const displays = screen.getAllDisplays();
        const visible = displays.some((d) => {
          const b = d.workArea;
          return raw.x! >= b.x - 100 && raw.x! < b.x + b.width - 100 && raw.y! >= b.y - 50 && raw.y! < b.y + b.height - 100;
        });
        if (!visible) {
          raw.x = undefined;
          raw.y = undefined;
        }
      }
      return raw;
    }
  } catch {
    /* first run */
  }
  return { width: 1400, height: 900 };
}

function saveWindowState(): void {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  try {
    const maximized = mainWindow.isMaximized();
    const bounds = maximized ? mainWindow.getNormalBounds() : mainWindow.getBounds();
    fs.writeFileSync(windowStatePath(), JSON.stringify({ ...bounds, maximized }, null, 2), 'utf8');
  } catch {
    /* ignore */
  }
}

function createWindow(): void {
  const state = loadWindowState();
  const iconPath = path.join(resourcesRoot(), 'icon.png');
  mainWindow = new BrowserWindow({
    width: state.width,
    height: state.height,
    x: state.x,
    y: state.y,
    minWidth: 1024,
    minHeight: 680,
    show: false,
    frame: false,
    backgroundColor: '#12110f',
    title: 'SomoCode',
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: false,
      webviewTag: false,
    },
  });

  Menu.setApplicationMenu(null);

  if (state.maximized) mainWindow.maximize();

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show();
  });

  mainWindow.on('maximize', () => sendToWindows('window:maximized', true));
  mainWindow.on('unmaximize', () => sendToWindows('window:maximized', false));
  mainWindow.on('resize', saveWindowState);
  mainWindow.on('move', saveWindowState);
  mainWindow.on('close', () => {
    saveWindowState();
  });
  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', (event, url) => {
    const current = mainWindow?.webContents.getURL();
    if (current && url !== current && !url.startsWith('file://') && !url.startsWith('http://localhost:5173')) {
      event.preventDefault();
      if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
    }
  });

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    void mainWindow.loadURL(devUrl);
  } else {
    void mainWindow.loadFile(path.join(__dirname, '..', '..', 'dist', 'index.html'));
  }

  if (process.env.SOMOCODE_DEVTOOLS === '1') mainWindow.webContents.openDevTools({ mode: 'detach' });
}

function normalizeBaseUrl(raw: string): string {
  let url = raw.trim().replace(/\/+$/, '');
  if (!url) throw new Error('Base URL is required.');
  if (!/^https?:\/\//i.test(url)) url = `https://${url}`;
  try {
    const parsed = new URL(url);
    if (!parsed.protocol.startsWith('http')) throw new Error('bad protocol');
  } catch {
    throw new Error('Base URL must be a valid http(s) URL.');
  }
  return url;
}

function compareVersions(a: string, b: string): number {
  const pa = a.replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  const pb = b.replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const diff = (pa[i] || 0) - (pb[i] || 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

async function checkUpdates(): Promise<UpdateInfo> {
  const base: UpdateInfo = { checkedAt: Date.now(), currentVersion: APP_VERSION, hasUpdate: false };
  try {
    const res = await fetch(`https://api.github.com/repos/${UPDATE_REPO}/releases/latest`, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'SomoCode' },
      signal: AbortSignal.timeout(8000),
    });
    if (res.status === 404) return { ...base, error: 'No releases have been published yet.' };
    if (!res.ok) return { ...base, error: `GitHub returned HTTP ${res.status}.` };
    const data = (await res.json()) as { tag_name?: string; html_url?: string; body?: string };
    const latest = (data.tag_name || '').replace(/^v/i, '');
    return {
      ...base,
      latestVersion: latest || undefined,
      hasUpdate: !!latest && compareVersions(latest, APP_VERSION) > 0,
      releaseUrl: data.html_url,
      notes: data.body?.slice(0, 2000),
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return { ...base, error: /abort|timeout/i.test(msg) ? 'Update check timed out.' : `Could not check for updates: ${msg}` };
  }
}

function registerIpc(): void {
  // ── App & settings ──────────────────────────────────────────────────────────
  ipcMain.handle('app:info', (): AppInfo => {
    const modelPath = bundledModelPath();
    let modelSizeBytes: number | undefined;
    try {
      modelSizeBytes = fs.statSync(modelPath).size;
    } catch {
      /* missing */
    }
    return {
      version: APP_VERSION,
      platform: process.platform,
      resourcesPath: resourcesRoot(),
      userDataPath: userDataDir(),
      skillsPath: userSkillsDir(),
      sessionsPath: sessionsFile(),
      snapshotsPath: snapshotsDir(),
      isPackaged: app.isPackaged,
      hasBundledRuntime: fs.existsSync(bundledRuntimeExe()),
      hasBundledModel: fs.existsSync(modelPath),
      bundledModelPath: modelPath,
      modelSizeBytes,
    };
  });

  ipcMain.handle('app:settings:get', () => settingsStore.get());

  ipcMain.handle('app:settings:update', (_e, patch: Partial<Settings>) => {
    const prev = settingsStore.get();
    const next = settingsStore.update(patch || {});
    if (prev.ollamaAutoRefreshSec !== next.ollamaAutoRefreshSec) models.restartOllamaTimer();
    if (prev.ollamaUrl !== next.ollamaUrl) void models.scanOllama(true);
    if (
      prev.runtimePath !== next.runtimePath ||
      prev.gpuLayers !== next.gpuLayers ||
      prev.threads !== next.threads ||
      prev.contextSize !== next.contextSize
    ) {
      sendToWindows('runtime:status', runtime.getStatus());
    }
    if (prev.webBridgeEnabled !== next.webBridgeEnabled) models.emitChanged();
    if (
      prev.webBridgeEnabled !== next.webBridgeEnabled ||
      prev.webBridgeUrl !== next.webBridgeUrl ||
      prev.webBridgePort !== next.webBridgePort ||
      prev.webBridgeBrowserPath !== next.webBridgeBrowserPath ||
      prev.webBridgeProfileDir !== next.webBridgeProfileDir
    ) {
      void webBridge
        .status()
        .then((status) => sendToWindows('webBridge:status', status))
        .catch(() => undefined);
    }
    return next;
  });

  ipcMain.handle('app:settings:reset', () => {
    const current = settingsStore.get();
    const next = settingsStore.update({
      ...DEFAULT_SETTINGS,
      language: current.language,
      onboardingDone: true,
      ggufDirs: [],
    });
    models.restartOllamaTimer();
    models.emitChanged();
    sendToWindows('runtime:status', runtime.getStatus());
    void webBridge
      .status()
      .then((status) => sendToWindows('webBridge:status', status))
      .catch(() => undefined);
    return next;
  });

  ipcMain.handle('app:open-external', async (_e, url: string) => {
    if (typeof url !== 'string' || !/^https?:\/\//i.test(url)) throw new Error('Only http(s) links can be opened.');
    await shell.openExternal(url);
  });
  ipcMain.handle('app:open-path', async (_e, target: string) => {
    if (typeof target !== 'string' || !target) return 'Invalid path';
    const err = await shell.openPath(target);
    return err || '';
  });
  ipcMain.handle('app:show-item', (_e, target: string) => {
    if (typeof target === 'string' && target) shell.showItemInFolder(target);
  });

  ipcMain.handle('app:select-directory', async (_e, title?: string, defaultPath?: string) => {
    const res = await dialog.showOpenDialog(mainWindow!, {
      title: title || 'Select folder',
      defaultPath: defaultPath || undefined,
      properties: ['openDirectory', 'createDirectory'],
    });
    return res.canceled || res.filePaths.length === 0 ? null : res.filePaths[0];
  });
  ipcMain.handle('app:select-files', async (_e, title?: string, filters?: Electron.FileFilter[]) => {
    const res = await dialog.showOpenDialog(mainWindow!, {
      title: title || 'Select files',
      properties: ['openFile', 'multiSelections'],
      filters: filters || [{ name: 'All files', extensions: ['*'] }],
    });
    return res.canceled ? [] : res.filePaths;
  });
  ipcMain.handle('app:select-save', async (_e, title: string, defaultName: string, filters?: Electron.FileFilter[]) => {
    const res = await dialog.showSaveDialog(mainWindow!, {
      title: title || 'Save file',
      defaultPath: path.join(app.getPath('documents'), defaultName || 'export.json'),
      filters: filters || [{ name: 'All files', extensions: ['*'] }],
    });
    return res.canceled || !res.filePath ? null : res.filePath;
  });
  ipcMain.handle('app:write-text', async (_e, target: string, content: string) => {
    try {
      fs.writeFileSync(target, content, 'utf8');
      return true;
    } catch (err) {
      console.error('[app] write-text failed', err);
      return false;
    }
  });
  ipcMain.handle('app:export-sessions', async () => {
    const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const res = await dialog.showSaveDialog(mainWindow!, {
      title: 'Export sessions',
      defaultPath: path.join(app.getPath('documents'), `SomoCode-sessions-${stamp}.json`),
      filters: [{ name: 'JSON', extensions: ['json'] }],
    });
    if (res.canceled || !res.filePath) return null;
    fs.writeFileSync(res.filePath, sessions.exportJson(), 'utf8');
    return res.filePath;
  });
  ipcMain.handle('app:check-updates', () => checkUpdates());
  ipcMain.handle('app:open-logs', async () => {
    await shell.openPath(logsDir());
  });

  // ── Workspace snapshots ────────────────────────────────────────────────────
  ipcMain.handle('snapshots:list', (_e, workspacePath: string) => snapshots.list(String(workspacePath || '')));
  ipcMain.handle('snapshots:create', (_e, workspacePath: string, label?: string) => snapshots.create(String(workspacePath || ''), label));
  ipcMain.handle('snapshots:compare', (_e, id: string) => snapshots.compare(String(id || '')));
  ipcMain.handle('snapshots:restore', (_e, id: string) => snapshots.restore(String(id || '')));
  ipcMain.handle('snapshots:remove', (_e, id: string) => snapshots.remove(String(id || '')));
  ipcMain.handle('snapshots:open-folder', async () => {
    await shell.openPath(snapshotsDir());
  });
  ipcMain.handle('app:relaunch', () => {
    runtime.forceKillSync();
    app.relaunch();
    app.exit(0);
  });

  // ── Providers & secrets ─────────────────────────────────────────────────────
  ipcMain.handle('providers:list', () => providers.list(true));
  ipcMain.handle('providers:save', (_e, input: ProviderConfig) => {
    const payload: ProviderConfig = {
      ...input,
      name: (input.name || '').trim() || 'Custom Provider',
      baseUrl: normalizeBaseUrl(input.baseUrl || ''),
      models: Array.from(new Set((input.models || []).map((m) => m.trim()).filter(Boolean))),
    };
    const saved = providers.upsert(payload);
    models.emitChanged();
    return saved;
  });
  ipcMain.handle('providers:remove', (_e, id: string) => {
    providers.remove(id);
    models.emitChanged();
  });
  ipcMain.handle('providers:set-key', (_e, id: string, key: string) => {
    providers.setKey(id, String(key || ''));
    models.emitChanged();
    return { hasKey: providers.hasKey(id) };
  });
  ipcMain.handle('providers:delete-key', (_e, id: string) => {
    providers.deleteKey(id);
    models.emitChanged();
  });
  ipcMain.handle('providers:test', async (_e, id: string, model?: string) => {
    const provider = providers.get(id);
    if (!provider) return { ok: false, message: 'Provider not found.' };
    const key = providers.getKey(id) || undefined;
    const chosen = model || provider.models[0];
    if (!provider.models.length && !chosen) return { ok: false, message: 'Add at least one model name first.' };
    return testProviderConnection({ kind: provider.kind, baseUrl: provider.baseUrl, apiKey: key, model: chosen });
  });
  ipcMain.handle('providers:fetch-models', async (_e, id: string) => {
    const provider = providers.get(id);
    if (!provider) throw new Error('Provider not found.');
    const list = await fetchProviderModels({
      kind: provider.kind,
      baseUrl: provider.baseUrl,
      apiKey: providers.getKey(id) || undefined,
    });
    providers.upsert({ ...provider, availableModels: list.slice(0, 500) });
    return list;
  });

  // ── Models & runtime ────────────────────────────────────────────────────────
  const payload = (): ModelsPayload => ({ models: models.list(), ollama: models.getOllamaStatus(), progress: models.getProgress() });
  ipcMain.handle('models:list', () => ({ ...payload(), runtime: runtime.getStatus() }));
  ipcMain.handle('models:scan', async (_e, deep?: boolean) => {
    await models.scanAll({ deep: deep ?? settingsStore.get().deepScanOnStartup });
    return payload();
  });
  ipcMain.handle('models:scan-ollama', () => models.scanOllama(true));
  ipcMain.handle('models:start-runtime', async (_e, ref: string) => {
    try {
      const parsed = parseModelRef(ref);
      let modelPath: string | undefined;
      if (parsed.source === 'bundled') modelPath = bundledModelPath();
      else if (parsed.source === 'gguf') modelPath = parsed.path;
      else return { ok: false, status: runtime.getStatus(), error: 'This model does not use the local llama.cpp runtime.' };
      if (!fs.existsSync(modelPath)) return { ok: false, status: runtime.getStatus(), error: `Model file not found: ${modelPath}` };
      const status = await runtime.ensure(ref, modelPath);
      return { ok: true, status };
    } catch (err) {
      return { ok: false, status: runtime.getStatus(), error: err instanceof Error ? err.message : String(err) };
    }
  });
  ipcMain.handle('models:stop-runtime', () => runtime.stop());
  ipcMain.handle('models:runtime-status', () => runtime.getStatus());

  // ── Skills ──────────────────────────────────────────────────────────────────
  ipcMain.handle('skills:list', () => skills.list());
  ipcMain.handle('skills:save', (_e, input: SaveSkillInput) => {
    if (!input || !input.name || !input.name.trim()) throw new Error('Skill name is required.');
    return skills.save(input);
  });
  ipcMain.handle('skills:delete', (_e, id: string) => skills.delete(id));
  ipcMain.handle('skills:toggle', (_e, id: string, enabled: boolean) => skills.toggle(id, !!enabled));
  ipcMain.handle('skills:import-files', async () => {
    const res = await dialog.showOpenDialog(mainWindow!, {
      title: 'Import skills',
      properties: ['openFile', 'multiSelections'],
      filters: [
        { name: 'Skill files (Markdown)', extensions: ['md', 'markdown', 'txt'] },
        { name: 'All files', extensions: ['*'] },
      ],
    });
    if (res.canceled) return [];
    return skills.importFiles(res.filePaths);
  });
  ipcMain.handle('skills:restore-builtins', () => skills.restoreBuiltins());
  ipcMain.handle('skills:open-folder', async () => {
    await shell.openPath(userSkillsDir());
  });

  // ── Sessions ────────────────────────────────────────────────────────────────
  ipcMain.handle('sessions:list', () => sessions.list());
  ipcMain.handle('sessions:get', (_e, id: string) => sessions.get(id));
  ipcMain.handle('sessions:create', (_e, input) => {
    const s = settingsStore.get();
    return sessions.create(input || {}, { modelRef: s.defaultModelRef, defaultSkills: null });
  });
  ipcMain.handle('sessions:update', (_e, id: string, patch: SessionsPatch) => sessions.update(id, patch || {}));
  ipcMain.handle('sessions:delete', (_e, id: string) => {
    agent.abort(id);
    sessions.delete(id);
  });
  ipcMain.handle('sessions:projects', () => sessions.listProjects());
  ipcMain.handle('sessions:add-project', (_e, projectPath: string) => {
    if (typeof projectPath !== 'string' || !projectPath.trim()) throw new Error('Invalid project path.');
    const resolved = path.resolve(projectPath);
    if (!fs.existsSync(resolved) || !fs.statSync(resolved).isDirectory()) throw new Error('Folder does not exist.');
    sessions.touchProject(resolved);
    return sessions.listProjects();
  });
  ipcMain.handle('sessions:remove-project', (_e, projectPath: string) => {
    sessions.removeProject(projectPath);
    return sessions.listProjects();
  });

  // ── Web chat bridge (EAgent-style browser automation) ───────────────────────
  ipcMain.handle('webBridge:status', () => webBridge.status());
  ipcMain.handle('webBridge:open', () => webBridge.openChat());
  ipcMain.handle('webBridge:test', () => webBridge.test());
  ipcMain.handle('webBridge:stop', () => webBridge.stop());

  // ── Chat / agent ────────────────────────────────────────────────────────────
  ipcMain.handle('chat:send', (_e, msg) => agent.send(msg));
  ipcMain.handle('chat:abort', (_e, sessionId: string) => agent.abort(sessionId));
  ipcMain.handle('chat:respond-approval', (_e, approvalId: string, decision: 'allow' | 'deny', always?: boolean) => {
    agent.respondApproval(approvalId, decision, !!always);
  });

  // ── Window controls ─────────────────────────────────────────────────────────
  ipcMain.on('window:minimize', () => mainWindow?.minimize());
  ipcMain.on('window:toggle-maximize', () => {
    if (!mainWindow) return;
    if (mainWindow.isMaximized()) mainWindow.unmaximize();
    else mainWindow.maximize();
  });
  ipcMain.on('window:close', () => mainWindow?.close());
  ipcMain.handle('window:is-maximized', () => !!mainWindow?.isMaximized());
}

app.whenReady().then(() => {
  settingsStore = new SettingsStore();
  vault = new SecretsVault();
  providers = new ProviderStore(vault);
  runtime = new LlamaRuntime(settingsStore, (channel, data) => sendToWindows(channel, data));
  models = new ModelsService(settingsStore, providers, (channel, data) => sendToWindows(channel, data));
  skills = new SkillsService();
  sessions = new SessionStore();
  snapshots = new SnapshotService();
  webBridge = new WebBridgeService(settingsStore, (status) => sendToWindows('webBridge:status', status));
  agent = new AgentService(settingsStore, providers, models, skills, sessions, runtime, snapshots, webBridge, (channel, data) => sendToWindows(channel, data));

  ensureDir(defaultWorkspaceDir());
  registerIpc();
  createWindow();

  const s = settingsStore.get();
  models.startTimers();
  if (s.scanOnStartup) {
    setTimeout(() => {
      void models.scanAll({ deep: s.deepScanOnStartup });
    }, 600);
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

let cleanedUp = false;
app.on('before-quit', () => {
  if (cleanedUp) return;
  cleanedUp = true;
  try {
    agent?.shutdown();
    models?.stop();
    runtime?.forceKillSync();
    webBridge?.shutdownSync();
  } catch (err) {
    console.error('[app] cleanup error', err);
  }
});

app.on('window-all-closed', () => {
  app.quit();
});
