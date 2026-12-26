import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  ValidateNested,
} from 'class-validator';
import { ApprovalHistoryDto } from '../../platform/approval/approvals.dto.js';
import {
  IdField,
  OptionalDate,
  OptionalId,
  OptionalText,
  PageQuery,
  TextField,
  VersionDto,
} from '../../platform/http/fields.js';
import { ReferenceDto } from '../master-data/organization.dto.js';
import { OptionalLotNo, PositiveQuantity, StockItemDto } from './stock.dto.js';

export const ISSUE_REQUEST_STATUSES = [
  'DRAFT',
  'SUBMITTED',
  'REJECTED',
  'APPROVED',
  'ISSUED',
  'CLOSED',
] as const;
export type IssueRequestStatus = (typeof ISSUE_REQUEST_STATUSES)[number];

export class IssueRequestRowDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  requestNo!: string;

  @ApiProperty({ enum: ISSUE_REQUEST_STATUSES, enumName: 'IssueRequestStatus' })
  status!: IssueRequestStatus;

  @ApiProperty({ type: ReferenceDto })
  department!: ReferenceDto;

  @ApiProperty({ type: ReferenceDto })
  warehouse!: ReferenceDto;

  @ApiProperty()
  purpose!: string;

  @ApiProperty({ type: String, format: 'date', nullable: true })
  needDate!: string | null;

  @ApiProperty()
  requestedBy!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: Date;

  @ApiProperty()
  version!: number;
}

export class IssueRequestPageDto {
  @ApiProperty({ type: [IssueRequestRowDto] })
  items!: IssueRequestRowDto[];

  @ApiProperty()
  total!: number;
}

export class IssueRequestLineDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ type: StockItemDto })
  item!: StockItemDto;

  @ApiProperty()
  qtyRequested!: string;

  @ApiProperty()
  qtyIssued!: string;

  @ApiProperty({ description: 'Sparepart bekasnya wajib dikembalikan' })
  oldPartReturn!: boolean;

  @ApiProperty()
  qtyOldReturned!: string;

  @ApiProperty({ type: String, nullable: true })
  notes!: string | null;
}

export class IssueTransactionDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  txnNo!: string;

  @ApiProperty({ format: 'date' })
  txnDate!: string;

  @ApiProperty({ type: StockItemDto })
  item!: StockItemDto;

  @ApiProperty({ description: 'Yang masih berlaku, setelah dikurangi yang dibatalkan' })
  qty!: string;
}

export const ISSUE_REQUEST_COMMANDS = [
  'update',
  'submit',
  'withdraw',
  'issue',
  'return-old-part',
  'reverse-issue',
  'close',
] as const;
export type IssueRequestCommand = (typeof ISSUE_REQUEST_COMMANDS)[number];

export class IssueRequestDetailDto extends IssueRequestRowDto {
  @ApiProperty({ type: [IssueRequestLineDto] })
  lines!: IssueRequestLineDto[];

  @ApiProperty({ type: [IssueTransactionDto], description: 'Pengeluaran yang bisa dibatalkan' })
  issues!: IssueTransactionDto[];

  @ApiProperty({ enum: ISSUE_REQUEST_COMMANDS, isArray: true })
  commands!: IssueRequestCommand[];

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  decidableStepId!: string | null;

  @ApiProperty({ type: [ApprovalHistoryDto] })
  approvals!: ApprovalHistoryDto[];
}

export class ListIssueRequestsQuery extends PageQuery {
  @ApiPropertyOptional({ enum: ISSUE_REQUEST_STATUSES, enumName: 'IssueRequestStatus' })
  @IsOptional()
  @IsIn(ISSUE_REQUEST_STATUSES)
  status?: IssueRequestStatus;
}

export class IssueRequestLineInput {
  @IdField()
  itemId!: string;

  @PositiveQuantity()
  qtyRequested!: string;

  @ApiProperty()
  @IsBoolean()
  oldPartReturn!: boolean;

  @OptionalText(500)
  notes!: string | null;
}

export class CreateIssueRequestDto {
  @IdField()
  departmentId!: string;

  @IdField()
  warehouseId!: string;

  @OptionalDate()
  needDate!: string | null;

  @TextField(500)
  purpose!: string;

  @ApiProperty({ type: [IssueRequestLineInput] })
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => IssueRequestLineInput)
  lines!: IssueRequestLineInput[];
}

export class UpdateIssueRequestDto extends CreateIssueRequestDto {
  @ApiProperty()
  @IsInt()
  version!: number;
}

export class IssueLineInput {
  @IdField()
  lineId!: string;

  @IdField()
  balanceId!: string;

  @PositiveQuantity()
  qty!: string;
}

export class IssueGoodsDto extends VersionDto {
  @ApiProperty({ type: [IssueLineInput], description: 'Satu baris bisa dari beberapa lokasi' })
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => IssueLineInput)
  lines!: IssueLineInput[];
}

export class ReverseIssueDto extends VersionDto {
  @IdField()
  transactionId!: string;

  @PositiveQuantity()
  qty!: string;

  @TextField(100)
  reason!: string;
}

export class ReturnOldPartDto extends VersionDto {
  @IdField()
  lineId!: string;

  @PositiveQuantity()
  qty!: string;

  @IdField()
  locationId!: string;

  @OptionalId()
  binId!: string | null;

  @OptionalLotNo()
  lotNo!: string | null;

  @TextField(100)
  reference!: string;
}
