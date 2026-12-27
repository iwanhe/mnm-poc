import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  Matches,
  ValidateNested,
} from 'class-validator';
import { ApprovalHistoryDto } from '../../platform/approval/approvals.dto.js';
import {
  DateField,
  emptyToNull,
  IdField,
  OptionalDate,
  OptionalId,
  OptionalText,
  PageQuery,
} from '../../platform/http/fields.js';
import { POSITIVE_QTY, PositiveQuantity, StockItemDto } from '../inventory/stock.dto.js';
import { ReferenceDto } from '../master-data/organization.dto.js';
import { SALES_TYPES, type SalesType } from './sales-types.js';

export const PRICE_KINDS = ['PRICE_LIST', 'AGREEMENT'] as const;
export type PriceKind = (typeof PRICE_KINDS)[number];

export const PRICE_STATUSES = ['DRAFT', 'SUBMITTED', 'REJECTED', 'APPROVED', 'CLOSED'] as const;
export type PriceStatus = (typeof PRICE_STATUSES)[number];

export class PriceAgreementRowDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  docNo!: string;

  @ApiProperty({ enum: PRICE_KINDS, enumName: 'PriceKind' })
  kind!: PriceKind;

  @ApiProperty({ enum: PRICE_STATUSES, enumName: 'PriceStatus' })
  status!: PriceStatus;

  @ApiProperty({ enum: SALES_TYPES, enumName: 'SalesType' })
  salesType!: SalesType;

  @ApiProperty({ type: ReferenceDto, nullable: true, description: 'Null: semua customer' })
  customer!: ReferenceDto | null;

  @ApiProperty({ format: 'date' })
  validFrom!: string;

  @ApiProperty({ type: String, format: 'date', nullable: true })
  validUntil!: string | null;

  @ApiProperty()
  version!: number;
}

export class PriceAgreementPageDto {
  @ApiProperty({ type: [PriceAgreementRowDto] })
  items!: PriceAgreementRowDto[];

  @ApiProperty()
  total!: number;
}

export class PriceAgreementLineDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ type: StockItemDto })
  item!: StockItemDto;

  @ApiProperty()
  unitPrice!: string;

  @ApiProperty({ type: String, nullable: true })
  maxQty!: string | null;

  @ApiProperty({ description: 'Qty di Sales Order yang tidak dibatalkan' })
  orderedQty!: string;
}

export const PRICE_COMMANDS = ['update', 'submit', 'withdraw', 'close', 'order'] as const;
export type PriceCommand = (typeof PRICE_COMMANDS)[number];

export class PriceAgreementDetailDto extends PriceAgreementRowDto {
  @ApiProperty({ type: ReferenceDto })
  businessUnit!: ReferenceDto;

  @ApiProperty({ type: String, nullable: true })
  customerPo!: string | null;

  @ApiProperty({ type: ReferenceDto, nullable: true })
  paymentTerm!: ReferenceDto | null;

  @ApiProperty({ type: String, nullable: true })
  notes!: string | null;

  @ApiProperty()
  createdBy!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: Date;

  @ApiProperty({ type: [PriceAgreementLineDto] })
  lines!: PriceAgreementLineDto[];

  @ApiProperty({ enum: PRICE_COMMANDS, isArray: true })
  commands!: PriceCommand[];

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  decidableStepId!: string | null;

  @ApiProperty({ type: [ApprovalHistoryDto] })
  approvals!: ApprovalHistoryDto[];
}

export class ListPriceAgreementsQuery extends PageQuery {
  @ApiPropertyOptional({ enum: PRICE_STATUSES, enumName: 'PriceStatus' })
  @IsOptional()
  @IsIn(PRICE_STATUSES)
  status?: PriceStatus;

  @ApiPropertyOptional({ enum: PRICE_KINDS, enumName: 'PriceKind' })
  @IsOptional()
  @IsIn(PRICE_KINDS)
  kind?: PriceKind;
}

export class CurrentPricesQuery {
  @ApiProperty({ enum: SALES_TYPES, enumName: 'SalesType' })
  @IsIn(SALES_TYPES)
  salesType!: SalesType;

  @IdField()
  customerId!: string;
}

export class CurrentPriceDto {
  @ApiProperty({ format: 'uuid', description: 'Baris price list asal harganya' })
  priceLineId!: string;

  @ApiProperty()
  docNo!: string;

  @ApiProperty({ type: StockItemDto })
  item!: StockItemDto;

  @ApiProperty()
  unitPrice!: string;
}

export class PriceLineInput {
  @IdField()
  itemId!: string;

  @PositiveQuantity()
  unitPrice!: string;

  @ApiProperty({
    type: String,
    nullable: true,
    pattern: POSITIVE_QTY,
    description: 'Hanya untuk agreement. Kosong berarti tidak dibatasi',
  })
  @Transform(emptyToNull)
  @IsOptional()
  @Matches(new RegExp(POSITIVE_QTY))
  maxQty!: string | null;
}

export class SavePriceAgreementDto {
  @ApiProperty({ enum: SALES_TYPES, enumName: 'SalesType' })
  @IsIn(SALES_TYPES)
  salesType!: SalesType;

  @OptionalId()
  customerId!: string | null;

  @DateField()
  validFrom!: string;

  @OptionalDate()
  validUntil!: string | null;

  @OptionalText(100)
  customerPo!: string | null;

  @OptionalId()
  paymentTermId!: string | null;

  @OptionalText(1000)
  notes!: string | null;

  @ApiProperty({ type: [PriceLineInput] })
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => PriceLineInput)
  lines!: PriceLineInput[];
}

export class CreatePriceAgreementDto extends SavePriceAgreementDto {
  @ApiProperty({ enum: PRICE_KINDS, enumName: 'PriceKind' })
  @IsIn(PRICE_KINDS)
  kind!: PriceKind;
}

export class UpdatePriceAgreementDto extends SavePriceAgreementDto {
  @ApiProperty()
  @IsInt()
  version!: number;
}
