import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  IsArray,
  IsIn,
  IsOptional,
  ValidateNested,
} from 'class-validator';
import {
  DateField,
  IdField,
  OptionalDate,
  OptionalText,
  PageQuery,
  VersionDto,
} from '../../platform/http/fields.js';
import { PositiveQuantity, StockItemDto } from '../inventory/stock.dto.js';
import { ReferenceDto } from '../master-data/organization.dto.js';
import { DocumentLinkDto } from '../../platform/documents/document-link.dto.js';

export const RFQ_STATUSES = ['OPEN', 'AWARDED', 'CANCELLED'] as const;
export type RfqStatus = (typeof RFQ_STATUSES)[number];

export class RfqRowDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  rfqNo!: string;

  @ApiProperty({ enum: RFQ_STATUSES, enumName: 'RfqStatus' })
  status!: RfqStatus;

  @ApiProperty({ type: ReferenceDto })
  warehouse!: ReferenceDto;

  @ApiProperty({ format: 'date', description: 'Batas vendor mengirim penawaran' })
  dueDate!: string;

  @ApiProperty()
  quotationCount!: number;

  @ApiProperty()
  version!: number;
}

export class RfqPageDto {
  @ApiProperty({ type: [RfqRowDto] })
  items!: RfqRowDto[];

  @ApiProperty()
  total!: number;
}

export class RfqLineDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ type: DocumentLinkDto })
  requisition!: DocumentLinkDto;

  @ApiProperty({ type: StockItemDto })
  item!: StockItemDto;

  @ApiProperty()
  qty!: string;
}

export class QuotationPriceDto {
  @ApiProperty({ format: 'uuid' })
  rfqLineId!: string;

  @ApiProperty()
  unitPrice!: string;
}

export class QuotationDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ type: ReferenceDto })
  vendor!: ReferenceDto;

  @ApiProperty({ type: String, nullable: true })
  quoteNo!: string | null;

  @ApiProperty({ type: String, format: 'date', nullable: true })
  validUntil!: string | null;

  @ApiProperty({ type: String, nullable: true })
  notes!: string | null;

  @ApiProperty({ type: [QuotationPriceDto] })
  prices!: QuotationPriceDto[];

  @ApiProperty()
  amount!: string;

  @ApiProperty()
  lowest!: boolean;
}

export const RFQ_COMMANDS = ['quote', 'award', 'cancel'] as const;
export type RfqCommand = (typeof RFQ_COMMANDS)[number];

export class RfqDetailDto extends RfqRowDto {
  @ApiProperty({ type: String, nullable: true })
  notes!: string | null;

  @ApiProperty()
  createdBy!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: Date;

  @ApiProperty({ type: [RfqLineDto] })
  lines!: RfqLineDto[];

  @ApiProperty({ type: [QuotationDto], description: 'Yang termurah lebih dulu' })
  quotations!: QuotationDto[];

  @ApiProperty({ type: DocumentLinkDto, nullable: true, description: 'PO hasil RFQ ini' })
  order!: DocumentLinkDto | null;

  @ApiProperty({ enum: RFQ_COMMANDS, isArray: true })
  commands!: RfqCommand[];
}

export class ListRfqsQuery extends PageQuery {
  @ApiPropertyOptional({ enum: RFQ_STATUSES, enumName: 'RfqStatus' })
  @IsOptional()
  @IsIn(RFQ_STATUSES)
  status?: RfqStatus;
}

export class RfqLineInput {
  @IdField()
  requisitionLineId!: string;

  @PositiveQuantity()
  qty!: string;
}

export class CreateRfqDto {
  @DateField()
  dueDate!: string;

  @OptionalText(500)
  notes!: string | null;

  @ApiProperty({ type: [RfqLineInput] })
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => RfqLineInput)
  lines!: RfqLineInput[];
}

export class QuotationPriceInput {
  @IdField()
  rfqLineId!: string;

  @PositiveQuantity()
  unitPrice!: string;
}

export class SaveQuotationDto extends VersionDto {
  @IdField()
  vendorId!: string;

  @OptionalText(50)
  quoteNo!: string | null;

  @OptionalDate()
  validUntil!: string | null;

  @OptionalText(500)
  notes!: string | null;

  @ApiProperty({ type: [QuotationPriceInput], description: 'Satu harga untuk setiap baris RFQ' })
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => QuotationPriceInput)
  prices!: QuotationPriceInput[];
}

export class AwardRfqDto extends VersionDto {
  @IdField()
  quotationId!: string;

  @OptionalText(500)
  reason!: string | null;
}
