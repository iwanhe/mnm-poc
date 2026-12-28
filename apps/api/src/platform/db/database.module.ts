import { Global, Inject, Logger, Module, type OnApplicationShutdown } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../../generated/prisma/client.js';
import { APP_CONFIG, type AppConfig } from '../config/app-config.js';
import { DbService } from './db.service.js';

/** Hanya mengekspor DbService. PrismaClient sengaja tidak bisa di-inject modul lain. */
@Global()
@Module({
  providers: [
    {
      provide: PrismaClient,
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig) => {
        const logger = new Logger('Database');
        const adapter = new PrismaPg(
          {
            connectionString: config.databaseUrl,
            connectionTimeoutMillis: config.databaseConnectTimeoutMs,
            max: config.databasePoolMax,
          },
          { onPoolError: (error) => logger.error(error.message) },
        );
        return new PrismaClient({ adapter });
      },
    },
    DbService,
  ],
  exports: [DbService],
})
export class DatabaseModule implements OnApplicationShutdown {
  constructor(@Inject(PrismaClient) private readonly prisma: PrismaClient) {}

  async onApplicationShutdown(): Promise<void> {
    await this.prisma.$disconnect();
  }
}
