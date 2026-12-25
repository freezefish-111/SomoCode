import { useCallback, useEffect, useState, type ReactNode } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cloud,
  Cpu,
  Database,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FolderOpen,
  Info,
  KeyRound,
  Languages,
  Lock,
  MessageSquare,
  Monitor,
  Moon,
  Palette,
  RefreshCw,
  RotateCcw,
  ScrollText,
  Settings2,
  ShieldCheck,
  Sparkles,
  Square,
  Sun,
  Trash2,
  Zap,
} from 'lucide-react';
import type {
  AccentColor,
  Locale,
  PermissionMode,
  ProviderConfig,
  ReasoningEffort,
  Settings,
  ThemeMode,
  WebBridgeStatus,
} from '@shared/types';
import { LOCALES, MY_CLOUD_PROVIDER_ID, MY_CLOUD_PROVIDER_NAME } from '@shared/defaults';
import { useAppStore, type SettingsSection } from '@/store/useAppStore';
import { useT } from '@/hooks/useT';
import { cx } from '@/utils';
import { ConfirmDialog, Segmented, Spinner, Switch, Tag } from '@/components/ui';
import { LogoMark } from '@/components/Logo';
import type { TranslationKey } from '@/i18n';

const GITHUB_URL = 'https://github.com/freezefish-111/SomoCode';

const ACCENTS: { id: AccentColor; key: TranslationKey; swatch: string }[] = [
  { id: 'amber', key: 'settings.accentAmber', swatch: '#f5a623' },
  { id: 'orange', key: 'settings.accentOrange', swatch: '#f0652f' },
  { id: 'teal', key: 'settings.accentTeal', swatch: '#1fb8a6' },
  { id: 'blue', key: 'settings.accentBlue', swatch: '#4b8df7' },
  { id: 'violet', key: 'settings.accentViolet', swatch: '#9b7bf5' },
  { id: 'rose', key: 'settings.accentRose', swatch: '#ee5d8a' },
];

const NAV_ITEMS: { id: SettingsSection; key: TranslationKey; icon: typeof Settings2 }[] = [
  { id: 'general', key: 'settings.navGeneral', icon: Settings2 },
  { id: 'appearance', key: 'settings.navAppearance', icon: Palette },
  { id: 'models', key: 'settings.navModels', icon: Cpu },
  { id: 'backends', key: 'settings.navBackends', icon: Cloud },
  { id: 'permissions', key: 'settings.navPermissions', icon: ShieldCheck },
  { id: 'data', key: 'settings.navData', icon: Database },
];

function Card({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <section className="settings-card">
      {title && <h3 className="settings-card-title">{title}</h3>}
      <div className="settings-card-body">{children}</div>
    </section>
  );
}

function Row({ label, desc, children, stack }: { label: string; desc?: string; children: ReactNode; stack?: boolean }) {
  return (
    <div className={cx('setting-row', stack && 'is-stack')}>
      <div className="setting-text">
        <div className="setting-label">{label}</div>
        {desc && <div className="setting-desc">{desc}</div>}
      </div>
      <div className="setting-control">{children}</div>
    </div>
  );
}

function TextSetting({
  value,
  placeholder,
  onCommit,
  mono,
  action,
}: {
  value: string;
  placeholder?: string;
  onCommit: (next: string) => void;
  mono?: boolean;
  action?: ReactNode;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => {
    setDraft(value);
  }, [value]);
  const commit = () => {
    if (draft !== value) onCommit(draft);
  };
  return (
    <div className="text-setting">
      <input
        className={cx('input', mono && 'input-mono')}
        value={draft}
        placeholder={placeholder}
        spellCheck={false}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            (e.target as HTMLInputElement).blur();
          }
        }}
      />
      {action}
    </div>
  );
}

function NumberSetting({
  value,
  min,
  max,
  step = 1,
  onChange,
  suffix,
}: {
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (n: number) => void;
  suffix?: string;
}) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => {
    setDraft(String(value));
  }, [value]);
  const clamp = (n: number) => Math.min(max, Math.max(min, n));
  const commit = () => {
    const n = Number(draft);
    if (Number.isFinite(n) && draft.trim() !== '') {
      const next = clamp(n);
      setDraft(String(next));
      if (next !== value) onChange(next);
    } else {
      setDraft(String(value));
    }
  };
  return (
    <div className="num-setting">
      <input
        type="number"
        className="input input-num"
        value={draft}
        min={min}
        max={max}
        step={step}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
        }}
      />
      {suffix && <span className="num-suffix">{suffix}</span>}
    </div>
  );
}

function RangeSetting({
  value,
  min,
  max,
  step,
  onChange,
  format,
}: {
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (n: number) => void;
  format?: (n: number) => string;
}) {
  const pct = ((value - min) / (max - min)) * 100;
  return (
    <div className="range-setting">
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        style={{ '--pct': `${pct}%` } as React.CSSProperties}
        onChange={(e) => onChange(Number(e.target.value))}
      />
      <span className="range-value">{format ? format(value) : value}</span>
    </div>
  );
}

/* ────────────────────────────── Sections ────────────────────────────── */

function GeneralSection({ settings }: { settings: Settings }) {
  const t = useT();
  const update = useAppStore((s) => s.updateSettings);
  return (
    <div className="settings-section">
      <div className="settings-section-head">
        <h2 className="settings-section-title">{t('settings.navGeneral')}</h2>
        <p className="settings-section-desc">{t('settings.generalDesc')}</p>
      </div>

      <Card>
        <Row label={t('settings.language')} desc={t('settings.languageDesc')}>
          <div className="lang-select-wrap">
            <Languages size={15} className="lang-select-icon" />
            <select className="select" value={settings.language} onChange={(e) => void update({ language: e.target.value as Locale })}>
              {LOCALES.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.label} — {l.english}
                </option>
              ))}
            </select>
          </div>
        </Row>
        <Row label={t('settings.sendShortcut')} desc={t('settings.sendShortcutDesc')}>
          <Segmented
            value={settings.sendShortcut}
            onChange={(v) => void update({ sendShortcut: v })}
            options={[
              { value: 'enter', label: t('settings.enter') },
              { value: 'ctrl-enter', label: t('settings.ctrlEnter') },
            ]}
          />
        </Row>
        <Row label={t('settings.autoTitle')} desc={t('settings.autoTitleDesc')}>
          <Switch checked={settings.autoTitle} onChange={(v) => void update({ autoTitle: v })} ariaLabel={t('settings.autoTitle')} />
        </Row>
        <Row label={t('settings.checkUpdates')} desc={t('settings.checkUpdatesDesc')}>
          <Switch checked={settings.checkUpdates} onChange={(v) => void update({ checkUpdates: v })} ariaLabel={t('settings.checkUpdates')} />
        </Row>
      </Card>

      <div className="settings-tip">
        <Sparkles size={14} />
        <span>{t('settings.shortcutTip')}</span>
      </div>
    </div>
  );
}

function AppearanceSection({ settings }: { settings: Settings }) {
  const t = useT();
  const update = useAppStore((s) => s.updateSettings);
  const themes: { id: ThemeMode; key: TranslationKey; icon: typeof Moon }[] = [
    { id: 'dark', key: 'settings.themeDark', icon: Moon },
    { id: 'light', key: 'settings.themeLight', icon: Sun },
    { id: 'system', key: 'settings.themeSystem', icon: Monitor },
  ];
  return (
    <div className="settings-section">
      <div className="settings-section-head">
        <h2 className="settings-section-title">{t('settings.navAppearance')}</h2>
        <p className="settings-section-desc">{t('settings.appearanceDesc')}</p>
      </div>

      <Card>
        <Row label={t('settings.theme')} desc={t('settings.themeDesc')} stack>
          <div className="theme-picker">
            {themes.map((th) => {
              const Icon = th.icon;
              return (
                <button
                  key={th.id}
                  type="button"
                  className={cx('theme-option', `theme-preview-${th.id}`, settings.theme === th.id && 'is-active')}
                  onClick={() => void update({ theme: th.id })}
                >
                  <span className="theme-preview">
                    <span className="tp-side" />
                    <span className="tp-main">
                      <span className="tp-line tp-line-1" />
                      <span className="tp-line tp-line-2" />
                      <span className="tp-bubble" />
                    </span>
                  </span>
                  <span className="theme-option-label">
                    <Icon size={14} />
                    {t(th.key)}
                  </span>
                </button>
              );
            })}
          </div>
        </Row>

        <Row label={t('settings.accent')} desc={t('settings.accentDesc')}>
          <div className="accent-row">
            {ACCENTS.map((a) => (
              <button
                key={a.id}
                type="button"
                className={cx('accent-swatch', settings.accent === a.id && 'is-active')}
                style={{ '--swatch': a.swatch } as React.CSSProperties}
                title={t(a.key)}
                aria-label={t(a.key)}
                onClick={() => void update({ accent: a.id })}
              >
                <span className="accent-swatch-dot" />
              </button>
            ))}
          </div>
        </Row>

        <Row label={t('settings.fontSize')} desc={t('settings.fontSizeDesc')}>
          <RangeSetting
            value={settings.fontScale}
            min={0.85}
            max={1.2}
            step={0.05}
            onChange={(n) => void update({ fontScale: n })}
            format={(n) => `${Math.round(n * 100)}%`}
          />
        </Row>

        <Row label={t('settings.compact')} desc={t('settings.compactDesc')}>
          <Switch checked={settings.compactMode} onChange={(v) => void update({ compactMode: v })} ariaLabel={t('settings.compact')} />
        </Row>

        <Row label={t('settings.showReasoning')} desc={t('settings.showReasoningDesc')}>
          <Switch checked={settings.showReasoning} onChange={(v) => void update({ showReasoning: v })} ariaLabel={t('settings.showReasoning')} />
        </Row>
      </Card>

      <div className="appearance-preview">
        <div className="ap-avatar">
          <LogoMark size={30} />
        </div>
        <div className="ap-bubble">
          <div className="ap-title">{t('settings.previewText')}</div>
          <div className="ap-code">
            <span className="hl-keyword">const</span> <span className="hl-var">somo</span> = <span className="hl-string">'ready'</span>;
          </div>
        </div>
      </div>
    </div>
  );
}

function ModelsSection({ settings }: { settings: Settings }) {
  const t = useT();
  const update = useAppStore((s) => s.updateSettings);
  const models = useAppStore((s) => s.models);
  const ollama = useAppStore((s) => s.ollama);
  const runtime = useAppStore((s) => s.runtime);
  const scanOllamaOnly = useAppStore((s) => s.scanOllamaOnly);
  const pushToast = useAppStore((s) => s.pushToast);
  const [checkingOllama, setCheckingOllama] = useState(false);

  const defaultOptions = models.length > 0 ? models : [];
  const hasDefault = defaultOptions.some((m) => m.id === settings.defaultModelRef);

  const checkOllama = async () => {
    setCheckingOllama(true);
    try {
      await scanOllamaOnly();
      const status = useAppStore.getState().ollama;
      if (status.reachable) {
        pushToast('success', t('settings.ollamaOk', { v: status.version ? ` v${status.version}` : '' }));
      } else {
        pushToast('warning', t('settings.ollamaFail'));
      }
    } finally {
      setCheckingOllama(false);
    }
  };

  const browseRuntime = async () => {
    const dir = await window.somo.app.selectDirectory(t('settings.runtimePath'));
    if (dir) await update({ runtimePath: dir });
  };

  const contextOptions = Array.from(new Set([4096, 8192, 16384, 32768, 65536, settings.contextSize])).sort((a, b) => a - b);

  return (
    <div className="settings-section">
      <div className="settings-section-head">
        <h2 className="settings-section-title">{t('settings.navModels')}</h2>
        <p className="settings-section-desc">{t('settings.modelsDesc')}</p>
      </div>

      <Card>
        <Row label={t('settings.defaultModel')} desc={t('settings.defaultModelDesc')}>
          <select
            className="select select-wide"
            value={settings.defaultModelRef}
            onChange={(e) => void update({ defaultModelRef: e.target.value })}
          >
            {!hasDefault && <option value={settings.defaultModelRef}>SomaCoder-4B</option>}
            {defaultOptions.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
                {m.providerName ? ` · ${m.providerName}` : ''}
              </option>
            ))}
          </select>
        </Row>

        <Row label={t('settings.ollamaUrl')} desc={t('settings.ollamaUrlDesc')}>
          <TextSetting
            value={settings.ollamaUrl}
            placeholder="http://127.0.0.1:11434"
            mono
            onCommit={(v) => void update({ ollamaUrl: v.trim() || 'http://127.0.0.1:11434' })}
            action={
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => void checkOllama()} disabled={checkingOllama}>
                {checkingOllama ? <Spinner size={13} /> : <RefreshCw size={13} />}
                {checkingOllama ? t('settings.testingOllama') : ollama.reachable ? t('settings.ollamaOk', { v: ollama.version ? ` v${ollama.version}` : '' }) : t('settings.scanNow')}
              </button>
            }
          />
        </Row>

        <Row label={t('settings.autoRefresh')} desc={t('settings.autoRefreshDesc')}>
          <select
            className="select"
            value={settings.ollamaAutoRefreshSec}
            onChange={(e) => void update({ ollamaAutoRefreshSec: Number(e.target.value) })}
          >
            <option value={0}>{t('settings.refreshOff')}</option>
            <option value={15}>15s</option>
            <option value={30}>30s</option>
            <option value={60}>60s</option>
            <option value={120}>120s</option>
          </select>
        </Row>

        <Row label={t('settings.scanOnStartup')} desc={t('settings.scanOnStartupDesc')}>
          <Switch checked={settings.scanOnStartup} onChange={(v) => void update({ scanOnStartup: v })} ariaLabel={t('settings.scanOnStartup')} />
        </Row>

        <Row label={t('settings.deepScan')} desc={t('settings.deepScanDesc')}>
          <Switch checked={settings.deepScanOnStartup} onChange={(v) => void update({ deepScanOnStartup: v })} ariaLabel={t('settings.deepScan')} />
        </Row>

        <Row label={t('settings.ggufDepth')} desc={t('settings.ggufDepthDesc')}>
          <RangeSetting value={settings.ggufScanDepth} min={2} max={10} step={1} onChange={(n) => void update({ ggufScanDepth: n })} />
        </Row>

        <Row label={t('settings.runtimePath')} desc={t('settings.runtimePathDesc')}>
          <TextSetting
            value={settings.runtimePath}
            placeholder={t('settings.runtimePathPlaceholder')}
            mono
            onCommit={(v) => void update({ runtimePath: v.trim() })}
            action={
              <>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => void browseRuntime()}>
                  {t('common.browse')}
                </button>
                {settings.runtimePath && (
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => void update({ runtimePath: '' })}>
                    {t('settings.useBundled')}
                  </button>
                )}
              </>
            }
          />
        </Row>
        {!runtime.binaryAvailable && (
          <div className="inline-warning inline-warning-soft">
            <AlertTriangle size={14} />
            <span>{t('models.runtimeMissing')}</span>
          </div>
        )}
      </Card>

      <Card title={t('models.runtime')}>
        <Row label={t('settings.contextSize')} desc={t('settings.contextSizeDesc')}>
          <select className="select" value={settings.contextSize} onChange={(e) => void update({ contextSize: Number(e.target.value) })}>
            {contextOptions.map((n) => (
              <option key={n} value={n}>
                {n.toLocaleString('en-US')}
              </option>
            ))}
          </select>
        </Row>
        <Row label={t('settings.maxTokens')} desc={t('settings.maxTokensDesc')}>
          <NumberSetting value={settings.maxTokens} min={256} max={32768} step={256} onChange={(n) => void update({ maxTokens: n })} />
        </Row>
        <Row label={t('settings.temperature')} desc={t('settings.temperatureDesc')}>
          <RangeSetting value={settings.temperature} min={0} max={1.5} step={0.05} onChange={(n) => void update({ temperature: n })} format={(n) => n.toFixed(2)} />
        </Row>
        <Row label={t('settings.topP')} desc={t('settings.topPDesc')}>
          <RangeSetting value={settings.topP} min={0.1} max={1} step={0.05} onChange={(n) => void update({ topP: n })} format={(n) => n.toFixed(2)} />
        </Row>
        <Row label={t('settings.reasoningEffort')} desc={t('settings.reasoningEffortDesc')}>
          <select
            className="select"
            value={settings.reasoningEffort}
            onChange={(e) => void update({ reasoningEffort: e.target.value as ReasoningEffort })}
          >
            <option value="off">{t('settings.effortOff')}</option>
            <option value="low">{t('settings.effortLow')}</option>
            <option value="medium">{t('settings.effortMedium')}</option>
            <option value="high">{t('settings.effortHigh')}</option>
          </select>
        </Row>
        <Row label={t('settings.threads')} desc={t('settings.threadsDesc')}>
          <NumberSetting value={settings.threads} min={0} max={128} onChange={(n) => void update({ threads: n })} suffix={settings.threads === 0 ? t('settings.threadsAuto') : undefined} />
        </Row>
        <Row label={t('settings.gpuLayers')} desc={t('settings.gpuLayersDesc')}>
          <NumberSetting value={settings.gpuLayers} min={-1} max={200} onChange={(n) => void update({ gpuLayers: n })} />
        </Row>
        <Row label={t('settings.keepLoaded')} desc={t('settings.keepLoadedDesc')}>
          <NumberSetting value={settings.keepModelLoadedMin} min={0} max={1440} step={5} onChange={(n) => void update({ keepModelLoadedMin: n })} suffix={t('settings.minutes')} />
        </Row>
      </Card>
    </div>
  );
}

function errText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/* ────────────────────────────── Cloud API & web bridge ────────────────────────────── */

function CloudApiCard() {
  const t = useT();
  const providers = useAppStore((s) => s.providers);
  const refreshProviders = useAppStore((s) => s.refreshProviders);
  const pushToast = useAppStore((s) => s.pushToast);
  const provider = providers.find((p) => p.id === MY_CLOUD_PROVIDER_ID) || null;

  const [kind, setKind] = useState<ProviderConfig['kind']>(provider?.kind || 'openai');
  const [baseUrl, setBaseUrl] = useState(provider?.baseUrl || '');
  const [modelsText, setModelsText] = useState((provider?.models || []).join(', '));
  const [apiKey, setApiKey] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [hasKey, setHasKey] = useState(!!provider?.hasKey);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string; latencyMs?: number } | null>(null);

  const modelsKey = provider ? provider.models.join(',') : '';
  useEffect(() => {
    if (!provider) return;
    setKind(provider.kind);
    setBaseUrl(provider.baseUrl);
    setModelsText(provider.models.join(', '));
    setHasKey(!!provider.hasKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [provider?.id, provider?.kind, provider?.baseUrl, modelsKey, provider?.hasKey]);

  const parseModels = () =>
    Array.from(
      new Set(
        modelsText
          .split(/[,\n]/)
          .map((s) => s.trim())
          .filter(Boolean),
      ),
    );

  const persist = async (): Promise<boolean> => {
    const models = parseModels();
    const url = baseUrl.trim();
    if (!url) {
      pushToast('warning', t('settings.cloudApiNeedUrl'));
      return false;
    }
    if (models.length === 0) {
      pushToast('warning', t('settings.cloudApiNeedModels'));
      return false;
    }
    await window.somo.providers.save({
      id: MY_CLOUD_PROVIDER_ID,
      name: MY_CLOUD_PROVIDER_NAME,
      kind,
      baseUrl: url,
      models,
      enabled: true,
      builtin: false,
      description: 'My Cloud API',
    });
    const key = apiKey.trim();
    if (key) {
      await window.somo.providers.setKey(MY_CLOUD_PROVIDER_ID, key);
      setApiKey('');
      setHasKey(true);
      pushToast('success', t('settings.cloudApiKeySaved'));
    }
    await refreshProviders();
    return true;
  };

  const save = async () => {
    if (saving) return;
    setSaving(true);
    try {
      if (await persist()) pushToast('success', t('settings.cloudApiSaved'));
    } catch (err) {
      pushToast('error', errText(err));
    } finally {
      setSaving(false);
    }
  };

  const test = async () => {
    if (testing) return;
    setTesting(true);
    setTestResult(null);
    try {
      if (!(await persist())) return;
      const models = parseModels();
      const res = await window.somo.providers.test(MY_CLOUD_PROVIDER_ID, models[0]);
      setTestResult(res);
    } catch (err) {
      setTestResult({ ok: false, message: errText(err) });
    } finally {
      setTesting(false);
    }
  };

  const removeKey = async () => {
    try {
      if (provider) {
        await window.somo.providers.deleteKey(MY_CLOUD_PROVIDER_ID);
        await refreshProviders();
      }
      setApiKey('');
      setHasKey(false);
      pushToast('success', t('settings.cloudApiKeyRemoved'));
    } catch (err) {
      pushToast('error', errText(err));
    }
  };

  return (
    <Card title={t('settings.cloudApiTitle')}>
      <div className="backend-intro">{t('settings.cloudApiIntro')}</div>
      <Row label={t('settings.cloudApiKind')} desc={t('settings.cloudApiKindDesc')}>
        <Segmented
          value={kind}
          onChange={(v) => setKind(v)}
          options={[
            { value: 'openai', label: t('settings.cloudApiKindOpenai') },
            { value: 'anthropic', label: t('settings.cloudApiKindAnthropic') },
          ]}
        />
      </Row>
      <Row label={t('settings.cloudApiBaseUrl')} desc={t('settings.cloudApiBaseUrlDesc')} stack>
        <input
          className="input input-mono backend-input"
          value={baseUrl}
          onChange={(e) => setBaseUrl(e.target.value)}
          placeholder={t('settings.cloudApiBaseUrlPlaceholder')}
          spellCheck={false}
          autoComplete="off"
        />
      </Row>
      <Row label={t('settings.cloudApiKey')} desc={t('settings.cloudApiKeyDesc')} stack>
        <div className="key-input-row backend-input">
          <div className="key-input-wrap">
            <KeyRound size={15} className="key-input-icon" />
            <input
              className="input input-key"
              type={showKey ? 'text' : 'password'}
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder={hasKey ? t('settings.cloudApiKeyStored') : t('settings.cloudApiKeyPlaceholder')}
              autoComplete="off"
              spellCheck={false}
            />
            <button
              type="button"
              className="key-eye"
              onClick={() => setShowKey((v) => !v)}
              aria-label={showKey ? 'Hide' : 'Show'}
            >
              {showKey ? <EyeOff size={15} /> : <Eye size={15} />}
            </button>
          </div>
          {hasKey && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => void removeKey()}>
              {t('settings.cloudApiKeyRemove')}
            </button>
          )}
        </div>
      </Row>
      <Row label={t('settings.cloudApiModels')} desc={t('settings.cloudApiModelsDesc')} stack>
        <input
          className="input input-mono backend-input"
          value={modelsText}
          onChange={(e) => setModelsText(e.target.value)}
          placeholder={t('settings.cloudApiModelsPlaceholder')}
          spellCheck={false}
          autoComplete="off"
        />
      </Row>
      <div className="setting-row is-stack">
        <div className="provider-tools-row">
          <button type="button" className="btn btn-primary btn-sm" onClick={() => void save()} disabled={saving}>
            {saving ? <Spinner size={14} /> : <CheckCircle2 size={15} />}
            {t('settings.cloudApiSave')}
          </button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => void test()} disabled={testing}>
            {testing ? <Spinner size={14} /> : <Zap size={14} />}
            {testing ? t('common.testing') : t('settings.cloudApiTest')}
          </button>
        </div>
        {testResult && (
          <div className={cx('test-result', testResult.ok ? 'is-ok' : 'is-fail')}>
            {testResult.ok ? <CheckCircle2 size={15} /> : <AlertTriangle size={15} />}
            <div className="test-result-text">
              <div className="test-result-title">
                {testResult.ok
                  ? t('settings.cloudApiTestOk', { ms: testResult.latencyMs ?? 0 })
                  : t('settings.cloudApiTestFail', { error: testResult.message })}
              </div>
            </div>
          </div>
        )}
      </div>
    </Card>
  );
}

function WebBridgeCard({ settings }: { settings: Settings }) {
  const t = useT();
  const update = useAppStore((s) => s.updateSettings);
  const pushToast = useAppStore((s) => s.pushToast);
  const [status, setStatus] = useState<WebBridgeStatus | null>(null);
  const [busy, setBusy] = useState<'open' | 'test' | 'stop' | null>(null);
  const [ackOpen, setAckOpen] = useState(false);

  const enabled = settings.webBridgeEnabled;

  const refreshStatus = useCallback(async () => {
    try {
      setStatus(await window.somo.webBridge.status());
    } catch {
      /* ignore transient status errors */
    }
  }, []);

  useEffect(() => {
    void refreshStatus();
    const timer = window.setInterval(() => void refreshStatus(), 4000);
    return () => window.clearInterval(timer);
  }, [
    refreshStatus,
    enabled,
    settings.webBridgePort,
    settings.webBridgeUrl,
    settings.webBridgeProfileDir,
    settings.webBridgeBrowserPath,
  ]);

  const setEnabled = async (next: boolean) => {
    await update({ webBridgeEnabled: next });
    if (!next) {
      try {
        setStatus(await window.somo.webBridge.stop());
      } catch {
        /* ignore */
      }
    } else {
      void refreshStatus();
    }
  };

  const handleToggle = (next: boolean) => {
    if (next) {
      let acked = false;
      try {
        acked = localStorage.getItem('somo.webBridgeAck') === '1';
      } catch {
        acked = false;
      }
      if (!acked) {
        setAckOpen(true);
        return;
      }
    }
    void setEnabled(next);
  };

  const openChat = async () => {
    if (!enabled) {
      pushToast('warning', t('settings.webNeedEnable'));
      return;
    }
    setBusy('open');
    try {
      setStatus(await window.somo.webBridge.openChat());
    } catch (err) {
      pushToast('error', t('settings.webActionFailed', { error: errText(err) }));
    } finally {
      setBusy(null);
    }
  };

  const test = async () => {
    if (!enabled) {
      pushToast('warning', t('settings.webNeedEnable'));
      return;
    }
    setBusy('test');
    try {
      const res = await window.somo.webBridge.test();
      setStatus(res.status);
      if (res.ok) pushToast('success', t('settings.webTestOk'));
      else pushToast('warning', t('settings.webTestFail', { message: res.message }));
    } catch (err) {
      pushToast('error', t('settings.webActionFailed', { error: errText(err) }));
    } finally {
      setBusy(null);
    }
  };

  const stopBrowser = async () => {
    setBusy('stop');
    try {
      setStatus(await window.somo.webBridge.stop());
    } catch (err) {
      pushToast('error', t('settings.webActionFailed', { error: errText(err) }));
    } finally {
      setBusy(null);
    }
  };

  const browseBrowser = async () => {
    const files = await window.somo.app.selectFiles(t('settings.webBrowserPath'), [
      { name: 'Executable', extensions: ['exe'] },
      { name: 'All files', extensions: ['*'] },
    ]);
    if (files && files[0]) await update({ webBridgeBrowserPath: files[0] });
  };

  const browseProfile = async () => {
    const dir = await window.somo.app.selectDirectory(t('settings.webProfileDir'));
    if (dir) await update({ webBridgeProfileDir: dir });
  };

  const openProfile = async () => {
    const dir = status?.profileDir || '';
    if (!dir) return;
    const err = await window.somo.app.openPath(dir);
    if (err) pushToast('error', err);
  };

  const detectedBrowser = status?.browserPath || '';
  const browserDesc = settings.webBridgeBrowserPath
    ? t('settings.webBrowserPathDesc')
    : detectedBrowser
      ? t('settings.webBrowserAuto', { path: detectedBrowser })
      : t('settings.webBrowserNone');

  const statusLabel = !status
    ? '—'
    : status.error
      ? t('settings.webStatusError', { error: status.error })
      : !status.running
        ? t('settings.webStatusStopped')
        : status.ready
          ? t('settings.webStatusReady')
          : t('settings.webStatusRunning');
  const statusTone: 'green' | 'red' | 'blue' | 'neutral' = !status || !status.running
    ? 'neutral'
    : status.error
      ? 'red'
      : status.ready
        ? 'green'
        : 'blue';

  return (
    <>
      <Card title={t('settings.webTitle')}>
        <div className="backend-intro">{t('settings.webIntro')}</div>
        <Row label={t('settings.webEnable')} desc={t('settings.webEnableDesc')}>
          <Switch checked={enabled} onChange={handleToggle} ariaLabel={t('settings.webEnable')} />
        </Row>
        <Row label={t('settings.webStatus')} desc={t('settings.webStatusHint')} stack>
          <div className="web-status-row">
            <Tag tone={statusTone}>{statusLabel}</Tag>
            {status?.pageUrl && (
              <code className="path-code" title={status.pageUrl}>
                {status.pageUrl}
              </code>
            )}
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => void refreshStatus()}>
              <RefreshCw size={13} />
              {t('common.refresh')}
            </button>
          </div>
          <div className="web-actions-row">
            <button type="button" className="btn btn-primary btn-sm" onClick={() => void openChat()} disabled={!enabled || busy !== null}>
              {busy === 'open' ? <Spinner size={13} /> : <MessageSquare size={14} />}
              {t('settings.webOpenChat')}
            </button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => void test()} disabled={!enabled || busy !== null}>
              {busy === 'test' ? <Spinner size={13} /> : <ShieldCheck size={14} />}
              {busy === 'test' ? t('common.testing') : t('settings.webTest')}
            </button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => void stopBrowser()} disabled={busy !== null || !status?.running}>
              {busy === 'stop' ? <Spinner size={13} /> : <Square size={13} />}
              {t('settings.webStop')}
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => void openProfile()}>
              <FolderOpen size={14} />
              {t('settings.webOpenProfile')}
            </button>
          </div>
        </Row>
        <Row label={t('settings.webUrl')} desc={t('settings.webUrlDesc')} stack>
          <TextSetting
            value={settings.webBridgeUrl}
            placeholder="https://chat.deepseek.com"
            mono
            onCommit={(v) => void update({ webBridgeUrl: v.trim() })}
          />
        </Row>
        <Row label={t('settings.webBrowserPath')} desc={browserDesc} stack>
          <TextSetting
            value={settings.webBridgeBrowserPath}
            placeholder={detectedBrowser || 'msedge.exe / chrome.exe'}
            mono
            onCommit={(v) => void update({ webBridgeBrowserPath: v.trim() })}
            action={
              <>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => void browseBrowser()}>
                  {t('common.browse')}
                </button>
                {settings.webBridgeBrowserPath && (
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => void update({ webBridgeBrowserPath: '' })}>
                    {t('common.reset')}
                  </button>
                )}
              </>
            }
          />
        </Row>
        <Row label={t('settings.webPort')} desc={t('settings.webPortDesc')}>
          <NumberSetting value={settings.webBridgePort} min={1024} max={65535} step={1} onChange={(n) => void update({ webBridgePort: n })} />
        </Row>
        <Row label={t('settings.webProfileDir')} desc={t('settings.webProfileDirDesc')} stack>
          <TextSetting
            value={settings.webBridgeProfileDir}
            placeholder={status?.profileDir || ''}
            mono
            onCommit={(v) => void update({ webBridgeProfileDir: v.trim() })}
            action={
              <>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => void browseProfile()}>
                  {t('common.browse')}
                </button>
                {settings.webBridgeProfileDir && (
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => void update({ webBridgeProfileDir: '' })}>
                    {t('common.reset')}
                  </button>
                )}
              </>
            }
          />
        </Row>
        <Row label={t('settings.webTimeout')} desc={t('settings.webTimeoutDesc')}>
          <NumberSetting
            value={settings.webBridgeTimeoutSec}
            min={30}
            max={1800}
            step={10}
            onChange={(n) => void update({ webBridgeTimeoutSec: n })}
            suffix={t('settings.seconds')}
          />
        </Row>
        <Row label={t('settings.webSendDelay')} desc={t('settings.webSendDelayDesc')}>
          <NumberSetting
            value={settings.webBridgeSendDelayMs}
            min={0}
            max={10000}
            step={100}
            onChange={(n) => void update({ webBridgeSendDelayMs: n })}
            suffix="ms"
          />
        </Row>
      </Card>

      <div className="inline-warning">
        <AlertTriangle size={15} />
        <span>{t('settings.webWarning')}</span>
      </div>

      <ConfirmDialog
        open={ackOpen}
        title={t('settings.webAckTitle')}
        body={t('settings.webAckBody')}
        confirmLabel={t('settings.webAckConfirm')}
        cancelLabel={t('common.cancel')}
        onCancel={() => setAckOpen(false)}
        onConfirm={() => {
          try {
            localStorage.setItem('somo.webBridgeAck', '1');
          } catch {
            /* ignore */
          }
          setAckOpen(false);
          void setEnabled(true);
        }}
      />
    </>
  );
}

function BackendsSection({ settings }: { settings: Settings }) {
  const t = useT();
  return (
    <div className="settings-section">
      <div className="settings-section-head">
        <h2 className="settings-section-title">{t('settings.navBackends')}</h2>
        <p className="settings-section-desc">{t('settings.backendsDesc')}</p>
      </div>

      <CloudApiCard />
      <div className="settings-tip">
        <Info size={14} />
        <span>{t('settings.cloudApiNote')}</span>
      </div>

      <WebBridgeCard settings={settings} />
    </div>
  );
}

function PermissionsSection({ settings }: { settings: Settings }) {
  const t = useT();
  const update = useAppStore((s) => s.updateSettings);
  const modes: { id: PermissionMode; key: TranslationKey; descKey: TranslationKey; tone: string }[] = [
    { id: 'ask', key: 'settings.modeAsk', descKey: 'settings.modeAskDesc', tone: 'amber' },
    { id: 'auto-edit', key: 'settings.modeAutoEdit', descKey: 'settings.modeAutoEditDesc', tone: 'teal' },
    { id: 'full-auto', key: 'settings.modeFullAuto', descKey: 'settings.modeFullAutoDesc', tone: 'rose' },
    { id: 'readonly', key: 'settings.modeReadonly', descKey: 'settings.modeReadonlyDesc', tone: 'blue' },
  ];
  return (
    <div className="settings-section">
      <div className="settings-section-head">
        <h2 className="settings-section-title">{t('settings.navPermissions')}</h2>
        <p className="settings-section-desc">{t('settings.permissionsDesc')}</p>
      </div>

      <div className="mode-grid">
        {modes.map((m) => {
          const active = settings.permissionMode === m.id;
          const Icon = m.id === 'readonly' ? Lock : ShieldCheck;
          return (
            <button
              key={m.id}
              type="button"
              className={cx('mode-card', `tone-${m.tone}`, active && 'is-active')}
              onClick={() => void update({ permissionMode: m.id })}
            >
              <span className="mode-radio">{active && <span className="mode-radio-dot" />}</span>
              <span className="mode-icon">
                <Icon size={18} />
              </span>
              <span className="mode-title">{t(m.key)}</span>
              <span className="mode-desc">{t(m.descKey)}</span>
            </button>
          );
        })}
      </div>

      <Card>
        <Row label={t('settings.outsideWorkspace')} desc={t('settings.outsideWorkspaceDesc')}>
          <Switch
            checked={settings.allowOutsideWorkspace}
            onChange={(v) => void update({ allowOutsideWorkspace: v })}
            ariaLabel={t('settings.outsideWorkspace')}
          />
        </Row>
        <Row label={t('settings.maxSteps')} desc={t('settings.maxStepsDesc')}>
          <NumberSetting value={settings.maxAgentSteps} min={1} max={50} onChange={(n) => void update({ maxAgentSteps: n })} />
        </Row>
        <Row label={t('settings.cmdTimeout')} desc={t('settings.cmdTimeoutDesc')}>
          <NumberSetting value={settings.commandTimeoutSec} min={5} max={900} step={5} onChange={(n) => void update({ commandTimeoutSec: n })} suffix={t('settings.seconds')} />
        </Row>
      </Card>

      <div className="settings-tip">
        <Info size={14} />
        <span>{t('settings.approvalNote')}</span>
      </div>
    </div>
  );
}

function DataSection({ settings }: { settings: Settings }) {
  const t = useT();
  const appInfo = useAppStore((s) => s.appInfo);
  const sessions = useAppStore((s) => s.sessions);
  const lastUpdate = useAppStore((s) => s.lastUpdate);
  const checkingUpdates = useAppStore((s) => s.checkingUpdates);
  const checkUpdates = useAppStore((s) => s.checkUpdates);
  const clearAllSessions = useAppStore((s) => s.clearAllSessions);
  const resetSettings = useAppStore((s) => s.resetSettings);
  const pushToast = useAppStore((s) => s.pushToast);

  const [confirmClear, setConfirmClear] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);

  useEffect(() => {
    if (settings.checkUpdates && !lastUpdate && !checkingUpdates) void checkUpdates(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const exportSessions = async () => {
    try {
      const target = await window.somo.app.exportSessions();
      if (target) pushToast('success', t('settings.exportSuccess', { path: target }));
    } catch {
      pushToast('error', t('settings.exportFailed'));
    }
  };

  const openPath = async (target: string | undefined) => {
    if (!target) return;
    const err = await window.somo.app.openPath(target);
    if (err) pushToast('error', err);
  };

  let updateText = '';
  if (lastUpdate) {
    if (lastUpdate.error) updateText = t('settings.updateError', { error: lastUpdate.error });
    else if (lastUpdate.hasUpdate) updateText = t('settings.updateAvailable', { version: lastUpdate.latestVersion || '' });
    else updateText = t('settings.upToDate', { version: lastUpdate.currentVersion });
  }

  return (
    <div className="settings-section">
      <div className="settings-section-head">
        <h2 className="settings-section-title">{t('settings.navData')}</h2>
        <p className="settings-section-desc">{t('settings.dataDesc')}</p>
      </div>

      <Card>
        <Row label={t('settings.dataFolder')} desc={t('settings.dataFolderDesc')}>
          <div className="path-row">
            <code className="path-code" title={appInfo?.userDataPath}>
              {appInfo?.userDataPath || '—'}
            </code>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => void openPath(appInfo?.userDataPath)}>
              <FolderOpen size={14} />
              {t('settings.openFolder')}
            </button>
          </div>
        </Row>
        <Row label={t('settings.skillsFolder')} desc={t('settings.skillsFolderDesc')}>
          <div className="path-row">
            <code className="path-code" title={appInfo?.skillsPath}>
              {appInfo?.skillsPath || '—'}
            </code>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => void window.somo.skills.openFolder()}>
              <FolderOpen size={14} />
              {t('settings.openFolder')}
            </button>
          </div>
        </Row>
        <Row label={t('settings.snapshotsFolder')} desc={t('settings.snapshotsFolderDesc')}>
          <div className="path-row">
            <code className="path-code" title={appInfo?.snapshotsPath}>
              {appInfo?.snapshotsPath || '—'}
            </code>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => void window.somo.snapshots.openFolder()}>
              <FolderOpen size={14} />
              {t('settings.openFolder')}
            </button>
          </div>
        </Row>
        <Row label={t('settings.logsFolder')} desc={t('settings.logsFolderDesc')}>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => void window.somo.app.openLogs()}>
            <ScrollText size={14} />
            {t('settings.openFolder')}
          </button>
        </Row>
        <Row label={t('settings.exportSessions')} desc={t('settings.exportSessionsDesc')}>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => void exportSessions()}>
            <Download size={14} />
            {t('settings.exportSessions')}
          </button>
        </Row>
        <Row label={t('settings.clearSessions')} desc={t('settings.clearSessionsDesc')}>
          <button type="button" className="btn btn-danger-soft btn-sm" onClick={() => setConfirmClear(true)} disabled={sessions.length === 0}>
            <Trash2 size={14} />
            {t('settings.clearSessions')}
          </button>
        </Row>
        <Row label={t('settings.resetSettings')} desc={t('settings.resetSettingsDesc')}>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setConfirmReset(true)}>
            <RotateCcw size={14} />
            {t('common.reset')}
          </button>
        </Row>
      </Card>

      <Card title={t('settings.updates')}>
        <Row label={t('settings.updates')} desc={t('settings.updatesDesc')}>
          <div className="update-box">
            {updateText && (
              <span className={cx('update-text', lastUpdate?.error ? 'is-error' : lastUpdate?.hasUpdate ? 'is-available' : 'is-ok')}>
                {lastUpdate?.hasUpdate ? <Sparkles size={14} /> : lastUpdate?.error ? <AlertTriangle size={14} /> : <CheckCircle2 size={14} />}
                {updateText}
              </span>
            )}
            {lastUpdate?.hasUpdate && lastUpdate.releaseUrl && (
              <button type="button" className="btn btn-primary btn-sm" onClick={() => void window.somo.app.openExternal(lastUpdate.releaseUrl!)}>
                <ExternalLink size={13} />
                {t('settings.viewRelease')}
              </button>
            )}
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => void checkUpdates(true)} disabled={checkingUpdates}>
              {checkingUpdates ? <Spinner size={13} /> : <RefreshCw size={13} />}
              {checkingUpdates ? t('settings.checkingUpdates') : t('settings.checkNow')}
            </button>
          </div>
        </Row>
      </Card>

      <section className="about-card">
        <div className="about-head">
          <LogoMark size={40} />
          <div>
            <div className="about-name">
              SomoCode <span className="about-version">v{appInfo?.version || '1.0.0'}</span>
            </div>
            <div className="about-built">{t('settings.builtWith')}</div>
          </div>
          <button type="button" className="btn btn-ghost btn-sm about-link" onClick={() => void window.somo.app.openExternal(GITHUB_URL)}>
            <ExternalLink size={13} />
            {t('settings.github')}
          </button>
        </div>
        <p className="about-desc">{t('settings.aboutDesc')}</p>
        <div className="about-meta">
          <div>
            <span className="about-meta-label">{t('settings.versionLabel')}</span>
            <span className="about-meta-value">{appInfo?.version || '1.0.0'}</span>
          </div>
          <div>
            <span className="about-meta-label">{t('settings.licenseLabel')}</span>
            <span className="about-meta-value">MIT</span>
          </div>
          <div>
            <span className="about-meta-label">Platform</span>
            <span className="about-meta-value">{appInfo?.platform === 'win32' ? 'Windows x64' : appInfo?.platform || '—'}</span>
          </div>
        </div>
        <div className="about-notice">
          <Info size={14} />
          <span>{t('settings.modelNotice')}</span>
        </div>
      </section>

      <ConfirmDialog
        open={confirmClear}
        title={t('settings.clearSessions')}
        body={t('settings.clearConfirmBody', { count: sessions.length })}
        confirmLabel={t('settings.clearConfirmButton')}
        cancelLabel={t('common.cancel')}
        onCancel={() => setConfirmClear(false)}
        onConfirm={() => {
          setConfirmClear(false);
          void clearAllSessions();
        }}
      />
      <ConfirmDialog
        open={confirmReset}
        title={t('settings.resetSettings')}
        body={t('settings.resetConfirmBody')}
        confirmLabel={t('settings.resetConfirmButton')}
        cancelLabel={t('common.cancel')}
        onCancel={() => setConfirmReset(false)}
        onConfirm={() => {
          setConfirmReset(false);
          void resetSettings();
        }}
      />
    </div>
  );
}

export function SettingsPage() {
  const t = useT();
  const settings = useAppStore((s) => s.settings);
  const section = useAppStore((s) => s.settingsSection);
  const setSection = useAppStore((s) => s.setSettingsSection);

  if (!settings) return null;

  return (
    <div className="page settings-page">
      <div className="page-head">
        <div>
          <div className="eyebrow">{t('settings.eyebrow')}</div>
          <h1 className="page-title">{t('settings.title')}</h1>
          <p className="page-subtitle">{t('settings.subtitle')}</p>
        </div>
        <div className="page-head-actions">
          <span className="autosave-badge">
            <CheckCircle2 size={14} />
            {t('settings.autoSaved')}
          </span>
        </div>
      </div>

      <div className="settings-layout">
        <nav className="settings-nav">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                className={cx('settings-nav-item', section === item.id && 'is-active')}
                onClick={() => setSection(item.id)}
              >
                <Icon size={16} />
                <span>{t(item.key)}</span>
              </button>
            );
          })}
        </nav>

        <div className="settings-content">
          {section === 'general' && <GeneralSection settings={settings} />}
          {section === 'appearance' && <AppearanceSection settings={settings} />}
          {section === 'models' && <ModelsSection settings={settings} />}
          {section === 'backends' && <BackendsSection settings={settings} />}
          {section === 'permissions' && <PermissionsSection settings={settings} />}
          {section === 'data' && <DataSection settings={settings} />}
        </div>
      </div>
    </div>
  );
}
