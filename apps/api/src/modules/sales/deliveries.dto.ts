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
import { DocumentLinkDto } from '../../platform/documents/document-link.dto.js';
import {
  DateField,
  IdField,
  OptionalId,
  OptionalText,
  PageQuery,
  QuantityField,
  TextField,
  VersionDto,
} from '../../platform/http/fields.js';
import { PositiveQuantity } from '../inventory/stock.dto.js';
import { ReferenceDto } from '../master-data/organization.dto.js';

export const DELIVERY_STATUSES = ['DRAFT', 'SHIPPED', 'CONFIRMED', 'CANCELLED'] as const;
export type DeliveryStatus = (typeof DELIVERY_STATUSES)[number];

export class DeliveryRowDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  deliveryNo!: string;

  @ApiProperty({ enum: DELIVERY_STATUSES, enumName: 'DeliveryStatus' })
  status!: DeliveryStatus;

  @ApiProperty({ type: DocumentLinkDto })
  order!: DocumentLinkDto;

  @ApiProperty({ type: ReferenceDto })
  customer!: ReferenceDto;

  @ApiProperty({ type: String, format: 'date', nullable: true })
  shipDate!: string | null;

  @ApiProperty({ type: String, format: 'date', nullable: true })
  receivedDate!: string | null;

  @ApiProperty()
  version!: number;
}

export class DeliveryPageDto {
  @ApiProperty({ type: [DeliveryRowDto] })
  items!: DeliveryRowDto[];

  @ApiProperty()
  total!: number;
}

export class DeliveryLineDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  description!: string;

  @ApiProperty({ type: String, nullable: true })
  itemCode!: string | null;

  @ApiProperty({ type: String, nullable: true })
  lotNo!: string | null;

  @ApiProperty({ type: String, nullable: true, description: 'Lokasi asal di gudang' })
  place!: string | null;

  @ApiProperty()
  qty!: string;

  @ApiProperty()
  uom!: string;

  @ApiProperty({ type: String, nullable: true })
  qtyAccepted!: string | null;

  @ApiProperty({ description: 'Yang sudah dikembalikan customer' })
  qtyReturned!: string;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Pendapatan tanpa PPN. Null sebelum diterima, atau bila tidak berhak',
  })
  amount!: string | null;
}

export const DELIVERY_COMMANDS = ['ship', 'cancel', 'confirm', 'return'] as const;
export type DeliveryCommand = (typeof DELIVERY_COMMANDS)[number];

export class DeliveryDetailDto extends DeliveryRowDto {
  @ApiProperty({ description: 'Aval: yang diterima diisi berat timbangnya' })
  weighed!: boolean;

  @ApiProperty()
  customerPo!: string;

  @ApiProperty({ type: ReferenceDto })
  businessUnit!: ReferenceDto;

  @ApiProperty({ type: ReferenceDto, nullable: true })
  warehouse!: ReferenceDto | null;

  @ApiProperty({ type: String, nullable: true })
  vehicle!: string | null;

  @ApiProperty({ type: String, nullable: true })
  notes!: string | null;

  @ApiProperty({ type: String, nullable: true })
  receiverName!: string | null;

  @ApiProperty({ type: String, nullable: true })
  receiptNotes!: string | null;

  @ApiProperty()
  createdBy!: string;

  @ApiProperty({ type: String, nullable: true })
  confirmedBy!: string | null;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: Date;

  @ApiProperty({ type: [DeliveryLineDto] })
  lines!: DeliveryLineDto[];

  @ApiProperty({ enum: DELIVERY_COMMANDS, isArray: true })
  commands!: DeliveryCommand[];
}

export class ListDeliveriesQuery extends PageQuery {
  @ApiPropertyOptional({ enum: DELIVERY_STATUSES, enumName: 'DeliveryStatus' })
  @IsOptional()
  @IsIn(DELIVERY_STATUSES)
  status?: DeliveryStatus;
}

export class DeliverableDto {
  @ApiProperty({ format: 'uuid' })
  orderLineId!: string;

  @ApiProperty()
  description!: string;

  @ApiProperty()
  uom!: string;

  @ApiProperty({ description: 'Termasuk toleransi kirim lebih' })
  qtyLeft!: string;

  @ApiProperty({ type: String, format: 'uuid', nullable: true, description: 'Null untuk jasa' })
  balanceId!: string | null;

  @ApiProperty({ type: String, nullable: true })
  lotNo!: string | null;

  @ApiProperty({ type: String, nullable: true })
  place!: string | null;

  @ApiProperty({ type: String, nullable: true })
  qtyAvailable!: string | null;
}

export class DeliveryLineInput {
  @IdField()
  orderLineId!: string;

  @ApiProperty({ type: String, format: 'uuid', nullable: true, description: 'Kosong untuk jasa' })
  @OptionalId()
  balanceId!: string | null;

  @PositiveQuantity()
  qty!: string;
}

export class CreateDeliveryDto {
  @IdField()
  orderId!: string;

  @OptionalText(100)
  vehicle!: string | null;

  @OptionalText(500)
  notes!: string | null;

  @ApiProperty({ type: [DeliveryLineInput] })
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => DeliveryLineInput)
  lines!: DeliveryLineInput[];
}

export class ShipDeliveryDto extends VersionDto {
  @DateField()
  shipDate!: string;
}

export class AcceptedLineInput {
  @IdField()
  id!: string;

  @QuantityField()
  qtyAccepted!: string;
}

export class ConfirmDeliveryDto extends VersionDto {
  @DateField()
  receivedDate!: string;

  @TextField(100)
  receiverName!: string;

  @OptionalText(500)
  notes!: string | null;

  @ApiProperty({ type: [AcceptedLineInput] })
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => AcceptedLineInput)
  lines!: AcceptedLineInput[];
}
