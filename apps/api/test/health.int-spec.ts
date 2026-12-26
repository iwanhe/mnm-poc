import type { INestApplication } from '@nestjs/common';
import type { Server } from 'node:http';
import request from 'supertest';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { startTestApp } from './support/test-app.ts';
import { createTestDatabase } from './support/test-database.ts';

describe('health', () => {
  let databaseUrl: string;
  let app: INestApplication<Server>;

  beforeAll(async () => {
    databaseUrl = (await createTestDatabase()).app;
  });
  afterEach(() => app.close());

  async function start(url: string): Promise<void> {
    app = await startTestApp(url);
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
