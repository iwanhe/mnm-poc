import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayNotEmpty, IsArray, ValidateNested } from 'class-validator';
import { DocumentLinkDto } from '../../platform/documents/document-link.dto.js';
import {
  DateField,
  IdField,
  OptionalText,
  PageQuery,
  TextField,
} from '../../platform/http/fields.js';
import { LOT_QUALITY_STATUSES, type LotQualityStatus } from '../inventory/stock.types.js';
import { PositiveQuantity } from '../inventory/stock.dto.js';
import { ReferenceDto } from '../master-data/organization.dto.js';

export class CustomerReturnLineInput {
  @IdField()
  deliveryLineId!: string;

  @PositiveQuantity()
  qty!: string;
}

export class CreateCustomerReturnDto {
  @IdField()
  deliveryId!: string;

  @DateField()
  receivedDate!: string;

  @OptionalText(100)
  reference!: string | null;

  @TextField(500)
  reason!: string;

  @ApiProperty({ type: [CustomerReturnLineInput] })
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => CustomerReturnLineInput)
  lines!: CustomerReturnLineInput[];
}

export class CustomerReturnRowDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  returnNo!: string;

  @ApiProperty({ type: DocumentLinkDto })
  delivery!: DocumentLinkDto;

  @ApiProperty({ type: ReferenceDto })
  customer!: ReferenceDto;

  @ApiProperty({ type: ReferenceDto })
  businessUnit!: ReferenceDto;

  @ApiProperty({ format: 'date' })
  receivedDate!: string;

  @ApiProperty()
  reason!: string;

  @ApiProperty({ description: 'QC sudah memutuskan semua lotnya' })
  inspected!: boolean;

  @ApiProperty({ type: DocumentLinkDto, nullable: true, description: 'Nota kreditnya' })
  creditNote!: DocumentLinkDto | null;
}

export class CustomerReturnPageDto {
  @ApiProperty({ type: [CustomerReturnRowDto] })
  items!: CustomerReturnRowDto[];

  @ApiProperty()
  total!: number;
}

export class ListCustomerReturnsQuery extends PageQuery {}

export class CustomerReturnLineDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  description!: string;

  @ApiProperty()
  qty!: string;

  @ApiProperty()
  uom!: string;

  @ApiProperty({ type: DocumentLinkDto, nullable: true })
  lot!: DocumentLinkDto | null;

  @ApiProperty({ enum: LOT_QUALITY_STATUSES, enumName: 'LotQualityStatus', nullable: true })
  qualityStatus!: LotQualityStatus | null;

  @ApiProperty({ type: String, nullable: true, description: 'Null bila tidak berhak' })
  amount!: string | null;
}

export class CustomerReturnDetailDto extends CustomerReturnRowDto {
  @ApiProperty({ type: String, nullable: true })
  reference!: string | null;

  @ApiProperty({ type: [CustomerReturnLineDto] })
  lines!: CustomerReturnLineDto[];

  @ApiProperty({ description: 'Bisa dibuatkan nota kredit oleh user ini' })
  canCredit!: boolean;

  @ApiProperty()
  createdBy!: string;

  @ApiProperty()
  createdAt!: Date;
}
