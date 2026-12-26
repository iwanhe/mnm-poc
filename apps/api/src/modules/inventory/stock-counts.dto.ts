import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  IsArray,
  IsIn,
  IsOptional,
  Matches,
  ValidateNested,
} from 'class-validator';
import { ApprovalHistoryDto } from '../../platform/approval/approvals.dto.js';
import {
  IdField,
  OptionalId,
  OptionalText,
  PageQuery,
  VersionDto,
} from '../../platform/http/fields.js';
import { ReferenceDto } from '../master-data/organization.dto.js';
import { StockBalanceDto } from './stock.dto.js';

export const STOCK_COUNT_STATUSES = [
  'DRAFT',
  'COUNTING',
  'SUBMITTED',
  'REJECTED',
  'POSTED',
  'CANCELLED',
] as const;
export type StockCountStatus = (typeof STOCK_COUNT_STATUSES)[number];

export class StockCountRowDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  countNo!: string;

  @ApiProperty({ enum: STOCK_COUNT_STATUSES, enumName: 'StockCountStatus' })
  status!: StockCountStatus;

  @ApiProperty({ format: 'date', description: 'Tanggal 1 bulan opname' })
  month!: string;

  @ApiProperty({ type: ReferenceDto })
  warehouse!: ReferenceDto;

  @ApiProperty({ type: ReferenceDto, nullable: true, description: 'Null berarti semua lokasi' })
  location!: ReferenceDto | null;

  @ApiProperty({ type: String, nullable: true })
  baNo!: string | null;

  @ApiProperty()
  createdBy!: string;

  @ApiProperty()
  version!: number;
}

export class StockCountPageDto {
  @ApiProperty({ type: [StockCountRowDto] })
  items!: StockCountRowDto[];

  @ApiProperty()
  total!: number;
}

export class StockCountLineDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  tagNo!: string;

  @ApiProperty({ type: StockBalanceDto })
  balance!: StockBalanceDto;

  @ApiProperty()
  systemQty!: string;

  @ApiProperty({ type: String, nullable: true })
  countedQty!: string | null;

  @ApiProperty({ type: String, nullable: true })
  varianceQty!: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Perkiraan dengan rata-rata saat ini. Null bila tidak berhak atau tanpa nilai',
  })
  varianceValue!: string | null;

  @ApiProperty({ type: String, nullable: true })
  varianceNote!: string | null;
}

export const STOCK_COUNT_COMMANDS = ['snapshot', 'enter', 'submit', 'withdraw', 'cancel'] as const;
export type StockCountCommand = (typeof STOCK_COUNT_COMMANDS)[number];

export class StockCountDetailDto extends StockCountRowDto {
  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  snapshotAt!: Date | null;

  @ApiProperty({ type: [StockCountLineDto] })
  lines!: StockCountLineDto[];

  @ApiProperty({ enum: STOCK_COUNT_COMMANDS, isArray: true })
  commands!: StockCountCommand[];

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  decidableStepId!: string | null;

  @ApiProperty({ type: [ApprovalHistoryDto] })
  approvals!: ApprovalHistoryDto[];
}

export class ListStockCountsQuery extends PageQuery {
  @ApiPropertyOptional({ enum: STOCK_COUNT_STATUSES, enumName: 'StockCountStatus' })
  @IsOptional()
  @IsIn(STOCK_COUNT_STATUSES)
  status?: StockCountStatus;
}

const MONTH = '^20\\d{2}-(0[1-9]|1[0-2])$';

export class CreateStockCountDto {
  @ApiProperty({ pattern: MONTH, example: '2026-12' })
  @Matches(new RegExp(MONTH))
  month!: string;

  @IdField()
  warehouseId!: string;

  @OptionalId()
  locationId!: string | null;
}

const COUNTED = '^\\d{1,12}(\\.\\d{1,6})?$';

export class CountedLineInput {
  @IdField()
  lineId!: string;

  @ApiProperty({
    type: String,
    nullable: true,
    pattern: COUNTED,
    description: 'Null: belum dihitung',
  })
  @IsOptional()
  @Matches(new RegExp(COUNTED))
  countedQty!: string | null;

  @OptionalText(500)
  varianceNote!: string | null;
}

export class EnterCountDto extends VersionDto {
  @OptionalText(50)
  baNo!: string | null;

  @ApiProperty({ type: [CountedLineInput], description: 'Boleh sebagian; sisanya tidak berubah' })
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(1000)
  @ValidateNested({ each: true })
  @Type(() => CountedLineInput)
  lines!: CountedLineInput[];
}
