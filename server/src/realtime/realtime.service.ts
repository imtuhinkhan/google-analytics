import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Observable, ReplaySubject } from 'rxjs';
import { APP_CONFIG, AppConfig } from '../config';
import { CLOCK, Clock } from '../common/clock';
import { mapWithLimit } from '../common/limit';
import { AnalyticsApi, GoogleApiError, hourlyQuotaLeft } from '../google/analytics-api';
import { GoogleAuth, ReconnectRequiredError } from '../google/google-auth.service';
import { PropertyRecord, Snapshot, STORE, Store } from '../store/types';
import { backoffMs, QUOTA_SLOW_THRESHOLD } from './backoff';
import { PropertySyncService } from './property-sync.service';
import { LiveProperty, LiveStatus, OverviewPayload } from './types';

interface PropertyState {
  activeUsers: number | null;
  updatedAt: number | null;
  status: LiveStatus;
  failures: number;
  nextAttemptAt: number;
  error?: string;
  quotaLeft?: number;
}

interface UserSession {
  viewers: number;
  timer?: NodeJS.Timeout;
  running: boolean;
  subject: ReplaySubject<OverviewPayload>;
  states: Map<string, PropertyState>;
  last?: OverviewPayload;
}

const SPARKLINE_WINDOW_MS = 60 * 60_000;
const CHANGE_WINDOW_MS = 5 * 60_000;
const SNAPSHOT_RETENTION_MS = 24 * 60 * 60_000;

/**
 * Polls GA4 realtime for each user while at least one of their browser tabs is
 * connected, caches the counts and pushes one update per cycle to every tab.
 */
@Injectable()
export class RealtimeService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger(RealtimeService.name);
  private readonly sessions = new Map<string, UserSession>();
  private pruneTimer?: NodeJS.Timeout;

  constructor(
    @Inject(STORE) private readonly store: Store,
    private readonly auth: GoogleAuth,
    private readonly api: AnalyticsApi,
    private readonly sync: PropertySyncService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  onModuleInit(): void {
    this.pruneTimer = setInterval(() => void this.prune(), 60 * 60_000);
    this.pruneTimer.unref();
  }

  onModuleDestroy(): void {
    if (this.pruneTimer) clearInterval(this.pruneTimer);
    for (const s of this.sessions.values()) if (s.timer) clearTimeout(s.timer);
    this.sessions.clear();
  }

  async prune(): Promise<number> {
    try {
      return await this.store.pruneSnapshots(new Date(this.clock.now() - SNAPSHOT_RETENTION_MS).toISOString());
    } catch (err: any) {
      this.log.warn(`Snapshot prune failed: ${err?.message}`);
      return 0;
    }
  }

  viewerCount(userId: string): number {
    return this.sessions.get(userId)?.viewers ?? 0;
  }

  /** Live overview updates for one browser tab. Polling runs only while a tab is subscribed. */
  stream(userId: string): Observable<OverviewPayload> {
    return new Observable<OverviewPayload>((subscriber) => {
      const session = this.session(userId);
      const sub = session.subject.subscribe(subscriber);
      session.viewers++;
      if (session.viewers === 1) void this.cycle(userId);
      return () => {
        sub.unsubscribe();
        session.viewers = Math.max(0, session.viewers - 1);
        if (session.viewers === 0 && session.timer) {
          clearTimeout(session.timer);
          session.timer = undefined;
        }
      };
    });
  }

  /** Latest payload for a plain GET; builds one from stored data if nothing has polled yet. */
  async overview(userId: string): Promise<OverviewPayload> {
    const session = this.sessions.get(userId);
    if (session?.last) return session.last;
    return this.build(userId, await this.store.listProperties(userId), this.session(userId));
  }

  /** Re-run a cycle now (after a toggle, sync or interval change) if anyone is watching; otherwise just rebuild. */
  async refresh(userId: string): Promise<OverviewPayload> {
    const session = this.session(userId);
    if (session.viewers > 0) {
      if (session.timer) clearTimeout(session.timer);
      session.timer = undefined;
      await this.cycle(userId);
      return session.last!;
    }
    const payload = await this.build(userId, await this.store.listProperties(userId), session);
    session.last = payload;
    return payload;
  }

  /** Forget everything held for a user (after disconnect). */
  reset(userId: string): void {
    const s = this.sessions.get(userId);
    if (!s) return;
    if (s.timer) clearTimeout(s.timer);
    s.timer = undefined;
    s.states.clear();
    s.last = undefined;
  }

  private session(userId: string): UserSession {
    let s = this.sessions.get(userId);
    if (!s) {
      s = { viewers: 0, running: false, subject: new ReplaySubject<OverviewPayload>(1), states: new Map() };
      this.sessions.set(userId, s);
    }
    return s;
  }

  private async cycle(userId: string): Promise<void> {
    const session = this.session(userId);
    if (session.running) return;
    session.running = true;
    let intervalSeconds = 30;
    try {
      const payload = await this.pollOnce(userId);
      intervalSeconds = payload.refreshIntervalSeconds;
    } catch (err: any) {
      this.log.error(`Poll cycle failed for ${userId}: ${err?.message ?? err}`);
    } finally {
      session.running = false;
    }
    if (session.viewers > 0 && !session.timer) {
      session.timer = setTimeout(() => {
        session.timer = undefined;
        void this.cycle(userId);
      }, intervalSeconds * 1000);
      session.timer.unref?.();
    }
  }

  /** One poll of every enabled property. Public for tests. */
  async pollOnce(userId: string): Promise<OverviewPayload> {
    const session = this.session(userId);
    const connection = await this.store.getConnectionByUser(userId);
    if (!connection || connection.status !== 'active') {
      return this.publish(session, await this.build(userId, await this.store.listProperties(userId), session));
    }

    let token: string;
    try {
      token = await this.auth.accessToken(connection);
      await this.sync.syncIfStale(userId);
    } catch (err) {
      if (!(err instanceof ReconnectRequiredError)) this.log.warn(`Token or sync failed: ${(err as Error).message}`);
      return this.publish(session, await this.build(userId, await this.store.listProperties(userId), session));
    }

    const settings = await this.store.getSettings(userId);
    const intervalMs = settings.refreshIntervalSeconds * 1000;
    const properties = (await this.store.listProperties(userId)).filter((p) => p.enabled);
    const now = this.clock.now();
    const takenAt = new Date(now).toISOString();
    const snapshots: Snapshot[] = [];

    await mapWithLimit(properties, this.config.pollConcurrency, async (p) => {
      const state = session.states.get(p.propertyId) ?? newState();
      session.states.set(p.propertyId, state);
      if (state.nextAttemptAt > now) return;
      try {
        const { activeUsers, quota } = await this.api.activeUsers(token, p.propertyId);
        state.activeUsers = activeUsers;
        state.updatedAt = now;
        state.failures = 0;
        state.error = undefined;
        state.quotaLeft = hourlyQuotaLeft(quota);
        if (state.quotaLeft !== undefined && state.quotaLeft < QUOTA_SLOW_THRESHOLD) {
          state.status = 'slowed';
          state.nextAttemptAt = now + intervalMs * 2 - 1000;
        } else {
          state.status = 'ok';
          state.nextAttemptAt = 0;
        }
        snapshots.push({ userId, propertyId: p.propertyId, takenAt, activeUsers });
      } catch (err) {
        this.applyFailure(state, err, now);
      }
    });

    if (snapshots.length) {
      try {
        await this.store.addSnapshots(snapshots);
      } catch (err: any) {
        this.log.warn(`Saving snapshots failed: ${err?.message}`);
      }
    }
    return this.publish(session, await this.build(userId, await this.store.listProperties(userId), session, true));
  }

  private applyFailure(state: PropertyState, err: unknown, now: number): void {
    if (err instanceof GoogleApiError && (err.isQuota || err.isServer)) {
      state.failures++;
      state.status = 'backing_off';
      state.nextAttemptAt = now + backoffMs(state.failures);
      state.error = err.isQuota ? 'Google quota reached, retrying later' : 'Google had a server error, retrying later';
    } else if (err instanceof GoogleApiError && (err.isPermission || err.status === 400 || err.status === 404)) {
      // Access removed or property gone: don't hammer it; the next property sync tidies the list.
      state.failures++;
      state.status = 'error';
      state.nextAttemptAt = now + backoffMs(4);
      state.error = err.isPermission ? 'No access to this property any more' : err.message;
    } else {
      state.failures++;
      state.status = 'backing_off';
      state.nextAttemptAt = now + backoffMs(state.failures);
      state.error = (err as Error)?.message ?? 'Unknown error';
    }
  }

  private publish(session: UserSession, payload: OverviewPayload): OverviewPayload {
    session.last = payload;
    session.subject.next(payload);
    return payload;
  }

  private async build(userId: string, all: PropertyRecord[], session: UserSession, polled = false): Promise<OverviewPayload> {
    const [connection, settings] = await Promise.all([this.store.getConnectionByUser(userId), this.store.getSettings(userId)]);
    const now = this.clock.now();
    const enabled = all.filter((p) => p.enabled);
    const snaps = enabled.length ? await this.store.getSnapshots(userId, new Date(now - SPARKLINE_WINDOW_MS).toISOString()) : [];
    const byProperty = new Map<string, Snapshot[]>();
    for (const s of snaps) {
      const list = byProperty.get(s.propertyId) ?? [];
      list.push(s);
      byProperty.set(s.propertyId, list);
    }

    const properties: LiveProperty[] = enabled.map((p) => {
      const state = session.states.get(p.propertyId);
      const history = byProperty.get(p.propertyId) ?? [];
      const latest = history[history.length - 1];
      const activeUsers = state?.activeUsers ?? latest?.activeUsers ?? null;
      const updatedAt = state?.updatedAt ?? (latest ? Date.parse(latest.takenAt) : null);
      return {
        propertyId: p.propertyId,
        numericId: p.propertyId.replace('properties/', ''),
        displayName: p.displayName,
        accountId: p.accountId,
        accountName: p.accountName,
        propertyType: p.propertyType,
        activeUsers,
        updatedAt: updatedAt ? new Date(updatedAt).toISOString() : null,
        status: state?.status ?? 'pending',
        error: state?.error,
        retryAt: state && state.nextAttemptAt > now ? new Date(state.nextAttemptAt).toISOString() : undefined,
        quotaLeft: state?.quotaLeft,
        change5m: change(history, activeUsers, now),
        sparkline: history.map((s) => ({ t: s.takenAt, v: s.activeUsers })),
      };
    });

    const updates = properties.map((p) => (p.updatedAt ? Date.parse(p.updatedAt) : 0)).filter(Boolean);
    return {
      connection: connection ? { status: connection.status, email: connection.email } : { status: 'none' },
      total: properties.reduce((sum, p) => sum + (p.activeUsers ?? 0), 0),
      propertyCount: properties.length,
      updatedAt: updates.length ? new Date(Math.max(...updates)).toISOString() : null,
      refreshIntervalSeconds: settings.refreshIntervalSeconds,
      polling: polled || session.viewers > 0,
      properties,
    };
  }
}

function newState(): PropertyState {
  return { activeUsers: null, updatedAt: null, status: 'pending', failures: 0, nextAttemptAt: 0 };
}

/** Current count minus the latest snapshot taken at least 5 minutes ago. */
export function change(history: Snapshot[], current: number | null, now: number): number | null {
  if (current === null) return null;
  const cutoff = new Date(now - CHANGE_WINDOW_MS).toISOString();
  let base: Snapshot | undefined;
  for (const s of history) if (s.takenAt <= cutoff) base = s;
  return base ? current - base.activeUsers : null;
}
