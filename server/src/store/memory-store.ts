import { randomUUID } from 'crypto';
import {
  ConnectionStatus,
  DEFAULT_SETTINGS,
  GoogleConnection,
  PropertyInput,
  PropertyRecord,
  Snapshot,
  sortProperties,
  Store,
  User,
  UserSettings,
} from './types';

/**
 * In-memory store. Used by tests, and when DATABASE_URL is not set so the
 * dashboard can be tried without a database. Everything is lost on restart.
 */
export class MemoryStore implements Store {
  private users = new Map<string, User>();
  private connections = new Map<string, GoogleConnection>(); // by userId
  private properties = new Map<string, Map<string, PropertyRecord>>(); // userId -> propertyId -> record
  private snapshots: Snapshot[] = [];
  private settings = new Map<string, UserSettings>();

  async upsertUser(input: { email: string; name: string | null }): Promise<User> {
    const email = input.email.toLowerCase();
    const existing = [...this.users.values()].find((u) => u.email === email);
    if (existing) {
      existing.name = input.name ?? existing.name;
      return { ...existing };
    }
    const user: User = { id: randomUUID(), email, name: input.name };
    this.users.set(user.id, user);
    return { ...user };
  }

  async getUser(id: string): Promise<User | null> {
    const u = this.users.get(id);
    return u ? { ...u } : null;
  }

  async upsertConnection(input: Omit<GoogleConnection, 'id' | 'status'>): Promise<GoogleConnection> {
    const existing = this.connections.get(input.userId);
    const conn: GoogleConnection = { id: existing?.id ?? randomUUID(), status: 'active', ...input };
    this.connections.set(input.userId, conn);
    return { ...conn };
  }

  async getConnectionByUser(userId: string): Promise<GoogleConnection | null> {
    const c = this.connections.get(userId);
    return c ? { ...c } : null;
  }

  async setConnectionStatus(connectionId: string, status: ConnectionStatus): Promise<void> {
    for (const c of this.connections.values()) if (c.id === connectionId) c.status = status;
  }

  async deleteConnection(userId: string): Promise<void> {
    this.connections.delete(userId);
    this.properties.delete(userId);
    this.snapshots = this.snapshots.filter((s) => s.userId !== userId);
  }

  async syncProperties(userId: string, connectionId: string, list: PropertyInput[], syncedAt: string): Promise<PropertyRecord[]> {
    const current = this.properties.get(userId) ?? new Map<string, PropertyRecord>();
    const next = new Map<string, PropertyRecord>();
    list.forEach((p, index) => {
      const prev = current.get(p.propertyId);
      next.set(p.propertyId, {
        ...p,
        userId,
        connectionId,
        enabled: prev?.enabled ?? true,
        sortOrder: index,
        lastSyncedAt: syncedAt,
      });
    });
    this.properties.set(userId, next);
    return this.listProperties(userId);
  }

  async listProperties(userId: string): Promise<PropertyRecord[]> {
    return sortProperties([...(this.properties.get(userId)?.values() ?? [])].map((p) => ({ ...p })));
  }

  async setPropertyEnabled(userId: string, propertyId: string, enabled: boolean): Promise<PropertyRecord | null> {
    const record = this.properties.get(userId)?.get(propertyId);
    if (!record) return null;
    record.enabled = enabled;
    return { ...record };
  }

  async addSnapshots(rows: Snapshot[]): Promise<void> {
    this.snapshots.push(...rows.map((r) => ({ ...r })));
  }

  async getSnapshots(userId: string, sinceIso: string): Promise<Snapshot[]> {
    return this.snapshots
      .filter((s) => s.userId === userId && s.takenAt >= sinceIso)
      .sort((a, b) => a.takenAt.localeCompare(b.takenAt));
  }

  async pruneSnapshots(beforeIso: string): Promise<number> {
    const before = this.snapshots.length;
    this.snapshots = this.snapshots.filter((s) => s.takenAt >= beforeIso);
    return before - this.snapshots.length;
  }

  async getSettings(userId: string): Promise<UserSettings> {
    return { ...(this.settings.get(userId) ?? DEFAULT_SETTINGS) };
  }

  async updateSettings(userId: string, settings: UserSettings): Promise<UserSettings> {
    this.settings.set(userId, { ...settings });
    return { ...settings };
  }
}
