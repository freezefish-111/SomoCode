import { useEffect, useState } from 'react';
import { Copy, Minus, Square, X } from 'lucide-react';
import { LogoMark, Wordmark } from './Logo';
import { useAppStore } from '@/store/useAppStore';
import { useT } from '@/hooks/useT';
import { cx } from '@/utils';

export function TitleBar() {
  const [maximized, setMaximized] = useState(false);
  const version = useAppStore((s) => s.appInfo?.version);
  const runtime = useAppStore((s) => s.runtime);
  const settings = useAppStore((s) => s.settings);
  const setView = useAppStore((s) => s.setView);
  const setModelsTab = useAppStore((s) => s.setModelsTab);
  const t = useT();

  useEffect(() => {
    let alive = true;
    window.somo.window.isMaximized().then((v) => alive && setMaximized(v)).catch(() => undefined);
    const off = window.somo.window.onMaximizedChange((v) => setMaximized(v));
    return () => {
      alive = false;
      off();
    };
  }, []);

  let runtimeLabel = t('nav.runtimeIdle');
  let runtimeTone = 'idle';
  if (runtime.status === 'starting') {
    runtimeLabel = t('nav.runtimeStarting');
    runtimeTone = 'starting';
  } else if (runtime.status === 'running') {
    runtimeLabel = runtime.modelName || 'SomaCoder-4B';
    runtimeTone = 'running';
  } else if (runtime.status === 'error') {
    runtimeLabel = t('nav.runtimeError');
    runtimeTone = 'error';
  }

  return (
    <header className="titlebar">
      <div className="titlebar-brand">
        <LogoMark size={21} />
        <Wordmark />
        {version && <span className="titlebar-version">v{version}</span>}
      </div>
      <div className="titlebar-drag" onDoubleClick={() => window.somo.window.toggleMaximize()}>
        {settings?.theme === 'dark' && <span className="titlebar-glow" />}
      </div>
      <div className="titlebar-right">
        <button
          type="button"
          className={cx('runtime-pill', `runtime-pill-${runtimeTone}`)}
          title={runtimeLabel}
          onClick={() => {
            setModelsTab('local');
            setView('models');
          }}
        >
          <span className="runtime-dot" />
          <span className="runtime-pill-label">{runtimeLabel}</span>
        </button>
        <div className="window-controls">
          <button type="button" className="win-btn" aria-label="Minimize" onClick={() => window.somo.window.minimize()}>
            <Minus size={15} />
          </button>
          <button
            type="button"
            className="win-btn"
            aria-label={maximized ? 'Restore' : 'Maximize'}
            onClick={() => window.somo.window.toggleMaximize()}
          >
            {maximized ? <Copy size={12.5} style={{ transform: 'scaleX(-1)' }} /> : <Square size={12.5} />}
          </button>
          <button type="button" className="win-btn win-btn-close" aria-label="Close" onClick={() => window.somo.window.close()}>
            <X size={16} />
          </button>
        </div>
      </div>
    </header>
  );
}
