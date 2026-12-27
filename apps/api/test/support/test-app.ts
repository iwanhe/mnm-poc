import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { INestApplication, Type } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { Server } from 'node:http';
import { AppModule } from '../../src/app.module.js';
import { configureApp } from '../../src/app.setup.js';
import { APP_CONFIG, loadConfig } from '../../src/platform/config/app-config.js';

/** Folder lampiran milik satu file test. */
export const uploadDir = mkdtempSync(join(tmpdir(), 'mbms-uploads-'));

export const WEB_ORIGIN = 'http://localhost:3000';

export async function startTestApp(
  databaseUrl: string,
  controllers: Type[] = [],
): Promise<INestApplication<Server>> {
  const module = await Test.createTestingModule({ imports: [AppModule], controllers })
    .overrideProvider(APP_CONFIG)
    .useValue({ ...loadConfig({}), databaseUrl, uploadDir })
    .compile();
  const app = module.createNestApplication<INestApplication<Server>>({ logger: false });
  configureApp(app);
  await app.init();
  return app;
}
