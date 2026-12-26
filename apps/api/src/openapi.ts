import { writeFile } from 'node:fs/promises';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { configureApp, createOpenApiDocument } from './app.setup.js';

const target = process.argv[2];
if (!target) throw new Error('Pemakaian: node dist/openapi.js <file tujuan>');

const app = await NestFactory.create(AppModule, { logger: ['error'] });
configureApp(app);
await writeFile(target, `${JSON.stringify(createOpenApiDocument(app), null, 2)}\n`);
await app.close();
