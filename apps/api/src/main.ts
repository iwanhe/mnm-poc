import { existsSync } from 'node:fs';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { configureApp } from './app.setup.js';
import { APP_CONFIG, type AppConfig } from './platform/config/app-config.js';

// Variabel yang sudah ada di environment tetap menang atas isi .env.
if (existsSync('.env')) process.loadEnvFile('.env');

const app = await NestFactory.create(AppModule);
configureApp(app);
await app.listen(app.get<AppConfig>(APP_CONFIG).port);
