import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Brain, Check, ChevronRight, Copy, Square, Wrench } from 'lucide-react';
import type { ApprovalRequest, ChatMessage, MessagePart } from '@shared/types';
import { parseModelRef } from '@shared/defaults';
import { useT } from '@/hooks/useT';
import { useAppStore, splitError } from '@/store/useAppStore';
import { basename, copyText, cx } from '@/utils';
import { LogoMark } from './Logo';
import { Markdown } from './Markdown';
import { ToolCard } from './ToolCard';
import { Spinner } from './ui';

export function modelLabel(ref?: string | null): string {
  const parsed = parseModelRef(ref || '');
  switch (parsed.source) {
    case 'bundled':
      return 'SomaCoder-4B';
    case 'ollama':
      return parsed.name;
    case 'gguf':
      return basename(parsed.path).replace(/\.gguf$/i, '');
    case 'api':
      return parsed.model;
    default:
      return 'SomaCoder-4B';
  }
}

function ReasoningBlock({ text, streaming }: { text: string; streaming: boolean }) {
  const t = useT();
  const [open, setOpen] = useState(streaming);
  useEffect(() => {
    if (streaming) setOpen(true);
  }, [streaming]);
  return (
    <div className={cx('reasoning-block', open && 'is-open')}>
      <button type="button" className="reasoning-head" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
        <Brain size={14} />
        <span>{streaming ? t('chat.reasoningActive') : t('chat.reasoning')}</span>
        {streaming && <span className="thinking-dots"><i /><i /><i /></span>}
        <ChevronRight size={14} className={cx('reasoning-chev', open && 'is-open')} />
      </button>
      {open && <div className="reasoning-body">{text}</div>}
    </div>
  );
}

function ErrorPartView({ message }: { message: string }) {
  const t = useT();
  const setView = useAppStore((s) => s.setView);
  const setModelsTab = useAppStore((s) => s.setModelsTab);
  const { title, detail } = splitError(message);
  const isApi = /api key|authentication|http 4|http 5|provider|rate limit|quota|endpoint|model/i.test(message);
  return (
    <div className="error-part">
      <div className="error-part-head">
        <AlertTriangle size={16} />
        <span>{title}</span>
      </div>
      {detail && <pre className="error-part-detail">{detail}</pre>}
      <button
        type="button"
        className="btn btn-sm btn-secondary error-part-action"
        onClick={() => {
          setModelsTab(isApi ? 'api' : 'local');
          setView('models');
        }}
      >
        {t('chat.openModelSettings')}
      </button>
    </div>
  );
}

function TextWithCaret({ text, caret }: { text: string; caret: boolean }) {
  return (
    <div className={cx('msg-text', caret && 'is-streaming')}>
      <Markdown content={text} />
      {caret && <span className="stream-caret" />}
    </div>
  );
}

export function AssistantParts({
  parts,
  streaming,
  approvals,
  onRespond,
  modelRef,
}: {
  parts: MessagePart[];
  streaming: boolean;
  approvals: Record<string, ApprovalRequest>;
  onRespond: (approvalId: string, decision: 'allow' | 'deny', always?: boolean) => void;
  modelRef?: string;
}) {
  const t = useT();
  const showReasoning = useAppStore((s) => s.settings?.showReasoning ?? true);
  const runtime = useAppStore((s) => s.runtime);
  const selected = useAppStore((s) => s.selectedModelRef);
  const language = useAppStore((s) => s.settings?.language ?? 'en');
  const [copied, setCopied] = useState(false);

  const iconMap = useMemo(() => new Map(Object.entries(approvals)), [approvals]);
  void iconMap;

  const label = modelLabel(modelRef);
  const lastPart = parts[parts.length - 1];
  const plainText = parts
    .filter((p): p is Extract<MessagePart, { type: 'text' }> => p.type === 'text')
    .map((p) => p.text)
    .join('\n\n');

  const findApproval = (toolCallId: string): ApprovalRequest | undefined =>
    Object.values(approvals).find((a) => a.toolCallId === toolCallId);

  const onCopy = async () => {
    const ok = await copyText(plainText);
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    }
  };

  if (streaming && parts.length === 0) {
    const ref = modelRef || selected;
    const warming = runtime.status === 'starting';
    const error = runtime.status === 'error';
    return (
      <div className="assistant-body">
        <div className="assistant-loading">
          <div className="assistant-loading-head">
            <Spinner size={15} />
            <span>
              {warming
                ? t('chat.warming', { model: modelLabel(ref) })
                : error
                  ? t('nav.runtimeError')
                  : t('chat.thinking')}
            </span>
          </div>
          {warming && <div className="assistant-loading-sub">{t('chat.loadingModel')}</div>}
          {warming && (
            <div className="loading-bar">
              <span />
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="assistant-body">
      <div className="assistant-parts">
        {parts.map((part, idx) => {
          const isLast = idx === parts.length - 1;
          switch (part.type) {
            case 'reasoning':
              if (!showReasoning) return null;
              return <ReasoningBlock key={`r-${idx}`} text={part.text} streaming={streaming && isLast} />;
            case 'text':
              return <TextWithCaret key={`t-${idx}`} text={part.text} caret={streaming && isLast} />;
            case 'tool':
              return (
                <ToolCard
                  key={part.toolCallId || `tool-${idx}`}
                  part={part}
                  approval={findApproval(part.toolCallId)}
                  onRespond={onRespond}
                />
              );
            case 'error':
              return <ErrorPartView key={`e-${idx}`} message={part.message} />;
            default:
              return null;
          }
        })}
        {streaming && lastPart && lastPart.type !== 'text' && lastPart.type !== 'reasoning' && (
          <div className="assistant-working">
            <span className="thinking-dots"><i /><i /><i /></span>
            {t('chat.thinking')}
          </div>
        )}
        {!streaming && parts.length === 0 && <div className="empty-reply">{t('chat.emptyReply')}</div>}
      </div>

      {!streaming && (
        <div className="assistant-foot">
          <span className="assistant-model-tag">
            <span className="model-dot" />
            {label}
          </span>
          {plainText && (
            <button type="button" className="msg-action" onClick={() => void onCopy()} title={t('chat.copyMessage')}>
              {copied ? <Check size={13.5} /> : <Copy size={13.5} />}
              <span>{copied ? t('common.copied') : t('common.copy')}</span>
            </button>
          )}
        </div>
      )}
      {streaming && <span className="sr-only">{language}</span>}
    </div>
  );
}

export function MessageView({
  message,
  streamingParts,
  isStreaming,
  approvals,
  onRespond,
}: {
  message: ChatMessage;
  streamingParts?: MessagePart[];
  isStreaming?: boolean;
  approvals: Record<string, ApprovalRequest>;
  onRespond: (approvalId: string, decision: 'allow' | 'deny', always?: boolean) => void;
}) {
  const t = useT();
  const setView = useAppStore((s) => s.setView);
  const setModelsTab = useAppStore((s) => s.setModelsTab);

  if (message.role === 'user') {
    const text = message.parts
      .filter((p): p is Extract<MessagePart, { type: 'text' }> => p.type === 'text')
      .map((p) => p.text)
      .join('\n');
    return (
      <div className="message message-user">
        <div className="user-bubble">{text}</div>
      </div>
    );
  }

  const parts = streamingParts ?? message.parts;
  const streaming = !!isStreaming;

  return (
    <div className="message message-assistant">
      <div className="assistant-avatar">
        <LogoMark size={26} />
      </div>
      <div className="assistant-main">
        <div className="assistant-head">
          <span className="assistant-name">SomaCode</span>
          <span className="assistant-role">{modelLabel(message.modelRef)}</span>
        </div>
        <AssistantParts
          parts={parts}
          streaming={streaming}
          approvals={approvals}
          onRespond={onRespond}
          modelRef={message.modelRef}
        />
        {message.aborted && !streaming && (
          <div className="aborted-note">
            <Square size={11} />
            {t('chat.aborted')}
          </div>
        )}
        {parts.some((p) => p.type === 'error') && !streaming && (
          <button
            type="button"
            className="link-btn"
            onClick={() => {
              setModelsTab('local');
              setView('models');
            }}
          >
            <Wrench size={13} />
            {t('chat.openModelSettings')}
          </button>
        )}
      </div>
    </div>
  );
}
