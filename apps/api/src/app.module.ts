import { Module } from '@nestjs/common';
import { AuditModule } from './platform/audit/audit.module.js';
import { AuthModule } from './platform/auth/auth.module.js';
import { ConfigModule } from './platform/config/config.module.js';
import { DatabaseModule } from './platform/db/database.module.js';
import { HealthModule } from './platform/health/health.module.js';

@Module({ imports: [ConfigModule, DatabaseModule, AuditModule, AuthModule, HealthModule] })
export class AppModule {}
