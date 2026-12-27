import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  Matches,
  ValidateNested,
} from 'class-validator';
import {
  emptyToNull,
  IdField,
  IdFilter,
  OptionalId,
  OptionalText,
  PageQuery,
  TextField,
  VersionDto,
} from '../../platform/http/fields.js';
import { applyDecorators } from '@nestjs/common';
import { PositiveQuantity, StockItemDto } from '../inventory/stock.dto.js';

const MEASURE = '^-?\\d{1,12}(\\.\\d{1,6})?$';

/** Hasil ukur atau batasnya; boleh negatif, misalnya suhu. */
const OptionalMeasure = () =>
  applyDecorators(
    ApiProperty({ type: String, nullable: true, pattern: MEASURE }),
    Transform(emptyToNull),
    IsOptional(),
    Matches(new RegExp(MEASURE)),
  );

// Spesifikasi

export class SpecParameterDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty({ type: String, nullable: true })
  unit!: string | null;

  @ApiProperty({ type: String, nullable: true })
  minValue!: string | null;

  @ApiProperty({ type: String, nullable: true })
  maxValue!: string | null;
}

export class SpecDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ type: StockItemDto })
  item!: StockItemDto;

  @ApiProperty()
  versionNo!: number;

  @ApiProperty({ type: String, nullable: true })
  notes!: string | null;

  @ApiProperty()
  createdBy!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: Date;

  @ApiProperty({ type: [SpecParameterDto] })
  parameters!: SpecParameterDto[];
}

export class SpecPageDto {
  @ApiProperty({ type: [SpecDto], description: 'Hanya versi yang berlaku' })
  items!: SpecDto[];

  @ApiProperty()
  total!: number;
}

export class SpecDetailDto extends SpecDto {
  @ApiProperty({ description: 'Versi terakhir, yang dipakai untuk uji berikutnya' })
  current!: boolean;
}

export class SpecParameterInput {
  @TextField(100)
  name!: string;

  @OptionalText(20)
  unit!: string | null;

  @OptionalMeasure()
  minValue!: string | null;

  @OptionalMeasure()
  maxValue!: string | null;
}

export class CreateSpecDto {
  @IdField()
  itemId!: string;

  @OptionalText(500)
  notes!: string | null;

  @ApiProperty({ type: [SpecParameterInput] })
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => SpecParameterInput)
  parameters!: SpecParameterInput[];
}

// Pengujian

export const DECISIONS = ['PASS', 'PASS_WITH_NOTE', 'HOLD', 'REWORK', 'REJECT'] as const;
export type Decision = (typeof DECISIONS)[number];

export class InspectionResultDto {
  @ApiProperty()
  name!: string;

  @ApiProperty({ type: String, nullable: true })
  unit!: string | null;

  @ApiProperty({ type: String, nullable: true })
  minValue!: string | null;

  @ApiProperty({ type: String, nullable: true })
  maxValue!: string | null;

  @ApiProperty({ type: String, nullable: true })
  value!: string | null;

  @ApiProperty()
  ok!: boolean;

  @ApiProperty({ type: String, nullable: true })
  note!: string | null;
}

export class InspectionDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  inspectionNo!: string;

  @ApiProperty({ type: Number, nullable: true, description: 'Versi spesifikasi yang dipakai' })
  specVersion!: number | null;

  @ApiProperty({ description: 'Semua parameter memenuhi batas' })
  passed!: boolean;

  @ApiProperty({ enum: DECISIONS, enumName: 'QcDecision', nullable: true })
  decision!: Decision | null;

  @ApiProperty({ type: String, nullable: true })
  decisionNote!: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Null: menunggu, atau lolos otomatis',
  })
  decidedBy!: string | null;

  @ApiProperty({ type: String, nullable: true, description: 'Sampel yang mengurangi stok' })
  sampleQty!: string | null;

  @ApiProperty({ type: String, nullable: true })
  notes!: string | null;

  @ApiProperty()
  inspectedBy!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: Date;

  @ApiProperty()
  version!: number;

  @ApiProperty({ type: [InspectionResultDto] })
  results!: InspectionResultDto[];
}

export const LOT_QC_COMMANDS = ['inspect', 'decide', 'change'] as const;
export type LotQcCommand = (typeof LOT_QC_COMMANDS)[number];

export class LotInspectionsDto {
  @ApiProperty({ type: SpecDto, nullable: true, description: 'Spesifikasi yang berlaku' })
  spec!: SpecDto | null;

  @ApiProperty({ description: 'Hasil produksi: sampelnya tidak mengurangi stok' })
  produced!: boolean;

  @ApiProperty({ type: [InspectionDto] })
  inspections!: InspectionDto[];

  @ApiProperty({ enum: LOT_QC_COMMANDS, isArray: true })
  commands!: LotQcCommand[];
}

export class InspectionRowDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  inspectionNo!: string;

  @ApiProperty({ format: 'uuid' })
  lotId!: string;

  @ApiProperty()
  lotNo!: string;

  @ApiProperty({ type: StockItemDto })
  item!: StockItemDto;

  @ApiProperty()
  passed!: boolean;

  @ApiProperty({ enum: DECISIONS, enumName: 'QcDecision', nullable: true })
  decision!: Decision | null;

  @ApiProperty()
  inspectedBy!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: Date;
}

export class InspectionPageDto {
  @ApiProperty({ type: [InspectionRowDto] })
  items!: InspectionRowDto[];

  @ApiProperty()
  total!: number;
}

export const INSPECTION_STATES = ['WAITING', 'DECIDED'] as const;
export type InspectionState = (typeof INSPECTION_STATES)[number];

export class ListInspectionsQuery extends PageQuery {
  @ApiPropertyOptional({ enum: INSPECTION_STATES, enumName: 'InspectionState' })
  @IsOptional()
  @IsIn(INSPECTION_STATES)
  status?: InspectionState;

  @IdFilter('Hanya item ini')
  itemId?: string;
}

export class InspectionResultInput {
  @ApiProperty({
    type: String,
    format: 'uuid',
    nullable: true,
    description: 'Null hanya untuk lot yang itemnya belum punya spesifikasi',
  })
  @OptionalId()
  parameterId!: string | null;

  @OptionalMeasure()
  value!: string | null;

  @ApiProperty({
    type: Boolean,
    nullable: true,
    description: 'Hanya untuk yang dinilai dengan mata; yang diukur dihitung sistem',
  })
  @IsOptional()
  @IsBoolean()
  ok!: boolean | null;

  @OptionalText(200)
  note!: string | null;
}

export class SampleInput {
  @IdField()
  balanceId!: string;

  @PositiveQuantity()
  qty!: string;

  @IdField()
  departmentId!: string;
}

export class CreateInspectionDto {
  @ApiProperty({ description: 'Versi lot' })
  @IsInt()
  version!: number;

  @OptionalText(500)
  notes!: string | null;

  @ApiProperty({ type: [InspectionResultInput] })
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => InspectionResultInput)
  results!: InspectionResultInput[];

  @ApiProperty({ type: SampleInput, nullable: true })
  @IsOptional()
  @ValidateNested()
  @Type(() => SampleInput)
  sample!: SampleInput | null;
}

export class DecideInspectionDto extends VersionDto {
  @ApiProperty({ enum: DECISIONS, enumName: 'QcDecision' })
  @IsIn(DECISIONS)
  decision!: Decision;

  @OptionalText(500)
  note!: string | null;
}
