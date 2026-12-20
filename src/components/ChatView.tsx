import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  Bug,
  Compass,
  Cpu,
  FlaskConical,
  FolderOpen,
  Rocket,
  Sparkles,
} from 'lucide-react';
import type { ChatMessage, Session } from '@shared/types';
import { useAppStore } from '@/store/useAppStore';
import { useT } from '@/hooks/useT';
import { basename, cx } from '@/utils';
import { LogoMark } from './Logo';
import { MessageView } from './MessageView';
import { Composer } from './Composer';
import { Spinner } from './ui';
import type { TranslationKey } from '@/i18n';

const SUGGESTIONS: { icon: typeof Compass; title: TranslationKey; desc: TranslationKey; prompt: TranslationKey; tone: string }[] = [
  { icon: Compass, title: 'chat.suggestion1Title', desc: 'chat.suggestion1Desc', prompt: 'chat.suggestion1Prompt', tone: 'amber' },
  { icon: Bug, title: 'chat.suggestion2Title', desc: 'chat.suggestion2Desc', prompt: 'chat.suggestion2Prompt', tone: 'rose' },
  { icon: FlaskConical, title: 'chat.suggestion3Title', desc: 'chat.suggestion3Desc', prompt: 'chat.suggestion3Prompt', tone: 'teal' },
  { icon: Rocket, title: 'chat.suggestion4Title', desc: 'chat.suggestion4Desc', prompt: 'chat.suggestion4Prompt', tone: 'violet' },
];

function Welcome({ session }: { session: Session }) {
  const t = useT();
  const sendMessage = useAppStore((s) => s.sendMessage);
  const streaming = useAppStore((s) => s.streaming);
  const runtime = useAppStore((s) => s.runtime);
  const appInfo = useAppStore((s) => s.appInfo);
  const projects = useAppStore((s) => s.projects);
  const refreshProjects = useAppStore((s) => s.refreshProjects);
  const updateSession = useAppStore((s) => s.updateSession);
  const pushToast = useAppStore((s) => s.pushToast);
  const scanModels = useAppStore((s) => s.scanModels);

  const busy = !!streaming;

  const changeFolder = async () => {
    const dir = await window.somo.app.selectDirectory(t('chat.openFolder'), session.projectPath || undefined);
    if (!dir) return;
    try {
      await window.somo.sessions.addProject(dir);
      await refreshProjects();
      await updateSession(session.id, { projectPath: dir });
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : String(err));
    }
  };

  let runtimeTone = 'idle';
  let runtimeText = t('chat.runtimeIdle');
  if (runtime.status === 'running') {
    runtimeTone = 'ready';
    runtimeText = t('chat.runtimeReady');
  } else if (runtime.status === 'starting') {
    runtimeTone = 'loading';
    runtimeText = t('chat.runtimeLoading');
  } else if (runtime.status === 'error') {
    runtimeTone = 'error';
    runtimeText = t('chat.runtimeOffline');
  }

  return (
    <div className="welcome">
      <div className="welcome-glow" aria-hidden="true" />
      <div className="welcome-inner">
        <div className="welcome-emblem">
          <LogoMark size={54} />
        </div>
        <h1 className="welcome-title">{t('chat.welcomeTitle')}</h1>
        <p className="welcome-subtitle">{t('chat.welcomeSubtitle')}</p>

        <div className="welcome-chips">
          <span className={cx('welcome-chip', `chip-${runtimeTone}`)}>
            <span className="runtime-dot" />
            {runtimeText}
          </span>
          <button type="button" className="welcome-chip welcome-chip-btn" onClick={() => void changeFolder()} title={session.projectPath}>
            <FolderOpen size={13} />
            <span className="welcome-chip-label">{t('chat.workspaceLabel')}</span>
            <span className="welcome-chip-strong">{basename(session.projectPath) || '—'}</span>
          </button>
          {!appInfo?.hasBundledModel && (
            <span className="welcome-chip chip-error">
              <AlertTriangle size={13} />
              {t('onboard.modelMissing')}
            </span>
          )}
          {projects.length === 0 && (
            <button type="button" className="welcome-chip welcome-chip-btn" onClick={() => void scanModels(false)}>
              <Cpu size={13} />
              {t('chat.scanModels')}
            </button>
          )}
        </div>

        <div className="suggestion-grid">
          {SUGGESTIONS.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.title}
                type="button"
                className={cx('suggestion-card', `tone-${item.tone}`)}
                disabled={busy}
                onClick={() => void sendMessage(t(item.prompt))}
              >
                <span className="suggestion-icon">
                  <Icon size={18} />
                </span>
                <span className="suggestion-body">
                  <span className="suggestion-title">{t(item.title)}</span>
                  <span className="suggestion-desc">{t(item.desc)}</span>
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export function ChatView() {
  const t = useT();
  const sessions = useAppStore((s) => s.sessions);
  const activeSessionId = useAppStore((s) => s.activeSessionId);
  const streaming = useAppStore((s) => s.streaming);
  const approvals = useAppStore((s) => s.approvals);
  const selectedModelRef = useAppStore((s) => s.selectedModelRef);
  const respondApproval = useAppStore((s) => s.respondApproval);
  const newSession = useAppStore((s) => s.newSession);
  const refreshProjects = useAppStore((s) => s.refreshProjects);
  const updateSession = useAppStore((s) => s.updateSession);
  const pushToast = useAppStore((s) => s.pushToast);

  const session = sessions.find((s) => s.id === activeSessionId) || null;
  const scrollRef = useRef<HTMLDivElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const atBottomRef = useRef(true);
  const lastSessionRef = useRef<string | null>(null);
  const [showJump, setShowJump] = useState(false);

  const streamingHere = !!streaming && streaming.sessionId === session?.id;
  const messageCount = session?.messages.length ?? 0;
  const partsSignature = streamingHere ? streaming!.parts.length : 0;
  const lastPartLen = streamingHere ? streaming!.parts[streaming!.parts.length - 1] : undefined;
  const contentTick = lastPartLen && 'text' in lastPartLen ? lastPartLen.text.length : 0;

  const scrollToBottom = useCallback((behavior: ScrollBehavior = 'auto') => {
    bottomRef.current?.scrollIntoView({ behavior, block: 'end' });
    atBottomRef.current = true;
    setShowJump(false);
  }, []);

  const onScroll = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    const near = distance < 96;
    atBottomRef.current = near;
    setShowJump(!near && (el.scrollHeight > el.clientHeight + 240));
  }, []);

  // Jump to the bottom whenever a different session is opened.
  useEffect(() => {
    if (lastSessionRef.current !== activeSessionId) {
      lastSessionRef.current = activeSessionId;
      atBottomRef.current = true;
      setShowJump(false);
      window.requestAnimationFrame(() => scrollToBottom('auto'));
    }
  }, [activeSessionId, scrollToBottom]);

  // Follow new content when the user is already near the bottom.
  useEffect(() => {
    if (atBottomRef.current) {
      window.requestAnimationFrame(() => scrollToBottom('auto'));
    }
  }, [messageCount, partsSignature, contentTick, activeSessionId, scrollToBottom]);

  const streamingMessage: ChatMessage | null = useMemo(() => {
    if (!streamingHere || !streaming) return null;
    return {
      id: streaming.messageId,
      role: 'assistant',
      createdAt: Date.now(),
      parts: streaming.parts,
      modelRef: selectedModelRef,
    };
  }, [streamingHere, streaming, selectedModelRef]);

  const changeProject = async () => {
    if (!session) return;
    const dir = await window.somo.app.selectDirectory(t('chat.openFolder'), session.projectPath || undefined);
    if (!dir) return;
    if (dir === session.projectPath) return;
    try {
      await window.somo.sessions.addProject(dir);
      await refreshProjects();
      if (session.messages.length === 0 && !streamingHere) {
        await updateSession(session.id, { projectPath: dir });
      } else {
        await newSession(dir);
      }
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : String(err));
    }
  };

  if (!session) {
    return (
      <div className="chat-view chat-empty-state">
        <Spinner size={18} />
      </div>
    );
  }

  const isEmpty = session.messages.length === 0 && !streamingHere;

  return (
    <div className="chat-view">
      {!isEmpty && (
        <header className="chat-topbar">
          <div className="chat-topbar-left">
            <h1 className="chat-title" title={session.title || t('nav.untitled')}>
              {session.title || t('nav.untitled')}
            </h1>
            <button type="button" className="project-pill" onClick={() => void changeProject()} title={`${t('chat.openFolder')} · ${session.projectPath}`}>
              <FolderOpen size={13} />
              <span>{basename(session.projectPath) || '—'}</span>
            </button>
          </div>
          <div className="chat-topbar-right">
            {session.mode === 'plan' && (
              <span className="topbar-badge topbar-badge-plan" title={t('chat.modePlanHint')}>
                <Compass size={13} />
                {t('chat.modePlan')}
              </span>
            )}
            {session.skills !== null && (
              <span className="topbar-badge" title={t('chat.skillsTitle')}>
                <Sparkles size={13} />
                {session.skills.length}
              </span>
            )}
          </div>
        </header>
      )}

      <div className="chat-scroll" ref={scrollRef} onScroll={onScroll}>
        {isEmpty ? (
          <Welcome session={session} />
        ) : (
          <div className="messages">
            {session.messages.map((message) => (
              <MessageView key={message.id} message={message} approvals={approvals} onRespond={respondApproval} />
            ))}
            {streamingMessage && (
              <MessageView
                key={streamingMessage.id}
                message={streamingMessage}
                streamingParts={streaming!.parts}
                isStreaming
                approvals={approvals}
                onRespond={respondApproval}
              />
            )}
            <div ref={bottomRef} className="messages-end" />
          </div>
        )}
      </div>

      {showJump && (
        <button type="button" className="jump-latest" onClick={() => scrollToBottom('smooth')}>
          <ArrowDown size={14} />
          {t('chat.jumpLatest')}
        </button>
      )}

      <Composer session={session} />
    </div>
  );
}
