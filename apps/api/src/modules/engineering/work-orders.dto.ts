import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  ValidateNested,
} from 'class-validator';
import {
  DateField,
  IdField,
  IdFilter,
  OptionalText,
  PageQuery,
  QuantityField,
  TextField,
  VersionDto,
} from '../../platform/http/fields.js';
import { PositiveQuantity, StockItemDto, StockLotDto } from '../inventory/stock.dto.js';
import { ReferenceDto } from '../master-data/organization.dto.js';
import { WbsLinkDto } from './wbs-link.dto.js';

export const WORK_ORDER_TYPES = ['FABRICATION', 'MACHINING', 'INSTALLATION', 'REWORK'] as const;
export type WorkOrderType = (typeof WORK_ORDER_TYPES)[number];

export const WORK_ORDER_STATUSES = [
  'DRAFT',
  'RELEASED',
  'IN_PROGRESS',
  'COMPLETED',
  'CANCELLED',
] as const;
export type WorkOrderStatus = (typeof WORK_ORDER_STATUSES)[number];

export const WORK_ORDER_COMMANDS = [
  'update',
  'release',
  'cancel',
  'add-material',
  'issue',
  'report',
  'complete',
  'resume',
] as const;
export type WorkOrderCommand = (typeof WORK_ORDER_COMMANDS)[number];

export class WorkOrderRowDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  woNo!: string;

  @ApiProperty({ enum: WORK_ORDER_TYPES, enumName: 'WorkOrderType' })
  type!: WorkOrderType;

  @ApiProperty({ enum: WORK_ORDER_STATUSES, enumName: 'WorkOrderStatus' })
  status!: WorkOrderStatus;

  @ApiProperty({ type: WbsLinkDto })
  wbs!: WbsLinkDto;

  @ApiProperty()
  description!: string;

  @ApiProperty({ format: 'date' })
  startDate!: string;

  @ApiProperty({ format: 'date' })
  endDate!: string;

  @ApiProperty()
  version!: number;
}

export class WorkOrderPageDto {
  @ApiProperty({ type: [WorkOrderRowDto] })
  items!: WorkOrderRowDto[];

  @ApiProperty()
  total!: number;
}

export class ListWorkOrdersQuery extends PageQuery {
  @ApiPropertyOptional({ enum: WORK_ORDER_STATUSES, enumName: 'WorkOrderStatus' })
  @IsOptional()
  @IsIn(WORK_ORDER_STATUSES)
  status?: WorkOrderStatus;

  @IdFilter('Hanya proyek ini')
  projectId?: string;
}

export class WorkOrderOperationDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty({ type: ReferenceDto })
  workCenter!: ReferenceDto;

  @ApiProperty()
  plannedMachineHours!: string;

  @ApiProperty()
  plannedLabourHours!: string;

  @ApiProperty()
  machineHours!: string;

  @ApiProperty()
  labourHours!: string;
}

export class WorkOrderMaterialDto {
  @ApiProperty({ type: StockItemDto })
  item!: StockItemDto;

  @ApiProperty()
  qtyPlanned!: string;

  @ApiProperty()
  qtyIssued!: string;
}

export class WorkOrderIssueDto {
  @ApiProperty({ format: 'uuid' })
  ledgerId!: string;

  @ApiProperty()
  txnNo!: string;

  @ApiProperty({ format: 'date' })
  txnDate!: string;

  @ApiProperty({ type: StockItemDto })
  item!: StockItemDto;

  @ApiProperty({ type: StockLotDto, nullable: true })
  lot!: StockLotDto | null;

  @ApiProperty({ description: 'Yang sudah dikembalikan tidak dihitung' })
  qty!: string;

  @ApiProperty({ type: String, nullable: true, description: 'Null: tidak punya hak' })
  value!: string | null;
}

export class WorkOrderReportDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  reportNo!: string;

  @ApiProperty()
  cancelled!: boolean;

  @ApiProperty()
  operation!: string;

  @ApiProperty({ format: 'date' })
  reportDate!: string;

  @ApiProperty()
  machineHours!: string;

  @ApiProperty()
  labourHours!: string;

  @ApiProperty({ type: String, nullable: true, description: 'Null: tidak punya hak' })
  cost!: string | null;

  @ApiProperty({ type: String, nullable: true })
  notes!: string | null;

  @ApiProperty()
  createdBy!: string;
}

export class WorkOrderDetailDto extends WorkOrderRowDto {
  @ApiProperty()
  createdBy!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: Date;

  @ApiProperty({ type: [WorkOrderOperationDto] })
  operations!: WorkOrderOperationDto[];

  @ApiProperty({ type: [WorkOrderMaterialDto] })
  materials!: WorkOrderMaterialDto[];

  @ApiProperty({ type: [WorkOrderIssueDto] })
  issues!: WorkOrderIssueDto[];

  @ApiProperty({ type: [WorkOrderReportDto] })
  reports!: WorkOrderReportDto[];

  @ApiProperty({ enum: WORK_ORDER_COMMANDS, enumName: 'WorkOrderCommand', isArray: true })
  commands!: WorkOrderCommand[];
}

export class WorkOrderOperationInput {
  @TextField(100)
  name!: string;

  @IdField()
  workCenterId!: string;

  @QuantityField()
  machineHours!: string;

  @QuantityField()
  labourHours!: string;
}

export class WorkOrderMaterialInput {
  @IdField()
  itemId!: string;

  @PositiveQuantity()
  qty!: string;
}

export class WorkOrderContentDto {
  @ApiProperty({ enum: WORK_ORDER_TYPES, enumName: 'WorkOrderType' })
  @IsIn(WORK_ORDER_TYPES)
  type!: WorkOrderType;

  @TextField(500)
  description!: string;

  @DateField()
  startDate!: string;

  @DateField()
  endDate!: string;

  @ApiProperty({ type: [WorkOrderOperationInput] })
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => WorkOrderOperationInput)
  operations!: WorkOrderOperationInput[];

  @ApiProperty({ type: [WorkOrderMaterialInput] })
  @IsArray()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => WorkOrderMaterialInput)
  materials!: WorkOrderMaterialInput[];
}

export class CreateWorkOrderDto extends WorkOrderContentDto {
  @IdField()
  wbsId!: string;
}

export class UpdateWorkOrderDto extends WorkOrderContentDto {
  @ApiProperty()
  @IsInt()
  version!: number;
}

export class WorkOrderReasonDto extends VersionDto {
  @TextField(200)
  reason!: string;
}

export class AddWorkOrderMaterialDto extends VersionDto {
  @IdField()
  itemId!: string;

  @PositiveQuantity()
  qty!: string;
}

export class WorkOrderIssueLineInput {
  @IdField()
  balanceId!: string;

  @PositiveQuantity()
  qty!: string;
}

export class IssueWorkOrderDto extends VersionDto {
  @ApiProperty({ type: [WorkOrderIssueLineInput] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => WorkOrderIssueLineInput)
  lines!: WorkOrderIssueLineInput[];
}

export class ReturnWorkOrderMaterialDto extends WorkOrderReasonDto {
  @IdField()
  ledgerId!: string;

  @PositiveQuantity()
  qty!: string;
}

export class CreateWorkOrderReportDto {
  @IdField()
  operationId!: string;

  @DateField()
  reportDate!: string;

  @QuantityField()
  machineHours!: string;

  @QuantityField()
  labourHours!: string;

  @OptionalText(500)
  notes!: string | null;
}

export class CancelWorkOrderReportDto extends WorkOrderReasonDto {
  @IdField()
  reportId!: string;
}
