import { randomBytes } from 'crypto';

export interface AppConfig {
  port: number;
  /** Public URL where the browser opens the dashboard, e.g. http://localhost:5173 */
  appUrl: string;
  googleClientId: string;
  googleClientSecret: string;
  googleRedirectUri: string;
  sessionSecret: string;
  /** 32-byte key, base64 encoded, used to encrypt Google refresh tokens at rest. */
  tokenEncryptionKey: Buffer;
  databaseUrl?: string;
  databaseSsl: boolean;
  /** Lower-cased emails allowed to sign in. Empty means anyone with a Google account. */
  allowedEmails: string[];
  pollConcurrency: number;
  webDist?: string;
  secureCookies: boolean;
}

export const APP_CONFIG = Symbol('APP_CONFIG');

function required(env: NodeJS.ProcessEnv, name: string): string {
  const value = env[name]?.trim();
  if (!value) throw new Error(`Missing required environment variable ${name}. See .env.example.`);
  return value;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const appUrl = (env.APP_URL ?? 'http://localhost:5173').replace(/\/$/, '');
  const keyB64 = required(env, 'TOKEN_ENCRYPTION_KEY');
  const tokenEncryptionKey = Buffer.from(keyB64, 'base64');
  if (tokenEncryptionKey.length !== 32) {
    throw new Error('TOKEN_ENCRYPTION_KEY must be 32 bytes, base64 encoded. Run `npm run gen:key` to make one.');
  }
  const sessionSecret = required(env, 'SESSION_SECRET');
  if (sessionSecret.length < 32) throw new Error('SESSION_SECRET must be at least 32 characters.');

  const databaseUrl = env.DATABASE_URL?.trim() || undefined;
  let databaseSsl = false;
  if (databaseUrl) {
    const host = new URL(databaseUrl).hostname;
    const local = host === 'localhost' || host === '127.0.0.1';
    databaseSsl = env.DATABASE_SSL ? env.DATABASE_SSL !== 'disable' : !local;
  }

  return {
    port: Number(env.PORT ?? 3000),
    appUrl,
    googleClientId: required(env, 'GOOGLE_CLIENT_ID'),
    googleClientSecret: required(env, 'GOOGLE_CLIENT_SECRET'),
    googleRedirectUri: env.GOOGLE_REDIRECT_URI?.trim() || `${appUrl}/auth/google/callback`,
    sessionSecret,
    tokenEncryptionKey,
    databaseUrl,
    databaseSsl,
    allowedEmails: (env.ALLOWED_EMAILS ?? '')
      .split(',')
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean),
    pollConcurrency: Math.max(1, Math.min(10, Number(env.POLL_CONCURRENCY ?? 5))),
    webDist: env.WEB_DIST?.trim() || undefined,
    secureCookies: appUrl.startsWith('https://'),
  };
}

/** Config for tests: valid random secrets, no database. */
export function testConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  return {
    port: 0,
    appUrl: 'http://localhost:5173',
    googleClientId: 'test-client-id',
    googleClientSecret: 'test-client-secret',
    googleRedirectUri: 'http://localhost:5173/auth/google/callback',
    sessionSecret: randomBytes(32).toString('hex'),
    tokenEncryptionKey: randomBytes(32),
    databaseSsl: false,
    allowedEmails: [],
    pollConcurrency: 5,
    secureCookies: false,
    ...overrides,
  };
}
