import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { DocumentLinkDto } from '../../platform/documents/document-link.dto.js';
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  ValidateNested,
} from 'class-validator';
import { ApprovalHistoryDto } from '../../platform/approval/approvals.dto.js';
import {
  DateField,
  IdField,
  IdFilter,
  OptionalText,
  PageQuery,
  TextField,
  VersionDto,
} from '../../platform/http/fields.js';
import { PositiveQuantity, StockItemDto } from '../inventory/stock.dto.js';
import { WbsLinkDto } from '../engineering/wbs-link.dto.js';
import { ReferenceDto } from '../master-data/organization.dto.js';

// Kebutuhan: baris PR yang belum dipesan

export class OpenLineDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  requisitionId!: string;

  @ApiProperty()
  prNo!: string;

  @ApiProperty({ format: 'date' })
  needDate!: string;

  @ApiProperty({ type: ReferenceDto })
  department!: ReferenceDto;

  @ApiProperty({ type: ReferenceDto })
  warehouse!: ReferenceDto;

  @ApiProperty({ type: StockItemDto })
  item!: StockItemDto;

  @ApiProperty()
  qtyOpen!: string;

  @ApiProperty()
  estPrice!: string;

  @ApiProperty({ type: String, nullable: true })
  notes!: string | null;
}

export class OpenLinePageDto {
  @ApiProperty({ type: [OpenLineDto] })
  items!: OpenLineDto[];

  @ApiProperty()
  total!: number;
}

export class ListOpenLinesQuery extends PageQuery {
  @IdFilter('Hanya gudang ini')
  warehouseId?: string;
}

// PO

export const ORDER_STATUSES = [
  'DRAFT',
  'SUBMITTED',
  'REJECTED',
  'APPROVED',
  'RECEIVED',
  'CLOSED',
  'CANCELLED',
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export class OrderRowDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  poNo!: string;

  @ApiProperty({ enum: ORDER_STATUSES, enumName: 'OrderStatus' })
  status!: OrderStatus;

  @ApiProperty({ description: 'Berapa kali diubah setelah disetujui' })
  revision!: number;

  @ApiProperty({ type: ReferenceDto })
  vendor!: ReferenceDto;

  @ApiProperty({ type: ReferenceDto })
  warehouse!: ReferenceDto;

  @ApiProperty({ format: 'date' })
  expectedDate!: string;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Tanpa PPN dan ongkos kirim. Null bila user tidak boleh melihat harga',
  })
  amount!: string | null;

  @ApiProperty()
  version!: number;
}

export class OrderPageDto {
  @ApiProperty({ type: [OrderRowDto] })
  items!: OrderRowDto[];

  @ApiProperty()
  total!: number;
}

export class OrderLineDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  requisitionLineId!: string;

  @ApiProperty({ type: DocumentLinkDto })
  requisition!: DocumentLinkDto;

  @ApiProperty({ type: StockItemDto })
  item!: StockItemDto;

  @ApiProperty({ description: 'Jasa untuk Job, bukan barang stok' })
  service!: boolean;

  @ApiProperty()
  qty!: string;

  @ApiProperty({ description: 'Yang sudah diterima, setelah dikurangi retur' })
  qtyReceived!: string;

  @ApiProperty({ type: String, nullable: true })
  unitPrice!: string | null;

  @ApiProperty({ type: String, nullable: true })
  amount!: string | null;
}

export class RevisionLineDto {
  @ApiProperty()
  itemCode!: string;

  @ApiProperty()
  itemName!: string;

  @ApiProperty()
  uom!: string;

  @ApiProperty()
  qty!: string;

  @ApiProperty({ type: String, nullable: true })
  unitPrice!: string | null;
}

export class OrderReceiptDto extends DocumentLinkDto {
  @ApiProperty({ format: 'date' })
  receiptDate!: string;

  @ApiProperty()
  deliveryNote!: string;
}

export class OrderServiceReceiptDto extends DocumentLinkDto {
  @ApiProperty()
  cancelled!: boolean;

  @ApiProperty({ format: 'date' })
  receiptDate!: string;

  @ApiProperty()
  reference!: string;

  @ApiProperty()
  itemName!: string;

  @ApiProperty()
  qty!: string;

  @ApiProperty({ type: DocumentLinkDto, nullable: true })
  job!: DocumentLinkDto | null;

  @ApiProperty({ type: WbsLinkDto, nullable: true })
  wbs!: WbsLinkDto | null;
}

export class OrderRevisionDto {
  @ApiProperty()
  revision!: number;

  @ApiProperty({ description: 'Kenapa diubah' })
  reason!: string;

  @ApiProperty()
  changedBy!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  changedAt!: Date;

  @ApiProperty({ type: [RevisionLineDto], description: 'Isi sebelum diubah' })
  lines!: RevisionLineDto[];
}

export const ORDER_COMMANDS = [
  'update',
  'submit',
  'withdraw',
  'amend',
  'cancel',
  'close',
  'receive',
  'receive-service',
] as const;
export type OrderCommand = (typeof ORDER_COMMANDS)[number];

export class OrderDetailDto extends OrderRowDto {
  @ApiProperty({ type: ReferenceDto })
  paymentTerm!: ReferenceDto;

  @ApiProperty({ type: DocumentLinkDto, nullable: true })
  rfq!: DocumentLinkDto | null;

  @ApiProperty({ type: String, nullable: true, description: 'Alasan memilih vendor ini' })
  vendorReason!: string | null;

  @ApiProperty({ type: String, nullable: true })
  notes!: string | null;

  @ApiProperty()
  createdBy!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: Date;

  @ApiProperty({ type: [OrderLineDto] })
  lines!: OrderLineDto[];

  @ApiProperty({ type: [OrderServiceReceiptDto] })
  serviceReceipts!: OrderServiceReceiptDto[];

  @ApiProperty({ type: [OrderReceiptDto] })
  receipts!: OrderReceiptDto[];

  @ApiProperty({ type: [OrderRevisionDto], description: 'Yang terbaru lebih dulu' })
  revisions!: OrderRevisionDto[];

  @ApiProperty({ enum: ORDER_COMMANDS, isArray: true })
  commands!: OrderCommand[];

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  decidableStepId!: string | null;

  @ApiProperty({ type: [ApprovalHistoryDto] })
  approvals!: ApprovalHistoryDto[];
}

export class ListOrdersQuery extends PageQuery {
  @ApiPropertyOptional({ enum: ORDER_STATUSES, enumName: 'OrderStatus' })
  @IsOptional()
  @IsIn(ORDER_STATUSES)
  status?: OrderStatus;
}

export class OrderLineInput {
  @IdField()
  requisitionLineId!: string;

  @PositiveQuantity()
  qty!: string;

  @PositiveQuantity()
  unitPrice!: string;
}

export class CreateOrderDto {
  @IdField()
  vendorId!: string;

  @IdField()
  paymentTermId!: string;

  @DateField()
  expectedDate!: string;

  @OptionalText(500)
  vendorReason!: string | null;

  @OptionalText(500)
  notes!: string | null;

  @ApiProperty({ type: [OrderLineInput] })
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => OrderLineInput)
  lines!: OrderLineInput[];
}

export class UpdateOrderDto extends CreateOrderDto {
  @ApiProperty()
  @IsInt()
  version!: number;
}

export class ReasonDto extends VersionDto {
  @TextField(500)
  reason!: string;
}
