import { ApiProperty } from '@nestjs/swagger';

/** Satu bentuk untuk semua error API. */
export class ErrorDto {
  @ApiProperty({ description: 'Kode tetap untuk diperiksa program, misalnya STOCK_INSUFFICIENT' })
  code!: string;

  @ApiProperty({ description: 'Pesan berbahasa Indonesia yang bisa langsung ditampilkan' })
  message!: string;

  @ApiProperty({
    nullable: true,
    type: Object,
    additionalProperties: true,
    description: 'Data tambahan. Untuk VALIDATION_FAILED: { fields: [{ field, problem }] }',
  })
  details!: Record<string, unknown> | null;

  @ApiProperty({ format: 'uuid', description: 'Untuk mencari kejadian ini di log dan audit' })
  correlationId!: string;
}
