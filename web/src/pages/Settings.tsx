import { useEffect, useMemo, useState } from 'react';
import { Button, Panel, Spinner, Toggle } from '../components/ui';
import { api, ApiError, SIGN_IN_URL } from '../lib/api';
import { relativeTime } from '../lib/format';
import { useNow } from '../lib/hooks';
import type { Me, PropertyRecord, RefreshInterval } from '../lib/types';

const INTERVALS: RefreshInterval[] = [30, 60, 120];

export function Settings({ me, onSignedOut }: { me: Me; onSignedOut: () => void }) {
  const now = useNow(10_000);
  const [properties, setProperties] = useState<PropertyRecord[] | null>(null);
  const [interval, setIntervalValue] = useState<RefreshInterval | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);

  useEffect(() => {
    api.get<PropertyRecord[]>('/api/properties').then(setProperties).catch(() => setProperties([]));
    api.get<{ refreshIntervalSeconds: RefreshInterval }>('/api/settings').then((s) => setIntervalValue(s.refreshIntervalSeconds));
  }, []);

  const groups = useMemo(() => {
    const map = new Map<string, { name: string; items: PropertyRecord[] }>();
    for (const p of properties ?? []) {
      const g = map.get(p.accountId) ?? { name: p.accountName, items: [] };
      g.items.push(p);
      map.set(p.accountId, g);
    }
    return [...map.values()];
  }, [properties]);

  const fail = (e: unknown) => setMessage({ tone: 'error', text: (e as ApiError).message });

  const toggle = async (p: PropertyRecord, enabled: boolean) => {
    setProperties((list) => list?.map((x) => (x.propertyId === p.propertyId ? { ...x, enabled } : x)) ?? null);
    try {
      await api.patch(`/api/properties/${p.propertyId.replace('properties/', '')}`, { enabled });
    } catch (e) {
      setProperties((list) => list?.map((x) => (x.propertyId === p.propertyId ? { ...x, enabled: !enabled } : x)) ?? null);
      fail(e);
    }
  };

  const syncNow = async () => {
    setSyncing(true);
    setMessage(null);
    try {
      const list = await api.post<PropertyRecord[]>('/api/properties/sync');
      setProperties(list);
      setMessage({ tone: 'ok', text: `Found ${list.length} ${list.length === 1 ? 'property' : 'properties'}.` });
    } catch (e) {
      fail(e);
    } finally {
      setSyncing(false);
    }
  };

  const saveInterval = async (value: RefreshInterval) => {
    const prev = interval;
    setIntervalValue(value);
    try {
      await api.patch('/api/settings', { refreshIntervalSeconds: value });
    } catch (e) {
      setIntervalValue(prev);
      fail(e);
    }
  };

  const disconnect = async () => {
    if (!window.confirm('Disconnect Google? This removes the stored sign-in, your property list and the last 24 hours of counts.')) return;
    try {
      await api.post('/api/connection/disconnect');
      onSignedOut();
    } catch (e) {
      fail(e);
    }
  };

  const signOut = async () => {
    await api.post('/auth/logout').catch(() => undefined);
    onSignedOut();
  };

  const lastSync = properties?.[0]?.lastSyncedAt;
  const status = me.connection.status;

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <h1 className="font-display text-3xl font-bold tracking-tight">Settings</h1>

      {message && (
        <p
          role="status"
          className={`rounded-xl border px-4 py-3 text-sm ${message.tone === 'ok' ? 'border-signal/30 bg-signal/10 text-signal' : 'border-coral/30 bg-coral/10 text-coral'}`}
        >
          {message.text}
        </p>
      )}

      <Panel className="p-5">
        <h2 className="text-sm font-semibold text-ink-200">Google account</h2>
        <div className="mt-4 flex flex-wrap items-center gap-4">
          <div className="grid h-10 w-10 place-items-center rounded-full bg-ink-700 font-display text-lg font-bold">
            {(me.user.name ?? me.user.email).slice(0, 1).toUpperCase()}
          </div>
          <div className="min-w-0 flex-1">
            <div className="truncate font-medium">{me.connection.email ?? me.user.email}</div>
            <div className={`text-xs ${status === 'active' ? 'text-signal' : 'text-amber'}`}>
              {status === 'active' ? 'Connected, read-only Analytics access' : status === 'needs_reconnect' ? 'Sign-in expired, reconnect to resume' : 'Not connected'}
            </div>
          </div>
          <div className="flex gap-2">
            <a
              href={SIGN_IN_URL}
              className="inline-flex h-9 items-center rounded-lg border border-ink-700 bg-ink-800/60 px-3.5 text-sm text-ink-200 hover:border-ink-600"
            >
              Reconnect
            </a>
            <Button variant="danger" onClick={disconnect}>
              Disconnect
            </Button>
          </div>
        </div>
      </Panel>

      <Panel className="p-5">
        <h2 className="text-sm font-semibold text-ink-200">Refresh interval</h2>
        <p className="mt-1 text-xs text-ink-400">How often the server asks Google for new counts while a dashboard tab is open.</p>
        <div className="mt-4 inline-flex rounded-lg border border-ink-700 bg-ink-850 p-0.5" role="radiogroup" aria-label="Refresh interval">
          {INTERVALS.map((v) => (
            <button
              key={v}
              role="radio"
              aria-checked={interval === v}
              onClick={() => saveInterval(v)}
              className={`h-8 rounded-md px-4 text-sm transition ${interval === v ? 'bg-signal font-semibold text-ink-950' : 'text-ink-300 hover:text-ink-100'}`}
            >
              {v < 60 ? `${v} s` : `${v / 60} min`}
            </button>
          ))}
        </div>
      </Panel>

      <Panel className="p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-ink-200">Properties</h2>
            <p className="mt-1 text-xs text-ink-400">
              Switched-off properties aren’t polled and don’t count toward the total.
              {lastSync && ` Last synced ${relativeTime(lastSync, now)}.`}
            </p>
          </div>
          <Button onClick={syncNow} disabled={syncing}>
            {syncing ? <Spinner /> : null}
            Sync now
          </Button>
        </div>
        {properties === null ? (
          <div className="py-8 text-center">
            <Spinner />
          </div>
        ) : properties.length === 0 ? (
          <p className="mt-6 text-sm text-ink-400">No GA4 properties found for this Google account.</p>
        ) : (
          <div className="mt-5 space-y-5">
            {groups.map((g) => (
              <div key={g.name}>
                <div className="mb-2 text-[11px] uppercase tracking-[0.12em] text-ink-400">{g.name}</div>
                <ul className="divide-y divide-ink-800 rounded-xl border border-ink-700/80">
                  {g.items.map((p) => (
                    <li key={p.propertyId} className="flex items-center gap-3 px-4 py-2.5">
                      <div className="min-w-0 flex-1">
                        <div className={`truncate text-sm ${p.enabled ? 'text-ink-100' : 'text-ink-400'}`}>{p.displayName}</div>
                        <div className="font-mono text-[11px] text-ink-400">{p.propertyId.replace('properties/', '')}</div>
                      </div>
                      <Toggle checked={p.enabled} onChange={(v) => toggle(p, v)} label={`Show ${p.displayName}`} />
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
      </Panel>

      <div className="flex justify-end">
        <Button onClick={signOut}>Sign out</Button>
      </div>
    </div>
  );
}
