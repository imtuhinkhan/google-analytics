import { firstValueFrom, take, toArray } from 'rxjs';
import { testConfig } from '../src/config';
import { GoogleApiError } from '../src/google/analytics-api';
import { DetailService } from '../src/realtime/detail.service';
import { PropertySyncService } from '../src/realtime/property-sync.service';
import { change, RealtimeService } from '../src/realtime/realtime.service';
import { MemoryStore } from '../src/store/memory-store';
import { FakeAnalyticsApi, FakeClock, FakeGoogleAuth } from './fakes';

async function setup() {
  const store = new MemoryStore();
  const auth = new FakeGoogleAuth();
  const api = new FakeAnalyticsApi();
  const clock = new FakeClock();
  const sync = new PropertySyncService(store, auth, api, clock);
  const realtime = new RealtimeService(store, auth, api, sync, testConfig(), clock);
  const user = await store.upsertUser({ email: 'tuhin@example.com', name: 'Tuhin' });
  await store.upsertConnection({ userId: user.id, googleSub: 's', email: user.email, refreshTokenEnc: 'enc', scopes: 'x' });
  return { store, auth, api, clock, sync, realtime, userId: user.id };
}

describe('RealtimeService.pollOnce', () => {
  it('syncs properties, counts live users per property and sums the total', async () => {
    const { realtime, userId, store } = await setup();
    const payload = await realtime.pollOnce(userId);
    expect(payload.connection).toEqual({ status: 'active', email: 'tuhin@example.com' });
    expect(payload.propertyCount).toBe(3);
    expect(payload.total).toBe(15);
    expect(payload.properties.map((p) => [p.displayName, p.activeUsers, p.status])).toEqual([
      ['doodlebari.com', 12, 'ok'],
      ['shapzoo.com', 3, 'ok'],
      ['theflowz.com', 0, 'ok'],
    ]);
    expect(payload.properties[0].numericId).toBe('111');
    expect((await store.getSnapshots(userId, '2000-01-01')).length).toBe(3);
  });

  it('skips properties switched off in settings', async () => {
    const { realtime, userId, store, api, sync } = await setup();
    await sync.sync(userId);
    await store.setPropertyEnabled(userId, 'properties/111', false);
    const payload = await realtime.pollOnce(userId);
    expect(payload.properties.map((p) => p.propertyId)).toEqual(['properties/222', 'properties/333']);
    expect(api.calls.some((c) => c.propertyId === 'properties/111')).toBe(false);
    expect(payload.total).toBe(3);
  });

  it('backs off a property after a quota error and keeps its last good count', async () => {
    const { realtime, userId, api, clock } = await setup();
    await realtime.pollOnce(userId);
    api.failures['properties/111'] = new GoogleApiError('quota', 429, 'RESOURCE_EXHAUSTED');
    clock.advance(30_000);
    let p = await realtime.pollOnce(userId);
    const card = p.properties.find((x) => x.propertyId === 'properties/111')!;
    expect(card.status).toBe('backing_off');
    expect(card.activeUsers).toBe(12);
    expect(card.retryAt).toBe(new Date(clock.now() + 60_000).toISOString());

    // Within the backoff window the property is not called again.
    const before = api.calls.filter((c) => c.propertyId === 'properties/111').length;
    clock.advance(30_000);
    await realtime.pollOnce(userId);
    expect(api.calls.filter((c) => c.propertyId === 'properties/111').length).toBe(before);

    // After it, a success clears the error.
    delete api.failures['properties/111'];
    api.users['properties/111'] = 20;
    clock.advance(31_000);
    p = await realtime.pollOnce(userId);
    expect(p.properties[0]).toMatchObject({ status: 'ok', activeUsers: 20 });
  });

  it('slows a property down when less than 20% of hourly quota is left', async () => {
    const { realtime, userId, api, clock } = await setup();
    api.quota = { tokensPerProjectPerHour: { consumed: 12_000, remaining: 2_000 } };
    const p = await realtime.pollOnce(userId);
    expect(p.properties[0].status).toBe('slowed');
    expect(p.properties[0].quotaLeft).toBeCloseTo(2 / 14);
    const calls = api.calls.length;
    clock.advance(30_000);
    await realtime.pollOnce(userId); // skipped this cycle
    expect(api.calls.length).toBe(calls);
    clock.advance(30_000);
    await realtime.pollOnce(userId); // polled again
    expect(api.calls.length).toBe(calls + 3);
  });

  it('marks a permission error and stops calling that property for 10 minutes', async () => {
    const { realtime, userId, api, clock } = await setup();
    api.failures['properties/222'] = new GoogleApiError('denied', 403, 'PERMISSION_DENIED');
    const p = await realtime.pollOnce(userId);
    expect(p.properties[1]).toMatchObject({ status: 'error', error: 'No access to this property any more' });
    expect(p.properties[1].retryAt).toBe(new Date(clock.now() + 600_000).toISOString());
  });

  it('reports needs_reconnect without calling the Data API', async () => {
    const { realtime, userId, store, api } = await setup();
    const conn = (await store.getConnectionByUser(userId))!;
    await store.setConnectionStatus(conn.id, 'needs_reconnect');
    const p = await realtime.pollOnce(userId);
    expect(p.connection.status).toBe('needs_reconnect');
    expect(api.calls).toHaveLength(0);
  });

  it('builds a sparkline and a 5-minute change from stored snapshots', async () => {
    const { realtime, userId, api, clock } = await setup();
    for (let i = 0; i < 12; i++) {
      api.users['properties/111'] = 10 + i;
      await realtime.pollOnce(userId);
      clock.advance(30_000);
    }
    const p = await realtime.pollOnce(userId);
    const card = p.properties[0];
    expect(card.sparkline.length).toBe(13);
    // Now (t=6:00) 21; the newest snapshot at least 5 minutes old is t=1:00, which was 12.
    expect(card.activeUsers).toBe(21);
    expect(card.change5m).toBe(9);
  });
});

describe('RealtimeService.stream', () => {
  it('starts polling when the first tab connects and stops when the last leaves', async () => {
    const { realtime, userId, api } = await setup();
    const first = await firstValueFrom(realtime.stream(userId));
    expect(first.total).toBe(15);
    expect(realtime.viewerCount(userId)).toBe(0);
    const calls = api.calls.length;
    expect(calls).toBe(3);
    await new Promise((r) => setTimeout(r, 20));
    expect(api.calls.length).toBe(calls); // no viewers, no polling
  });

  it('shares one poll between tabs', async () => {
    const { realtime, userId, api } = await setup();
    const a = realtime.stream(userId).subscribe();
    const b = await firstValueFrom(realtime.stream(userId).pipe(take(1), toArray()));
    expect(b[0].total).toBe(15);
    expect(api.calls.length).toBe(3);
    expect(realtime.viewerCount(userId)).toBe(1);
    a.unsubscribe();
    expect(realtime.viewerCount(userId)).toBe(0);
    realtime.onModuleDestroy();
  });
});

describe('change()', () => {
  it('is null with no snapshot old enough', () => {
    const now = Date.parse('2026-12-23T12:00:00Z');
    expect(change([{ userId: 'u', propertyId: 'p', takenAt: '2026-12-23T11:58:00.000Z', activeUsers: 4 }], 9, now)).toBeNull();
    expect(change([{ userId: 'u', propertyId: 'p', takenAt: '2026-12-23T11:54:00.000Z', activeUsers: 4 }], 9, now)).toBe(5);
    expect(change([], null, now)).toBeNull();
  });
});

describe('DetailService', () => {
  it('fetches six breakdowns, fills empty minutes and caches for 30 seconds', async () => {
    const { store, auth, api, clock, sync, userId } = await setup();
    await sync.sync(userId);
    api.responder = (_id, req) => {
      const dim = req.dimensions?.[0]?.name;
      const quota = { tokensPerHour: { consumed: 100, remaining: 900 } };
      if (!dim) return { rows: [{ dimensions: [], metrics: [12, 40, 130, 2] }], quota };
      if (dim === 'minutesAgo') return { rows: [{ dimensions: ['00'], metrics: [5] }, { dimensions: ['03'], metrics: [2] }], quota };
      if (dim === 'country') return { rows: [{ dimensions: ['Bangladesh'], metrics: [9] }, { dimensions: [''], metrics: [1] }], quota };
      return { rows: [{ dimensions: [`top ${dim}`], metrics: [7] }], quota };
    };
    const detail = new DetailService(store, auth, api, clock);
    const d = await detail.get(userId, '111');
    expect(d.summary).toEqual({ activeUsers: 12, screenPageViews: 40, eventCount: 130, keyEvents: 2 });
    expect(d.perMinute).toHaveLength(30);
    expect(d.perMinute[0]).toEqual({ minutesAgo: 0, activeUsers: 5 });
    expect(d.perMinute[3].activeUsers).toBe(2);
    expect(d.perMinute[1].activeUsers).toBe(0);
    expect(d.countries).toEqual([{ label: 'Bangladesh', value: 9 }, { label: '(not set)', value: 1 }]);
    expect(d.events[0].label).toBe('top eventName');
    expect(d.gaUrl).toContain('/p111/');
    expect(d.quotaLeft).toBeCloseTo(0.9);
    expect(api.calls).toHaveLength(6);
    const eventsCall = api.calls.find((c) => c.req.dimensions?.[0]?.name === 'eventName')!;
    expect(eventsCall.req.orderBys).toEqual([{ metric: { metricName: 'eventCount' }, desc: true }]);

    await detail.get(userId, '111');
    expect(api.calls).toHaveLength(6);
    clock.advance(31_000);
    await detail.get(userId, '111');
    expect(api.calls).toHaveLength(12);
  });

  it("won't fetch a property the user doesn't have", async () => {
    const { store, auth, api, clock, userId } = await setup();
    const detail = new DetailService(store, auth, api, clock);
    await expect(detail.get(userId, '999')).rejects.toThrow('Unknown property');
    await expect(detail.get(userId, 'abc')).rejects.toThrow('Unknown property');
    expect(api.calls).toHaveLength(0);
  });
});
