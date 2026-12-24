// Mirrors server/src/realtime/types.ts
export type LiveStatus = 'pending' | 'ok' | 'slowed' | 'backing_off' | 'error';
export type ConnectionStatus = 'active' | 'needs_reconnect' | 'none';
export type RefreshInterval = 30 | 60 | 120;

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
  quotaLeft?: number;
  change5m: number | null;
  sparkline: { t: string; v: number }[];
}

export interface OverviewPayload {
  connection: { status: ConnectionStatus; email?: string };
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

export interface PropertyRecord {
  propertyId: string;
  displayName: string;
  accountId: string;
  accountName: string;
  propertyType: string;
  enabled: boolean;
  lastSyncedAt: string;
}

export interface Me {
  user: { email: string; name: string | null };
  connection: { status: ConnectionStatus; email?: string };
}
