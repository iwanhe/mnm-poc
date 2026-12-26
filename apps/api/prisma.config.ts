import { existsSync } from 'node:fs';
import { defineConfig } from 'prisma/config';
import { databaseUrls } from './src/platform/config/database-urls.ts';

if (existsSync('.env')) process.loadEnvFile('.env');
const urls = databaseUrls(process.env);

export default defineConfig({
  schema: 'prisma/schema',
  migrations: { path: 'prisma/migrations' },
  datasource: { url: urls.migration, shadowDatabaseUrl: urls.shadow },
});
