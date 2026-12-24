import 'reflect-metadata';
import 'dotenv/config';
import { Logger } from '@nestjs/common';
import { createApp } from './bootstrap';
import { loadConfig } from './config';
import { MemoryStore } from './store/memory-store';
import { PgStore } from './store/pg-store';

async function main(): Promise<void> {
  const config = loadConfig();
  const log = new Logger('Main');
  const store = config.databaseUrl ? PgStore.fromUrl(config.databaseUrl, config.databaseSsl) : new MemoryStore();
  if (!config.databaseUrl) log.warn('DATABASE_URL is not set: using in-memory storage. Sign-in and history are lost on restart.');
  if (!config.allowedEmails.length) log.warn('ALLOWED_EMAILS is empty: any Google account can sign in to this dashboard.');
  const app = await createApp({ config, store });
  await app.listen(config.port);
  log.log(`GA realtime dashboard API on http://localhost:${config.port}`);
}

void main();
