import { Link } from 'react-router-dom';
import { clockTime, formatNumber, relativeTime } from '../lib/format';
import type { LiveProperty } from '../lib/types';
import { Change, Sparkline, statusTone } from './ui';

export function statusLine(p: LiveProperty, now: number): string {
  if (p.status === 'pending' && p.activeUsers === null) return 'Waiting for first count';
  if (p.status === 'backing_off' || p.status === 'error') {
    const retry = p.retryAt ? `, retry ${clockTime(p.retryAt)}` : '';
    return `${p.error ?? 'Update failed'}${retry} · last ok ${relativeTime(p.updatedAt, now)}`;
  }
  if (p.status === 'slowed') return `Quota low, updating less often · ${relativeTime(p.updatedAt, now)}`;
  return `Updated ${relativeTime(p.updatedAt, now)}`;
}

export function PropertyCard({ p, now, flash }: { p: LiveProperty; now: number; flash?: boolean }) {
  const zero = (p.activeUsers ?? 0) === 0;
  return (
    <Link
      to={`/property/${p.numericId}`}
      className={`group flex flex-col rounded-2xl border bg-ink-850/80 p-4 transition hover:-translate-y-0.5 hover:border-ink-600 hover:bg-ink-800/80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal ${
        p.status === 'error' ? 'border-coral/30' : 'border-ink-700/80'
      } ${zero ? 'opacity-60 hover:opacity-100' : ''}`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="truncate text-[15px] font-semibold text-ink-100" title={p.displayName}>
            {p.displayName}
          </h3>
          <p className="truncate text-xs text-ink-400">{p.accountName}</p>
        </div>
        <Change value={p.change5m} />
      </div>
      <div className="mt-4 flex items-end justify-between gap-3">
        <div>
          <div key={flash ? p.activeUsers ?? 'n' : undefined} className={`font-display text-4xl font-bold leading-none tabular ${flash ? 'count-flash' : ''}`}>
            {formatNumber(p.activeUsers)}
          </div>
          <div className="mt-1 text-[11px] uppercase tracking-[0.12em] text-ink-400">users · 30 min</div>
        </div>
        <Sparkline points={p.sparkline.map((s) => s.v)} muted={zero} />
      </div>
      <p className={`mt-4 truncate border-t border-ink-700/60 pt-2.5 text-xs ${statusTone(p.status)}`}>{statusLine(p, now)}</p>
    </Link>
  );
}
