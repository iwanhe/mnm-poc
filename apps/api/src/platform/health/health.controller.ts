import { Controller, Get, Inject, Logger, ServiceUnavailableException } from '@nestjs/common';
import {
  ApiOkResponse,
  ApiOperation,
  ApiProperty,
  ApiServiceUnavailableResponse,
  ApiTags,
} from '@nestjs/swagger';
import { Pool } from 'pg';

export class HealthDto {
  @ApiProperty({ enum: ['ok'] })
  status!: 'ok';
}

@ApiTags('health')
@Controller('health')
export class HealthController {
  private readonly logger = new Logger(HealthController.name);

  constructor(@Inject(Pool) private readonly pool: Pool) {}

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
      await this.pool.query('select 1');
    } catch (error) {
      // Detail koneksi hanya untuk log, tidak dikirim ke klien.
      this.logger.error(error instanceof Error ? error.message : String(error));
      throw new ServiceUnavailableException('Database tidak bisa dihubungi');
    }
    return { status: 'ok' };
  }
}
