import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  Check,
  ChevronDown,
  ChevronRight,
  FilePlus2,
  FileText,
  FolderTree,
  Globe,
  Pencil,
  Search,
  ShieldAlert,
  Terminal,
  X,
} from 'lucide-react';
import type { ApprovalRequest, ToolPart } from '@shared/types';
import { summarizeToolCall } from '@shared/tools-summary';
import { useT } from '@/hooks/useT';
import { cx } from '@/utils';
import { Spinner } from './ui';

const TOOL_ICONS: Record<string, typeof FileText> = {
  read_file: FileText,
  write_file: FilePlus2,
  edit_file: Pencil,
  list_files: FolderTree,
  search_files: Search,
  run_command: Terminal,
  fetch_url: Globe,
  save_snapshot: Archive,
  list_snapshots: Archive,
};

function clipText(text: string, max: number): string {
  if (text.length <= max) return text;
  return `${text.slice(0, max)}\n… (+${text.length - max} chars)`;
}

export function ToolCard({
  part,
  approval,
  onRespond,
  defaultOpen,
}: {
  part: ToolPart;
  approval?: ApprovalRequest;
  onRespond: (approvalId: string, decision: 'allow' | 'deny', always?: boolean) => void;
  defaultOpen?: boolean;
}) {
  const t = useT();
  const [open, setOpen] = useState<boolean>(!!defaultOpen || part.status === 'awaiting_approval' || part.status === 'error');

  useEffect(() => {
    if (approval) setOpen(true);
  }, [approval]);

  const Icon = TOOL_ICONS[part.name] || Terminal;
  const summary = summarizeToolCall(part.name, part.args);
  const awaiting = part.status === 'awaiting_approval' || !!approval;
  const running = part.status === 'running' || part.status === 'pending';
  const hasBody = !!(part.result || part.error || awaiting || Object.keys(part.args).length > 0);

  let statusLabel = '';
  let statusClass = '';
  switch (part.status) {
    case 'awaiting_approval':
      statusLabel = t('chat.toolAwaiting');
      statusClass = 'is-waiting';
      break;
    case 'running':
    case 'pending':
      statusLabel = t('chat.toolRunning');
      statusClass = 'is-running';
      break;
    case 'success':
      statusLabel = t('chat.toolSuccess');
      statusClass = 'is-success';
      break;
    case 'denied':
      statusLabel = t('chat.toolDenied');
      statusClass = 'is-denied';
      break;
    default:
      statusLabel = t('chat.toolError');
      statusClass = 'is-error';
  }

  const pathArg = typeof part.args.path === 'string' ? part.args.path : '';
  const commandArg = typeof part.args.command === 'string' ? part.args.command : '';
  const patternArg = typeof part.args.pattern === 'string' ? part.args.pattern : '';
  const contentArg = typeof part.args.content === 'string' ? part.args.content : '';
  const oldTextArg = typeof part.args.old_text === 'string' ? part.args.old_text : '';
  const newTextArg = typeof part.args.new_text === 'string' ? part.args.new_text : '';

  return (
    <div className={cx('tool-card', `tool-${part.status}`, awaiting && 'tool-awaiting')}>
      <button type="button" className="tool-head" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
        <span className={cx('tool-icon', statusClass)}>
          {running && !awaiting ? <Spinner size={14} /> : <Icon size={15} />}
        </span>
        <span className="tool-head-text">
          <span className="tool-name">{part.name}</span>
          <span className="tool-summary">{summary}</span>
        </span>
        {awaiting ? (
          <span className="tool-status is-waiting">
            <ShieldAlert size={13} />
            {t('chat.toolAwaiting')}
          </span>
        ) : (
          <span className={cx('tool-status', statusClass)}>
            {part.status === 'success' && <Check size={13} />}
            {part.status === 'error' && <AlertTriangle size={13} />}
            {part.status === 'denied' && <X size={13} />}
            {statusLabel}
            {typeof part.durationMs === 'number' && <span className="tool-duration">{(part.durationMs / 1000).toFixed(part.durationMs < 1000 ? 2 : 1)}s</span>}
          </span>
        )}
        {hasBody && <span className="tool-chev">{open ? <ChevronDown size={15} /> : <ChevronRight size={15} />}</span>}
      </button>

      {awaiting && approval && (
        <div className="approval-panel">
          <div className="approval-head">
            <span className="approval-badge">
              <ShieldAlert size={14} />
              {t('chat.approvalTitle')}
            </span>
            <span className="approval-hint">{t('chat.approvalHint')}</span>
          </div>
          <div className="approval-summary">{approval.summary}</div>
          {part.name === 'run_command' && commandArg && <pre className="approval-code">{commandArg}</pre>}
          {part.name === 'write_file' && (
            <pre className="approval-code">{`${pathArg}\n\n${clipText(contentArg, 900)}`}</pre>
          )}
          {part.name === 'edit_file' && (
            <div className="approval-diff">
              <div className="approval-diff-col approval-diff-old">
                <div className="approval-diff-label">− old</div>
                <pre>{clipText(oldTextArg, 700)}</pre>
              </div>
              <div className="approval-diff-col approval-diff-new">
                <div className="approval-diff-label">+ new</div>
                <pre>{clipText(newTextArg, 700)}</pre>
              </div>
            </div>
          )}
          <div className="approval-actions">
            <button type="button" className="btn btn-sm btn-primary" onClick={() => onRespond(approval.id, 'allow', false)}>
              <Check size={14} />
              {t('chat.allowOnce')}
            </button>
            <button type="button" className="btn btn-sm btn-secondary" onClick={() => onRespond(approval.id, 'allow', true)}>
              {t('chat.alwaysAllow')}
            </button>
            <button type="button" className="btn btn-sm btn-ghost approval-deny" onClick={() => onRespond(approval.id, 'deny', false)}>
              <X size={14} />
              {t('chat.deny')}
            </button>
          </div>
        </div>
      )}

      {open && hasBody && (
        <div className="tool-body">
          {!awaiting && commandArg && (
            <div className="tool-section">
              <div className="tool-section-label">$</div>
              <pre className="tool-command">{commandArg}</pre>
            </div>
          )}
          {(pathArg || patternArg) && !commandArg && (
            <div className="tool-args-line">
              {pathArg && <code className="inline-code">{pathArg}</code>}
              {patternArg && <code className="inline-code">{patternArg}</code>}
              {part.name === 'write_file' && contentArg && <span className="tool-args-meta">{contentArg.split('\n').length} lines</span>}
              {part.name === 'edit_file' && oldTextArg && (
                <span className="tool-args-meta">
                  {oldTextArg.split('\n').length} → {newTextArg.split('\n').length} lines
                </span>
              )}
            </div>
          )}
          {(part.result || part.error) && (
            <div className="tool-section">
              <div className="tool-section-label">{t('chat.toolOutput')}</div>
              <pre className={cx('tool-result', part.status === 'error' && 'is-error')}>{part.result || part.error}</pre>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
