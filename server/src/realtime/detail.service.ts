import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { CLOCK, Clock } from '../common/clock';
import { AnalyticsApi, gaRealtimeUrl, hourlyQuotaLeft, PropertyQuota, RealtimeResult } from '../google/analytics-api';
import { GoogleAuth } from '../google/google-auth.service';
import { STORE, Store } from '../store/types';
import { NotConnectedError } from './property-sync.service';
import { BreakdownRow, PropertyDetail } from './types';

const CACHE_MS = 30_000;

/**
 * Breakdowns for one property, fetched on demand and cached for 30 seconds so
 * several open tabs share one set of Google calls (6 requests per refresh).
 */
@Injectable()
export class DetailService {
  private readonly cache = new Map<string, { at: number; value: Promise<PropertyDetail> }>();

  constructor(
    @Inject(STORE) private readonly store: Store,
    private readonly auth: GoogleAuth,
    private readonly api: AnalyticsApi,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async get(userId: string, numericId: string): Promise<PropertyDetail> {
    if (!/^\d+$/.test(numericId)) throw new NotFoundException('Unknown property');
    const key = `${userId}:${numericId}`;
    const hit = this.cache.get(key);
    if (hit && this.clock.now() - hit.at < CACHE_MS) return hit.value;
    const value = this.fetch(userId, numericId);
    this.cache.set(key, { at: this.clock.now(), value });
    value.catch(() => this.cache.delete(key));
    return value;
  }

  private async fetch(userId: string, numericId: string): Promise<PropertyDetail> {
    const propertyId = `properties/${numericId}`;
    const property = (await this.store.listProperties(userId)).find((p) => p.propertyId === propertyId);
    if (!property) throw new NotFoundException('Unknown property');
    const connection = await this.store.getConnectionByUser(userId);
    if (!connection) throw new NotConnectedError();
    const token = await this.auth.accessToken(connection);

    const run = (dimension: string | null, metrics: string[], extra: Record<string, unknown> = {}) =>
      this.api.runRealtimeReport(token, propertyId, {
        dimensions: dimension ? [{ name: dimension }] : undefined,
        metrics: metrics.map((name) => ({ name })),
        returnPropertyQuota: true,
        ...extra,
      });
    const top = (dimension: string, metric = 'activeUsers') =>
      run(dimension, [metric], { limit: 10, orderBys: [{ metric: { metricName: metric }, desc: true }] });

    const [summary, minutes, pages, countries, devices, events] = await Promise.all([
      run(null, ['activeUsers', 'screenPageViews', 'eventCount', 'keyEvents']),
      run('minutesAgo', ['activeUsers'], { limit: 60 }),
      top('unifiedScreenName'),
      top('country'),
      top('deviceCategory'),
      top('eventName', 'eventCount'),
    ]);

    const m = summary.rows[0]?.metrics ?? [];
    const perMinuteMap = new Map(
      minutes.rows
        .map((r) => [Number.parseInt(r.dimensions[0] ?? '', 10), r.metrics[0] ?? 0] as const)
        .filter(([minute]) => Number.isInteger(minute) && minute >= 0 && minute < 60),
    );
    const maxMinute = Math.max(29, ...perMinuteMap.keys());
    const perMinute = Array.from({ length: maxMinute + 1 }, (_, i) => ({ minutesAgo: i, activeUsers: perMinuteMap.get(i) ?? 0 }));

    const quotas = [summary, minutes, pages, countries, devices, events].map((r) => r.quota).filter(Boolean) as PropertyQuota[];
    const quotaLeft = quotas.length ? Math.min(...quotas.map((q) => hourlyQuotaLeft(q) ?? 1)) : undefined;

    return {
      propertyId,
      numericId,
      displayName: property.displayName,
      accountName: property.accountName,
      fetchedAt: new Date(this.clock.now()).toISOString(),
      gaUrl: gaRealtimeUrl(propertyId),
      summary: { activeUsers: m[0] ?? 0, screenPageViews: m[1] ?? 0, eventCount: m[2] ?? 0, keyEvents: m[3] ?? 0 },
      perMinute,
      pages: rows(pages),
      countries: rows(countries),
      devices: rows(devices),
      events: rows(events),
      quotaLeft,
    };
  }
}

function rows(result: RealtimeResult): BreakdownRow[] {
  return result.rows.map((r) => ({ label: r.dimensions[0] || '(not set)', value: r.metrics[0] ?? 0 }));
}
