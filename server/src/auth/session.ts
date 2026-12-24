import { CanActivate, createParamDecorator, ExecutionContext, ForbiddenException, Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import type { Request, Response } from 'express';
import { APP_CONFIG, AppConfig } from '../config';
import { sign, verify } from '../common/signed-value';

export const SESSION_COOKIE = 'gad_session';
export const STATE_COOKIE = 'gad_oauth_state';
const SESSION_TTL_SECONDS = 30 * 24 * 60 * 60;

export interface SessionUser {
  uid: string;
}

export function setSession(res: Response, config: AppConfig, userId: string): void {
  res.cookie(SESSION_COOKIE, sign({ uid: userId }, config.sessionSecret, SESSION_TTL_SECONDS), {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.secureCookies,
    maxAge: SESSION_TTL_SECONDS * 1000,
    path: '/',
  });
}

export function clearSession(res: Response, config: AppConfig): void {
  res.clearCookie(SESSION_COOKIE, { httpOnly: true, sameSite: 'lax', secure: config.secureCookies, path: '/' });
}

export function readSession(req: Request, config: AppConfig): SessionUser | null {
  return verify<{ uid: string }>(req.cookies?.[SESSION_COOKIE], config.sessionSecret);
}

/**
 * Requires a valid session cookie. Requests that change something must also
 * send `X-Requested-With: ga-dashboard`, which a cross-site form can't add.
 */
@Injectable()
export class SessionGuard implements CanActivate {
  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {}

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<Request & { session?: SessionUser }>();
    const session = readSession(req, this.config);
    if (!session) throw new UnauthorizedException('Sign in with Google first');
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && req.get('x-requested-with') !== 'ga-dashboard') {
      throw new ForbiddenException('Missing X-Requested-With header');
    }
    req.session = session;
    return true;
  }
}

export const CurrentUserId = createParamDecorator((_: unknown, ctx: ExecutionContext): string => {
  const req = ctx.switchToHttp().getRequest<Request & { session?: SessionUser }>();
  return req.session!.uid;
});
