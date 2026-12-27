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
import { ApprovalHistoryDto } from '../../platform/approval/approvals.dto.js';
import { DocumentLinkDto } from '../../platform/documents/document-link.dto.js';
import {
  DateField,
  IdField,
  OptionalId,
  OptionalText,
  PageQuery,
  TextField,
} from '../../platform/http/fields.js';
import { WbsLinkDto } from '../engineering/wbs-link.dto.js';
import { PositiveQuantity, StockItemDto } from '../inventory/stock.dto.js';
import { ReferenceDto } from '../master-data/organization.dto.js';

export const REQUISITION_STATUSES = [
  'DRAFT',
  'SUBMITTED',
  'REJECTED',
  'APPROVED',
  'ORDERED',
  'CLOSED',
] as const;
export type RequisitionStatus = (typeof REQUISITION_STATUSES)[number];

export class RequisitionRowDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  prNo!: string;

  @ApiProperty({ enum: REQUISITION_STATUSES, enumName: 'RequisitionStatus' })
  status!: RequisitionStatus;

  @ApiProperty({ type: ReferenceDto })
  department!: ReferenceDto;

  @ApiProperty({ type: ReferenceDto })
  warehouse!: ReferenceDto;

  @ApiProperty()
  purpose!: string;

  @ApiProperty({ format: 'date' })
  needDate!: string;

  @ApiProperty({ description: 'Perkiraan nilai, tanpa PPN dan ongkos kirim' })
  amount!: string;

  @ApiProperty()
  requestedBy!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: Date;

  @ApiProperty()
  version!: number;
}

export class RequisitionPageDto {
  @ApiProperty({ type: [RequisitionRowDto] })
  items!: RequisitionRowDto[];

  @ApiProperty()
  total!: number;
}

export class RequisitionLineDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ type: StockItemDto })
  item!: StockItemDto;

  @ApiProperty()
  qty!: string;

  @ApiProperty()
  estPrice!: string;

  @ApiProperty()
  amount!: string;

  @ApiProperty({ description: 'Sudah dimasukkan ke PO' })
  qtyOrdered!: string;

  @ApiProperty({ type: String, nullable: true })
  notes!: string | null;
}

export const REQUISITION_COMMANDS = ['update', 'submit', 'withdraw', 'close'] as const;
export type RequisitionCommand = (typeof REQUISITION_COMMANDS)[number];

export class RequisitionDetailDto extends RequisitionRowDto {
  @ApiProperty({ type: DocumentLinkDto, nullable: true })
  job!: DocumentLinkDto | null;

  @ApiProperty({ type: WbsLinkDto, nullable: true })
  wbs!: WbsLinkDto | null;

  @ApiProperty({ type: [RequisitionLineDto] })
  lines!: RequisitionLineDto[];

  @ApiProperty({ description: 'Nilai yang masih dicadangkan: diajukan dan belum masuk PO' })
  openCommitment!: string;

  @ApiProperty({ enum: REQUISITION_COMMANDS, isArray: true })
  commands!: RequisitionCommand[];

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  decidableStepId!: string | null;

  @ApiProperty({ type: [ApprovalHistoryDto] })
  approvals!: ApprovalHistoryDto[];
}

export class ListRequisitionsQuery extends PageQuery {
  @ApiPropertyOptional({ enum: REQUISITION_STATUSES, enumName: 'RequisitionStatus' })
  @IsOptional()
  @IsIn(REQUISITION_STATUSES)
  status?: RequisitionStatus;
}

export class RequisitionLineInput {
  @IdField()
  itemId!: string;

  @PositiveQuantity()
  qty!: string;

  @PositiveQuantity()
  estPrice!: string;

  @OptionalText(500)
  notes!: string | null;
}

export class CreateRequisitionDto {
  @ApiProperty({ type: String, format: 'uuid', nullable: true, description: 'Untuk material Job' })
  @OptionalId()
  jobId!: string | null;

  @ApiProperty({ description: 'Pekerjaan proyek yang menanggung biayanya' })
  @OptionalId()
  wbsId!: string | null;

  @IdField()
  departmentId!: string;

  @IdField()
  warehouseId!: string;

  @DateField()
  needDate!: string;

  @TextField(500)
  purpose!: string;

  @ApiProperty({ type: [RequisitionLineInput] })
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => RequisitionLineInput)
  lines!: RequisitionLineInput[];
}

export class UpdateRequisitionDto extends CreateRequisitionDto {
  @ApiProperty()
  @IsInt()
  version!: number;
}
