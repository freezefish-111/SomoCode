import { useId } from 'react';

export function LogoMark({ size = 28, className }: { size?: number; className?: string }) {
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" className={className} aria-hidden="true" style={{ flexShrink: 0 }}>
      <defs>
        <linearGradient id={`g_${id}`} x1="8" y1="4" x2="56" y2="60" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#ffcf76" />
          <stop offset="0.48" stopColor="#f5a623" />
          <stop offset="1" stopColor="#d8780d" />
        </linearGradient>
        <linearGradient id={`s_${id}`} x1="20" y1="16" x2="44" y2="48" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#221606" />
          <stop offset="1" stopColor="#120c04" />
        </linearGradient>
      </defs>
      <rect x="3" y="3" width="58" height="58" rx="17" fill={`url(#g_${id})`} />
      <rect x="3.75" y="3.75" width="56.5" height="56.5" rx="16.25" fill="none" stroke="rgba(255,255,255,0.35)" strokeWidth="1.5" />
      <path
        d="M40.5 21.5H27.2c-4.3 0-7.7 2.9-7.7 6.8 0 3.9 3.1 6.3 7.9 6.8l9.2.9c2.8.3 4.4 1.4 4.4 3.1 0 1.8-2 3-5.4 3H21.5"
        fill="none"
        stroke={`url(#s_${id})`}
        strokeWidth="7.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="44.5" cy="41.8" r="3.6" fill="#fff3dc" opacity="0.95" />
    </svg>
  );
}

export function Wordmark({ compact = false }: { compact?: boolean }) {
  return (
    <span className="wordmark">
      <span className="wordmark-somo">Somo</span>
      <span className="wordmark-code">Code</span>
      {!compact && <span className="wordmark-dot">.</span>}
    </span>
  );
}
