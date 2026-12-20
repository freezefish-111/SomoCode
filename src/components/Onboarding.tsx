import { useState } from 'react';
import { AlertTriangle, ArrowRight, Check, Cpu, FolderOpen, KeyRound, Sparkles, WifiOff } from 'lucide-react';
import type { Locale } from '@shared/types';
import { LOCALES } from '@shared/defaults';
import { useAppStore } from '@/store/useAppStore';
import { useT } from '@/hooks/useT';
import { cx, shortPath } from '@/utils';
import { LogoMark, Wordmark } from './Logo';
import { Spinner } from './ui';

export function Onboarding() {
  const t = useT();
  const open = useAppStore((s) => s.onboardingOpen);
  const appInfo = useAppStore((s) => s.appInfo);
  const settings = useAppStore((s) => s.settings);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const completeOnboarding = useAppStore((s) => s.completeOnboarding);
  const pushToast = useAppStore((s) => s.pushToast);

  const [path, setPath] = useState<string>(() => {
    const s = useAppStore.getState();
    return s.sessions.find((x) => x.id === s.activeSessionId)?.projectPath || '';
  });
  const [starting, setStarting] = useState(false);

  if (!open || !settings) return null;

  const chooseFolder = async () => {
    const dir = await window.somo.app.selectDirectory(t('onboard.workspace'), path || undefined);
    if (dir) setPath(dir);
  };

  const start = async () => {
    if (starting) return;
    setStarting(true);
    try {
      const target = path.trim() || useAppStore.getState().sessions.find((x) => x.id === useAppStore.getState().activeSessionId)?.projectPath || '';
      await completeOnboarding(target);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : String(err));
    } finally {
      setStarting(false);
    }
  };

  return (
    <div className="onboard-layer" role="dialog" aria-modal="true">
      <div className="onboard-glow" aria-hidden="true" />
      <div className="onboard-card">
        <div className="onboard-brand">
          <LogoMark size={44} />
          <div>
            <div className="onboard-brand-name">
              <Wordmark />
            </div>
            <div className="onboard-brand-tag">{t('app.tagline')}</div>
          </div>
        </div>

        <h1 className="onboard-title">{t('onboard.welcome')}</h1>
        <p className="onboard-subtitle">{t('onboard.subtitle')}</p>

        <div className="onboard-section">
          <div className="onboard-label">{t('onboard.language')}</div>
          <div className="lang-grid">
            {LOCALES.map((l) => (
              <button
                key={l.id}
                type="button"
                className={cx('lang-option', settings.language === l.id && 'is-active')}
                onClick={() => void updateSettings({ language: l.id as Locale })}
              >
                <span className="lang-flag">{l.flag}</span>
                <span className="lang-text">
                  <span className="lang-native">{l.label}</span>
                  <span className="lang-english">{l.english}</span>
                </span>
                {settings.language === l.id && <Check size={15} className="accent-text" />}
              </button>
            ))}
          </div>
        </div>

        <div className="onboard-section">
          <div className="onboard-label">{t('onboard.workspace')}</div>
          <p className="onboard-hint">{t('onboard.workspaceDesc')}</p>
          <button type="button" className="onboard-folder" onClick={() => void chooseFolder()} title={path}>
            <span className="onboard-folder-icon">
              <FolderOpen size={18} />
            </span>
            <span className="onboard-folder-text">
              <span className="onboard-folder-path">{path ? shortPath(path, 62) : t('onboard.defaultFolder')}</span>
              <span className="onboard-folder-sub">{path || appInfo?.userDataPath || ''}</span>
            </span>
            <span className="btn btn-secondary btn-sm">{t('common.browse')}</span>
          </button>
        </div>

        <div className={cx('onboard-model', !appInfo?.hasBundledModel && 'is-missing')}>
          <span className="onboard-model-icon">
            {appInfo?.hasBundledModel ? <Sparkles size={19} /> : <AlertTriangle size={19} />}
          </span>
          <div className="onboard-model-text">
            <div className="onboard-model-title">
              {t('onboard.modelBadge')}
              <span className="onboard-model-tag">SomaCoder-4B</span>
            </div>
            <div className="onboard-model-desc">{appInfo?.hasBundledModel ? t('onboard.modelDesc') : t('onboard.modelMissing')}</div>
          </div>
          <WifiOff size={16} className="onboard-model-wifi" />
        </div>

        <div className="onboard-features">
          <span className="onboard-feature">
            <Cpu size={14} />
            {t('onboard.featureLocal')}
          </span>
          <span className="onboard-feature">
            <Sparkles size={14} />
            {t('onboard.featureSkills')}
          </span>
          <span className="onboard-feature">
            <KeyRound size={14} />
            {t('onboard.featureKeys')}
          </span>
          <span className="onboard-feature">
            <FolderOpen size={14} />
            {t('onboard.featureOllama')}
          </span>
        </div>

        <div className="onboard-foot">
          <span className="onboard-foot-note">{t('onboard.footerNote')}</span>
          <button type="button" className="btn btn-primary btn-lg" onClick={() => void start()} disabled={starting}>
            {starting ? <Spinner size={16} /> : null}
            {t('onboard.start')}
            {!starting && <ArrowRight size={16} />}
          </button>
        </div>
      </div>
    </div>
  );
}
