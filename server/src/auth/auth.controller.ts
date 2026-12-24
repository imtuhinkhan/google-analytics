import { Controller, Get, HttpCode, Inject, Logger, Post, Query, Req, Res } from '@nestjs/common';
import { randomBytes } from 'crypto';
import type { Request, Response } from 'express';
import { APP_CONFIG, AppConfig } from '../config';
import { sign, verify } from '../common/signed-value';
import { TokenCipher } from '../common/token-cipher';
import { ANALYTICS_SCOPE, GoogleAuth } from '../google/google-auth.service';
import { PropertySyncService } from '../realtime/property-sync.service';
import { RealtimeService } from '../realtime/realtime.service';
import { STORE, Store } from '../store/types';
import { clearSession, setSession, STATE_COOKIE } from './session';

@Controller('auth')
export class AuthController {
  private readonly log = new Logger(AuthController.name);
  private readonly cipher: TokenCipher;

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(STORE) private readonly store: Store,
    private readonly google: GoogleAuth,
    private readonly sync: PropertySyncService,
    private readonly realtime: RealtimeService,
  ) {
    this.cipher = new TokenCipher(config.tokenEncryptionKey);
  }

  /** Starts Google sign-in. */
  @Get('google')
  start(@Res() res: Response): void {
    const nonce = randomBytes(16).toString('base64url');
    res.cookie(STATE_COOKIE, sign({ nonce }, this.config.sessionSecret, 600), {
      httpOnly: true,
      sameSite: 'lax',
      secure: this.config.secureCookies,
      maxAge: 600_000,
      path: '/auth',
    });
    res.redirect(this.google.authUrl(nonce));
  }

  /** Google redirects here with ?code and ?state. */
  @Get('google/callback')
  async callback(
    @Req() req: Request,
    @Res() res: Response,
    @Query('code') code?: string,
    @Query('state') state?: string,
    @Query('error') error?: string,
  ): Promise<void> {
    const back = (reason?: string) => res.redirect(`${this.config.appUrl}/${reason ? `?error=${encodeURIComponent(reason)}` : ''}`);
    res.clearCookie(STATE_COOKIE, { path: '/auth' });
    if (error) return back(error === 'access_denied' ? 'cancelled' : 'google_error');

    const expected = verify<{ nonce: string }>(req.cookies?.[STATE_COOKIE], this.config.sessionSecret);
    if (!code || !state || !expected || expected.nonce !== state) return back('invalid_state');

    try {
      const result = await this.google.exchangeCode(code);
      const email = result.email.toLowerCase();
      if (this.config.allowedEmails.length && !this.config.allowedEmails.includes(email)) return back('not_allowed');
      if (!result.scopes.split(' ').includes(ANALYTICS_SCOPE)) return back('missing_scope');

      const user = await this.store.upsertUser({ email, name: result.name });
      const existing = await this.store.getConnectionByUser(user.id);
      const refreshTokenEnc = result.refreshToken
        ? this.cipher.encrypt(result.refreshToken)
        : existing?.refreshTokenEnc;
      if (!refreshTokenEnc) return back('no_refresh_token');

      await this.store.upsertConnection({ userId: user.id, googleSub: result.googleSub, email, refreshTokenEnc, scopes: result.scopes });
      setSession(res, this.config, user.id);
      try {
        await this.sync.sync(user.id);
        await this.realtime.refresh(user.id);
      } catch (err: any) {
        this.log.warn(`First property sync failed: ${err?.message}`);
      }
      return back();
    } catch (err: any) {
      this.log.error(`Google sign-in failed: ${err?.message ?? err}`);
      return back('sign_in_failed');
    }
  }

  @Post('logout')
  @HttpCode(204)
  logout(@Res({ passthrough: true }) res: Response): void {
    clearSession(res, this.config);
  }
}
