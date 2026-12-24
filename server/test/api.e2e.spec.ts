import { INestApplication } from '@nestjs/common';
import http from 'http';
import request from 'supertest';
import { createApp } from '../src/bootstrap';
import { testConfig } from '../src/config';
import { MemoryStore } from '../src/store/memory-store';
import { FakeAnalyticsApi, FakeClock, FakeGoogleAuth } from './fakes';

const H = { 'X-Requested-With': 'ga-dashboard' };

async function start(overrides = {}) {
  const store = new MemoryStore();
  const googleAuth = new FakeGoogleAuth();
  const analyticsApi = new FakeAnalyticsApi();
  const app = await createApp({ config: testConfig(overrides), store, googleAuth, analyticsApi, clock: new FakeClock() }, false);
  await app.init();
  return { app, store, googleAuth, analyticsApi };
}

/** Runs the OAuth round trip against the fake Google and returns the session cookie. */
async function signIn(app: INestApplication): Promise<string[]> {
  const agent = request(app.getHttpServer());
  const startRes = await agent.get('/auth/google').expect(302);
  const state = new URL(startRes.headers.location).searchParams.get('state')!;
  const stateCookie = ([] as string[]).concat(startRes.headers['set-cookie'] as any).find((c) => c.startsWith('gad_oauth_state'))!;
  const cb = await agent.get(`/auth/google/callback?code=good-code&state=${state}`).set('Cookie', stateCookie.split(';')[0]).expect(302);
  expect(cb.headers.location).toBe('http://localhost:5173/');
  return ([] as string[]).concat(cb.headers['set-cookie'] as any).filter((c) => c.startsWith('gad_session')).map((c) => c.split(';')[0]);
}

describe('HTTP API', () => {
  let ctx: Awaited<ReturnType<typeof start>>;
  afterEach(async () => ctx?.app.close());

  it('rejects API calls without a session', async () => {
    ctx = await start();
    await request(ctx.app.getHttpServer()).get('/api/overview').expect(401);
  });

  it('rejects a callback whose state does not match', async () => {
    ctx = await start();
    const res = await request(ctx.app.getHttpServer()).get('/auth/google/callback?code=good-code&state=forged').expect(302);
    expect(res.headers.location).toBe('http://localhost:5173/?error=invalid_state');
  });

  it('only lets listed emails sign in when ALLOWED_EMAILS is set', async () => {
    ctx = await start({ allowedEmails: ['someone-else@example.com'] });
    const agent = request(ctx.app.getHttpServer());
    const s = await agent.get('/auth/google');
    const state = new URL(s.headers.location).searchParams.get('state')!;
    const cookie = ([] as string[]).concat(s.headers['set-cookie'] as any)[0].split(';')[0];
    const cb = await agent.get(`/auth/google/callback?code=good-code&state=${state}`).set('Cookie', cookie);
    expect(cb.headers.location).toBe('http://localhost:5173/?error=not_allowed');
  });

  it('stores the refresh token encrypted, syncs properties and serves the overview', async () => {
    ctx = await start();
    const cookie = await signIn(ctx.app);
    const server = ctx.app.getHttpServer();

    const me = await request(server).get('/api/me').set('Cookie', cookie).expect(200);
    expect(me.body).toEqual({ user: { email: 'tuhin@example.com', name: 'Tuhin' }, connection: { status: 'active', email: 'tuhin@example.com' } });

    const users = await ctx.store.upsertUser({ email: 'tuhin@example.com', name: null });
    const conn = await ctx.store.getConnectionByUser(users.id);
    expect(conn!.refreshTokenEnc).toMatch(/^v1\./);
    expect(conn!.refreshTokenEnc).not.toContain('refresh-1');

    const props = await request(server).get('/api/properties').set('Cookie', cookie).expect(200);
    expect(props.body).toHaveLength(3);

    // Nobody is watching yet, so nothing has been polled: properties are listed with no counts.
    const overview = await request(server).get('/api/overview').set('Cookie', cookie).expect(200);
    expect(overview.body).toMatchObject({ total: 0, propertyCount: 3, polling: false });
    expect(overview.body.properties[0]).toMatchObject({ activeUsers: null, status: 'pending' });
    expect(ctx.analyticsApi.calls).toHaveLength(0);
  });

  it('streams live counts over Server-Sent Events and stops polling when the tab closes', async () => {
    ctx = await start();
    const cookie = await signIn(ctx.app);
    await ctx.app.listen(0);
    const { port } = ctx.app.getHttpServer().address();
    const event = await new Promise<any>((resolve, reject) => {
      const req = http.get({ port, path: '/api/stream', headers: { Cookie: cookie.join('; ') } }, (res) => {
        expect(res.headers['content-type']).toContain('text/event-stream');
        let buf = '';
        res.on('data', (chunk) => {
          buf += chunk;
          const m = buf.match(/event: overview\nid: \d+\ndata: (.*)\n/);
          if (m) {
            req.destroy();
            resolve(JSON.parse(m[1]));
          }
        });
      });
      req.on('error', (e: any) => (e.code === 'ECONNRESET' ? undefined : reject(e)));
    });
    expect(event.total).toBe(15);
    expect(event.properties.map((p: any) => p.activeUsers)).toEqual([12, 3, 0]);
    expect(ctx.analyticsApi.calls).toHaveLength(3);
    await new Promise((r) => setTimeout(r, 50));
    const overview = await request(ctx.app.getHttpServer()).get('/api/overview').set('Cookie', cookie).expect(200);
    expect(overview.body.total).toBe(15);
  });

  it('needs the X-Requested-With header to change anything', async () => {
    ctx = await start();
    const cookie = await signIn(ctx.app);
    const server = ctx.app.getHttpServer();
    await request(server).patch('/api/properties/111').set('Cookie', cookie).send({ enabled: false }).expect(403);
    const ok = await request(server).patch('/api/properties/111').set('Cookie', cookie).set(H).send({ enabled: false }).expect(200);
    expect(ok.body.enabled).toBe(false);
    await request(server).patch('/api/properties/111').set('Cookie', cookie).set(H).send({ enabled: 'no' }).expect(400);
    await request(server).patch('/api/properties/999').set('Cookie', cookie).set(H).send({ enabled: true }).expect(404);
  });

  it('validates the refresh interval', async () => {
    ctx = await start();
    const cookie = await signIn(ctx.app);
    const server = ctx.app.getHttpServer();
    await request(server).patch('/api/settings').set('Cookie', cookie).set(H).send({ refreshIntervalSeconds: 5 }).expect(400);
    await request(server).patch('/api/settings').set('Cookie', cookie).set(H).send({ refreshIntervalSeconds: 60 }).expect(200);
    const s = await request(server).get('/api/settings').set('Cookie', cookie).expect(200);
    expect(s.body).toEqual({ refreshIntervalSeconds: 60 });
  });

  it('returns the property detail and 404 for unknown ids', async () => {
    ctx = await start();
    const cookie = await signIn(ctx.app);
    const server = ctx.app.getHttpServer();
    const d = await request(server).get('/api/properties/222/detail').set('Cookie', cookie).expect(200);
    expect(d.body.displayName).toBe('shapzoo.com');
    expect(d.body.perMinute).toHaveLength(30);
    await request(server).get('/api/properties/12345/detail').set('Cookie', cookie).expect(404);
  });

  it('asks the browser to reconnect when Google rejects the refresh token', async () => {
    ctx = await start();
    const cookie = await signIn(ctx.app);
    ctx.googleAuth.reconnect = true;
    const res = await request(ctx.app.getHttpServer()).post('/api/properties/sync').set('Cookie', cookie).set(H).expect(409);
    expect(res.body.code).toBe('reconnect_required');
  });

  it('disconnect revokes the token, deletes the data and signs out', async () => {
    ctx = await start();
    const cookie = await signIn(ctx.app);
    const server = ctx.app.getHttpServer();
    const res = await request(server).post('/api/connection/disconnect').set('Cookie', cookie).set(H).expect(204);
    expect(String(res.headers['set-cookie'])).toContain('gad_session=;');
    expect(ctx.googleAuth.revoked).toHaveLength(1);
    const props = await request(server).get('/api/properties').set('Cookie', cookie).expect(200);
    expect(props.body).toEqual([]);
    const me = await request(server).get('/api/me').set('Cookie', cookie).expect(200);
    expect(me.body.connection).toEqual({ status: 'none' });
  });
});
