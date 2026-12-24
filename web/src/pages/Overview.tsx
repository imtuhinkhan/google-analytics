import { useEffect, useMemo, useRef } from 'react';
import { PropertyCard } from '../components/PropertyCard';
import { PropertyTable } from '../components/PropertyTable';
import { Button, LiveDot, Panel, Spinner, Toggle } from '../components/ui';
import { SIGN_IN_URL } from '../lib/api';
import { accountsOf, applyFilters, DEFAULT_FILTERS, formatNumber, relativeTime, type SortKey, type ViewFilters } from '../lib/format';
import { useNow, useOverviewStream, useStoredState } from '../lib/hooks';

const SORTS: { key: SortKey; label: string }[] = [
  { key: 'users', label: 'Most live users' },
  { key: 'name', label: 'Name A to Z' },
  { key: 'change', label: 'Biggest change' },
];

export function Overview() {
  const { data, state, paused, togglePause, tick } = useOverviewStream();
  const now = useNow();
  const [filters, setFilters] = useStoredState<ViewFilters>('gad.filters', DEFAULT_FILTERS);
  const [view, setView] = useStoredState<'grid' | 'table'>('gad.view', 'grid');
  const search = useRef<HTMLInputElement>(null);

  // Press "/" to jump to search.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === '/' && document.activeElement?.tagName !== 'INPUT') {
        e.preventDefault();
        search.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const all = data?.properties ?? [];
  const accounts = useMemo(() => accountsOf(all), [all]);
  const list = useMemo(() => applyFilters([...all], filters), [all, filters]);
  const set = (patch: Partial<ViewFilters>) => setFilters({ ...filters, ...patch });

  if (!data) {
    return (
      <div className="grid place-items-center py-32 text-ink-400">
        <Spinner />
      </div>
    );
  }

  const liveLabel = { live: 'Live', connecting: 'Connecting', paused: 'Paused', offline: 'Offline' }[state];
  const active = all.filter((p) => (p.activeUsers ?? 0) > 0).length;

  return (
    <div className="space-y-6">
      {data.connection.status === 'needs_reconnect' && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber/30 bg-amber/10 px-4 py-3 text-sm text-amber">
          <span>Google sign-in has expired or was revoked, so counts have stopped updating.</span>
          <a href={SIGN_IN_URL} className="rounded-lg bg-amber px-3 py-1.5 font-semibold text-ink-950">
            Reconnect Google
          </a>
        </div>
      )}

      <Panel className="relative overflow-hidden p-6 sm:p-8">
        <div className="pointer-events-none absolute -right-16 -top-24 h-72 w-72 rounded-full bg-signal/10 blur-3xl" />
        <div className="relative flex flex-wrap items-end justify-between gap-6">
          <div>
            <div className="flex items-center gap-2 text-xs font-medium uppercase tracking-[0.16em] text-ink-300">
              <LiveDot state={state} pulseKey={tick} />
              {liveLabel} · users in the last 30 minutes
            </div>
            <div key={data.total} className="count-flash mt-3 font-display text-7xl font-bold leading-none tracking-tight tabular sm:text-8xl">
              {formatNumber(data.total)}
            </div>
            <div className="mt-3 text-sm text-ink-300">
              across <span className="text-ink-100">{data.propertyCount}</span> {data.propertyCount === 1 ? 'property' : 'properties'}
              {data.propertyCount > 0 && (
                <>
                  , <span className="text-ink-100">{active}</span> with visitors now
                </>
              )}
            </div>
          </div>
          <div className="flex flex-col items-end gap-3">
            <Button onClick={togglePause} title={paused ? 'Resume live updates' : 'Pause live updates'}>
              {paused ? (
                <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden>
                  <path d="M2 1l9 5-9 5z" fill="currentColor" />
                </svg>
              ) : (
                <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden>
                  <path d="M2 1h3v10H2zM7 1h3v10H7z" fill="currentColor" />
                </svg>
              )}
              {paused ? 'Resume' : 'Pause'}
            </Button>
            <div className="text-right text-xs text-ink-400">
              Updated {relativeTime(data.updatedAt, now)}
              <br />
              every {data.refreshIntervalSeconds} seconds
            </div>
          </div>
        </div>
      </Panel>

      {all.length > 0 && (
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative min-w-[220px] flex-1">
            <svg className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" width="15" height="15" viewBox="0 0 16 16" aria-hidden>
              <circle cx="7" cy="7" r="5" fill="none" stroke="currentColor" strokeWidth="1.6" />
              <path d="m11 11 3.5 3.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
            </svg>
            <input
              ref={search}
              type="search"
              value={filters.query}
              onChange={(e) => set({ query: e.target.value })}
              placeholder="Search properties or accounts"
              aria-label="Search properties"
              className="h-9 w-full rounded-lg border border-ink-700 bg-ink-850 pl-9 pr-10 text-sm placeholder:text-ink-400 focus:border-signal/60 focus:outline-none"
            />
            <kbd className="absolute right-3 top-1/2 hidden -translate-y-1/2 rounded border border-ink-600 px-1.5 font-mono text-[10px] text-ink-400 sm:block">/</kbd>
          </div>
          <select
            aria-label="Sort"
            value={filters.sort}
            onChange={(e) => set({ sort: e.target.value as SortKey })}
            className="h-9 rounded-lg border border-ink-700 bg-ink-850 px-3 text-sm focus:border-signal/60 focus:outline-none"
          >
            {SORTS.map((s) => (
              <option key={s.key} value={s.key}>
                {s.label}
              </option>
            ))}
          </select>
          {accounts.length > 1 && (
            <select
              aria-label="Account"
              value={filters.account}
              onChange={(e) => set({ account: e.target.value })}
              className="h-9 max-w-[200px] rounded-lg border border-ink-700 bg-ink-850 px-3 text-sm focus:border-signal/60 focus:outline-none"
            >
              <option value="">All accounts</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          )}
          <label className="flex items-center gap-2 text-sm text-ink-300">
            <Toggle checked={filters.hideZero} onChange={(v) => set({ hideZero: v })} label="Hide properties with 0 users" />
            Hide 0
          </label>
          <div className="ml-auto flex rounded-lg border border-ink-700 bg-ink-850 p-0.5" role="group" aria-label="View">
            {(['grid', 'table'] as const).map((v) => (
              <button
                key={v}
                onClick={() => setView(v)}
                aria-pressed={view === v}
                className={`h-8 rounded-md px-3 text-xs capitalize transition ${view === v ? 'bg-ink-700 text-ink-100' : 'text-ink-400 hover:text-ink-200'}`}
              >
                {v}
              </button>
            ))}
          </div>
        </div>
      )}

      {all.length === 0 ? (
        <Panel className="p-10 text-center">
          <h2 className="font-display text-2xl font-bold">No GA4 properties yet</h2>
          <p className="mx-auto mt-2 max-w-md text-sm text-ink-300">
            This Google account can’t see any GA4 properties, or they’re all switched off. Check Settings, or sign in with the account that owns your Analytics.
          </p>
        </Panel>
      ) : list.length === 0 ? (
        <p className="py-16 text-center text-sm text-ink-400">No properties match these filters.</p>
      ) : view === 'grid' ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {list.map((p) => (
            <PropertyCard key={p.propertyId} p={p} now={now} flash={tick > 1} />
          ))}
        </div>
      ) : (
        <PropertyTable list={list} now={now} />
      )}
    </div>
  );
}
