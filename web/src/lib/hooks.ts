import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api';
import type { OverviewPayload } from './types';

/** Current time, re-rendering every `ms`. */
export function useNow(ms = 1000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(id);
  }, [ms]);
  return now;
}

export type StreamState = 'connecting' | 'live' | 'paused' | 'offline';

/**
 * Live overview over Server-Sent Events. Closing the stream (Pause, or leaving
 * the page) lets the server stop polling Google when no other tab is open.
 */
export function useOverviewStream() {
  const [data, setData] = useState<OverviewPayload | null>(null);
  const [state, setState] = useState<StreamState>('connecting');
  const [paused, setPaused] = useState(false);
  const [tick, setTick] = useState(0);
  const source = useRef<EventSource | null>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .get<OverviewPayload>('/api/overview')
      .then((d) => !cancelled && setData((prev) => prev ?? d))
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (paused) {
      setState('paused');
      return;
    }
    setState('connecting');
    const es = new EventSource('/api/stream', { withCredentials: true });
    source.current = es;
    es.addEventListener('overview', (ev) => {
      setData(JSON.parse((ev as MessageEvent).data));
      setState('live');
      setTick((t) => t + 1);
    });
    es.onerror = () => setState(es.readyState === EventSource.CLOSED ? 'offline' : 'connecting');
    return () => {
      es.close();
      source.current = null;
    };
  }, [paused]);

  const togglePause = useCallback(() => setPaused((p) => !p), []);
  return { data, state, paused, togglePause, tick };
}

/** Value persisted in localStorage. */
export function useStoredState<T>(key: string, initial: T): [T, (v: T) => void] {
  const [value, setValue] = useState<T>(() => {
    try {
      const raw = localStorage.getItem(key);
      return raw ? (JSON.parse(raw) as T) : initial;
    } catch {
      return initial;
    }
  });
  const set = useCallback(
    (v: T) => {
      setValue(v);
      try {
        localStorage.setItem(key, JSON.stringify(v));
      } catch {
        /* private mode */
      }
    },
    [key],
  );
  return [value, set];
}
