import { ApiProperty } from '@nestjs/swagger';
import { DocumentLinkDto } from '../../platform/documents/document-link.dto.js';
import { IdField } from '../../platform/http/fields.js';
import { COST_POOLS, type CostPool } from '../finance/finance.dto.js';
import { ReferenceDto } from '../master-data/organization.dto.js';

export class RunMonthEndDto {
  @IdField()
  businessUnitId!: string;
}

export class MonthEndCostDto {
  @ApiProperty({ enum: COST_POOLS, enumName: 'CostPool' })
  costType!: CostPool;

  @ApiProperty({ description: 'Biaya yang tercatat di akun kelompok ini' })
  actual!: string;

  @ApiProperty({ description: 'Yang sudah dibebankan lewat tarif per jam' })
  absorbed!: string;

  @ApiProperty({ description: 'Yang sudah dibagi oleh proses akhir bulan' })
  allocated!: string;

  @ApiProperty({ description: 'Yang masih harus dibagi. Negatif bila tarifnya terlalu tinggi' })
  remaining!: string;

  @ApiProperty({ type: String, nullable: true, description: 'Yang harus dibereskan lebih dulu' })
  problem!: string | null;
}

export class MonthEndProjectDto {
  @ApiProperty({ type: DocumentLinkDto })
  project!: DocumentLinkDto;

  @ApiProperty()
  name!: string;

  @ApiProperty({ description: 'Nilai kontrak setelah nota kredit, sebelum PPN' })
  contractPrice!: string;

  @ApiProperty({ description: 'Sampai akhir bulan ini' })
  actual!: string;

  @ApiProperty()
  eac!: string;

  @ApiProperty({ type: String, format: 'date', nullable: true, description: 'Bulan EAC diisi' })
  estimatedAt!: string | null;

  @ApiProperty({ description: 'Persen, dua desimal' })
  completion!: string;

  @ApiProperty({ description: 'Pendapatan yang seharusnya diakui sampai akhir bulan ini' })
  revenue!: string;

  @ApiProperty({ description: 'Pendapatan yang belum dibukukan' })
  revenueChange!: string;

  @ApiProperty({ description: 'Cadangan rugi yang seharusnya ada di akhir bulan ini' })
  provision!: string;

  @ApiProperty()
  provisionChange!: string;
}

export class MonthEndRunDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  createdBy!: string;

  @ApiProperty()
  createdAt!: Date;

  @ApiProperty({ type: [DocumentLinkDto] })
  journals!: DocumentLinkDto[];
}

export class MonthEndUnitDto {
  @ApiProperty({ type: ReferenceDto })
  businessUnit!: ReferenceDto;

  @ApiProperty({ type: [MonthEndCostDto] })
  costs!: MonthEndCostDto[];

  @ApiProperty({ type: [MonthEndProjectDto] })
  projects!: MonthEndProjectDto[];

  @ApiProperty({ type: [MonthEndRunDto] })
  runs!: MonthEndRunDto[];

  @ApiProperty({ description: 'Ada yang perlu dibukukan, dan user ini boleh melakukannya' })
  canRun!: boolean;
}

export class MonthEndDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'date' })
  month!: string;

  @ApiProperty({ type: [MonthEndUnitDto] })
  units!: MonthEndUnitDto[];
}
