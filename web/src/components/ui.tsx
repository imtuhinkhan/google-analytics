import type { ReactNode } from 'react';
import type { StreamState } from '../lib/hooks';
import type { LiveStatus } from '../lib/types';

export function LiveDot({ state, pulseKey }: { state: StreamState; pulseKey?: number }) {
  const color = state === 'live' ? 'bg-signal' : state === 'paused' ? 'bg-ink-400' : state === 'offline' ? 'bg-coral' : 'bg-amber';
  return (
    <span className="relative inline-flex h-2.5 w-2.5" aria-hidden>
      {state === 'live' && <span key={pulseKey} className={`pulse-ring absolute inset-0 rounded-full ${color}`} />}
      <span className={`relative inline-flex h-2.5 w-2.5 rounded-full ${color}`} />
    </span>
  );
}

export function Sparkline({ points, width = 120, height = 32, muted = false }: { points: number[]; width?: number; height?: number; muted?: boolean }) {
  if (points.length < 2) {
    return (
      <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden>
        <line x1="0" x2={width} y1={height - 2} y2={height - 2} className="stroke-ink-700" strokeDasharray="2 4" />
      </svg>
    );
  }
  const max = Math.max(...points, 1);
  const step = width / (points.length - 1);
  const xy = points.map((v, i) => [i * step, height - 2 - (v / max) * (height - 6)] as const);
  const line = xy.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  const area = `${line} L${width},${height} L0,${height} Z`;
  const stroke = muted ? 'var(--color-ink-600)' : 'var(--color-signal)';
  const id = `g${Math.round(points.reduce((a, b) => a + b, 0) * 7 + points.length)}`;
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden className="overflow-visible">
      <defs>
        <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stopColor={stroke} stopOpacity={muted ? 0.15 : 0.28} />
          <stop offset="100%" stopColor={stroke} stopOpacity={0} />
        </linearGradient>
      </defs>
      <path d={area} fill={`url(#${id})`} />
      <path d={line} fill="none" stroke={stroke} strokeWidth={1.6} strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={xy[xy.length - 1][0]} cy={xy[xy.length - 1][1]} r={2.4} fill={stroke} />
    </svg>
  );
}

export function Change({ value }: { value: number | null }) {
  if (value === null) return <span className="text-xs text-ink-400">–</span>;
  if (value === 0) return <span className="font-mono text-xs text-ink-400">±0</span>;
  const up = value > 0;
  return (
    <span className={`inline-flex items-center gap-0.5 font-mono text-xs ${up ? 'text-signal' : 'text-coral'}`} title="Change against 5 minutes ago">
      <svg width="9" height="9" viewBox="0 0 10 10" aria-hidden className={up ? '' : 'rotate-180'}>
        <path d="M5 1 9 8H1z" fill="currentColor" />
      </svg>
      {Math.abs(value)}
      <span className="sr-only">{up ? 'more' : 'fewer'} than 5 minutes ago</span>
    </span>
  );
}

const STATUS_STYLE: Record<LiveStatus, string> = {
  pending: 'text-ink-400',
  ok: 'text-ink-400',
  slowed: 'text-amber',
  backing_off: 'text-amber',
  error: 'text-coral',
};

export function statusTone(status: LiveStatus): string {
  return STATUS_STYLE[status];
}

export function Panel({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-2xl border border-ink-700/80 bg-ink-850/80 backdrop-blur-sm ${className}`}>{children}</div>;
}

export function Button({
  children,
  onClick,
  variant = 'ghost',
  disabled,
  type = 'button',
  title,
}: {
  children: ReactNode;
  onClick?: () => void;
  variant?: 'primary' | 'ghost' | 'danger';
  disabled?: boolean;
  type?: 'button' | 'submit';
  title?: string;
}) {
  const styles = {
    primary: 'bg-signal text-ink-950 hover:bg-[#5be6aa] font-semibold',
    ghost: 'border border-ink-700 bg-ink-800/60 text-ink-200 hover:border-ink-600 hover:text-ink-100',
    danger: 'border border-coral/40 text-coral hover:bg-coral/10',
  }[variant];
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      title={title}
      className={`inline-flex h-9 items-center gap-2 rounded-lg px-3.5 text-sm transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal disabled:cursor-not-allowed disabled:opacity-50 ${styles}`}
    >
      {children}
    </button>
  );
}

export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal ${checked ? 'bg-signal' : 'bg-ink-700'}`}
    >
      <span className={`inline-block h-4 w-4 rounded-full bg-ink-950 shadow transition ${checked ? 'translate-x-4.5' : 'translate-x-0.5'}`} />
    </button>
  );
}

export function Spinner() {
  return <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-ink-600 border-t-signal" aria-label="Loading" />;
}
