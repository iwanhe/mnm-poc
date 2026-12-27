import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  Matches,
  ValidateNested,
} from 'class-validator';
import { ApprovalHistoryDto } from '../../platform/approval/approvals.dto.js';
import { DocumentLinkDto } from '../../platform/documents/document-link.dto.js';
import { IdField, TextField, VersionDto } from '../../platform/http/fields.js';

/** Jenis biaya proyek (REQ-20.2). */
export const PROJECT_COST_TYPES = ['MATERIAL', 'SUBCON', 'LABOUR', 'MACHINE', 'OVERHEAD'] as const;
export type ProjectCostType = (typeof PROJECT_COST_TYPES)[number];

export const BUDGET_STATUSES = [
  'DRAFT',
  'SUBMITTED',
  'REJECTED',
  'APPROVED',
  'SUPERSEDED',
] as const;
export type BudgetStatus = (typeof BUDGET_STATUSES)[number];

export const BUDGET_COMMANDS = ['update', 'submit', 'withdraw'] as const;
export type BudgetCommand = (typeof BUDGET_COMMANDS)[number];

export class ProjectBudgetLinkDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  versionNo!: number;

  @ApiProperty({ enum: BUDGET_STATUSES, enumName: 'BudgetStatus' })
  status!: BudgetStatus;

  @ApiProperty()
  reason!: string;

  @ApiProperty({ type: String, nullable: true })
  total!: string | null;
}

export class BudgetLineDto {
  @ApiProperty({ format: 'uuid' })
  wbsId!: string;

  @ApiProperty()
  wbsCode!: string;

  @ApiProperty()
  wbsName!: string;

  @ApiProperty({ enum: PROJECT_COST_TYPES, enumName: 'ProjectCostType' })
  costType!: ProjectCostType;

  @ApiProperty({ description: 'Nol: dihapus dari versi ini' })
  amount!: string;

  @ApiProperty({ type: String, nullable: true, description: 'Di versi yang berlaku sekarang' })
  current!: string | null;
}

export class ProjectBudgetDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ type: DocumentLinkDto })
  project!: DocumentLinkDto;

  @ApiProperty()
  projectName!: string;

  @ApiProperty()
  versionNo!: number;

  @ApiProperty({ enum: BUDGET_STATUSES, enumName: 'BudgetStatus' })
  status!: BudgetStatus;

  @ApiProperty()
  reason!: string;

  @ApiProperty()
  contractValue!: string;

  @ApiProperty()
  total!: string;

  @ApiProperty({ type: String, nullable: true, description: 'Jumlah versi yang berlaku sekarang' })
  currentTotal!: string | null;

  @ApiProperty({ type: [BudgetLineDto] })
  lines!: BudgetLineDto[];

  @ApiProperty()
  createdBy!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: Date;

  @ApiProperty()
  version!: number;

  @ApiProperty({ enum: BUDGET_COMMANDS, enumName: 'BudgetCommand', isArray: true })
  commands!: BudgetCommand[];

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  decidableStepId!: string | null;

  @ApiProperty({ type: [ApprovalHistoryDto] })
  approvals!: ApprovalHistoryDto[];
}

const AMOUNT = '^(?!0+(\\.0+)?$)\\d{1,14}(\\.\\d{1,2})?$';

export class BudgetLineInput {
  @IdField()
  wbsId!: string;

  @ApiProperty({ enum: PROJECT_COST_TYPES, enumName: 'ProjectCostType' })
  @IsIn(PROJECT_COST_TYPES)
  costType!: ProjectCostType;

  @ApiProperty({ pattern: AMOUNT, example: '1500000' })
  @Matches(new RegExp(AMOUNT))
  amount!: string;
}

export class CreateBudgetDto {
  @TextField(500)
  reason!: string;
}

export class SaveBudgetDto extends VersionDto {
  @TextField(500)
  reason!: string;

  @ApiProperty({ type: [BudgetLineInput] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => BudgetLineInput)
  lines!: BudgetLineInput[];
}
