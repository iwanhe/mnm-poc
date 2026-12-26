import { existsSync } from 'node:fs';
import { databaseUrls } from '../src/platform/config/database-urls.ts';
import { bootstrapRoles } from './bootstrap-roles.ts';

if (existsSync('.env')) process.loadEnvFile('.env');

await bootstrapRoles(databaseUrls(process.env));
console.log('Role database siap: mbms_owner, mbms_migrator, mbms_app');
