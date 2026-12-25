import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import type { SomoApi } from '../shared/types';

function subscribe<T>(channel: string, callback: (payload: T) => void): () => void {
  const listener = (_event: IpcRendererEvent, payload: T) => callback(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

const api: SomoApi = {
  app: {
    getInfo: () => ipcRenderer.invoke('app:info'),
    getSettings: () => ipcRenderer.invoke('app:settings:get'),
    updateSettings: (patch) => ipcRenderer.invoke('app:settings:update', patch),
    resetSettings: () => ipcRenderer.invoke('app:settings:reset'),
    openExternal: (url) => ipcRenderer.invoke('app:open-external', url),
    openPath: (target) => ipcRenderer.invoke('app:open-path', target),
    showItemInFolder: (target) => ipcRenderer.invoke('app:show-item', target),
    selectDirectory: (title, defaultPath) => ipcRenderer.invoke('app:select-directory', title, defaultPath),
    selectFiles: (title, filters) => ipcRenderer.invoke('app:select-files', title, filters),
    selectSavePath: (title, defaultName, filters) => ipcRenderer.invoke('app:select-save', title, defaultName, filters),
    writeTextFile: (target, content) => ipcRenderer.invoke('app:write-text', target, content),
    exportSessions: () => ipcRenderer.invoke('app:export-sessions'),
    checkUpdates: () => ipcRenderer.invoke('app:check-updates'),
    openLogs: () => ipcRenderer.invoke('app:open-logs'),
    relaunch: () => ipcRenderer.invoke('app:relaunch'),
  },
  providers: {
    list: () => ipcRenderer.invoke('providers:list'),
    save: (provider) => ipcRenderer.invoke('providers:save', provider),
    remove: (id) => ipcRenderer.invoke('providers:remove', id),
    setKey: (id, key) => ipcRenderer.invoke('providers:set-key', id, key),
    deleteKey: (id) => ipcRenderer.invoke('providers:delete-key', id),
    test: (id, model) => ipcRenderer.invoke('providers:test', id, model),
    fetchModels: (id) => ipcRenderer.invoke('providers:fetch-models', id),
  },
  models: {
    list: () => ipcRenderer.invoke('models:list'),
    scan: (deep) => ipcRenderer.invoke('models:scan', deep),
    scanOllama: () => ipcRenderer.invoke('models:scan-ollama'),
    startRuntime: (modelRef) => ipcRenderer.invoke('models:start-runtime', modelRef),
    stopRuntime: () => ipcRenderer.invoke('models:stop-runtime'),
    runtimeStatus: () => ipcRenderer.invoke('models:runtime-status'),
    onModelsChanged: (cb) => subscribe('models:changed', cb),
    onScanProgress: (cb) => subscribe('models:scan-progress', cb),
    onOllamaStatus: (cb) => subscribe('ollama:status', cb),
    onRuntimeStatus: (cb) => subscribe('runtime:status', cb),
  },
  skills: {
    list: () => ipcRenderer.invoke('skills:list'),
    save: (input) => ipcRenderer.invoke('skills:save', input),
    delete: (id) => ipcRenderer.invoke('skills:delete', id),
    toggle: (id, enabled) => ipcRenderer.invoke('skills:toggle', id, enabled),
    importFiles: () => ipcRenderer.invoke('skills:import-files'),
    restoreBuiltins: () => ipcRenderer.invoke('skills:restore-builtins'),
    openFolder: () => ipcRenderer.invoke('skills:open-folder'),
  },
  snapshots: {
    list: (workspacePath) => ipcRenderer.invoke('snapshots:list', workspacePath),
    create: (workspacePath, label) => ipcRenderer.invoke('snapshots:create', workspacePath, label),
    compare: (id) => ipcRenderer.invoke('snapshots:compare', id),
    restore: (id) => ipcRenderer.invoke('snapshots:restore', id),
    remove: (id) => ipcRenderer.invoke('snapshots:remove', id),
    openFolder: () => ipcRenderer.invoke('snapshots:open-folder'),
  },
  sessions: {
    list: () => ipcRenderer.invoke('sessions:list'),
    get: (id) => ipcRenderer.invoke('sessions:get', id),
    create: (payload) => ipcRenderer.invoke('sessions:create', payload),
    update: (id, patch) => ipcRenderer.invoke('sessions:update', id, patch),
    delete: (id) => ipcRenderer.invoke('sessions:delete', id),
    projects: () => ipcRenderer.invoke('sessions:projects'),
    addProject: (projectPath) => ipcRenderer.invoke('sessions:add-project', projectPath),
    removeProject: (projectPath) => ipcRenderer.invoke('sessions:remove-project', projectPath),
  },
  webBridge: {
    status: () => ipcRenderer.invoke('webBridge:status'),
    openChat: () => ipcRenderer.invoke('webBridge:open'),
    test: () => ipcRenderer.invoke('webBridge:test'),
    stop: () => ipcRenderer.invoke('webBridge:stop'),
  },
  chat: {
    onEvent: (callback) => subscribe('chat:event', callback),
    send: (payload) => ipcRenderer.invoke('chat:send', payload),
    abort: (sessionId) => ipcRenderer.invoke('chat:abort', sessionId),
    respondApproval: (approvalId, decision, always) => ipcRenderer.invoke('chat:respond-approval', approvalId, decision, always),
  },
  window: {
    minimize: () => ipcRenderer.send('window:minimize'),
    toggleMaximize: () => ipcRenderer.send('window:toggle-maximize'),
    close: () => ipcRenderer.send('window:close'),
    isMaximized: () => ipcRenderer.invoke('window:is-maximized'),
    onMaximizedChange: (cb) => subscribe('window:maximized', cb),
  },
};

contextBridge.exposeInMainWorld('somo', api);
