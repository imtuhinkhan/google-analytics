/**
 * Demo mode: runs the real server and front end with made-up properties and
 * live counts, so you can see the dashboard before any Google setup.
 *   npm run demo   (from the repo root; builds web/ first), then open http://localhost:3000
 * To work on the UI with hot reload instead: APP_URL=http://localhost:5173 npm run demo
 * in server/, `npm run dev` in web/, and open http://localhost:5173.
 * Nothing here talks to Google.
 */
import 'reflect-metadata';
import { randomBytes } from 'crypto';
import { resolve } from 'path';
import { createApp } from '../src/bootstrap';
import { AnalyticsApi, RealtimeRequest, RealtimeResult } from '../src/google/analytics-api';
import { GoogleAuth, SignInResult } from '../src/google/google-auth.service';
import { MemoryStore } from '../src/store/memory-store';
import { PropertyInput } from '../src/store/types';

const PROPERTIES: (PropertyInput & { base: number })[] = [
  { propertyId: 'properties/400100001', displayName: 'doodlebari.com', accountId: 'accounts/1', accountName: 'Kids sites', propertyType: 'PROPERTY_TYPE_ORDINARY', base: 42 },
  { propertyId: 'properties/400100002', displayName: 'colornshapes.com', accountId: 'accounts/1', accountName: 'Kids sites', propertyType: 'PROPERTY_TYPE_ORDINARY', base: 18 },
  { propertyId: 'properties/400100003', displayName: 'shapzoo.com', accountId: 'accounts/1', accountName: 'Kids sites', propertyType: 'PROPERTY_TYPE_ORDINARY', base: 7 },
  { propertyId: 'properties/400100004', displayName: 'Doodlebari Android app', accountId: 'accounts/1', accountName: 'Kids sites', propertyType: 'PROPERTY_TYPE_ORDINARY', base: 63 },
  { propertyId: 'properties/400200001', displayName: 'theflowz.com', accountId: 'accounts/2', accountName: 'The Flowz', propertyType: 'PROPERTY_TYPE_ORDINARY', base: 3 },
  { propertyId: 'properties/400300001', displayName: 'onesoftauto.com', accountId: 'accounts/3', accountName: 'Onesoftauto', propertyType: 'PROPERTY_TYPE_ORDINARY', base: 11 },
  { propertyId: 'properties/400300002', displayName: 'MailMarketo', accountId: 'accounts/3', accountName: 'Onesoftauto', propertyType: 'PROPERTY_TYPE_ORDINARY', base: 0 },
];

const current = new Map(PROPERTIES.map((p) => [p.propertyId, p.base]));
function wander(id: string, base: number): number {
  const prev = current.get(id) ?? base;
  const drift = (base - prev) * 0.15 + (Math.random() - 0.5) * Math.max(3, base * 0.25);
  const next = Math.max(0, Math.round(prev + drift));
  current.set(id, next);
  return next;
}

class DemoAuth extends GoogleAuth {
  authUrl(state: string) {
    return `/auth/google/callback?code=demo&state=${state}`;
  }
  async exchangeCode(): Promise<SignInResult> {
    return { email: 'demo@example.com', name: 'Demo', googleSub: 'demo', refreshToken: 'demo', scopes: 'openid email profile https://www.googleapis.com/auth/analytics.readonly' };
  }
  async accessToken() {
    return 'demo';
  }
  async revoke() {}
}

const pick = <T,>(xs: T[], n: number) => xs.slice(0, n);
class DemoApi extends AnalyticsApi {
  async listProperties() {
    return PROPERTIES.map(({ base: _b, ...p }) => p);
  }
  async runRealtimeReport(_t: string, propertyId: string, req: RealtimeRequest): Promise<RealtimeResult> {
    const p = PROPERTIES.find((x) => x.propertyId === propertyId)!;
    const users = current.get(propertyId) ?? p.base;
    const quota = { tokensPerProjectPerHour: { consumed: 1200, remaining: 12800 } };
    const dim = req.dimensions?.[0]?.name;
    const split = (labels: string[], total: number) =>
      labels.map((label, i) => ({ dimensions: [label], metrics: [Math.max(0, Math.round(total / (i + 1.6)))] })).filter((r) => r.metrics[0] > 0);
    if (!dim) {
      const value = req.metrics.length === 1 ? wander(propertyId, p.base) : users;
      return { rows: [{ dimensions: [], metrics: [value, value * 3, value * 11, Math.round(value / 6)] }], quota };
    }
    if (dim === 'minutesAgo')
      return { rows: Array.from({ length: 30 }, (_, i) => ({ dimensions: [String(i).padStart(2, '0')], metrics: [Math.max(0, Math.round(users / 4 + Math.sin(i / 3) * 3 + Math.random() * 3))] })), quota };
    if (dim === 'unifiedScreenName') return { rows: split(pick(['Home', 'Animal coloring pages', 'Free printable worksheets', 'Shapes for kids', 'Blog: drawing tips', 'About'], 6), users), quota };
    if (dim === 'country') return { rows: split(['Bangladesh', 'United States', 'India', 'United Kingdom', 'Canada'], users), quota };
    if (dim === 'deviceCategory') return { rows: split(['mobile', 'desktop', 'tablet'], users), quota };
    return { rows: split(['page_view', 'user_engagement', 'scroll', 'session_start', 'first_visit'], users * 4), quota };
  }
}

async function main() {
  const store = new MemoryStore();
  const port = Number(process.env.PORT ?? 3000);
  const app = await createApp({
    config: {
      port,
      appUrl: process.env.APP_URL ?? 'http://localhost:3000',
      googleClientId: 'demo',
      googleClientSecret: 'demo',
      googleRedirectUri: 'demo',
      sessionSecret: randomBytes(32).toString('hex'),
      tokenEncryptionKey: randomBytes(32),
      databaseSsl: false,
      allowedEmails: [],
      pollConcurrency: 5,
      webDist: process.env.WEB_DIST ?? resolve(__dirname, '../../web/dist'),
      secureCookies: false,
    },
    store,
    googleAuth: new DemoAuth(),
    analyticsApi: new DemoApi(),
  });
  await app.listen(port);
  console.log(`Demo API on http://localhost:${port} (made-up data, no Google calls)`);
}
void main();
