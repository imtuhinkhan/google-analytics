import { MemoryStore } from '../src/store/memory-store';
import { PgStore } from '../src/store/pg-store';
import { PropertyInput, Store } from '../src/store/types';

/**
 * The same contract runs against the in-memory store and, when
 * TEST_DATABASE_URL points at a Postgres with the migration applied, PgStore.
 */
const pgUrl = process.env.TEST_DATABASE_URL;
const stores: [string, () => Promise<Store & { close?: () => Promise<void> }>][] = [['MemoryStore', async () => new MemoryStore()]];
if (pgUrl) {
  stores.push([
    'PgStore',
    async () => {
      const s = PgStore.fromUrl(pgUrl, false);
      await (s as any).pool.query(
        'truncate ga_realtime_snapshots, ga_properties, ga_google_connections, ga_user_settings, ga_users restart identity cascade',
      );
      return s;
    },
  ]);
}

const P = (id: string, name: string, account = 'Kids'): PropertyInput => ({
  propertyId: `properties/${id}`,
  displayName: name,
  accountId: `accounts/${account}`,
  accountName: account,
  propertyType: 'PROPERTY_TYPE_ORDINARY',
});

describe.each(stores)('%s', (_name, make) => {
  let store: Store & { close?: () => Promise<void> };
  beforeEach(async () => {
    store = await make();
  });
  afterEach(async () => store.close?.());

  it('upserts users by email, case-insensitively', async () => {
    const a = await store.upsertUser({ email: 'Tuhin@Example.com', name: 'Tuhin' });
    const b = await store.upsertUser({ email: 'tuhin@example.com', name: null });
    expect(b.id).toBe(a.id);
    expect(b.name).toBe('Tuhin');
    expect(await store.getUser(a.id)).toEqual({ id: a.id, email: 'tuhin@example.com', name: 'Tuhin' });
  });

  it('keeps one connection per user and tracks its status', async () => {
    const u = await store.upsertUser({ email: 'a@b.c', name: null });
    const c1 = await store.upsertConnection({ userId: u.id, googleSub: 's', email: 'a@b.c', refreshTokenEnc: 'e1', scopes: 'x' });
    await store.setConnectionStatus(c1.id, 'needs_reconnect');
    expect((await store.getConnectionByUser(u.id))!.status).toBe('needs_reconnect');
    const c2 = await store.upsertConnection({ userId: u.id, googleSub: 's', email: 'a@b.c', refreshTokenEnc: 'e2', scopes: 'x' });
    expect(c2.id).toBe(c1.id);
    expect(c2).toMatchObject({ status: 'active', refreshTokenEnc: 'e2' });
  });

  it('syncs properties: keeps toggles, adds new ones switched on, drops missing ones', async () => {
    const u = await store.upsertUser({ email: 'a@b.c', name: null });
    const c = await store.upsertConnection({ userId: u.id, googleSub: 's', email: 'a@b.c', refreshTokenEnc: 'e', scopes: 'x' });
    await store.syncProperties(u.id, c.id, [P('1', 'One'), P('2', 'Two')], '2026-12-23T00:00:00.000Z');
    await store.setPropertyEnabled(u.id, 'properties/2', false);
    const list = await store.syncProperties(u.id, c.id, [P('2', 'Two renamed'), P('3', 'Three')], '2026-12-23T06:00:00.000Z');
    expect(list.map((p) => [p.propertyId, p.displayName, p.enabled])).toEqual([
      ['properties/2', 'Two renamed', false],
      ['properties/3', 'Three', true],
    ]);
    expect(list[0].lastSyncedAt).toBe('2026-12-23T06:00:00.000Z');
    expect(await store.setPropertyEnabled(u.id, 'properties/404', true)).toBeNull();
  });

  it('stores snapshots, reads a window and prunes old rows', async () => {
    const u = await store.upsertUser({ email: 'a@b.c', name: null });
    await store.addSnapshots([
      { userId: u.id, propertyId: 'properties/1', takenAt: '2026-12-22T10:00:00.000Z', activeUsers: 1 },
      { userId: u.id, propertyId: 'properties/1', takenAt: '2026-12-23T11:30:00.000Z', activeUsers: 5 },
      { userId: u.id, propertyId: 'properties/1', takenAt: '2026-12-23T11:59:30.000Z', activeUsers: 7 },
    ]);
    const recent = await store.getSnapshots(u.id, '2026-12-23T11:00:00.000Z');
    expect(recent.map((s) => s.activeUsers)).toEqual([5, 7]);
    expect(await store.pruneSnapshots('2026-12-23T00:00:00.000Z')).toBe(1);
    expect(await store.getSnapshots(u.id, '2000-01-01T00:00:00.000Z')).toHaveLength(2);
  });

  it('defaults the refresh interval to 30 seconds and saves changes', async () => {
    const u = await store.upsertUser({ email: 'a@b.c', name: null });
    expect(await store.getSettings(u.id)).toEqual({ refreshIntervalSeconds: 30 });
    await store.updateSettings(u.id, { refreshIntervalSeconds: 120 });
    expect(await store.getSettings(u.id)).toEqual({ refreshIntervalSeconds: 120 });
  });

  it('deleteConnection removes the token, properties and snapshots', async () => {
    const u = await store.upsertUser({ email: 'a@b.c', name: null });
    const c = await store.upsertConnection({ userId: u.id, googleSub: 's', email: 'a@b.c', refreshTokenEnc: 'e', scopes: 'x' });
    await store.syncProperties(u.id, c.id, [P('1', 'One')], '2026-12-23T00:00:00.000Z');
    await store.addSnapshots([{ userId: u.id, propertyId: 'properties/1', takenAt: '2026-12-23T00:00:00.000Z', activeUsers: 1 }]);
    await store.deleteConnection(u.id);
    expect(await store.getConnectionByUser(u.id)).toBeNull();
    expect(await store.listProperties(u.id)).toEqual([]);
    expect(await store.getSnapshots(u.id, '2000-01-01T00:00:00.000Z')).toEqual([]);
  });
});
