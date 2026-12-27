import { ApiProperty } from '@nestjs/swagger';
import { TextField, VersionDto } from '../../platform/http/fields.js';
import { COST_TYPES, type CostType } from './cost-types.js';

export const JOB_COST_COMMANDS = ['close', 'reopen', 'withdraw'] as const;
export type JobCostCommand = (typeof JOB_COST_COMMANDS)[number];

export class JobCostLineDto {
  @ApiProperty({ enum: COST_TYPES, enumName: 'CostType' })
  costType!: CostType;

  @ApiProperty({ type: String, nullable: true, description: 'Null: belum dihitung tahun itu' })
  standard!: string | null;

  @ApiProperty()
  estimate!: string;

  @ApiProperty()
  actual!: string;
}

export class JobClosingDto {
  @ApiProperty({ format: 'date' })
  closingDate!: string;

  @ApiProperty()
  closedBy!: string;

  @ApiProperty({ description: 'Biaya aktual dikurangi nilai hasil saat masuk stok' })
  variance!: string;

  @ApiProperty({ description: 'Bagian yang masih di stok' })
  stockAmount!: string;

  @ApiProperty({ description: 'Bagian yang dipakai Job lain yang masih terbuka' })
  otherJobAmount!: string;

  @ApiProperty({ description: 'Sisanya, masuk harga pokok penjualan' })
  cogsAmount!: string;

  @ApiProperty({ type: String, nullable: true, description: 'Alasan buka kembali yang diajukan' })
  reopenReason!: string | null;
}

export class JobCostDto {
  @ApiProperty()
  version!: number;

  @ApiProperty({ type: [JobCostLineDto] })
  lines!: JobCostLineDto[];

  @ApiProperty({ type: String, nullable: true })
  standard!: string | null;

  @ApiProperty()
  estimate!: string;

  @ApiProperty()
  actual!: string;

  @ApiProperty({ description: 'Nilai hasil yang sudah masuk stok, dengan biaya estimasi' })
  received!: string;

  @ApiProperty({ description: 'Saldo barang dalam proses di buku besar' })
  wip!: string;

  @ApiProperty({ type: JobClosingDto, nullable: true })
  closing!: JobClosingDto | null;

  @ApiProperty({ enum: JOB_COST_COMMANDS, enumName: 'JobCostCommand', isArray: true })
  commands!: JobCostCommand[];
}

export class ReopenJobDto extends VersionDto {
  @TextField(200)
  reason!: string;
}
