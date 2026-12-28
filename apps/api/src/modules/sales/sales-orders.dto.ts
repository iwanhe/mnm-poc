import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  ValidateNested,
} from 'class-validator';
import {
  DateField,
  IdField,
  OptionalId,
  OptionalText,
  PageQuery,
  PercentField,
  TextField,
  VersionDto,
} from '../../platform/http/fields.js';
import { PositiveQuantity } from '../inventory/stock.dto.js';
import { ReferenceDto } from '../master-data/organization.dto.js';
import { ApprovalHistoryDto } from '../../platform/approval/approvals.dto.js';
import { DocumentLinkDto } from '../../platform/documents/document-link.dto.js';
import { DELIVERY_STATUSES, type DeliveryStatus } from './deliveries.dto.js';
import { SALES_TYPES, type SalesType } from './sales-types.js';

export const SALES_ORDER_STATUSES = ['DRAFT', 'CONFIRMED', 'CLOSED', 'CANCELLED'] as const;
export type SalesOrderStatus = (typeof SALES_ORDER_STATUSES)[number];

export const PRICE_SOURCES = ['QUOTATION', 'AGREEMENT', 'PRICE_LIST'] as const;
export type PriceSource = (typeof PRICE_SOURCES)[number];

export class SalesOrderRowDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  orderNo!: string;

  @ApiProperty({ enum: SALES_ORDER_STATUSES, enumName: 'SalesOrderStatus' })
  status!: SalesOrderStatus;

  @ApiProperty({ enum: SALES_TYPES, enumName: 'SalesType' })
  salesType!: SalesType;

  @ApiProperty({ type: ReferenceDto })
  customer!: ReferenceDto;

  @ApiProperty()
  customerPo!: string;

  @ApiProperty({ format: 'date', description: 'Tanggal kirim yang paling awal' })
  dueDate!: string;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Rupiah, tanpa PPN. Null untuk role yang tidak melihat harga',
  })
  amount!: string | null;

  @ApiProperty()
  version!: number;
}

export class SalesOrderPageDto {
  @ApiProperty({ type: [SalesOrderRowDto] })
  items!: SalesOrderRowDto[];

  @ApiProperty()
  total!: number;
}

export class SalesOrderJobDto extends DocumentLinkDto {
  @ApiProperty()
  status!: string;

  @ApiProperty()
  qty!: string;
}

export class SalesOrderLineDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid', description: 'Baris quotation, agreement, atau price list' })
  priceLineId!: string;

  @ApiProperty({ type: ReferenceDto, nullable: true })
  item!: ReferenceDto | null;

  @ApiProperty()
  description!: string;

  @ApiProperty()
  qty!: string;

  @ApiProperty()
  uom!: string;

  @ApiProperty({ format: 'date' })
  dueDate!: string;

  @ApiProperty()
  overPct!: string;

  @ApiProperty()
  underPct!: string;

  @ApiProperty({ type: String, nullable: true })
  unitPrice!: string | null;

  @ApiProperty({ type: String, nullable: true })
  amount!: string | null;

  @ApiProperty({ description: 'Sudah diterima customer' })
  qtyDelivered!: string;

  @ApiProperty({ type: [SalesOrderJobDto] })
  jobs!: SalesOrderJobDto[];
}

export class SalesOrderDeliveryDto extends DocumentLinkDto {
  @ApiProperty({ enum: DELIVERY_STATUSES, enumName: 'DeliveryStatus' })
  status!: DeliveryStatus;
}

export const SALES_ORDER_COMMANDS = [
  'update',
  'confirm',
  'cancel',
  'job',
  'deliver',
  'close',
  'closeShort',
  'withdrawClose',
] as const;
export type SalesOrderCommand = (typeof SALES_ORDER_COMMANDS)[number];

export class SalesOrderDetailDto extends SalesOrderRowDto {
  @ApiProperty({ type: ReferenceDto })
  businessUnit!: ReferenceDto;

  @ApiProperty({ type: ReferenceDto })
  paymentTerm!: ReferenceDto;

  @ApiProperty({ enum: PRICE_SOURCES, enumName: 'PriceSource' })
  source!: PriceSource;

  @ApiProperty({ type: DocumentLinkDto, nullable: true, description: 'Quotation atau agreement' })
  sourceDocument!: DocumentLinkDto | null;

  @ApiProperty({ type: String, nullable: true })
  notes!: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Alasan ditutup walau kirimannya kurang. Terisi sejak diajukan ke Direktur',
  })
  closeReason!: string | null;

  @ApiProperty()
  createdBy!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: Date;

  @ApiProperty({ type: [SalesOrderLineDto] })
  lines!: SalesOrderLineDto[];

  @ApiProperty({ type: [SalesOrderDeliveryDto] })
  deliveries!: SalesOrderDeliveryDto[];

  @ApiProperty({ enum: SALES_ORDER_COMMANDS, isArray: true })
  commands!: SalesOrderCommand[];

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  decidableStepId!: string | null;

  @ApiProperty({ type: [ApprovalHistoryDto] })
  approvals!: ApprovalHistoryDto[];
}

export class ListSalesOrdersQuery extends PageQuery {
  @ApiPropertyOptional({ enum: SALES_ORDER_STATUSES, enumName: 'SalesOrderStatus' })
  @IsOptional()
  @IsIn(SALES_ORDER_STATUSES)
  status?: SalesOrderStatus;
}

export class SalesOrderLineInput {
  @IdField()
  priceLineId!: string;

  @PositiveQuantity()
  qty!: string;

  @DateField()
  dueDate!: string;

  @PercentField()
  overPct!: string;

  @PercentField()
  underPct!: string;
}

export class SalesOrderContentDto {
  @TextField(100)
  customerPo!: string;

  @ApiProperty({
    type: String,
    format: 'uuid',
    nullable: true,
    description: 'Hanya untuk price list; quotation dan agreement sudah punya termin',
  })
  @OptionalId()
  paymentTermId!: string | null;

  @OptionalText(1000)
  notes!: string | null;

  @ApiProperty({ type: [SalesOrderLineInput] })
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => SalesOrderLineInput)
  lines!: SalesOrderLineInput[];
}

export class CreateSalesOrderDto extends SalesOrderContentDto {
  @ApiProperty({ enum: PRICE_SOURCES, enumName: 'PriceSource' })
  @IsIn(PRICE_SOURCES)
  source!: PriceSource;

  @ApiProperty({
    type: String,
    format: 'uuid',
    nullable: true,
    description: 'Quotation atau agreement. Kosong untuk price list',
  })
  @OptionalId()
  sourceId!: string | null;

  @ApiProperty({
    enum: SALES_TYPES,
    enumName: 'SalesType',
    nullable: true,
    type: String,
    description: 'Hanya untuk price list',
  })
  @IsOptional()
  @IsIn(SALES_TYPES)
  salesType!: SalesType | null;

  @OptionalId()
  customerId!: string | null;
}

export class UpdateSalesOrderDto extends SalesOrderContentDto {
  @ApiProperty()
  @IsInt()
  version!: number;
}

export class CloseShortDto extends VersionDto {
  @TextField(500)
  reason!: string;
}

export class CancelSalesOrderDto extends VersionDto {
  @TextField(500)
  reason!: string;
}
