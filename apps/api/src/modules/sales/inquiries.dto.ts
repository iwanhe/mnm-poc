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
  IdField,
  IdFilter,
  OptionalDate,
  OptionalId,
  OptionalText,
  PageQuery,
  TextField,
  VersionDto,
} from '../../platform/http/fields.js';
import { PositiveQuantity } from '../inventory/stock.dto.js';
import { ReferenceDto } from '../master-data/organization.dto.js';
import { DocumentLinkDto } from '../../platform/documents/document-link.dto.js';
import { QUOTED_TYPES, SALES_TYPES, type SalesType } from './sales-types.js';

export const INQUIRY_STATUSES = ['OPEN', 'CLOSED'] as const;
export type InquiryStatus = (typeof INQUIRY_STATUSES)[number];

export class InquiryRowDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  inquiryNo!: string;

  @ApiProperty({ enum: INQUIRY_STATUSES, enumName: 'InquiryStatus' })
  status!: InquiryStatus;

  @ApiProperty({ enum: SALES_TYPES, enumName: 'SalesType' })
  salesType!: SalesType;

  @ApiProperty({ type: ReferenceDto })
  businessUnit!: ReferenceDto;

  @ApiProperty({ type: ReferenceDto })
  customer!: ReferenceDto;

  @ApiProperty({ type: String, format: 'date', nullable: true })
  needDate!: string | null;

  @ApiProperty({ description: 'Ringkasan barang atau pekerjaan yang diminta' })
  summary!: string;

  @ApiProperty()
  createdBy!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: Date;

  @ApiProperty()
  version!: number;
}

export class InquiryPageDto {
  @ApiProperty({ type: [InquiryRowDto] })
  items!: InquiryRowDto[];

  @ApiProperty()
  total!: number;
}

export class InquiryEstimateDto extends DocumentLinkDto {
  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: Date;

  @ApiProperty({ description: 'Biaya untuk seluruh qty' })
  totalCost!: string;
}

export class InquiryLineDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ type: ReferenceDto, nullable: true })
  item!: ReferenceDto | null;

  @ApiProperty()
  description!: string;

  @ApiProperty()
  qty!: string;

  @ApiProperty({ type: ReferenceDto })
  uom!: ReferenceDto;

  @ApiProperty({ description: 'Itemnya punya recipe yang disetujui, jadi biayanya bisa dihitung' })
  estimable!: boolean;

  @ApiProperty({
    type: [InquiryEstimateDto],
    description: 'Yang terbaru dulu. Kosong untuk role yang tidak melihat biaya',
  })
  estimates!: InquiryEstimateDto[];
}

export const INQUIRY_COMMANDS = ['update', 'close', 'estimate', 'quote'] as const;
export type InquiryCommand = (typeof INQUIRY_COMMANDS)[number];

export class InquiryQuotationDto extends DocumentLinkDto {
  @ApiProperty()
  status!: string;
}

export class InquiryProjectDto extends DocumentLinkDto {
  @ApiProperty()
  name!: string;
}

export class InquiryDetailDto extends InquiryRowDto {
  @ApiProperty({ type: String, nullable: true })
  notes!: string | null;

  @ApiProperty({ type: String, nullable: true })
  closeReason!: string | null;

  @ApiProperty({ type: String, format: 'uuid', nullable: true, description: 'Termin customer' })
  paymentTermId!: string | null;

  @ApiProperty({ type: [InquiryLineDto] })
  lines!: InquiryLineDto[];

  @ApiProperty({
    type: [InquiryProjectDto],
    description: 'Proyek customer ini yang berjalan, untuk quotation tambahan',
  })
  projects!: InquiryProjectDto[];

  @ApiProperty({ type: [InquiryQuotationDto] })
  quotations!: InquiryQuotationDto[];

  @ApiProperty({ enum: INQUIRY_COMMANDS, isArray: true })
  commands!: InquiryCommand[];
}

export class ListInquiriesQuery extends PageQuery {
  @ApiPropertyOptional({ enum: INQUIRY_STATUSES, enumName: 'InquiryStatus' })
  @IsOptional()
  @IsIn(INQUIRY_STATUSES)
  status?: InquiryStatus;

  @IdFilter('Hanya customer ini')
  customerId?: string;
}

export class InquiryLineInput {
  @OptionalId()
  itemId!: string | null;

  @TextField(1000)
  description!: string;

  @PositiveQuantity()
  qty!: string;

  @ApiProperty({
    type: String,
    format: 'uuid',
    nullable: true,
    description: 'Wajib tanpa item. Dengan item, selalu memakai satuan stoknya',
  })
  @OptionalId()
  uomId!: string | null;
}

export class SaveInquiryDto {
  @ApiProperty({ enum: SALES_TYPES, enumName: 'SalesType' })
  @IsIn(QUOTED_TYPES)
  salesType!: SalesType;

  @IdField()
  customerId!: string;

  @OptionalDate()
  needDate!: string | null;

  @OptionalText(1000)
  notes!: string | null;

  @ApiProperty({ type: [InquiryLineInput] })
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => InquiryLineInput)
  lines!: InquiryLineInput[];
}

export class UpdateInquiryDto extends SaveInquiryDto {
  @ApiProperty()
  @IsInt()
  version!: number;
}

export class CloseInquiryDto extends VersionDto {
  @TextField(500)
  reason!: string;
}
