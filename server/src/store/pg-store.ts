import { Pool, PoolClient } from 'pg';
import {
  ConnectionStatus,
  DEFAULT_SETTINGS,
  GoogleConnection,
  PropertyInput,
  PropertyRecord,
  RefreshInterval,
  Snapshot,
  Store,
  User,
  UserSettings,
} from './types';

/**
 * Postgres store (Supabase or any Postgres 14+). Expects the schema in
 * supabase/migrations/0001_ga_dashboard.sql. The server connects with the
 * database connection string, so Row Level Security stays on and closed to
 * the public anon key.
 */
export class PgStore implements Store {
  constructor(private readonly pool: Pool) {}

  static fromUrl(url: string, ssl: boolean): PgStore {
    return new PgStore(new Pool({ connectionString: url, max: 5, ssl: ssl ? { rejectUnauthorized: false } : undefined }));
  }

  async close(): Promise<void> {
    await this.pool.end();
  }

  private async tx<T>(fn: (c: PoolClient) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('begin');
      const result = await fn(client);
      await client.query('commit');
      return result;
    } catch (err) {
      await client.query('rollback');
      throw err;
    } finally {
      client.release();
    }
  }

  async upsertUser(input: { email: string; name: string | null }): Promise<User> {
    const { rows } = await this.pool.query(
      `insert into ga_users (email, name) values ($1, $2)
       on conflict (email) do update set name = coalesce(excluded.name, ga_users.name)
       returning id, email, name`,
      [input.email.toLowerCase(), input.name],
    );
    return rows[0];
  }

  async getUser(id: string): Promise<User | null> {
    const { rows } = await this.pool.query('select id, email, name from ga_users where id = $1', [id]);
    return rows[0] ?? null;
  }

  async upsertConnection(input: Omit<GoogleConnection, 'id' | 'status'>): Promise<GoogleConnection> {
    const { rows } = await this.pool.query(
      `insert into ga_google_connections (user_id, google_sub, email, refresh_token_enc, scopes, status)
       values ($1, $2, $3, $4, $5, 'active')
       on conflict (user_id) do update set google_sub = excluded.google_sub, email = excluded.email,
         refresh_token_enc = excluded.refresh_token_enc, scopes = excluded.scopes, status = 'active', updated_at = now()
       returning id, user_id, google_sub, email, refresh_token_enc, scopes, status`,
      [input.userId, input.googleSub, input.email, input.refreshTokenEnc, input.scopes],
    );
    return mapConnection(rows[0]);
  }

  async getConnectionByUser(userId: string): Promise<GoogleConnection | null> {
    const { rows } = await this.pool.query(
      'select id, user_id, google_sub, email, refresh_token_enc, scopes, status from ga_google_connections where user_id = $1',
      [userId],
    );
    return rows[0] ? mapConnection(rows[0]) : null;
  }

  async setConnectionStatus(connectionId: string, status: ConnectionStatus): Promise<void> {
    await this.pool.query('update ga_google_connections set status = $2, updated_at = now() where id = $1', [connectionId, status]);
  }

  async deleteConnection(userId: string): Promise<void> {
    await this.tx(async (c) => {
      await c.query('delete from ga_realtime_snapshots where user_id = $1', [userId]);
      await c.query('delete from ga_properties where user_id = $1', [userId]);
      await c.query('delete from ga_google_connections where user_id = $1', [userId]);
    });
  }

  async syncProperties(userId: string, connectionId: string, list: PropertyInput[], syncedAt: string): Promise<PropertyRecord[]> {
    await this.tx(async (c) => {
      const ids = list.map((p) => p.propertyId);
      await c.query('delete from ga_properties where user_id = $1 and not (property_id = any($2::text[]))', [userId, ids]);
      for (const [index, p] of list.entries()) {
        await c.query(
          `insert into ga_properties (user_id, connection_id, property_id, display_name, account_id, account_name,
             property_type, enabled, sort_order, last_synced_at)
           values ($1, $2, $3, $4, $5, $6, $7, true, $8, $9)
           on conflict (user_id, property_id) do update set connection_id = excluded.connection_id,
             display_name = excluded.display_name, account_id = excluded.account_id, account_name = excluded.account_name,
             property_type = excluded.property_type, sort_order = excluded.sort_order, last_synced_at = excluded.last_synced_at`,
          [userId, connectionId, p.propertyId, p.displayName, p.accountId, p.accountName, p.propertyType, index, syncedAt],
        );
      }
    });
    return this.listProperties(userId);
  }

  async listProperties(userId: string): Promise<PropertyRecord[]> {
    const { rows } = await this.pool.query(
      `select * from ga_properties where user_id = $1 order by sort_order, account_name, display_name`,
      [userId],
    );
    return rows.map(mapProperty);
  }

  async setPropertyEnabled(userId: string, propertyId: string, enabled: boolean): Promise<PropertyRecord | null> {
    const { rows } = await this.pool.query(
      'update ga_properties set enabled = $3 where user_id = $1 and property_id = $2 returning *',
      [userId, propertyId, enabled],
    );
    return rows[0] ? mapProperty(rows[0]) : null;
  }

  async addSnapshots(rows: Snapshot[]): Promise<void> {
    if (rows.length === 0) return;
    const values: unknown[] = [];
    const tuples = rows.map((r, i) => {
      values.push(r.userId, r.propertyId, r.takenAt, r.activeUsers);
      const o = i * 4;
      return `($${o + 1}, $${o + 2}, $${o + 3}, $${o + 4})`;
    });
    await this.pool.query(
      `insert into ga_realtime_snapshots (user_id, property_id, taken_at, active_users) values ${tuples.join(', ')}`,
      values,
    );
  }

  async getSnapshots(userId: string, sinceIso: string): Promise<Snapshot[]> {
    const { rows } = await this.pool.query(
      `select user_id, property_id, taken_at, active_users from ga_realtime_snapshots
       where user_id = $1 and taken_at >= $2 order by taken_at`,
      [userId, sinceIso],
    );
    return rows.map((r) => ({
      userId: r.user_id,
      propertyId: r.property_id,
      takenAt: new Date(r.taken_at).toISOString(),
      activeUsers: Number(r.active_users),
    }));
  }

  async pruneSnapshots(beforeIso: string): Promise<number> {
    const result = await this.pool.query('delete from ga_realtime_snapshots where taken_at < $1', [beforeIso]);
    return result.rowCount ?? 0;
  }

  async getSettings(userId: string): Promise<UserSettings> {
    const { rows } = await this.pool.query('select refresh_interval_seconds from ga_user_settings where user_id = $1', [userId]);
    return rows[0] ? { refreshIntervalSeconds: rows[0].refresh_interval_seconds as RefreshInterval } : { ...DEFAULT_SETTINGS };
  }

  async updateSettings(userId: string, settings: UserSettings): Promise<UserSettings> {
    await this.pool.query(
      `insert into ga_user_settings (user_id, refresh_interval_seconds) values ($1, $2)
       on conflict (user_id) do update set refresh_interval_seconds = excluded.refresh_interval_seconds, updated_at = now()`,
      [userId, settings.refreshIntervalSeconds],
    );
    return settings;
  }
}

function mapConnection(r: any): GoogleConnection {
  return {
    id: r.id,
    userId: r.user_id,
    googleSub: r.google_sub,
    email: r.email,
    refreshTokenEnc: r.refresh_token_enc,
    scopes: r.scopes,
    status: r.status,
  };
}

function mapProperty(r: any): PropertyRecord {
  return {
    userId: r.user_id,
    connectionId: r.connection_id,
    propertyId: r.property_id,
    displayName: r.display_name,
    accountId: r.account_id,
    accountName: r.account_name,
    propertyType: r.property_type,
    enabled: r.enabled,
    sortOrder: r.sort_order,
    lastSyncedAt: new Date(r.last_synced_at).toISOString(),
  };
}
