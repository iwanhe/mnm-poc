import { Module } from '@nestjs/common';
import { OrganizationModule } from './modules/organization/organization.module.js';
import { UsersModule } from './modules/users/users.module.js';
import { AuditModule } from './platform/audit/audit.module.js';
import { AuthModule } from './platform/auth/auth.module.js';
import { ConfigModule } from './platform/config/config.module.js';
import { DatabaseModule } from './platform/db/database.module.js';
import { HealthModule } from './platform/health/health.module.js';

@Module({
  imports: [
    ConfigModule,
    DatabaseModule,
    AuditModule,
    AuthModule,
    HealthModule,
    OrganizationModule,
    UsersModule,
  ],
})
export class AppModule {}
