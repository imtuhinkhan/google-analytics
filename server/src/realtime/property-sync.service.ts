import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, Clock } from '../common/clock';
import { AnalyticsApi } from '../google/analytics-api';
import { GoogleAuth } from '../google/google-auth.service';
import { PropertyRecord, STORE, Store } from '../store/types';

export class NotConnectedError extends Error {
  constructor() {
    super('No Google account is connected');
    this.name = 'NotConnectedError';
  }
}

/** Pulls every GA4 property the signed-in Google account can see (Admin API accountSummaries). */
@Injectable()
export class PropertySyncService {
  private readonly lastSync = new Map<string, number>();

  constructor(
    @Inject(STORE) private readonly store: Store,
    private readonly auth: GoogleAuth,
    private readonly api: AnalyticsApi,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async sync(userId: string): Promise<PropertyRecord[]> {
    const connection = await this.store.getConnectionByUser(userId);
    if (!connection) throw new NotConnectedError();
    const token = await this.auth.accessToken(connection);
    const list = await this.api.listProperties(token);
    const now = this.clock.now();
    this.lastSync.set(userId, now);
    return this.store.syncProperties(userId, connection.id, list, new Date(now).toISOString());
  }

  /** Sync if this server hasn't synced the user in `maxAgeMs` (defaults to 6 hours). */
  async syncIfStale(userId: string, maxAgeMs = 6 * 60 * 60_000): Promise<void> {
    const last = this.lastSync.get(userId) ?? 0;
    if (this.clock.now() - last >= maxAgeMs) await this.sync(userId);
  }
}
