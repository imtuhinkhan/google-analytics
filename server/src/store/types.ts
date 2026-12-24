export type ConnectionStatus = 'active' | 'needs_reconnect';
export type RefreshInterval = 30 | 60 | 120;
export const REFRESH_INTERVALS: RefreshInterval[] = [30, 60, 120];

export interface User {
  id: string;
  email: string;
  name: string | null;
}

export interface GoogleConnection {
  id: string;
  userId: string;
  googleSub: string;
  email: string;
  refreshTokenEnc: string;
  scopes: string;
  status: ConnectionStatus;
}

export interface PropertyInput {
  propertyId: string; // "properties/123456"
  displayName: string;
  accountId: string; // "accounts/987"
  accountName: string;
  propertyType: string;
}

export interface PropertyRecord extends PropertyInput {
  userId: string;
  connectionId: string;
  enabled: boolean;
  sortOrder: number;
  lastSyncedAt: string;
}

export interface Snapshot {
  userId: string;
  propertyId: string;
  takenAt: string; // ISO
  activeUsers: number;
}

export interface UserSettings {
  refreshIntervalSeconds: RefreshInterval;
}

export const STORE = Symbol('STORE');

export interface Store {
  upsertUser(input: { email: string; name: string | null }): Promise<User>;
  getUser(id: string): Promise<User | null>;

  upsertConnection(input: Omit<GoogleConnection, 'id' | 'status'>): Promise<GoogleConnection>;
  getConnectionByUser(userId: string): Promise<GoogleConnection | null>;
  setConnectionStatus(connectionId: string, status: ConnectionStatus): Promise<void>;
  /** Removes the connection and everything fetched through it (properties, snapshots). */
  deleteConnection(userId: string): Promise<void>;

  /** Replace the user's property list in Google's order: new ones are enabled, missing ones are removed, existing on/off switches are kept. */
  syncProperties(userId: string, connectionId: string, properties: PropertyInput[], syncedAt: string): Promise<PropertyRecord[]>;
  listProperties(userId: string): Promise<PropertyRecord[]>;
  setPropertyEnabled(userId: string, propertyId: string, enabled: boolean): Promise<PropertyRecord | null>;

  addSnapshots(rows: Snapshot[]): Promise<void>;
  getSnapshots(userId: string, sinceIso: string): Promise<Snapshot[]>;
  pruneSnapshots(beforeIso: string): Promise<number>;

  getSettings(userId: string): Promise<UserSettings>;
  updateSettings(userId: string, settings: UserSettings): Promise<UserSettings>;
}

export const DEFAULT_SETTINGS: UserSettings = { refreshIntervalSeconds: 30 };

export function sortProperties(list: PropertyRecord[]): PropertyRecord[] {
  return [...list].sort(
    (a, b) => a.sortOrder - b.sortOrder || a.accountName.localeCompare(b.accountName) || a.displayName.localeCompare(b.displayName),
  );
}
