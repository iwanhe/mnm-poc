import type { INestApplication, Type } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { Server } from 'node:http';
import { AppModule } from '../../src/app.module.js';
import { configureApp } from '../../src/app.setup.js';
import { APP_CONFIG, loadConfig } from '../../src/platform/config/app-config.js';

export const WEB_ORIGIN = 'http://localhost:3000';

export async function startTestApp(
  databaseUrl: string,
  controllers: Type[] = [],
): Promise<INestApplication<Server>> {
  const module = await Test.createTestingModule({ imports: [AppModule], controllers })
    .overrideProvider(APP_CONFIG)
    .useValue({ ...loadConfig({}), databaseUrl })
    .compile();
  const app = module.createNestApplication<INestApplication<Server>>({ logger: false });
  configureApp(app);
  await app.init();
  return app;
}
