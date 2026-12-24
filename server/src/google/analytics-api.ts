import { PropertyInput } from '../store/types';

export const ADMIN_BASE = 'https://analyticsadmin.googleapis.com/v1beta';
export const DATA_BASE = 'https://analyticsdata.googleapis.com/v1beta';

export class GoogleApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly reason?: string,
  ) {
    super(message);
    this.name = 'GoogleApiError';
  }
  get isQuota(): boolean {
    return this.status === 429 || this.reason === 'RESOURCE_EXHAUSTED';
  }
  get isServer(): boolean {
    return this.status >= 500;
  }
  get isAuth(): boolean {
    return this.status === 401;
  }
  get isPermission(): boolean {
    return this.status === 403;
  }
}

export interface QuotaStatus {
  consumed: number;
  remaining: number;
}
export interface PropertyQuota {
  tokensPerDay?: QuotaStatus;
  tokensPerHour?: QuotaStatus;
  tokensPerProjectPerHour?: QuotaStatus;
  concurrentRequests?: QuotaStatus;
  serverErrorsPerProjectPerHour?: QuotaStatus;
}

export interface RealtimeRequest {
  dimensions?: { name: string }[];
  metrics: { name: string }[];
  limit?: number;
  orderBys?: unknown[];
  minuteRanges?: { name?: string; startMinutesAgo?: number; endMinutesAgo?: number }[];
  returnPropertyQuota?: boolean;
}

export interface RealtimeRow {
  dimensions: string[];
  metrics: number[];
}

export interface RealtimeResult {
  rows: RealtimeRow[];
  quota?: PropertyQuota;
}

export type FetchFn = (url: string, init?: RequestInit) => Promise<Response>;

/**
 * Thin REST client for the two Analytics APIs. Takes an access token per call,
 * so it holds no credentials itself. Swappable in tests.
 */
export class AnalyticsApi {
  constructor(private readonly fetchFn: FetchFn = (url, init) => fetch(url, init)) {}

  async listProperties(accessToken: string): Promise<PropertyInput[]> {
    const out: PropertyInput[] = [];
    let pageToken: string | undefined;
    do {
      const url = new URL(`${ADMIN_BASE}/accountSummaries`);
      url.searchParams.set('pageSize', '200');
      if (pageToken) url.searchParams.set('pageToken', pageToken);
      const body = await this.call<any>(url.toString(), accessToken);
      for (const account of body.accountSummaries ?? []) {
        for (const p of account.propertySummaries ?? []) {
          out.push({
            propertyId: p.property,
            displayName: p.displayName ?? p.property,
            accountId: account.account,
            accountName: account.displayName ?? account.account,
            propertyType: p.propertyType ?? 'PROPERTY_TYPE_ORDINARY',
          });
        }
      }
      pageToken = body.nextPageToken || undefined;
    } while (pageToken);
    return out;
  }

  async runRealtimeReport(accessToken: string, propertyId: string, request: RealtimeRequest): Promise<RealtimeResult> {
    if (!/^properties\/\d+$/.test(propertyId)) throw new Error(`Invalid property id ${propertyId}`);
    const body = await this.call<any>(`${DATA_BASE}/${propertyId}:runRealtimeReport`, accessToken, {
      method: 'POST',
      body: JSON.stringify(request),
    });
    const rows: RealtimeRow[] = (body.rows ?? []).map((r: any) => ({
      dimensions: (r.dimensionValues ?? []).map((d: any) => String(d.value ?? '')),
      metrics: (r.metricValues ?? []).map((m: any) => Number(m.value ?? 0)),
    }));
    return { rows, quota: body.propertyQuota };
  }

  /** activeUsers with no dimensions: the one number GA shows as "users in the last 30 minutes". */
  async activeUsers(accessToken: string, propertyId: string): Promise<{ activeUsers: number; quota?: PropertyQuota }> {
    const result = await this.runRealtimeReport(accessToken, propertyId, {
      metrics: [{ name: 'activeUsers' }],
      returnPropertyQuota: true,
    });
    return { activeUsers: result.rows[0]?.metrics[0] ?? 0, quota: result.quota };
  }

  private async call<T>(url: string, accessToken: string, init: RequestInit = {}): Promise<T> {
    const res = await this.fetchFn(url, {
      ...init,
      headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json', ...(init.headers ?? {}) },
    });
    const text = await res.text();
    let json: any = {};
    try {
      json = text ? JSON.parse(text) : {};
    } catch {
      /* non-JSON error body */
    }
    if (!res.ok) {
      const message = json?.error?.message ?? `Google API returned ${res.status}`;
      throw new GoogleApiError(message, res.status, json?.error?.status);
    }
    return json as T;
  }
}

/** Share of the tightest hourly bucket left, 0..1, or undefined if Google sent no quota. */
export function hourlyQuotaLeft(quota?: PropertyQuota): number | undefined {
  const buckets = [quota?.tokensPerProjectPerHour, quota?.tokensPerHour].filter(Boolean) as QuotaStatus[];
  const shares = buckets
    .map((b) => {
      const total = (b.consumed ?? 0) + (b.remaining ?? 0);
      return total > 0 ? (b.remaining ?? 0) / total : undefined;
    })
    .filter((v): v is number => v !== undefined);
  return shares.length ? Math.min(...shares) : undefined;
}

/** Link to the property's realtime report in the Google Analytics web app. */
export function gaRealtimeUrl(propertyId: string): string {
  return `https://analytics.google.com/analytics/web/#/p${propertyId.replace('properties/', '')}/realtime/overview`;
}
