import type { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import request from 'supertest';
import { WEB_ORIGIN } from './test-app.ts';
import type { SignedInUser } from './test-users.ts';

/** Memanggil API seperti web: dengan Origin, cookie sesi, dan Idempotency-Key baru. */
export const testClient =
  (app: () => INestApplication<Server>) =>
  (
    as: SignedInUser,
    method: 'get' | 'post' | 'put',
    path: string,
    body?: object,
    key: string = randomUUID(),
  ) =>
    request(app().getHttpServer())
      [method](`/api/v1/${path}`)
      .set('Origin', WEB_ORIGIN)
      .set('Cookie', as.cookie)
      .set('Idempotency-Key', key)
      .send(body);
