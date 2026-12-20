import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUp, Check, ChevronDown, Compass, RotateCcw, Sparkles, Square, Wrench } from 'lucide-react';
import type { Session } from '@shared/types';
import { useAppStore } from '@/store/useAppStore';
import { useT } from '@/hooks/useT';
import { cx } from '@/utils';
import { ModelPicker } from './ModelPicker';
import { SnapshotMenu } from './SnapshotMenu';
import { Popover, Spinner } from './ui';

function ModeChip({ session }: { session: Session }) {
  const t = useT();
  const updateSession = useAppStore((s) => s.updateSession);
  const streaming = useAppStore((s) => s.streaming);
  const plan = session.mode === 'plan';
  return (
    <button
      type="button"
      className={cx('composer-chip', 'mode-chip', plan && 'is-plan')}
      onClick={() => void updateSession(session.id, { mode: plan ? 'build' : 'plan' })}
      disabled={streaming?.sessionId === session.id}
      title={plan ? t('chat.modePlanHint') : t('chat.modeBuildHint')}
    >
      {plan ? <Compass size={14} /> : <Wrench size={14} />}
      <span>{plan ? t('chat.modePlan') : t('chat.modeBuild')}</span>
    </button>
  );
}

function SkillsMenu({ session }: { session: Session }) {
  const t = useT();
  const skills = useAppStore((s) => s.skills);
  const updateSessionSkills = useAppStore((s) => s.updateSessionSkills);
  const setView = useAppStore((s) => s.setView);
  const [open, setOpen] = useState(false);

  const inherited = session.skills === null;
  const activeIds = useMemo(() => {
    if (inherited) return skills.filter((s) => s.enabled).map((s) => s.id);
    const wanted = new Set(session.skills || []);
    return skills.filter((s) => wanted.has(s.id)).map((s) => s.id);
  }, [skills, session.skills, inherited]);

  const toggle = (id: string) => {
    const current = new Set(activeIds);
    if (current.has(id)) current.delete(id);
    else current.add(id);
    void updateSessionSkills(Array.from(current));
  };

  return (
    <div className="skills-chip-wrap">
      <button
        type="button"
        className={cx('composer-chip', activeIds.length > 0 && 'is-active', open && 'is-open')}
        onClick={() => setOpen((v) => !v)}
        title={t('chat.skillsTitle')}
      >
        <Sparkles size={14} />
        <span>{t('chat.skillsButton')}</span>
        {activeIds.length > 0 && <span className="chip-count">{activeIds.length}</span>}
        {!inherited && <span className="chip-dot" title={t('chat.skillsTitle')} />}
        <ChevronDown size={13} className="chip-chev" />
      </button>
      <Popover open={open} onClose={() => setOpen(false)} className="skills-popover">
        <div className="skills-popover-head">
          <div className="skills-popover-title">{t('chat.skillsTitle')}</div>
          <div className="skills-popover-hint">{t('chat.skillsHint')}</div>
        </div>
        <div className="skills-popover-list">
          {skills.length === 0 && <div className="model-popover-empty">{t('skills.empty')}</div>}
          {skills.map((skill) => {
            const active = activeIds.includes(skill.id);
            return (
              <button
                key={skill.id}
                type="button"
                className={cx('skill-check-item', active && 'is-active')}
                onClick={() => toggle(skill.id)}
              >
                <span className={cx('checkbox', active && 'is-checked')}>{active && <Check size={12} strokeWidth={3} />}</span>
                <span className="skill-check-text">
                  <span className="skill-check-name">{skill.name}</span>
                  {skill.description && <span className="skill-check-desc">{skill.description}</span>}
                </span>
              </button>
            );
          })}
        </div>
        <div className="popover-divider" />
        <button
          type="button"
          className="popover-action"
          disabled={inherited}
          onClick={() => {
            void updateSessionSkills(null);
            setOpen(false);
          }}
        >
          <RotateCcw size={14} />
          {t('chat.skillsReset')}
        </button>
        <button
          type="button"
          className="popover-action"
          onClick={() => {
            setOpen(false);
            setView('skills');
          }}
        >
          <Wrench size={14} />
          {t('chat.skillsManage')}
        </button>
      </Popover>
    </div>
  );
}

export function Composer({ session }: { session: Session }) {
  const t = useT();
  const [text, setText] = useState('');
  const [focused, setFocused] = useState(false);
  const taRef = useRef<HTMLTextAreaElement>(null);
  const sendMessage = useAppStore((s) => s.sendMessage);
  const stopGeneration = useAppStore((s) => s.stopGeneration);
  const streaming = useAppStore((s) => s.streaming);
  const sendShortcut = useAppStore((s) => s.settings?.sendShortcut ?? 'enter');
  const runtime = useAppStore((s) => s.runtime);

  const streamingHere = streaming?.sessionId === session.id;
  const busyElsewhere = !!streaming && !streamingHere;

  useEffect(() => {
    const el = taRef.current;
    if (!el) return;
    el.style.height = '0px';
    const next = Math.min(Math.max(el.scrollHeight, 24), 220);
    el.style.height = `${next}px`;
    el.style.overflowY = el.scrollHeight > 220 ? 'auto' : 'hidden';
  }, [text]);

  // Refocus the composer whenever the user switches sessions.
  useEffect(() => {
    const id = window.setTimeout(() => taRef.current?.focus(), 60);
    return () => window.clearTimeout(id);
  }, [session.id]);

  const submit = async () => {
    const value = text.trim();
    if (!value || streamingHere || busyElsewhere) return;
    setText('');
    const ok = await sendMessage(value);
    if (!ok) {
      // Restore the draft so the user does not lose their message.
      setText((cur) => cur || value);
    }
    window.setTimeout(() => taRef.current?.focus(), 20);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key !== 'Enter') return;
    if (e.nativeEvent.isComposing) return;
    const mod = e.ctrlKey || e.metaKey;
    if (sendShortcut === 'enter') {
      if (mod) {
        e.preventDefault();
        void submit();
      } else if (!e.shiftKey) {
        e.preventDefault();
        void submit();
      }
    } else {
      // Ctrl+Enter sends; Enter (with or without Shift) inserts a newline.
      if (mod) {
        e.preventDefault();
        void submit();
      }
    }
  };

  const canSend = text.trim().length > 0 && !streamingHere && !busyElsewhere;
  const warming = streamingHere && runtime.status === 'starting';

  return (
    <div className="composer-wrap">
      <div className={cx('composer', focused && 'is-focused', streamingHere && 'is-streaming')}>
        <textarea
          ref={taRef}
          className="composer-input"
          value={text}
          rows={1}
          spellCheck={false}
          placeholder={t('chat.placeholder')}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKeyDown}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          disabled={busyElsewhere}
        />
        <div className="composer-bar">
          <div className="composer-bar-left">
            <ModeChip session={session} />
            <ModelPicker variant="bar" />
            <SkillsMenu session={session} />
            <SnapshotMenu session={session} disabled={streamingHere} />
          </div>
          <div className="composer-bar-right">
            <span className="composer-hint">
              {sendShortcut === 'enter' ? t('chat.sendHintEnter') : t('chat.sendHintCtrlEnter')}
            </span>
            {streamingHere ? (
              <button type="button" className="send-btn stop-btn" onClick={() => void stopGeneration()} title={t('chat.stop')} aria-label={t('chat.stop')}>
                <Square size={13} fill="currentColor" />
              </button>
            ) : (
              <button
                type="button"
                className={cx('send-btn', canSend && 'is-ready')}
                onClick={() => void submit()}
                disabled={!canSend}
                title={t('chat.send')}
                aria-label={t('chat.send')}
              >
                {warming ? <Spinner size={15} /> : <ArrowUp size={17} strokeWidth={2.6} />}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
