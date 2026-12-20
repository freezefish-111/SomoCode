import { useEffect, useState } from 'react';
import { Archive, Check, FileText, FolderOpen, Pencil, Plus, RotateCcw, Trash2 } from 'lucide-react';
import type { Session, SnapshotCompareResult, SnapshotMeta } from '@shared/types';
import { formatBytes } from '@shared/defaults';
import { useAppStore } from '@/store/useAppStore';
import { useT } from '@/hooks/useT';
import { cx, formatRelative } from '@/utils';
import { ConfirmDialog, Modal, Popover, Spinner } from './ui';

const errMsg = (err: unknown): string => (err instanceof Error ? err.message : String(err));

function statusLabel(t: ReturnType<typeof useT>, status: 'added' | 'modified' | 'deleted'): string {
  if (status === 'added') return t('chat.snapshotStatusAdded');
  if (status === 'deleted') return t('chat.snapshotStatusDeleted');
  return t('chat.snapshotStatusModified');
}

function CompareModal({
  data,
  onClose,
}: {
  data: { meta: SnapshotMeta; result: SnapshotCompareResult } | null;
  onClose: () => void;
}) {
  const t = useT();
  if (!data) return null;
  const { meta, result } = data;
  const shown = result.changes.slice(0, 60);
  return (
    <Modal open onClose={onClose} size="xl" title={t('chat.snapshotCompareTitle', { label: meta.label })} subtitle={result.workspace}>
      {result.changes.length === 0 ? (
        <div className="snapshot-no-changes">
          <Check size={16} />
          {t('chat.snapshotNoChanges')}
        </div>
      ) : (
        <div className="snapshot-diff-list">
          {shown.map((change) => (
            <div key={change.path} className="snapshot-diff-file">
              <div className="snapshot-diff-head">
                <span className={cx('snapshot-status', `is-${change.status}`)}>{statusLabel(t, change.status)}</span>
                <code className="snapshot-diff-path">{change.path}</code>
                {change.binary ? (
                  <span className="snapshot-diff-meta">{t('chat.snapshotBinary')}</span>
                ) : (
                  <span className="snapshot-diff-meta">
                    <span className="diff-add-count">+{change.added}</span> <span className="diff-del-count">−{change.removed}</span>
                  </span>
                )}
              </div>
              {change.diff && change.diff.length > 0 && (
                <pre className="snapshot-diff-body">
                  {change.diff.map((line, idx) => (
                    <div key={idx} className={cx('snapshot-diff-line', `is-${line.kind}`)}>
                      {line.kind === 'hunk' ? line.text : `${line.kind === 'add' ? '+' : line.kind === 'del' ? '−' : ' '} ${line.text}`}
                    </div>
                  ))}
                </pre>
              )}
              {change.truncated && <div className="snapshot-diff-note">{t('chat.snapshotDiffTruncated')}</div>}
            </div>
          ))}
          {result.changes.length > shown.length && (
            <div className="snapshot-diff-note">{t('chat.snapshotMoreChanges', { count: result.changes.length - shown.length })}</div>
          )}
          {result.truncated && <div className="snapshot-diff-note">{t('chat.snapshotCompareTruncated')}</div>}
        </div>
      )}
    </Modal>
  );
}

export function SnapshotMenu({ session, disabled }: { session: Session; disabled?: boolean }) {
  const t = useT();
  const pushToast = useAppStore((s) => s.pushToast);
  const language = useAppStore((s) => s.settings?.language ?? 'en');
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<SnapshotMeta[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [compare, setCompare] = useState<{ meta: SnapshotMeta; result: SnapshotCompareResult } | null>(null);
  const [restoreTarget, setRestoreTarget] = useState<SnapshotMeta | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<SnapshotMeta | null>(null);

  const refresh = async () => {
    try {
      setItems(await window.somo.snapshots.list(session.projectPath));
    } catch (err) {
      pushToast('error', errMsg(err));
    }
  };

  // The composer is reused when switching sessions; never show another workspace's snapshots.
  useEffect(() => {
    if (open) void refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.projectPath]);

  const toggle = () => {
    const next = !open;
    setOpen(next);
    if (next) void refresh();
  };

  const createSnapshot = async () => {
    setBusy('create');
    try {
      const meta = await window.somo.snapshots.create(session.projectPath);
      pushToast('success', t('chat.snapshotCreated', { label: meta.label }));
      await refresh();
    } catch (err) {
      pushToast('error', errMsg(err));
    } finally {
      setBusy(null);
    }
  };

  const openCompare = async (meta: SnapshotMeta) => {
    setBusy(meta.id);
    try {
      const result = await window.somo.snapshots.compare(meta.id);
      setCompare({ meta, result });
    } catch (err) {
      pushToast('error', errMsg(err));
    } finally {
      setBusy(null);
    }
  };

  const doRestore = async () => {
    const meta = restoreTarget;
    setRestoreTarget(null);
    if (!meta) return;
    setBusy(meta.id);
    try {
      const res = await window.somo.snapshots.restore(meta.id);
      pushToast('success', t('chat.snapshotRestored', { restored: res.restored, removed: res.removed }));
      await refresh();
    } catch (err) {
      pushToast('error', errMsg(err));
    } finally {
      setBusy(null);
    }
  };

  const doDelete = async () => {
    const meta = deleteTarget;
    setDeleteTarget(null);
    if (!meta) return;
    setBusy(meta.id);
    try {
      await window.somo.snapshots.remove(meta.id);
      pushToast('success', t('chat.snapshotDeleted', { label: meta.label }));
      await refresh();
    } catch (err) {
      pushToast('error', errMsg(err));
    } finally {
      setBusy(null);
    }
  };

  const working = busy !== null;

  return (
    <div className="snapshot-menu-wrap">
      <button
        type="button"
        className={cx('composer-chip', open && 'is-open', items && items.length > 0 && 'is-active')}
        onClick={toggle}
        title={t('chat.snapshotsHint')}
      >
        <Archive size={14} />
        <span>{t('chat.snapshots')}</span>
        {items && items.length > 0 && <span className="chip-count">{items.length}</span>}
      </button>

      <Popover open={open} onClose={() => setOpen(false)} className="snapshot-popover">
        <div className="skills-popover-head">
          <div className="skills-popover-title">{t('chat.snapshotsTitle')}</div>
          <div className="skills-popover-hint">{t('chat.snapshotsHint')}</div>
        </div>
        <button type="button" className="btn btn-secondary btn-sm snapshot-create" onClick={() => void createSnapshot()} disabled={working || disabled}>
          {busy === 'create' ? <Spinner size={13} /> : <Plus size={14} />}
          {t('chat.snapshotCreate')}
        </button>
        <div className="snapshot-list">
          {items === null && (
            <div className="model-popover-empty">
              <Spinner size={14} />
            </div>
          )}
          {items !== null && items.length === 0 && <div className="model-popover-empty">{t('chat.snapshotEmpty')}</div>}
          {(items || []).map((item) => (
            <div key={item.id} className="snapshot-item">
              <span className="snapshot-item-icon">
                <FileText size={14} />
              </span>
              <span className="snapshot-item-text">
                <span className="snapshot-item-label">{item.label}</span>
                <span className="snapshot-item-meta">
                  {t('chat.snapshotFiles', { count: item.totalFiles })} · {formatBytes(item.totalBytes)} · {formatRelative(item.createdAt, language, t)}
                </span>
              </span>
              <span className="snapshot-item-actions">
                <button type="button" className="icon-btn" title={t('chat.snapshotCompare')} onClick={() => void openCompare(item)} disabled={working}>
                  {busy === item.id ? <Spinner size={13} /> : <Pencil size={13} />}
                </button>
                <button
                  type="button"
                  className="icon-btn"
                  title={t('chat.snapshotRestore')}
                  onClick={() => setRestoreTarget(item)}
                  disabled={working || disabled}
                >
                  <RotateCcw size={13} />
                </button>
                <button type="button" className="icon-btn" title={t('chat.snapshotDelete')} onClick={() => setDeleteTarget(item)} disabled={working}>
                  <Trash2 size={13} />
                </button>
              </span>
            </div>
          ))}
        </div>
        <div className="popover-divider" />
        <button type="button" className="popover-action" onClick={() => void window.somo.snapshots.openFolder()}>
          <FolderOpen size={14} />
          {t('chat.snapshotOpenFolder')}
        </button>
      </Popover>

      <CompareModal data={compare} onClose={() => setCompare(null)} />

      <ConfirmDialog
        open={!!restoreTarget}
        title={t('chat.snapshotRestoreTitle')}
        body={t('chat.snapshotRestoreBody', { label: restoreTarget?.label || '' })}
        confirmLabel={t('chat.snapshotRestore')}
        cancelLabel={t('common.cancel')}
        danger={false}
        onCancel={() => setRestoreTarget(null)}
        onConfirm={() => void doRestore()}
      />

      <ConfirmDialog
        open={!!deleteTarget}
        title={t('chat.snapshotDeleteTitle')}
        body={t('chat.snapshotDeleteBody', { label: deleteTarget?.label || '' })}
        confirmLabel={t('common.delete')}
        cancelLabel={t('common.cancel')}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => void doDelete()}
      />
    </div>
  );
}
