import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsInt, IsOptional } from 'class-validator';
import { ApprovalHistoryDto } from '../../platform/approval/approvals.dto.js';
import {
  DateField,
  IdField,
  OptionalId,
  OptionalText,
  PageQuery,
  TextField,
  VersionDto,
} from '../../platform/http/fields.js';
import { PositiveQuantity, StockItemDto } from '../inventory/stock.dto.js';
import { ReferenceDto } from '../master-data/organization.dto.js';
import { DocumentLinkDto } from '../../platform/documents/document-link.dto.js';

export const JOB_TYPES = ['REGULAR', 'PROOF', 'SERVICE', 'INTERNAL', 'TRIAL', 'REWORK'] as const;
export type JobType = (typeof JOB_TYPES)[number];

export const JOB_STATUSES = [
  'DRAFT',
  'SUBMITTED',
  'REJECTED',
  'APPROVED',
  'IN_PROGRESS',
  'COMPLETED',
  'CLOSED',
  'CANCELLED',
] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];

export const JOB_SOURCES = ['SALES_ORDER', 'PROOF', 'INTERNAL', 'TRIAL', 'REWORK'] as const;
export type JobSource = (typeof JOB_SOURCES)[number];

export class JobRowDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  jobNo!: string;

  @ApiProperty({ enum: JOB_TYPES, enumName: 'JobType' })
  type!: JobType;

  @ApiProperty({ enum: JOB_STATUSES, enumName: 'JobStatus' })
  status!: JobStatus;

  @ApiProperty({ type: StockItemDto })
  item!: StockItemDto;

  @ApiProperty()
  qty!: string;

  @ApiProperty({ format: 'date' })
  dueDate!: string;

  @ApiProperty({ type: String, nullable: true, description: 'Null untuk kebutuhan sendiri' })
  customer!: string | null;

  @ApiProperty({ type: DocumentLinkDto, nullable: true, description: 'Untuk Job turunan' })
  parent!: DocumentLinkDto | null;

  @ApiProperty()
  version!: number;
}

export class JobPageDto {
  @ApiProperty({ type: [JobRowDto] })
  items!: JobRowDto[];

  @ApiProperty()
  total!: number;
}

export class JobMaterialDto {
  @ApiProperty({ type: StockItemDto })
  item!: StockItemDto;

  @ApiProperty()
  qtyRequired!: string;

  @ApiProperty({ type: DocumentLinkDto, nullable: true, description: 'Job turunan pembuatnya' })
  madeBy!: DocumentLinkDto | null;

  @ApiProperty({ description: 'Dibuat sendiri: Job turunannya dibuat saat Job ini disetujui' })
  made!: boolean;
}

export class JobOperationDto {
  @ApiProperty()
  name!: string;

  @ApiProperty({ type: ReferenceDto, nullable: true, description: 'Null: dikerjakan vendor' })
  workCenter!: ReferenceDto | null;

  @ApiProperty()
  machineHours!: string;

  @ApiProperty()
  labourHours!: string;
}

export class JobChildDto extends DocumentLinkDto {
  @ApiProperty({ enum: JOB_STATUSES, enumName: 'JobStatus' })
  status!: JobStatus;

  @ApiProperty({ type: StockItemDto })
  item!: StockItemDto;

  @ApiProperty()
  qty!: string;
}

export const JOB_COMMANDS = ['update', 'submit', 'withdraw', 'cancel'] as const;
export type JobCommand = (typeof JOB_COMMANDS)[number];

export class JobDetailDto extends JobRowDto {
  @ApiProperty({ type: ReferenceDto })
  businessUnit!: ReferenceDto;

  @ApiProperty({ type: ReferenceDto, description: 'Lokasi staging produksi' })
  location!: ReferenceDto;

  @ApiProperty({ type: DocumentLinkDto })
  recipe!: DocumentLinkDto;

  @ApiProperty({ type: DocumentLinkDto, nullable: true })
  salesOrder!: DocumentLinkDto | null;

  @ApiProperty({ type: DocumentLinkDto, nullable: true })
  quotation!: DocumentLinkDto | null;

  @ApiProperty({ type: DocumentLinkDto, nullable: true, description: 'Untuk rework' })
  origin!: DocumentLinkDto | null;

  @ApiProperty({ type: DocumentLinkDto, nullable: true, description: 'Lot yang dikerjakan ulang' })
  reworkLot!: DocumentLinkDto | null;

  @ApiProperty({ type: [DocumentLinkDto], description: 'Job rework atas hasil Job ini' })
  reworks!: DocumentLinkDto[];

  @ApiProperty({ type: String, nullable: true })
  notes!: string | null;

  @ApiProperty()
  createdBy!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: Date;

  @ApiProperty({ type: [JobMaterialDto] })
  materials!: JobMaterialDto[];

  @ApiProperty({ type: [JobOperationDto] })
  operations!: JobOperationDto[];

  @ApiProperty({ type: [JobChildDto] })
  children!: JobChildDto[];

  @ApiProperty({ enum: JOB_COMMANDS, isArray: true })
  commands!: JobCommand[];

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  decidableStepId!: string | null;

  @ApiProperty({ type: [ApprovalHistoryDto] })
  approvals!: ApprovalHistoryDto[];
}

export class ListJobsQuery extends PageQuery {
  @ApiPropertyOptional({ enum: JOB_STATUSES, enumName: 'JobStatus' })
  @IsOptional()
  @IsIn(JOB_STATUSES)
  status?: JobStatus;

  @ApiPropertyOptional({ enum: JOB_TYPES, enumName: 'JobType' })
  @IsOptional()
  @IsIn(JOB_TYPES)
  type?: JobType;
}

export class SaveJobDto {
  @PositiveQuantity()
  qty!: string;

  @DateField()
  dueDate!: string;

  @IdField()
  locationId!: string;

  @OptionalText(1000)
  notes!: string | null;
}

export class CreateJobDto extends SaveJobDto {
  @ApiProperty({ enum: JOB_SOURCES, enumName: 'JobSource' })
  @IsIn(JOB_SOURCES)
  source!: JobSource;

  @ApiProperty({
    type: String,
    format: 'uuid',
    nullable: true,
    description: 'Baris Sales Order, baris quotation untuk proof, atau lot untuk rework',
  })
  @OptionalId()
  sourceLineId!: string | null;

  @ApiProperty({
    type: String,
    format: 'uuid',
    nullable: true,
    description: 'Hanya untuk kebutuhan internal dan trial',
  })
  @OptionalId()
  itemId!: string | null;
}

export class UpdateJobDto extends SaveJobDto {
  @ApiProperty()
  @IsInt()
  version!: number;
}

export class CancelJobDto extends VersionDto {
  @TextField(500)
  reason!: string;
}
