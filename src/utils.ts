import type { TranslateFn, TranslationKey } from '@/i18n';

export function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}

export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* fall through to legacy path */
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export function basename(p: string): string {
  const parts = p.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] || p;
}

export function shortPath(p: string, max = 38): string {
  if (p.length <= max) return p;
  const head = p.slice(0, Math.ceil(max / 2) - 2);
  const tail = p.slice(-Math.floor(max / 2) + 1);
  return `${head}…${tail}`;
}

export function formatRelative(ts: number, locale: string, t: TranslateFn): string {
  const diff = Date.now() - ts;
  if (diff < 60_000) return t('common.justNow');
  if (diff < 3_600_000) return t('common.minutesAgo', { n: Math.floor(diff / 60_000) });
  if (diff < 86_400_000) return t('common.hoursAgo', { n: Math.floor(diff / 3_600_000) });
  if (diff < 7 * 86_400_000) return t('common.daysAgo', { n: Math.floor(diff / 86_400_000) });
  try {
    return new Date(ts).toLocaleDateString(locale, { month: 'short', day: 'numeric' });
  } catch {
    return new Date(ts).toLocaleDateString();
  }
}

export function formatDate(ts: number | undefined, locale: string): string {
  if (!ts) return '';
  try {
    return new Date(ts).toLocaleDateString(locale, { year: 'numeric', month: 'short', day: 'numeric' });
  } catch {
    return new Date(ts).toLocaleDateString();
  }
}

export type SessionGroupKey = 'pinned' | 'today' | 'yesterday' | 'previous7' | 'older';

export function sessionGroup(ts: number, pinned?: boolean): SessionGroupKey {
  if (pinned) return 'pinned';
  const now = new Date();
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startYesterday = startToday - 86_400_000;
  if (ts >= startToday) return 'today';
  if (ts >= startYesterday) return 'yesterday';
  if (ts >= startToday - 7 * 86_400_000) return 'previous7';
  return 'older';
}

export function groupLabelKey(group: SessionGroupKey): TranslationKey {
  switch (group) {
    case 'pinned':
      return 'nav.pinned';
    case 'today':
      return 'nav.today';
    case 'yesterday':
      return 'nav.yesterday';
    case 'previous7':
      return 'nav.previous7';
    default:
      return 'nav.older';
  }
}

export function localeToBcp47(locale: string): string {
  switch (locale) {
    case 'zh-CN':
      return 'zh-CN';
    case 'zh-TW':
      return 'zh-TW';
    case 'ja':
      return 'ja-JP';
    case 'ko':
      return 'ko-KR';
    case 'de':
      return 'de-DE';
    default:
      return 'en-US';
  }
}
