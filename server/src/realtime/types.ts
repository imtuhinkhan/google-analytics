import { ConnectionStatus, RefreshInterval } from '../store/types';

export type LiveStatus = 'pending' | 'ok' | 'slowed' | 'backing_off' | 'error';

export interface LiveProperty {
  propertyId: string;
  numericId: string;
  displayName: string;
  accountId: string;
  accountName: string;
  propertyType: string;
  activeUsers: number | null;
  updatedAt: string | null;
  status: LiveStatus;
  error?: string;
  retryAt?: string;
  /** Share (0..1) of the tightest hourly realtime quota left, as Google last reported it. */
  quotaLeft?: number;
  /** Change in active users against the snapshot about 5 minutes ago. */
  change5m: number | null;
  sparkline: { t: string; v: number }[];
}

export interface OverviewPayload {
  connection: { status: ConnectionStatus | 'none'; email?: string };
  total: number;
  propertyCount: number;
  updatedAt: string | null;
  refreshIntervalSeconds: RefreshInterval;
  polling: boolean;
  properties: LiveProperty[];
}

export interface BreakdownRow {
  label: string;
  value: number;
}

export interface PropertyDetail {
  propertyId: string;
  numericId: string;
  displayName: string;
  accountName: string;
  fetchedAt: string;
  gaUrl: string;
  summary: { activeUsers: number; screenPageViews: number; eventCount: number; keyEvents: number };
  perMinute: { minutesAgo: number; activeUsers: number }[];
  pages: BreakdownRow[];
  countries: BreakdownRow[];
  devices: BreakdownRow[];
  events: BreakdownRow[];
  quotaLeft?: number;
}
