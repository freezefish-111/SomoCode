import { useMemo, useRef, useState, useEffect } from 'react';
import { Check, ChevronDown, Cpu, HardDrive, Cloud, Boxes, Search, SlidersHorizontal, Globe } from 'lucide-react';
import type { ModelInfo } from '@shared/types';
import { formatBytes, formatParams, parseModelRef } from '@shared/defaults';
import { useAppStore } from '@/store/useAppStore';
import { useT } from '@/hooks/useT';
import { cx } from '@/utils';
import { Popover } from './ui';

function sourceLabel(m: ModelInfo): string {
  switch (m.source) {
    case 'bundled':
      return 'SomoCoder-4B';
    case 'gguf':
      return [m.architecture, m.quantization, formatParams(m.parameterCount)].filter(Boolean).join(' · ') || 'GGUF';
    case 'ollama':
      return 'Ollama';
    case 'api':
      return m.providerName || 'API';
    case 'web':
      return m.providerName || 'Web Chat';
    default:
      return '';
  }
}

function sourceIcon(source: ModelInfo['source']) {
  switch (source) {
    case 'bundled':
    case 'gguf':
      return HardDrive;
    case 'ollama':
      return Cpu;
    case 'api':
      return Cloud;
    case 'web':
      return Globe;
    default:
      return Boxes;
  }
}

export function displayNameForRef(ref: string): string {
  const parsed = parseModelRef(ref);
  switch (parsed.source) {
    case 'bundled':
      return 'SomaCoder-4B';
    case 'ollama':
      return parsed.name;
    case 'gguf':
      return (parsed.path.split(/[\\/]/).pop() || 'GGUF').replace(/\.gguf$/i, '');
    case 'api':
      return parsed.model;
    case 'web':
      return 'DeepSeek Web';
    default:
      return 'SomaCoder-4B';
  }
}

export function ModelPicker({ variant = 'bar' }: { variant?: 'bar' | 'hero' }) {
  const t = useT();
  const models = useAppStore((s) => s.models);
  const selectedRef = useAppStore((s) => s.selectedModelRef);
  const setSelectedModel = useAppStore((s) => s.setSelectedModel);
  const setView = useAppStore((s) => s.setView);
  const setModelsTab = useAppStore((s) => s.setModelsTab);
  const streaming = useAppStore((s) => s.streaming);
  const activeSession = useAppStore((s) => s.sessions.find((x) => x.id === s.activeSessionId));

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      window.setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  const selected = models.find((m) => m.id === selectedRef) || null;
  const locked = !!streaming && streaming.sessionId === activeSession?.id;

  const groups = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = q
      ? models.filter((m) =>
          [m.name, m.providerName || '', m.quantization || '', m.architecture || '', m.source].some((v) => v.toLowerCase().includes(q)),
        )
      : models;
    const order: ModelInfo['source'][] = ['bundled', 'gguf', 'ollama', 'api', 'web'];
    return order
      .map((source) => ({ source, items: filtered.filter((m) => m.source === source) }))
      .filter((g) => g.items.length > 0);
  }, [models, query]);

  const groupTitle: Record<ModelInfo['source'], string> = {
    bundled: 'Bundled',
    gguf: 'Local GGUF',
    ollama: 'Ollama',
    api: 'API',
    web: 'Web chat',
  };

  const select = (m: ModelInfo) => {
    setOpen(false);
    void setSelectedModel(m.id);
  };

  return (
    <div className={cx('model-picker', `model-picker-${variant}`, open && 'is-open')}>
      <button
        type="button"
        className="model-picker-btn"
        onClick={() => !locked && setOpen((v) => !v)}
        disabled={locked}
        title={locked ? t('chat.thinking') : displayNameForRef(selectedRef)}
      >
        <span className="model-picker-icon">
          <Boxes size={15} />
        </span>
        <span className="model-picker-text">
          <span className="model-picker-name">{selected?.name || displayNameForRef(selectedRef)}</span>
          {variant === 'bar' && (
            <span className="model-picker-sub">{selected ? sourceLabel(selected) : t('chat.openModelSettings')}</span>
          )}
        </span>
        <ChevronDown size={14} className="model-picker-chev" />
      </button>

      <Popover open={open} onClose={() => setOpen(false)} className="model-popover">
        <div className="model-popover-search">
          <Search size={14} />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('common.search')}
            spellCheck={false}
          />
        </div>
        <div className="model-popover-list">
          {groups.length === 0 && <div className="model-popover-empty">{t('models.ggufEmptyTitle')}</div>}
          {groups.map((group) => (
            <div key={group.source} className="model-group">
              <div className="model-group-label">{groupTitle[group.source]}</div>
              {group.items.map((m) => {
                const Icon = sourceIcon(m.source);
                const active = m.id === selectedRef;
                return (
                  <button key={m.id} type="button" className={cx('model-option', active && 'is-active')} onClick={() => select(m)}>
                    <span className={cx('model-option-icon', `src-${m.source}`)}>
                      <Icon size={15} />
                    </span>
                    <span className="model-option-text">
                      <span className="model-option-name">{m.name}</span>
                      <span className="model-option-meta">
                        {[sourceLabel(m), m.sizeBytes ? formatBytes(m.sizeBytes) : ''].filter(Boolean).join(' · ')}
                      </span>
                    </span>
                    {m.source === 'bundled' && <span className="tag tag-accent">4B</span>}
                    {active && <Check size={15} className="accent-text" />}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
        <div className="model-popover-foot">
          <button
            type="button"
            className="popover-action"
            onClick={() => {
              setOpen(false);
              setModelsTab('local');
              setView('models');
            }}
          >
            <SlidersHorizontal size={14} />
            {t('chat.openModelSettings')}
          </button>
        </div>
      </Popover>
    </div>
  );
}
