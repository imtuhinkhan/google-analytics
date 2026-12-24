import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  MessageEvent,
  NotFoundException,
  Param,
  Patch,
  Post,
  Res,
  Sse,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { interval, map, merge, Observable } from 'rxjs';
import { APP_CONFIG, AppConfig } from '../config';
import { CurrentUserId, clearSession, SessionGuard } from '../auth/session';
import { GoogleAuth } from '../google/google-auth.service';
import { DetailService } from '../realtime/detail.service';
import { PropertySyncService } from '../realtime/property-sync.service';
import { RealtimeService } from '../realtime/realtime.service';
import { OverviewPayload, PropertyDetail } from '../realtime/types';
import { REFRESH_INTERVALS, RefreshInterval, STORE, Store, UserSettings } from '../store/types';

@Controller('api')
@UseGuards(SessionGuard)
export class ApiController {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(STORE) private readonly store: Store,
    private readonly google: GoogleAuth,
    private readonly realtime: RealtimeService,
    private readonly sync: PropertySyncService,
    private readonly detail: DetailService,
  ) {}

  @Get('me')
  async me(@CurrentUserId() userId: string) {
    const [user, connection] = await Promise.all([this.store.getUser(userId), this.store.getConnectionByUser(userId)]);
    if (!user) throw new NotFoundException('User not found');
    return {
      user: { email: user.email, name: user.name },
      connection: connection ? { status: connection.status, email: connection.email } : { status: 'none' },
    };
  }

  @Get('overview')
  overview(@CurrentUserId() userId: string): Promise<OverviewPayload> {
    return this.realtime.overview(userId);
  }

  /** Server-Sent Events: one `overview` event per poll, plus a comment-style ping every 20 s to keep proxies open. */
  @Sse('stream')
  stream(@CurrentUserId() userId: string): Observable<MessageEvent> {
    const updates = this.realtime.stream(userId).pipe(map((data): MessageEvent => ({ type: 'overview', data })));
    const pings = interval(20_000).pipe(map((): MessageEvent => ({ type: 'ping', data: '' })));
    return merge(updates, pings);
  }

  @Get('properties/:id/detail')
  propertyDetail(@CurrentUserId() userId: string, @Param('id') id: string): Promise<PropertyDetail> {
    return this.detail.get(userId, id);
  }

  @Get('properties')
  properties(@CurrentUserId() userId: string) {
    return this.store.listProperties(userId);
  }

  @Patch('properties/:id')
  async toggle(@CurrentUserId() userId: string, @Param('id') id: string, @Body() body: { enabled?: unknown }) {
    if (!/^\d+$/.test(id)) throw new NotFoundException('Unknown property');
    if (typeof body?.enabled !== 'boolean') throw new BadRequestException('enabled must be true or false');
    const record = await this.store.setPropertyEnabled(userId, `properties/${id}`, body.enabled);
    if (!record) throw new NotFoundException('Unknown property');
    void this.realtime.refresh(userId);
    return record;
  }

  @Post('properties/sync')
  async syncNow(@CurrentUserId() userId: string) {
    const list = await this.sync.sync(userId);
    void this.realtime.refresh(userId);
    return list;
  }

  @Get('settings')
  settings(@CurrentUserId() userId: string): Promise<UserSettings> {
    return this.store.getSettings(userId);
  }

  @Patch('settings')
  async updateSettings(@CurrentUserId() userId: string, @Body() body: { refreshIntervalSeconds?: unknown }) {
    const value = Number(body?.refreshIntervalSeconds) as RefreshInterval;
    if (!REFRESH_INTERVALS.includes(value)) throw new BadRequestException('refreshIntervalSeconds must be 30, 60 or 120');
    const saved = await this.store.updateSettings(userId, { refreshIntervalSeconds: value });
    void this.realtime.refresh(userId);
    return saved;
  }

  /** Revokes Google access, deletes the stored token, properties and history, and signs out. */
  @Post('connection/disconnect')
  @HttpCode(204)
  async disconnect(@CurrentUserId() userId: string, @Res({ passthrough: true }) res: Response): Promise<void> {
    const connection = await this.store.getConnectionByUser(userId);
    if (connection) await this.google.revoke(connection);
    await this.store.deleteConnection(userId);
    this.realtime.reset(userId);
    clearSession(res, this.config);
  }
}
