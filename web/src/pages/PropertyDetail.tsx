import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Panel, Spinner } from '../components/ui';
import { api, ApiError, SIGN_IN_URL } from '../lib/api';
import { formatCompact, formatNumber, relativeTime } from '../lib/format';
import { useNow } from '../lib/hooks';
import type { BreakdownRow, PropertyDetail as Detail } from '../lib/types';

const REFRESH_MS = 30_000;

export function PropertyDetail() {
  const { id = '' } = useParams();
  const now = useNow();
  const [data, setData] = useState<Detail | null>(null);
  const [error, setError] = useState<ApiError | null>(null);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    const load = async () => {
      try {
        const d = await api.get<Detail>(`/api/properties/${id}/detail`);
        if (!cancelled) {
          setData(d);
          setError(null);
        }
      } catch (e) {
        if (!cancelled) setError(e as ApiError);
      }
      // Only refresh while the tab is visible; leaving the page stops the extra Google calls.
      if (!cancelled) timer = setTimeout(load, document.hidden ? REFRESH_MS * 2 : REFRESH_MS);
    };
    void load();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [id]);

  if (error && !data) {
    return (
      <div className="space-y-4">
        <BackLink />
        <Panel className="p-8">
          <h1 className="font-display text-2xl font-bold">{error.status === 404 ? 'Property not found' : 'Couldn’t load this property'}</h1>
          <p className="mt-2 text-sm text-ink-300">{error.message}</p>
          {error.code === 'reconnect_required' && (
            <a href={SIGN_IN_URL} className="mt-4 inline-block rounded-lg bg-amber px-3 py-1.5 text-sm font-semibold text-ink-950">
              Reconnect Google
            </a>
          )}
        </Panel>
      </div>
    );
  }
  if (!data) {
    return (
      <div className="grid place-items-center py-32">
        <Spinner />
      </div>
    );
  }

  const chart = [...data.perMinute].reverse().map((m) => ({ label: m.minutesAgo === 0 ? 'now' : `-${m.minutesAgo}m`, users: m.activeUsers }));
  const deviceTotal = data.devices.reduce((s, d) => s + d.value, 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <BackLink />
          <h1 className="mt-3 font-display text-3xl font-bold tracking-tight sm:text-4xl">{data.displayName}</h1>
          <p className="mt-1 text-sm text-ink-400">
            {data.accountName} · property {data.numericId}
          </p>
        </div>
        <div className="flex items-center gap-3 text-xs text-ink-400">
          <span>
            Updated {relativeTime(data.fetchedAt, now)}
            {error && <span className="text-amber"> · last refresh failed</span>}
          </span>
          <a
            href={data.gaUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex h-9 items-center gap-2 rounded-lg border border-ink-700 bg-ink-800/60 px-3.5 text-sm text-ink-200 hover:border-ink-600"
          >
            Open in Google Analytics
            <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden>
              <path d="M4 2h6v6M10 2 3 9" fill="none" stroke="currentColor" strokeWidth="1.5" />
            </svg>
          </a>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="Live users" sub="last 30 minutes" value={data.summary.activeUsers} accent />
        <Stat label="Views" sub="pages and screens" value={data.summary.screenPageViews} />
        <Stat label="Events" sub="last 30 minutes" value={data.summary.eventCount} />
        <Stat label="Key events" sub="last 30 minutes" value={data.summary.keyEvents} />
      </div>

      <Panel className="p-5">
        <h2 className="text-sm font-semibold text-ink-200">Users per minute</h2>
        <div className="mt-4 h-56">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chart} margin={{ top: 4, right: 4, bottom: 0, left: -18 }}>
              <CartesianGrid vertical={false} stroke="var(--color-ink-700)" strokeDasharray="2 4" />
              <XAxis dataKey="label" tick={{ fill: 'var(--color-ink-400)', fontSize: 11 }} tickLine={false} axisLine={false} interval={4} />
              <YAxis allowDecimals={false} tick={{ fill: 'var(--color-ink-400)', fontSize: 11 }} tickLine={false} axisLine={false} />
              <Tooltip
                cursor={{ fill: 'rgb(255 255 255 / 0.04)' }}
                contentStyle={{ background: 'var(--color-ink-800)', border: '1px solid var(--color-ink-600)', borderRadius: 10, fontSize: 12 }}
                labelStyle={{ color: 'var(--color-ink-300)' }}
                formatter={(v: number) => [formatNumber(v), 'users']}
              />
              <Bar dataKey="users" fill="var(--color-signal)" radius={[3, 3, 0, 0]} maxBarSize={18} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </Panel>

      <div className="grid gap-4 lg:grid-cols-2">
        <Ranked title="Top pages and screens" rows={data.pages} unit="users" />
        <Ranked title="Top countries" rows={data.countries} unit="users" />
        <Panel className="p-5">
          <h2 className="text-sm font-semibold text-ink-200">Devices</h2>
          {deviceTotal === 0 ? (
            <Empty />
          ) : (
            <>
              <div className="mt-4 flex h-3 overflow-hidden rounded-full bg-ink-700">
                {data.devices.map((d, i) => (
                  <div key={d.label} style={{ width: `${(d.value / deviceTotal) * 100}%`, background: DEVICE_COLORS[i % DEVICE_COLORS.length] }} />
                ))}
              </div>
              <ul className="mt-4 space-y-2 text-sm">
                {data.devices.map((d, i) => (
                  <li key={d.label} className="flex items-center gap-2.5">
                    <span className="h-2.5 w-2.5 rounded-sm" style={{ background: DEVICE_COLORS[i % DEVICE_COLORS.length] }} />
                    <span className="capitalize text-ink-200">{d.label}</span>
                    <span className="ml-auto font-mono text-ink-300">{Math.round((d.value / deviceTotal) * 100)}%</span>
                    <span className="w-12 text-right font-mono text-ink-400">{formatNumber(d.value)}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </Panel>
        <Ranked title="Top events" rows={data.events} unit="events" />
      </div>
    </div>
  );
}

const DEVICE_COLORS = ['var(--color-signal)', 'var(--color-sky)', 'var(--color-amber)', 'var(--color-ink-400)'];

function BackLink() {
  return (
    <Link to="/" className="inline-flex items-center gap-1.5 text-sm text-ink-400 hover:text-ink-100">
      <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden>
        <path d="M8 2 4 6l4 4" fill="none" stroke="currentColor" strokeWidth="1.6" />
      </svg>
      All properties
    </Link>
  );
}

function Stat({ label, sub, value, accent }: { label: string; sub: string; value: number; accent?: boolean }) {
  return (
    <Panel className="p-5">
      <div className="text-xs font-medium uppercase tracking-[0.12em] text-ink-400">{label}</div>
      <div className={`mt-2 font-display text-4xl font-bold leading-none tabular ${accent ? 'text-signal' : ''}`}>{formatCompact(value)}</div>
      <div className="mt-1.5 text-xs text-ink-400">{sub}</div>
    </Panel>
  );
}

function Ranked({ title, rows, unit }: { title: string; rows: BreakdownRow[]; unit: string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <Panel className="p-5">
      <div className="flex items-baseline justify-between">
        <h2 className="text-sm font-semibold text-ink-200">{title}</h2>
        <span className="text-[11px] uppercase tracking-[0.12em] text-ink-400">{unit}</span>
      </div>
      {rows.length === 0 ? (
        <Empty />
      ) : (
        <ol className="mt-3 space-y-1">
          {rows.map((r, i) => (
            <li key={`${r.label}-${i}`} className="relative overflow-hidden rounded-md px-2.5 py-1.5 text-sm">
              <div className="absolute inset-y-0 left-0 rounded-md bg-signal/10" style={{ width: `${(r.value / max) * 100}%` }} />
              <div className="relative flex items-center gap-3">
                <span className="w-4 font-mono text-xs text-ink-400">{i + 1}</span>
                <span className="min-w-0 flex-1 truncate text-ink-200" title={r.label}>
                  {r.label}
                </span>
                <span className="font-mono text-ink-100">{formatNumber(r.value)}</span>
              </div>
            </li>
          ))}
        </ol>
      )}
    </Panel>
  );
}

function Empty() {
  return <p className="mt-4 text-sm text-ink-400">Nobody here in the last 30 minutes.</p>;
}
