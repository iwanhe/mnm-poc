import { Controller, Get, Inject, Logger, ServiceUnavailableException } from '@nestjs/common';
import {
  ApiOkResponse,
  ApiOperation,
  ApiProperty,
  ApiServiceUnavailableResponse,
  ApiTags,
} from '@nestjs/swagger';
import { Public } from '../auth/auth.decorators.js';
import { DbService } from '../db/db.service.js';

export class HealthDto {
  @ApiProperty({ enum: ['ok'] })
  status!: 'ok';
}

@ApiTags('health')
@Public()
@Controller('health')
export class HealthController {
  private readonly logger = new Logger(HealthController.name);

  constructor(@Inject(DbService) private readonly db: DbService) {}

  @Get('live')
  @ApiOperation({ operationId: 'getLiveness', summary: 'Proses API berjalan' })
  @ApiOkResponse({ type: HealthDto })
  live(): HealthDto {
    return { status: 'ok' };
  }

  @Get('ready')
  @ApiOperation({ operationId: 'getReadiness', summary: 'API siap menerima request' })
  @ApiOkResponse({ type: HealthDto })
  @ApiServiceUnavailableResponse({ description: 'Database tidak bisa dihubungi' })
  async ready(): Promise<HealthDto> {
    try {
      await this.db.ping();
    } catch (error) {
      // Detail koneksi hanya untuk log, tidak dikirim ke klien.
      this.logger.error(error instanceof Error ? error.message : String(error));
      throw new ServiceUnavailableException({
        code: 'DATABASE_UNAVAILABLE',
        message: 'Database tidak bisa dihubungi',
      });
    }
    return { status: 'ok' };
  }
}
