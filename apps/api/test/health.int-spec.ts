import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import type { Server } from 'node:http';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import { APP_CONFIG } from '../src/platform/config/app-config.js';

describe('health', () => {
  let container: StartedPostgreSqlContainer | undefined;
  let databaseUrl: string;
  let app: INestApplication<Server>;

  beforeAll(async () => {
    if (process.env.TEST_DATABASE_URL) {
      databaseUrl = process.env.TEST_DATABASE_URL;
    } else {
      container = await new PostgreSqlContainer('postgres:18.7').start();
      databaseUrl = container.getConnectionUri();
    }
  });
  afterEach(() => app.close());
  afterAll(() => container?.stop());

  async function start(url: string): Promise<void> {
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(APP_CONFIG)
      .useValue({ port: 0, databaseUrl: url })
      .compile();
    app = module.createNestApplication({ logger: false });
    configureApp(app);
    await app.init();
  }

  it('siap bila database terhubung', async () => {
    await start(databaseUrl);
    await request(app.getHttpServer()).get('/api/v1/health/ready').expect(200, { status: 'ok' });
  });

  it('tetap hidup tetapi tidak siap bila database mati, tanpa membocorkan detail koneksi', async () => {
    await start('postgres://rahasia:rahasia@127.0.0.1:1/mbms');
    await request(app.getHttpServer()).get('/api/v1/health/live').expect(200, { status: 'ok' });
    const response = await request(app.getHttpServer()).get('/api/v1/health/ready').expect(503);
    expect(response.body.message).toBe('Database tidak bisa dihubungi');
    expect(response.text).not.toMatch(/rahasia|127\.0\.0\.1|ECONNREFUSED/);
  });
});
