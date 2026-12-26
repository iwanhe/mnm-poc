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
import {
  BooleanFilter,
  DateField,
  IdField,
  OptionalText,
  PageQuery,
  TextField,
  VersionDto,
} from '../../platform/http/fields.js';
import { ReferenceDto } from '../master-data/organization.dto.js';
import { PositiveQuantity, StockBalanceDto } from './stock.dto.js';

export const TOOL_LOAN_STATUSES = [
  'DRAFT',
  'SUBMITTED',
  'REJECTED',
  'APPROVED',
  'BORROWED',
  'RETURNED',
  'CANCELLED',
] as const;
export type ToolLoanStatus = (typeof TOOL_LOAN_STATUSES)[number];

export class ToolLoanRowDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  loanNo!: string;

  @ApiProperty({ enum: TOOL_LOAN_STATUSES, enumName: 'ToolLoanStatus' })
  status!: ToolLoanStatus;

  @ApiProperty({ type: ReferenceDto })
  department!: ReferenceDto;

  @ApiProperty({ type: ReferenceDto })
  fromLocation!: ReferenceDto;

  @ApiProperty()
  borrowerName!: string;

  @ApiProperty({ format: 'date' })
  plannedReturnDate!: string;

  @ApiProperty({ type: String, format: 'date', nullable: true })
  actualReturnDate!: string | null;

  @ApiProperty({ description: 'Masih dipinjam dan lewat tanggal rencana kembali (REQ-5.22)' })
  overdue!: boolean;

  @ApiProperty()
  requestedBy!: string;

  @ApiProperty()
  version!: number;
}

export class ToolLoanPageDto {
  @ApiProperty({ type: [ToolLoanRowDto] })
  items!: ToolLoanRowDto[];

  @ApiProperty()
  total!: number;
}

export class ToolLoanLineDto {
  @ApiProperty({ type: StockBalanceDto })
  balance!: StockBalanceDto;

  @ApiProperty()
  qty!: string;

  @ApiProperty({ type: String, nullable: true })
  conditionNote!: string | null;
}

export const TOOL_LOAN_COMMANDS = [
  'update',
  'submit',
  'withdraw',
  'lend',
  'return',
  'cancel',
] as const;
export type ToolLoanCommand = (typeof TOOL_LOAN_COMMANDS)[number];

export class ToolLoanDetailDto extends ToolLoanRowDto {
  @ApiProperty({ type: String, nullable: true })
  returnNote!: string | null;

  @ApiProperty({ type: [ToolLoanLineDto] })
  lines!: ToolLoanLineDto[];

  @ApiProperty({ enum: TOOL_LOAN_COMMANDS, isArray: true })
  commands!: ToolLoanCommand[];

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  decidableStepId!: string | null;

  @ApiProperty({ type: [ApprovalHistoryDto] })
  approvals!: ApprovalHistoryDto[];
}

export class ListToolLoansQuery extends PageQuery {
  @ApiPropertyOptional({ enum: TOOL_LOAN_STATUSES, enumName: 'ToolLoanStatus' })
  @IsOptional()
  @IsIn(TOOL_LOAN_STATUSES)
  status?: ToolLoanStatus;

  @BooleanFilter('Hanya yang terlambat kembali')
  overdue?: boolean;
}

export class ToolLoanLineInput {
  @IdField()
  balanceId!: string;

  @PositiveQuantity()
  qty!: string;

  @OptionalText(500)
  conditionNote!: string | null;
}

export class CreateToolLoanDto {
  @IdField()
  departmentId!: string;

  @TextField(100)
  borrowerName!: string;

  @DateField()
  plannedReturnDate!: string;

  @ApiProperty({ type: [ToolLoanLineInput] })
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => ToolLoanLineInput)
  lines!: ToolLoanLineInput[];
}

export class UpdateToolLoanDto extends CreateToolLoanDto {
  @ApiProperty()
  @IsInt()
  version!: number;
}

export class ReturnToolsDto extends VersionDto {
  @OptionalText(500)
  note!: string | null;
}
