import { DynamicModule, Module, Provider } from '@nestjs/common';
import { ApiController } from './api/api.controller';
import { AuthController } from './auth/auth.controller';
import { SessionGuard } from './auth/session';
import { CLOCK, Clock, systemClock } from './common/clock';
import { APP_CONFIG, AppConfig } from './config';
import { AnalyticsApi } from './google/analytics-api';
import { GoogleAuth, GoogleAuthService } from './google/google-auth.service';
import { DetailService } from './realtime/detail.service';
import { PropertySyncService } from './realtime/property-sync.service';
import { RealtimeService } from './realtime/realtime.service';
import { STORE, Store } from './store/types';

export interface AppModuleOptions {
  config: AppConfig;
  store: Store;
  /** Overrides for tests. */
  googleAuth?: GoogleAuth;
  analyticsApi?: AnalyticsApi;
  clock?: Clock;
}

@Module({})
export class AppModule {
  static register(options: AppModuleOptions): DynamicModule {
    const providers: Provider[] = [
      { provide: APP_CONFIG, useValue: options.config },
      { provide: STORE, useValue: options.store },
      { provide: CLOCK, useValue: options.clock ?? systemClock },
      { provide: AnalyticsApi, useValue: options.analyticsApi ?? new AnalyticsApi() },
      options.googleAuth ? { provide: GoogleAuth, useValue: options.googleAuth } : { provide: GoogleAuth, useClass: GoogleAuthService },
      SessionGuard,
      PropertySyncService,
      RealtimeService,
      DetailService,
    ];
    return { module: AppModule, controllers: [AuthController, ApiController], providers };
  }
}
