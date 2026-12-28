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
  OptionalId,
  OptionalText,
  PageQuery,
  TextField,
  VersionDto,
} from '../../platform/http/fields.js';
import { PositiveQuantity } from '../inventory/stock.dto.js';
import { ReferenceDto } from '../master-data/organization.dto.js';
import { DocumentLinkDto } from '../../platform/documents/document-link.dto.js';
import { SALES_TYPES, type SalesType } from './sales-types.js';

export const QUOTATION_STATUSES = [
  'DRAFT',
  'SUBMITTED',
  'REJECTED',
  'SENT',
  'ACCEPTED',
  'DECLINED',
  'CANCELLED',
] as const;
export type QuotationStatus = (typeof QUOTATION_STATUSES)[number];

export class SalesQuotationRowDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  quotationNo!: string;

  @ApiProperty({ enum: QUOTATION_STATUSES, enumName: 'QuotationStatus' })
  status!: QuotationStatus;

  @ApiProperty({ enum: SALES_TYPES, enumName: 'SalesType' })
  salesType!: SalesType;

  @ApiProperty({ type: ReferenceDto })
  customer!: ReferenceDto;

  @ApiProperty({ type: ReferenceDto })
  businessUnit!: ReferenceDto;

  @ApiProperty({ format: 'date' })
  validUntil!: string;

  @ApiProperty({ description: 'Rupiah, tanpa PPN' })
  amount!: string;

  @ApiProperty()
  version!: number;
}

export class SalesQuotationPageDto {
  @ApiProperty({ type: [SalesQuotationRowDto] })
  items!: SalesQuotationRowDto[];

  @ApiProperty()
  total!: number;
}

export class SalesQuotationLineDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  inquiryLineId!: string;

  @ApiProperty({ type: ReferenceDto, nullable: true })
  item!: ReferenceDto | null;

  @ApiProperty()
  description!: string;

  @ApiProperty()
  qty!: string;

  @ApiProperty()
  uom!: string;

  @ApiProperty()
  unitPrice!: string;

  @ApiProperty()
  amount!: string;

  @ApiProperty({ description: 'Qty di Sales Order yang tidak dibatalkan' })
  orderedQty!: string;

  @ApiProperty({ type: DocumentLinkDto, nullable: true })
  estimate!: DocumentLinkDto | null;

  @ApiProperty({ type: String, nullable: true, description: 'Dasar biaya tanpa estimasi' })
  costNote!: string | null;

  @ApiProperty({ description: 'Biaya untuk seluruh qty' })
  cost!: string;

  @ApiProperty({ description: 'Persen dari harga jual' })
  marginPct!: string;
}

export const QUOTATION_COMMANDS = [
  'update',
  'submit',
  'withdraw',
  'accept',
  'decline',
  'cancel',
  'order',
] as const;
export type QuotationCommand = (typeof QUOTATION_COMMANDS)[number];

export class SalesQuotationDetailDto extends SalesQuotationRowDto {
  @ApiProperty({ type: DocumentLinkDto })
  inquiry!: DocumentLinkDto;

  @ApiProperty({ type: ReferenceDto })
  paymentTerm!: ReferenceDto;

  @ApiProperty({ type: String, nullable: true })
  notes!: string | null;

  @ApiProperty({ type: DocumentLinkDto, nullable: true, description: 'Proyek yang memakainya' })
  project!: DocumentLinkDto | null;

  @ApiProperty({
    type: DocumentLinkDto,
    nullable: true,
    description: 'Proyek berjalan yang nilai kontraknya ditambah quotation ini',
  })
  additionalProject!: DocumentLinkDto | null;

  @ApiProperty({ type: String, nullable: true })
  response!: string | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  respondedAt!: Date | null;

  @ApiProperty()
  createdBy!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: Date;

  @ApiProperty()
  cost!: string;

  @ApiProperty()
  margin!: string;

  @ApiProperty()
  marginPct!: string;

  @ApiProperty({ type: [SalesQuotationLineDto] })
  lines!: SalesQuotationLineDto[];

  @ApiProperty({ enum: QUOTATION_COMMANDS, isArray: true })
  commands!: QuotationCommand[];

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  decidableStepId!: string | null;

  @ApiProperty({ type: [ApprovalHistoryDto] })
  approvals!: ApprovalHistoryDto[];
}

export class ListSalesQuotationsQuery extends PageQuery {
  @ApiPropertyOptional({ enum: QUOTATION_STATUSES, enumName: 'QuotationStatus' })
  @IsOptional()
  @IsIn(QUOTATION_STATUSES)
  status?: QuotationStatus;
}

const COST_PATTERN = '^\\d{1,14}(\\.\\d{1,2})?$';

export class SalesQuotationLineInput {
  @IdField()
  inquiryLineId!: string;

  @PositiveQuantity()
  unitPrice!: string;

  @OptionalId()
  estimateId!: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    pattern: COST_PATTERN,
    description: 'Perkiraan biaya seluruh qty, hanya untuk pekerjaan tanpa recipe',
  })
  @Transform(emptyToNull)
  @IsOptional()
  @Matches(new RegExp(COST_PATTERN))
  manualCost!: string | null;

  @OptionalText(500)
  costNote!: string | null;
}

export class SalesQuotationContentDto {
  @IdField()
  paymentTermId!: string;

  @DateField()
  validUntil!: string;

  @OptionalId()
  additionalProjectId!: string | null;

  @OptionalText(1000)
  notes!: string | null;

  @ApiProperty({ type: [SalesQuotationLineInput] })
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => SalesQuotationLineInput)
  lines!: SalesQuotationLineInput[];
}

export class CreateSalesQuotationDto extends SalesQuotationContentDto {
  @IdField()
  inquiryId!: string;
}

export class UpdateSalesQuotationDto extends SalesQuotationContentDto {
  @ApiProperty()
  @IsInt()
  version!: number;
}

export class QuotationResponseDto extends VersionDto {
  @TextField(500)
  response!: string;
}
