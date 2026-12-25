import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cloud,
  Cpu,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FolderOpen,
  FolderPlus,
  Globe,
  HardDrive,
  KeyRound,
  MessageSquare,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Server,
  ShieldCheck,
  Square,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import type { ModelInfo, ProviderConfig } from '@shared/types';
import { BUNDLED_MODEL_ID, formatBytes, formatParams } from '@shared/defaults';
import { useAppStore } from '@/store/useAppStore';
import { useT } from '@/hooks/useT';
import { cx, shortPath } from '@/utils';
import { ConfirmDialog, Modal, Segmented, Spinner, Switch, Tag } from '@/components/ui';
import { LogoMark } from '@/components/Logo';

const errMsg = (err: unknown): string => (err instanceof Error ? err.message : String(err));

function isLocalUrl(url: string): boolean {
  return /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(?::|\/|$)/i.test(url);
}

function providerLabel(kind: ProviderConfig['kind']): string {
  return kind === 'anthropic' ? 'Anthropic Messages API' : 'OpenAI-compatible';
}

/* ────────────────────────────── Local models ────────────────────────────── */

function LocalModels() {
  const t = useT();
  const models = useAppStore((s) => s.models);
  const ollama = useAppStore((s) => s.ollama);
  const runtime = useAppStore((s) => s.runtime);
  const scan = useAppStore((s) => s.scanProgress);
  const scanning = useAppStore((s) => s.scanning);
  const settings = useAppStore((s) => s.settings);
  const activeSessionId = useAppStore((s) => s.activeSessionId);
  const streaming = useAppStore((s) => s.streaming);
  const scanModels = useAppStore((s) => s.scanModels);
  const scanOllamaOnly = useAppStore((s) => s.scanOllamaOnly);
  const setSelectedModel = useAppStore((s) => s.setSelectedModel);
  const setView = useAppStore((s) => s.setView);
  const newSession = useAppStore((s) => s.newSession);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const pushToast = useAppStore((s) => s.pushToast);

  const [loadingId, setLoadingId] = useState<string | null>(null);

  const bundled = models.find((m) => m.source === 'bundled') || null;
  const ggufs = useMemo(() => models.filter((m) => m.source === 'gguf'), [models]);
  const ollamaModels = useMemo(() => models.filter((m) => m.source === 'ollama'), [models]);
  const webModels = useMemo(() => models.filter((m) => m.source === 'web'), [models]);
  const setSettingsSection = useAppStore((s) => s.setSettingsSection);

  const runtimeRunningHere = (id: string) => runtime.status === 'running' && runtime.modelId === id;
  const runtimeStartingHere = (id: string) => (runtime.status === 'starting' && runtime.modelId === id) || loadingId === id;

  const loadModel = async (model: ModelInfo) => {
    if (loadingId) return;
    setLoadingId(model.id);
    try {
      const res = await window.somo.models.startRuntime(model.id);
      if (res.ok) pushToast('success', t('models.toastLoaded', { model: model.name }));
      else pushToast('error', t('models.toastLoadFailed', { error: res.error || 'Unknown error' }));
    } catch (err) {
      pushToast('error', t('models.toastLoadFailed', { error: errMsg(err) }));
    } finally {
      setLoadingId(null);
    }
  };

  const unload = async () => {
    try {
      await window.somo.models.stopRuntime();
      pushToast('info', t('models.toastStopped'));
    } catch (err) {
      pushToast('error', errMsg(err));
    }
  };

  const chatWith = async (model: ModelInfo) => {
    if (streaming) {
      pushToast('warning', t('toast.busy'));
      return;
    }
    await setSelectedModel(model.id);
    setView('chat');
    if (!activeSessionId) await newSession();
  };

  const addFolder = async () => {
    const dir = await window.somo.app.selectDirectory(t('models.ggufAddFolder'));
    if (!dir || !settings) return;
    const exists = settings.ggufDirs.some((d) => d.toLowerCase() === dir.toLowerCase());
    const next = exists ? settings.ggufDirs : [...settings.ggufDirs, dir];
    if (!exists) await updateSettings({ ggufDirs: next });
    await scanModels(false);
    pushToast('success', t('models.toastScanDone'));
  };

  const removeFolder = async (dir: string) => {
    if (!settings) return;
    await updateSettings({ ggufDirs: settings.ggufDirs.filter((d) => d !== dir) });
    await scanModels(false);
  };

  const progressPct =
    scan.phase === 'deep' || scan.phase === 'quick' ? Math.min(95, 12 + (scan.dirsScanned % 60)) : scan.phase === 'done' ? 100 : 0;

  return (
    <div className="models-local">
      {/* Bundled model */}
      <section className="panel bundled-card">
        <div className="bundled-glow" aria-hidden="true" />
        <div className="bundled-head">
          <div className="bundled-mark">
            <LogoMark size={46} />
          </div>
          <div className="bundled-title-wrap">
            <div className="bundled-title-row">
              <h2 className="bundled-title">{t('models.bundledName')}</h2>
              <Tag tone="accent">{t('models.bundledBadge')}</Tag>
              {runtimeRunningHere(BUNDLED_MODEL_ID) && (
                <Tag tone="green">
                  <span className="tag-dot" />
                  {t('models.runtimeReady', { port: runtime.port ?? '' })}
                </Tag>
              )}
            </div>
            <p className="bundled-desc">{t('models.bundledDesc')}</p>
          </div>
          <div className="bundled-actions">
            {runtimeRunningHere(BUNDLED_MODEL_ID) ? (
              <>
                <button type="button" className="btn btn-primary" onClick={() => void chatWith({ id: BUNDLED_MODEL_ID } as ModelInfo)}>
                  <MessageSquare size={15} />
                  {t('models.bundledChat')}
                </button>
                <button type="button" className="btn btn-secondary" onClick={() => void unload()}>
                  <Square size={13} />
                  {t('models.bundledUnload')}
                </button>
              </>
            ) : (
              <button
                type="button"
                className="btn btn-primary"
                disabled={!bundled || runtimeStartingHere(BUNDLED_MODEL_ID) || runtime.status === 'starting'}
                onClick={() => bundled && void loadModel(bundled)}
              >
                {runtimeStartingHere(BUNDLED_MODEL_ID) ? <Spinner size={15} /> : <Play size={14} fill="currentColor" />}
                {runtimeStartingHere(BUNDLED_MODEL_ID) ? t('models.runtimeStarting') : t('models.bundledLoad')}
              </button>
            )}
          </div>
        </div>

        <div className="bundled-stats">
          <div className="stat">
            <span className="stat-label">{t('models.statParams')}</span>
            <span className="stat-value">{formatParams(bundled?.parameterCount ?? 4_000_000_000)}</span>
          </div>
          <div className="stat">
            <span className="stat-label">{t('models.statContext')}</span>
            <span className="stat-value">{(bundled?.contextLength ?? 262144).toLocaleString('en-US')}</span>
          </div>
          <div className="stat">
            <span className="stat-label">{t('models.statQuant')}</span>
            <span className="stat-value">{bundled?.quantization || 'Q4_K_M'}</span>
          </div>
          <div className="stat">
            <span className="stat-label">{t('models.statSize')}</span>
            <span className="stat-value">{formatBytes(bundled?.sizeBytes ?? 2740937888)}</span>
          </div>
          <div className="stat stat-wide">
            <span className="stat-label">{t('models.runtime')}</span>
            <span className="stat-value stat-runtime">
              <span className={cx('runtime-dot', runtime.status === 'running' && 'is-on', runtime.status === 'starting' && 'is-loading', runtime.status === 'error' && 'is-error')} />
              {runtime.status === 'running'
                ? t('models.runtimeReady', { port: runtime.port ?? '' })
                : runtime.status === 'starting'
                  ? t('models.runtimeStarting')
                  : runtime.status === 'error'
                    ? t('nav.runtimeError')
                    : t('models.runtimeStopped')}
            </span>
          </div>
        </div>

        <div className="bundled-foot">
          <span className="bundled-base">{t('models.baseNote')}</span>
        </div>

        {!runtime.binaryAvailable && (
          <div className="inline-warning">
            <AlertTriangle size={15} />
            <span>{t('models.runtimeMissing')}</span>
          </div>
        )}
        {runtime.status === 'error' && runtime.error && (
          <div className="inline-warning inline-warning-error">
            <AlertTriangle size={15} />
            <pre>{runtime.error}</pre>
          </div>
        )}
      </section>

      {/* Ollama */}
      <section className="panel">
        <div className="panel-head">
          <div className="panel-head-left">
            <span className="panel-icon panel-icon-teal">
              <Cpu size={18} />
            </span>
            <div>
              <div className="panel-title-row">
                <h3 className="panel-title">{t('models.ollamaTitle')}</h3>
                {ollama.reachable ? (
                  <Tag tone="green">{t('models.ollamaDetected', { v: ollama.version ? ` v${ollama.version}` : '' })}</Tag>
                ) : (
                  <Tag tone="neutral">{t('models.ollamaNotDetected')}</Tag>
                )}
              </div>
              <p className="panel-desc">{t('models.ollamaDesc')}</p>
            </div>
          </div>
          <div className="panel-head-actions">
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => void scanOllamaOnly()} disabled={ollama.scanning}>
              {ollama.scanning ? <Spinner size={14} /> : <RefreshCw size={14} />}
              {t('common.refresh')}
            </button>
          </div>
        </div>

        <div className="endpoint-row">
          <span className="endpoint-label">{t('models.ollamaEndpoint')}</span>
          <code className="endpoint-value">{ollama.url || settings?.ollamaUrl || 'http://127.0.0.1:11434'}</code>
          <span className="endpoint-spacer" />
          {ollama.lastScanAt && (
            <span className="endpoint-time">
              {new Date(ollama.lastScanAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
            </span>
          )}
        </div>

        {!ollama.reachable && ollama.lastScanAt && !ollama.scanning && (
          <div className="ollama-empty">
            <div className="ollama-empty-icon">
              <Server size={22} />
            </div>
            <div className="ollama-empty-text">
              <div className="ollama-empty-title">{t('models.ollamaEmptyTitle')}</div>
              <div className="ollama-empty-desc">
                {t('models.ollamaEmptyDesc')}
                {ollama.error ? ` (${ollama.error})` : ''}
              </div>
              <div className="ollama-empty-hint">{t('models.ollamaErrHint')}</div>
            </div>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => void window.somo.app.openExternal('https://ollama.com/download')}>
              <ExternalLink size={13} />
              {t('models.ollamaGet')}
            </button>
          </div>
        )}

        {ollama.reachable && ollamaModels.length === 0 && (
          <div className="empty-line">{t('models.ggufEmptyTitle')}</div>
        )}

        {ollamaModels.length > 0 && (
          <div className="model-list">
            {ollamaModels.map((m) => (
              <div key={m.id} className="model-row">
                <span className="model-row-icon src-ollama">
                  <Cpu size={16} />
                </span>
                <div className="model-row-text">
                  <div className="model-row-name">{m.name}</div>
                  <div className="model-row-meta">{[m.architecture, formatParams(m.parameterCount), m.quantization].filter(Boolean).join(' · ') || 'Ollama model'}</div>
                </div>
                {m.sizeBytes ? <span className="model-row-size">{formatBytes(m.sizeBytes)}</span> : null}
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => void chatWith(m)}>
                  <MessageSquare size={14} />
                  {t('models.chat')}
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Web chat bridge models */}
      {webModels.length > 0 && (
        <section className="panel">
          <div className="panel-head">
            <div className="panel-head-left">
              <span className="panel-icon panel-icon-teal">
                <Globe size={18} />
              </span>
              <div>
                <div className="panel-title-row">
                  <h3 className="panel-title">{t('settings.webTitle')}</h3>
                </div>
                <p className="panel-desc">{t('settings.webIntro')}</p>
              </div>
            </div>
            <div className="panel-head-actions">
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => {
                  setSettingsSection('backends');
                  setView('settings');
                }}
              >
                {t('nav.settings')}
              </button>
            </div>
          </div>
          <div className="model-list">
            {webModels.map((m) => (
              <div key={m.id} className="model-row">
                <span className="model-row-icon src-web">
                  <Globe size={16} />
                </span>
                <div className="model-row-text">
                  <div className="model-row-name">{m.name}</div>
                  <div className="model-row-meta">{[m.providerName, m.contextLength ? `${m.contextLength} ctx` : ''].filter(Boolean).join(' · ') || 'Web chat'}</div>
                </div>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => void chatWith(m)}>
                  <MessageSquare size={14} />
                  {t('models.chat')}
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* GGUF files */}
      <section className="panel">
        <div className="panel-head">
          <div className="panel-head-left">
            <span className="panel-icon panel-icon-amber">
              <HardDrive size={18} />
            </span>
            <div>
              <div className="panel-title-row">
                <h3 className="panel-title">{t('models.ggufTitle')}</h3>
                <Tag tone="neutral">{t('models.scanFound', { count: ggufs.length })}</Tag>
              </div>
              <p className="panel-desc">{t('models.ggufDesc')}</p>
            </div>
          </div>
          <div className="panel-head-actions">
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => void addFolder()}>
              <FolderPlus size={14} />
              {t('models.ggufAddFolder')}
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => void scanModels(true)} disabled={scanning}>
              {scanning ? <Spinner size={14} /> : <RefreshCw size={14} />}
              {scanning ? t('models.scanning') : t('models.rescan')}
            </button>
          </div>
        </div>

        {settings && settings.ggufDirs.length > 0 && (
          <div className="dir-chips">
            {settings.ggufDirs.map((dir) => (
              <span key={dir} className="dir-chip" title={dir}>
                <FolderOpen size={13} />
                <span className="dir-chip-text">{shortPath(dir, 46)}</span>
                <button type="button" className="dir-chip-x" onClick={() => void removeFolder(dir)} aria-label={t('common.remove')}>
                  <X size={12} />
                </button>
              </span>
            ))}
          </div>
        )}

        {settings && !settings.deepScanOnStartup && <div className="inline-note">{t('models.ggufDeepOff')}</div>}

        {(scan.phase === 'quick' || scan.phase === 'deep') && (
          <div className="scan-progress">
            <div className="scan-progress-head">
              <span className="scan-progress-label">
                <Spinner size={13} />
                {t('models.ggufScanning')}
              </span>
              <span className="scan-progress-meta">
                {t('models.scanDirs', { count: scan.dirsScanned })} · {t('models.scanFound', { count: scan.ggufFound })}
              </span>
            </div>
            <div className="scan-bar">
              <span style={{ width: `${progressPct}%` }} className={scan.phase === 'deep' ? 'is-indeterminate' : ''} />
            </div>
            {scan.currentPath && <div className="scan-current">{shortPath(scan.currentPath, 80)}</div>}
          </div>
        )}

        {ggufs.length === 0 ? (
          <div className="gguf-empty">
            <div className="ollama-empty-icon">
              <HardDrive size={22} />
            </div>
            <div className="ollama-empty-text">
              <div className="ollama-empty-title">{t('models.ggufEmptyTitle')}</div>
              <div className="ollama-empty-desc">{t('models.ggufEmptyDesc')}</div>
            </div>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => void addFolder()}>
              <FolderPlus size={14} />
              {t('models.ggufAddFolder')}
            </button>
          </div>
        ) : (
          <div className="model-list">
            {ggufs.map((m) => {
              const loaded = runtimeRunningHere(m.id);
              const loading = runtimeStartingHere(m.id);
              return (
                <div key={m.id} className={cx('model-row', loaded && 'is-loaded')}>
                  <span className="model-row-icon src-gguf">
                    <HardDrive size={16} />
                  </span>
                  <div className="model-row-text">
                    <div className="model-row-name">
                      {m.name}
                      {loaded && (
                        <Tag tone="green">
                          <span className="tag-dot" />
                          {t('models.ggufLoaded')}
                        </Tag>
                      )}
                    </div>
                    <div className="model-row-meta">{[m.architecture, formatParams(m.parameterCount), m.quantization].filter(Boolean).join(' · ') || 'GGUF'}</div>
                    {m.path && (
                      <div className="model-row-path" title={m.path}>
                        {shortPath(m.path, 72)}
                      </div>
                    )}
                  </div>
                  {m.sizeBytes ? <span className="model-row-size">{formatBytes(m.sizeBytes)}</span> : null}
                  {loaded ? (
                    <>
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => void chatWith(m)}>
                        <MessageSquare size={14} />
                        {t('models.chat')}
                      </button>
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => void unload()}>
                        <Square size={12} />
                        {t('models.ggufUnload')}
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={loading || runtime.status === 'starting' || !runtime.binaryAvailable}
                      onClick={() => void loadModel(m)}
                    >
                      {loading ? <Spinner size={14} /> : <Download size={14} />}
                      {loading ? t('models.ggufLoading') : t('models.ggufLoad')}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}

/* ────────────────────────────── API providers ────────────────────────────── */

function ProviderModal({ provider, isNew, onClose }: { provider: ProviderConfig | null; isNew: boolean; onClose: () => void }) {
  const t = useT();
  const refreshProviders = useAppStore((s) => s.refreshProviders);
  const pushToast = useAppStore((s) => s.pushToast);

  const [name, setName] = useState(provider?.name || '');
  const [kind, setKind] = useState<ProviderConfig['kind']>(provider?.kind || 'openai');
  const [baseUrl, setBaseUrl] = useState(provider?.baseUrl || 'https://');
  const [models, setModels] = useState<string[]>(provider?.models || []);
  const [draft, setDraft] = useState('');
  const [enabled, setEnabled] = useState(provider?.enabled ?? true);
  const [apiKey, setApiKey] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [hasKey, setHasKey] = useState(!!provider?.hasKey);
  const [available, setAvailable] = useState<string[]>(provider?.availableModels || []);
  const [savedId, setSavedId] = useState<string | null>(provider && !isNew ? provider.id : null);
  const [saving, setSaving] = useState(false);
  const [fetching, setFetching] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string; latencyMs?: number } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const addModels = (raw: string) => {
    const parts = raw
      .split(/[,\n]/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (parts.length === 0) return;
    setModels((cur) => Array.from(new Set([...cur, ...parts])));
    setDraft('');
  };

  const removeModel = (m: string) => setModels((cur) => cur.filter((x) => x !== m));

  const persist = async (quiet = false): Promise<string | null> => {
    const trimmedName = name.trim();
    const url = baseUrl.trim();
    if (!trimmedName) {
      pushToast('warning', `${t('models.apiName')}: ${t('models.apiNamePlaceholder')}`);
      return null;
    }
    if (!url || url === 'https://' || url === 'http://') {
      pushToast('warning', `${t('models.apiBaseUrl')}: ${t('models.apiBaseUrlHint')}`);
      return null;
    }
    const id = savedId || provider?.id || `custom-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    const payload: ProviderConfig = {
      id,
      name: trimmedName,
      kind,
      baseUrl: url,
      models,
      enabled,
      builtin: provider?.builtin ?? false,
      docsUrl: provider?.docsUrl,
      keyUrl: provider?.keyUrl,
      description: provider?.description,
      availableModels: available.length ? available : undefined,
    };
    await window.somo.providers.save(payload);
    if (apiKey.trim()) {
      await window.somo.providers.setKey(id, apiKey.trim());
      setHasKey(true);
      setApiKey('');
      if (!quiet) pushToast('success', t('models.apiKeySavedToast'));
    }
    setSavedId(id);
    await refreshProviders();
    return id;
  };

  const save = async () => {
    if (saving) return;
    setSaving(true);
    try {
      const id = await persist(true);
      if (id) {
        pushToast('success', t('models.apiSavedToast'));
        onClose();
      }
    } catch (err) {
      pushToast('error', errMsg(err));
    } finally {
      setSaving(false);
    }
  };

  const fetchModels = async () => {
    if (fetching) return;
    setFetching(true);
    try {
      const id = await persist(true);
      if (!id) return;
      const list = await window.somo.providers.fetchModels(id);
      setAvailable(list);
      await refreshProviders();
      pushToast('success', t('models.apiFetchSuccess', { count: list.length }));
    } catch (err) {
      pushToast('error', t('models.apiFetchFail', { error: errMsg(err) }));
    } finally {
      setFetching(false);
    }
  };

  const test = async () => {
    if (testing) return;
    if (models.length === 0) {
      pushToast('warning', t('models.apiTestNeedModels'));
      return;
    }
    setTesting(true);
    setTestResult(null);
    try {
      const id = await persist(true);
      if (!id) return;
      const res = await window.somo.providers.test(id, models[0]);
      setTestResult(res);
    } catch (err) {
      setTestResult({ ok: false, message: errMsg(err) });
    } finally {
      setTesting(false);
    }
  };

  const removeKey = async () => {
    if (!savedId) {
      setApiKey('');
      setHasKey(false);
      return;
    }
    try {
      await window.somo.providers.deleteKey(savedId);
      setHasKey(false);
      setApiKey('');
      await refreshProviders();
      pushToast('success', t('models.apiKeyRemovedToast'));
    } catch (err) {
      pushToast('error', errMsg(err));
    }
  };

  const removeProvider = async () => {
    if (!savedId) return;
    try {
      await window.somo.providers.remove(savedId);
      await refreshProviders();
      pushToast('success', t('models.apiRemovedToast'));
      setConfirmDelete(false);
      onClose();
    } catch (err) {
      pushToast('error', errMsg(err));
    }
  };

  const inactiveAvailable = available.filter((m) => !models.includes(m)).slice(0, 120);
  const localEndpoint = isLocalUrl(baseUrl);

  return (
    <>
      <Modal
        open
        onClose={onClose}
        size="lg"
        title={isNew ? t('models.apiModalAdd') : `${t('models.apiModalEdit')} · ${provider?.name || ''}`}
        subtitle={provider?.description || t('models.apiDesc')}
        footer={
          <div className="provider-modal-foot">
            {savedId && !provider?.builtin ? (
              <button type="button" className="btn btn-ghost btn-danger-text" onClick={() => setConfirmDelete(true)}>
                <Trash2 size={14} />
                {t('models.apiDeleteProvider')}
              </button>
            ) : (
              <span />
            )}
            <div className="provider-modal-foot-right">
              <button type="button" className="btn btn-ghost" onClick={onClose}>
                {t('common.cancel')}
              </button>
              <button type="button" className="btn btn-primary" onClick={() => void save()} disabled={saving}>
                {saving ? <Spinner size={14} /> : <CheckCircle2 size={15} />}
                {t('models.apiSaveProvider')}
              </button>
            </div>
          </div>
        }
      >
        <div className="form-grid">
          <div className="form-row">
            <label className="form-label" htmlFor="prov-name">
              {t('models.apiName')}
            </label>
            <input
              id="prov-name"
              className="input"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t('models.apiNamePlaceholder')}
              spellCheck={false}
            />
          </div>

          <div className="form-two">
            <div className="form-row">
              <label className="form-label" htmlFor="prov-kind">
                {t('models.apiKind')}
              </label>
              <select id="prov-kind" className="select" value={kind} onChange={(e) => setKind(e.target.value as ProviderConfig['kind'])}>
                <option value="openai">{t('models.apiKindOpenai')}</option>
                <option value="anthropic">{t('models.apiKindAnthropic')}</option>
              </select>
            </div>
            <div className="form-row">
              <label className="form-label">{t('common.active')}</label>
              <div className="switch-row-inline">
                <Switch checked={enabled} onChange={setEnabled} ariaLabel={t('common.enabled')} />
                <span className="muted">{enabled ? t('common.enabled') : t('common.disabled')}</span>
              </div>
            </div>
          </div>

          <div className="form-row">
            <label className="form-label" htmlFor="prov-url">
              {t('models.apiBaseUrl')}
            </label>
            <input
              id="prov-url"
              className="input input-mono"
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              placeholder="https://api.example.com/v1"
              spellCheck={false}
            />
            <div className="form-hint">{t('models.apiBaseUrlHint')}</div>
          </div>

          <div className="form-row">
            <div className="form-label-row">
              <label className="form-label" htmlFor="prov-key">
                {t('models.apiKey')}
              </label>
              {localEndpoint && <Tag tone="blue">{t('models.apiLocalNoKey')}</Tag>}
            </div>
            <div className="key-input-row">
              <div className="key-input-wrap">
                <KeyRound size={15} className="key-input-icon" />
                <input
                  id="prov-key"
                  className="input input-key"
                  type={showKey ? 'text' : 'password'}
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  placeholder={hasKey ? t('models.apiKeyStored') : t('models.apiKeyPlaceholder')}
                  autoComplete="off"
                  spellCheck={false}
                />
                <button type="button" className="key-eye" onClick={() => setShowKey((v) => !v)} aria-label={showKey ? 'Hide' : 'Show'}>
                  {showKey ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </div>
              {hasKey && (
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => void removeKey()}>
                  {t('models.apiKeyRemove')}
                </button>
              )}
            </div>
            <div className="form-hint key-hint">
              <ShieldCheck size={13} />
              {t('models.apiEncryptedNote')}
            </div>
          </div>

          <div className="form-row">
            <div className="form-label-row">
              <label className="form-label" htmlFor="prov-models">
                {t('models.apiModelsLabel')}
              </label>
              <span className="form-hint-inline">{t('models.apiModelsHint')}</span>
            </div>
            <div className="model-tags-input" onClick={() => document.getElementById('prov-models')?.focus()}>
              {models.map((m) => (
                <span key={m} className="model-tag">
                  <span>{m}</span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      removeModel(m);
                    }}
                    aria-label={`Remove ${m}`}
                  >
                    <X size={11} />
                  </button>
                </span>
              ))}
              <input
                id="prov-models"
                className="model-tags-field"
                value={draft}
                onChange={(e) => {
                  const v = e.target.value;
                  if (v.includes(',')) addModels(v);
                  else setDraft(v);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addModels(draft);
                  } else if (e.key === 'Backspace' && !draft && models.length > 0) {
                    removeModel(models[models.length - 1]);
                  }
                }}
                onBlur={() => draft.trim() && addModels(draft)}
                placeholder={t('models.apiAddModelPlaceholder')}
                spellCheck={false}
              />
            </div>
          </div>

          <div className="form-row">
            <div className="provider-tools-row">
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => void fetchModels()} disabled={fetching}>
                {fetching ? <Spinner size={14} /> : <Download size={14} />}
                {fetching ? t('models.apiFetching') : t('models.apiFetch')}
              </button>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => void test()} disabled={testing || models.length === 0}>
                {testing ? <Spinner size={14} /> : <Zap size={14} />}
                {testing ? t('common.testing') : t('models.apiTestConnection')}
              </button>
              {provider?.keyUrl && (
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => void window.somo.app.openExternal(provider.keyUrl!)}>
                  <ExternalLink size={13} />
                  {t('models.apiDocs')}
                </button>
              )}
              {provider?.docsUrl && (
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => void window.somo.app.openExternal(provider.docsUrl!)}>
                  {t('common.learnMore')}
                </button>
              )}
            </div>
            {testResult && (
              <div className={cx('test-result', testResult.ok ? 'is-ok' : 'is-fail')}>
                {testResult.ok ? <CheckCircle2 size={15} /> : <AlertTriangle size={15} />}
                <div className="test-result-text">
                  <div className="test-result-title">
                    {testResult.ok
                      ? t('models.apiTestOk', { ms: testResult.latencyMs ?? 0 })
                      : `${t('models.apiTestFail')}: ${testResult.message}`}
                  </div>
                </div>
              </div>
            )}
          </div>

          {inactiveAvailable.length > 0 && (
            <div className="form-row">
              <div className="form-label-row">
                <span className="form-label">{t('models.apiAvailable', { count: available.length })}</span>
              </div>
              <div className="available-models">
                {inactiveAvailable.map((m) => (
                  <button key={m} type="button" className="available-chip" onClick={() => setModels((cur) => Array.from(new Set([...cur, m])))}>
                    <Plus size={11} />
                    {m}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </Modal>

      <ConfirmDialog
        open={confirmDelete}
        title={t('models.apiDeleteProvider')}
        body={t('models.apiDeleteConfirm', { name: name || provider?.name || '' })}
        confirmLabel={t('common.delete')}
        cancelLabel={t('common.cancel')}
        onCancel={() => setConfirmDelete(false)}
        onConfirm={() => void removeProvider()}
      />
    </>
  );
}

function ApiProviders() {
  const t = useT();
  const providers = useAppStore((s) => s.providers);
  const refreshProviders = useAppStore((s) => s.refreshProviders);
  const pushToast = useAppStore((s) => s.pushToast);
  const setView = useAppStore((s) => s.setView);
  const setSelectedModel = useAppStore((s) => s.setSelectedModel);

  const [modal, setModal] = useState<{ open: boolean; provider: ProviderConfig | null; isNew: boolean; key: number }>({
    open: false,
    provider: null,
    isNew: false,
    key: 0,
  });
  const [testingId, setTestingId] = useState<string | null>(null);

  const openEdit = (provider: ProviderConfig) => setModal((m) => ({ open: true, provider, isNew: false, key: m.key + 1 }));
  const openNew = () => setModal((m) => ({ open: true, provider: null, isNew: true, key: m.key + 1 }));

  const toggleEnabled = async (p: ProviderConfig, next: boolean) => {
    try {
      await window.somo.providers.save({ ...p, enabled: next });
      await refreshProviders();
    } catch (err) {
      pushToast('error', errMsg(err));
    }
  };

  const test = async (p: ProviderConfig) => {
    if (p.models.length === 0) {
      pushToast('warning', t('models.apiTestNeedModels'));
      return;
    }
    setTestingId(p.id);
    try {
      const res = await window.somo.providers.test(p.id, p.models[0]);
      if (res.ok) pushToast('success', `${p.name}: ${t('models.apiTestOk', { ms: res.latencyMs ?? 0 })}`);
      else pushToast('error', `${p.name}: ${t('models.apiTestFail')} — ${res.message}`);
    } catch (err) {
      pushToast('error', errMsg(err));
    } finally {
      setTestingId(null);
    }
  };

  const chatWith = async (p: ProviderConfig, model: string) => {
    await setSelectedModel(`api:${p.id}:${model}`);
    setView('chat');
  };

  return (
    <div className="api-providers">
      <div className="api-intro">
        <p className="api-intro-text">{t('models.apiDesc')}</p>
        <button type="button" className="btn btn-primary" onClick={openNew}>
          <Plus size={15} />
          {t('models.apiAddCustom')}
        </button>
      </div>

      <div className="provider-grid">
        {providers.map((p) => {
          const local = isLocalUrl(p.baseUrl);
          const activeModels = p.models.filter(Boolean);
          return (
            <article key={p.id} className={cx('provider-card', !p.enabled && 'is-disabled')}>
              <div className="provider-card-head">
                <span className={cx('provider-avatar', `kind-${p.kind}`)}>
                  {p.name.slice(0, 1).toUpperCase()}
                </span>
                <div className="provider-card-title">
                  <div className="provider-name-row">
                    <h3 className="provider-name">{p.name}</h3>
                    {p.builtin ? <Tag tone="outline">{t('models.apiBuiltin')}</Tag> : <Tag tone="violet">{t('models.apiCustom')}</Tag>}
                  </div>
                  <div className="provider-kind">{providerLabel(p.kind)}</div>
                </div>
                <Switch checked={p.enabled} onChange={(v) => void toggleEnabled(p, v)} ariaLabel={p.name} />
              </div>

              {p.description && <p className="provider-desc">{p.description}</p>}

              <div className="provider-status-row">
                {local ? (
                  <Tag tone="blue">{t('models.apiLocalNoKey')}</Tag>
                ) : p.hasKey ? (
                  <Tag tone="green">
                    <ShieldCheck size={12} />
                    {t('models.apiKeySaved')}
                  </Tag>
                ) : (
                  <Tag tone="neutral">
                    <KeyRound size={12} />
                    {t('models.apiNoKey')}
                  </Tag>
                )}
                {!p.enabled && <Tag tone="red">{t('models.apiDisabled')}</Tag>}
                <Tag tone="neutral">{t('models.apiModels', { count: activeModels.length })}</Tag>
              </div>

              <div className="provider-url" title={p.baseUrl}>
                {p.baseUrl}
              </div>

              <div className="provider-models-preview">
                {activeModels.slice(0, 3).map((m) => (
                  <button
                    key={m}
                    type="button"
                    className="provider-model-pill"
                    title={`${t('models.chat')} · ${m}`}
                    disabled={!p.enabled}
                    onClick={() => void chatWith(p, m)}
                  >
                    {m}
                  </button>
                ))}
                {activeModels.length > 3 && <span className="provider-model-more">+{activeModels.length - 3}</span>}
              </div>

              <div className="provider-card-foot">
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => openEdit(p)}>
                  <Pencil size={13} />
                  {t('models.apiConfigure')}
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => void test(p)}
                  disabled={testingId === p.id || activeModels.length === 0 || (!p.hasKey && !local)}
                >
                  {testingId === p.id ? <Spinner size={13} /> : <Zap size={13} />}
                  {testingId === p.id ? t('common.testing') : t('models.apiTest')}
                </button>
                {p.keyUrl && (
                  <button type="button" className="btn btn-ghost btn-sm provider-get-key" onClick={() => void window.somo.app.openExternal(p.keyUrl!)}>
                    {t('models.apiDocs')}
                    <ExternalLink size={12} />
                  </button>
                )}
              </div>
            </article>
          );
        })}
      </div>

      {modal.open && (
        <ProviderModal
          key={modal.key}
          provider={modal.provider}
          isNew={modal.isNew}
          onClose={() => setModal((m) => ({ ...m, open: false }))}
        />
      )}
    </div>
  );
}

/* ────────────────────────────── Page shell ────────────────────────────── */

export function ModelsPage() {
  const t = useT();
  const tab = useAppStore((s) => s.modelsTab);
  const setTab = useAppStore((s) => s.setModelsTab);
  const scanning = useAppStore((s) => s.scanning);
  const scanModels = useAppStore((s) => s.scanModels);
  const scan = useAppStore((s) => s.scanProgress);
  const models = useAppStore((s) => s.models);
  const providers = useAppStore((s) => s.providers);
  const [deep, setDeep] = useState(false);

  useEffect(() => {
    void useAppStore.getState().refreshProviders();
  }, []);

  const localCount = models.filter((m) => m.source === 'bundled' || m.source === 'gguf' || m.source === 'ollama').length;
  const apiCount = providers.filter((p) => p.enabled).length;

  return (
    <div className="page models-page">
      <div className="page-head">
        <div>
          <div className="eyebrow">{t('models.eyebrow')}</div>
          <h1 className="page-title">{t('models.title')}</h1>
          <p className="page-subtitle">{t('models.subtitle')}</p>
        </div>
        <div className="page-head-actions">
          {(scan.phase === 'quick' || scan.phase === 'deep') && (
            <span className="scan-inline">
              <Spinner size={13} />
              {scan.phase === 'deep' ? t('models.scanFound', { count: scan.ggufFound }) : t('models.scanQuick')}
            </span>
          )}
          <label className="check-label" title={t('settings.deepScanDesc')}>
            <input type="checkbox" checked={deep} onChange={(e) => setDeep(e.target.checked)} />
            <span>{t('models.scanDeep')}</span>
          </label>
          <button type="button" className="btn btn-secondary" onClick={() => void scanModels(deep)} disabled={scanning}>
            {scanning ? <Spinner size={15} /> : <RefreshCw size={15} />}
            {scanning ? t('models.scanning') : t('models.rescan')}
          </button>
        </div>
      </div>

      <Segmented
        className="page-tabs"
        value={tab}
        onChange={setTab}
        options={[
          {
            value: 'local',
            label: (
              <>
                <HardDrive size={15} />
                {t('models.tabLocal')}
                <span className="seg-count">{localCount}</span>
              </>
            ),
          },
          {
            value: 'api',
            label: (
              <>
                <Cloud size={15} />
                {t('models.tabApi')}
                <span className="seg-count">{apiCount}</span>
              </>
            ),
          },
        ]}
      />

      {tab === 'local' ? <LocalModels /> : <ApiProviders />}
    </div>
  );
}
