import type { AddressInfo } from 'node:net';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module.js';
import { configureApp } from '../app.setup.js';
import { forward } from './forward.js';

let started: Promise<number> | undefined;

/** API yang sama dengan `main.ts`, hanya dinyalakan saat request pertama datang. */
async function start(): Promise<number> {
  const app = await NestFactory.create(AppModule);
  configureApp(app);
  await app.listen(0, '127.0.0.1');
  return (app.getHttpServer().address() as AddressInfo).port;
}

export async function handle(request: Request, ip: string): Promise<Response> {
  started ??= start();
  try {
    return await forward(request, ip, await started);
  } catch (error) {
    // Bila gagal menyala, request berikutnya mencoba lagi.
    started = undefined;
    throw error;
  }
}
