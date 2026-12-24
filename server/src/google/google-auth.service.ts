import { Inject, Injectable, Logger } from '@nestjs/common';
import { OAuth2Client } from 'google-auth-library';
import { APP_CONFIG, AppConfig } from '../config';
import { TokenCipher } from '../common/token-cipher';
import { GoogleConnection, STORE, Store } from '../store/types';

export const ANALYTICS_SCOPE = 'https://www.googleapis.com/auth/analytics.readonly';
export const SCOPES = ['openid', 'email', 'profile', ANALYTICS_SCOPE];

export class ReconnectRequiredError extends Error {
  constructor(message = 'Google sign-in has expired or was revoked') {
    super(message);
    this.name = 'ReconnectRequiredError';
  }
}

export interface SignInResult {
  email: string;
  name: string | null;
  googleSub: string;
  refreshToken: string | null;
  scopes: string;
}

/** Abstraction over Google OAuth so tests can run without Google. */
export abstract class GoogleAuth {
  abstract authUrl(state: string): string;
  abstract exchangeCode(code: string): Promise<SignInResult>;
  abstract accessToken(connection: GoogleConnection): Promise<string>;
  abstract revoke(connection: GoogleConnection): Promise<void>;
}

@Injectable()
export class GoogleAuthService extends GoogleAuth {
  private readonly log = new Logger(GoogleAuthService.name);
  private readonly cipher: TokenCipher;
  /** One OAuth client per connection, so access tokens are cached and refreshed by the library. */
  private readonly clients = new Map<string, { client: OAuth2Client; enc: string }>();

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(STORE) private readonly store: Store,
  ) {
    super();
    this.cipher = new TokenCipher(config.tokenEncryptionKey);
  }

  private newClient(): OAuth2Client {
    return new OAuth2Client({
      clientId: this.config.googleClientId,
      clientSecret: this.config.googleClientSecret,
      redirectUri: this.config.googleRedirectUri,
    });
  }

  authUrl(state: string): string {
    return this.newClient().generateAuthUrl({
      access_type: 'offline',
      prompt: 'consent',
      include_granted_scopes: true,
      scope: SCOPES,
      state,
    });
  }

  async exchangeCode(code: string): Promise<SignInResult> {
    const client = this.newClient();
    const { tokens } = await client.getToken(code);
    if (!tokens.id_token) throw new Error('Google did not return an ID token');
    const ticket = await client.verifyIdToken({ idToken: tokens.id_token, audience: this.config.googleClientId });
    const payload = ticket.getPayload();
    if (!payload?.email || !payload.sub) throw new Error('Google sign-in did not include an email address');
    if (payload.email_verified === false) throw new Error('This Google account email is not verified');
    return {
      email: payload.email,
      name: payload.name ?? null,
      googleSub: payload.sub,
      refreshToken: tokens.refresh_token ?? null,
      scopes: tokens.scope ?? '',
    };
  }

  async accessToken(connection: GoogleConnection): Promise<string> {
    if (connection.status === 'needs_reconnect') throw new ReconnectRequiredError();
    let entry = this.clients.get(connection.id);
    if (!entry || entry.enc !== connection.refreshTokenEnc) {
      const client = this.newClient();
      client.setCredentials({ refresh_token: this.cipher.decrypt(connection.refreshTokenEnc) });
      entry = { client, enc: connection.refreshTokenEnc };
      this.clients.set(connection.id, entry);
    }
    try {
      const { token } = await entry.client.getAccessToken();
      if (!token) throw new Error('No access token returned');
      return token;
    } catch (err: any) {
      const reason = err?.response?.data?.error ?? err?.message;
      if (reason === 'invalid_grant' || String(reason).includes('invalid_grant')) {
        this.log.warn(`Refresh token rejected for connection ${connection.id}; marking for reconnect`);
        this.clients.delete(connection.id);
        await this.store.setConnectionStatus(connection.id, 'needs_reconnect');
        throw new ReconnectRequiredError();
      }
      throw err;
    }
  }

  async revoke(connection: GoogleConnection): Promise<void> {
    this.clients.delete(connection.id);
    try {
      await this.newClient().revokeToken(this.cipher.decrypt(connection.refreshTokenEnc));
    } catch (err: any) {
      // Already revoked or expired: nothing more to do, the row is deleted anyway.
      this.log.warn(`Token revoke failed: ${err?.message ?? err}`);
    }
  }
}
