import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, Matches, ValidateNested } from 'class-validator';
import { IdField, VersionDto } from '../../platform/http/fields.js';

const AMOUNT = '^\\d{1,14}(\\.\\d{1,2})?$';

export class EstimateLineInput {
  @IdField()
  wbsId!: string;

  @ApiProperty({ pattern: AMOUNT, description: 'Di luar yang sudah dipakai atau dipesan' })
  @Matches(new RegExp(AMOUNT))
  remaining!: string;
}

export class SaveEstimateDto extends VersionDto {
  @ApiProperty({ type: [EstimateLineInput] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => EstimateLineInput)
  lines!: EstimateLineInput[];
}

export class ForecastLineDto {
  @ApiProperty({ format: 'uuid' })
  wbsId!: string;

  @ApiProperty()
  code!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty()
  budget!: string;

  @ApiProperty()
  actual!: string;

  @ApiProperty({ description: 'Dipesan, direncanakan, atau diterima dan belum dipakai' })
  committed!: string;

  @ApiProperty()
  remaining!: string;

  @ApiProperty({ description: 'Biaya akhir yang diperkirakan' })
  eac!: string;
}

export class EstimateHistoryDto {
  @ApiProperty({ format: 'date', description: 'Tanggal pertama bulannya' })
  period!: string;

  @ApiProperty()
  eac!: string;

  @ApiProperty()
  margin!: string;

  @ApiProperty()
  createdBy!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  updatedAt!: Date;
}

export class ProjectForecastDto {
  @ApiProperty()
  contractValue!: string;

  @ApiProperty()
  budget!: string;

  @ApiProperty()
  actual!: string;

  @ApiProperty()
  committed!: string;

  @ApiProperty()
  remaining!: string;

  @ApiProperty({ description: 'Biaya akhir yang diperkirakan' })
  eac!: string;

  @ApiProperty({ description: 'Nilai kontrak dikurangi EAC; negatif berarti rugi' })
  margin!: string;

  @ApiProperty({ description: 'Bagian kerugian yang belum tercakup progres, usulan cadangan' })
  provision!: string;

  @ApiProperty({ description: 'Perkiraan bulan ini belum diisi' })
  outdated!: boolean;

  @ApiProperty({ type: [ForecastLineDto] })
  lines!: ForecastLineDto[];

  @ApiProperty({ type: [EstimateHistoryDto] })
  history!: EstimateHistoryDto[];

  @ApiProperty()
  canEstimate!: boolean;

  @ApiProperty({ description: 'User ini boleh menutup proyek bila tidak ada penghalang' })
  canClose!: boolean;

  @ApiProperty({ type: [String], description: 'Yang harus selesai sebelum proyek ditutup' })
  blockers!: string[];
}
