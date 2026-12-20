import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import { cx } from '@/utils';

export function ToastHost() {
  const toasts = useAppStore((s) => s.toasts);
  const dismiss = useAppStore((s) => s.dismissToast);
  if (toasts.length === 0) return null;
  return (
    <div className="toast-host" aria-live="polite">
      {toasts.map((toast) => {
        const Icon = toast.kind === 'success' ? CheckCircle2 : toast.kind === 'error' ? XCircle : toast.kind === 'warning' ? AlertTriangle : Info;
        const lines = toast.message.split('\n');
        return (
          <div key={toast.id} className={cx('toast', `toast-${toast.kind}`)} role="status">
            <Icon size={17} className="toast-icon" />
            <div className="toast-text">
              <div className="toast-title">{lines[0]}</div>
              {lines.length > 1 && <div className="toast-detail">{lines.slice(1).join('\n')}</div>}
            </div>
            <button type="button" className="toast-close" onClick={() => dismiss(toast.id)} aria-label="Dismiss">
              <X size={14} />
            </button>
          </div>
        );
      })}
    </div>
  );
}
