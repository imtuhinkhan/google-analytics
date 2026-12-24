import { useNavigate } from 'react-router-dom';
import { formatNumber } from '../lib/format';
import type { LiveProperty } from '../lib/types';
import { statusLine } from './PropertyCard';
import { Change, Sparkline, statusTone } from './ui';

export function PropertyTable({ list, now }: { list: LiveProperty[]; now: number }) {
  const navigate = useNavigate();
  return (
    <div className="overflow-x-auto rounded-2xl border border-ink-700/80 bg-ink-850/80">
      <table className="w-full min-w-[640px] text-sm">
        <thead>
          <tr className="border-b border-ink-700/80 text-left text-[11px] uppercase tracking-[0.12em] text-ink-400">
            <th className="px-4 py-3 font-medium">Property</th>
            <th className="px-4 py-3 text-right font-medium">Live users</th>
            <th className="px-4 py-3 text-right font-medium">5 min</th>
            <th className="px-4 py-3 font-medium">Last hour</th>
            <th className="px-4 py-3 font-medium">Status</th>
          </tr>
        </thead>
        <tbody>
          {list.map((p) => (
            <tr
              key={p.propertyId}
              tabIndex={0}
              onClick={() => navigate(`/property/${p.numericId}`)}
              onKeyDown={(e) => e.key === 'Enter' && navigate(`/property/${p.numericId}`)}
              className={`cursor-pointer border-b border-ink-800 last:border-0 hover:bg-ink-800/60 focus-visible:bg-ink-800 focus-visible:outline-none ${(p.activeUsers ?? 0) === 0 ? 'text-ink-400' : ''}`}
            >
              <td className="px-4 py-2.5">
                <div className="font-medium text-ink-100">{p.displayName}</div>
                <div className="text-xs text-ink-400">{p.accountName}</div>
              </td>
              <td className="px-4 py-2.5 text-right font-display text-xl font-bold tabular">{formatNumber(p.activeUsers)}</td>
              <td className="px-4 py-2.5 text-right">
                <Change value={p.change5m} />
              </td>
              <td className="px-4 py-2.5">
                <Sparkline points={p.sparkline.map((s) => s.v)} width={110} height={26} muted={(p.activeUsers ?? 0) === 0} />
              </td>
              <td className={`max-w-[260px] truncate px-4 py-2.5 text-xs ${statusTone(p.status)}`}>{statusLine(p, now)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
