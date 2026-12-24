import { AnalyticsApi, GoogleApiError, PropertyQuota, RealtimeRequest, RealtimeResult } from '../src/google/analytics-api';
import { GoogleAuth, ReconnectRequiredError, SignInResult } from '../src/google/google-auth.service';
import { GoogleConnection, PropertyInput } from '../src/store/types';

export class FakeClock {
  constructor(public t = Date.parse('2026-12-23T12:00:00Z')) {}
  now = () => this.t;
  advance(ms: number) {
    this.t += ms;
  }
}

export class FakeGoogleAuth extends GoogleAuth {
  signIn: SignInResult = {
    email: 'tuhin@example.com',
    name: 'Tuhin',
    googleSub: 'sub-1',
    refreshToken: 'refresh-1',
    scopes: 'openid email profile https://www.googleapis.com/auth/analytics.readonly',
  };
  revoked: string[] = [];
  reconnect = false;
  authUrl(state: string) {
    return `https://accounts.google.com/o/oauth2/v2/auth?state=${state}`;
  }
  async exchangeCode(code: string) {
    if (code !== 'good-code') throw new Error('bad code');
    return this.signIn;
  }
  async accessToken(connection: GoogleConnection) {
    if (this.reconnect || connection.status === 'needs_reconnect') throw new ReconnectRequiredError();
    return 'access-token';
  }
  async revoke(connection: GoogleConnection) {
    this.revoked.push(connection.id);
  }
}

type Responder = (propertyId: string, req: RealtimeRequest) => RealtimeResult | Promise<RealtimeResult>;

export class FakeAnalyticsApi extends AnalyticsApi {
  properties: PropertyInput[] = [
    { propertyId: 'properties/111', displayName: 'doodlebari.com', accountId: 'accounts/1', accountName: 'Kids sites', propertyType: 'PROPERTY_TYPE_ORDINARY' },
    { propertyId: 'properties/222', displayName: 'shapzoo.com', accountId: 'accounts/1', accountName: 'Kids sites', propertyType: 'PROPERTY_TYPE_ORDINARY' },
    { propertyId: 'properties/333', displayName: 'theflowz.com', accountId: 'accounts/2', accountName: 'The Flowz', propertyType: 'PROPERTY_TYPE_ORDINARY' },
  ];
  users: Record<string, number> = { 'properties/111': 12, 'properties/222': 3, 'properties/333': 0 };
  quota: PropertyQuota | undefined = { tokensPerProjectPerHour: { consumed: 100, remaining: 13900 } };
  failures: Record<string, GoogleApiError> = {};
  calls: { propertyId: string; req: RealtimeRequest }[] = [];
  responder?: Responder;

  constructor() {
    super(async () => {
      throw new Error('network disabled in tests');
    });
  }

  async listProperties() {
    return this.properties;
  }

  async runRealtimeReport(_token: string, propertyId: string, req: RealtimeRequest): Promise<RealtimeResult> {
    this.calls.push({ propertyId, req });
    const failure = this.failures[propertyId];
    if (failure) throw failure;
    if (this.responder) return this.responder(propertyId, req);
    const n = this.users[propertyId] ?? 0;
    return { rows: n > 0 ? [{ dimensions: [], metrics: [n] }] : [], quota: this.quota };
  }
}
