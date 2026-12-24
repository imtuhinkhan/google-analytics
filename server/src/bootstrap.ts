import { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import { existsSync } from 'fs';
import { join, resolve } from 'path';
import { AppModule, AppModuleOptions } from './app.module';
import { ErrorsFilter } from './common/errors.filter';

export async function createApp(options: AppModuleOptions, logger = true): Promise<INestApplication> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule.register(options), {
    logger: logger ? ['log', 'warn', 'error'] : false,
  });
  app.set('trust proxy', 1);
  app.use(cookieParser());
  app.useGlobalFilters(new ErrorsFilter());
  app.enableShutdownHooks();

  // Optional: serve the built front end from the same server (single-box deploy).
  const webDist = options.config.webDist ? resolve(options.config.webDist) : undefined;
  if (webDist && existsSync(join(webDist, 'index.html'))) {
    app.useStaticAssets(webDist, { index: false, maxAge: '1h' });
    const indexHtml = join(webDist, 'index.html');
    app.use((req: any, res: any, next: any) => {
      if (req.method === 'GET' && !req.path.startsWith('/api') && !req.path.startsWith('/auth')) return res.sendFile(indexHtml);
      next();
    });
  }
  return app;
}
