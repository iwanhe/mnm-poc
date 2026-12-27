import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  Matches,
  ValidateNested,
} from 'class-validator';
import { ApprovalHistoryDto } from '../../platform/approval/approvals.dto.js';
import { DocumentLinkDto } from '../../platform/documents/document-link.dto.js';
import {
  DateField,
  IdField,
  OptionalId,
  PageQuery,
  TextField,
  VersionDto,
} from '../../platform/http/fields.js';
import { ReferenceDto } from '../master-data/organization.dto.js';

export const MANUAL_JOURNAL_STATUSES = [
  'DRAFT',
  'SUBMITTED',
  'REJECTED',
  'POSTED',
  'CANCELLED',
] as const;
export type ManualJournalStatus = (typeof MANUAL_JOURNAL_STATUSES)[number];

export const MANUAL_JOURNAL_COMMANDS = ['update', 'submit', 'withdraw', 'cancel'] as const;
export type ManualJournalCommand = (typeof MANUAL_JOURNAL_COMMANDS)[number];

const MONEY = '^\\d{1,14}(\\.\\d{1,2})?$';
const MoneyField = () => (target: object, key: string) => {
  ApiProperty({ pattern: MONEY, example: '1500000' })(target, key);
  Matches(new RegExp(MONEY))(target, key);
};

export class ManualJournalLineInput {
  @IdField()
  accountId!: string;

  @IdField()
  businessUnitId!: string;

  @OptionalId()
  departmentId!: string | null;

  @MoneyField()
  debit!: string;

  @MoneyField()
  credit!: string;
}

export class SaveManualJournalDto {
  @ApiProperty({ format: 'uuid', description: 'BU yang menyetujui dan menomori jurnalnya' })
  @IdField()
  businessUnitId!: string;

  @DateField()
  journalDate!: string;

  @TextField(300)
  description!: string;

  @ApiProperty({ type: [ManualJournalLineInput] })
  @IsArray()
  @ArrayMinSize(2)
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => ManualJournalLineInput)
  lines!: ManualJournalLineInput[];
}

export class UpdateManualJournalDto extends SaveManualJournalDto {
  @ApiProperty()
  @IsInt()
  version!: number;
}

export class CancelManualJournalDto extends VersionDto {
  @TextField(500)
  reason!: string;
}

export class ManualJournalRowDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  documentNo!: string;

  @ApiProperty({ enum: MANUAL_JOURNAL_STATUSES, enumName: 'ManualJournalStatus' })
  status!: ManualJournalStatus;

  @ApiProperty({ type: ReferenceDto })
  businessUnit!: ReferenceDto;

  @ApiProperty({ format: 'date' })
  journalDate!: string;

  @ApiProperty()
  description!: string;

  @ApiProperty()
  total!: string;
}

export class ManualJournalPageDto {
  @ApiProperty({ type: [ManualJournalRowDto] })
  items!: ManualJournalRowDto[];

  @ApiProperty()
  total!: number;
}

export class ListManualJournalsQuery extends PageQuery {
  @ApiPropertyOptional({ enum: MANUAL_JOURNAL_STATUSES, enumName: 'ManualJournalStatus' })
  @IsOptional()
  @IsIn(MANUAL_JOURNAL_STATUSES)
  status?: ManualJournalStatus;
}

export class ManualJournalLineDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ type: ReferenceDto })
  account!: ReferenceDto;

  @ApiProperty({ type: ReferenceDto })
  businessUnit!: ReferenceDto;

  @ApiProperty({ type: ReferenceDto, nullable: true })
  department!: ReferenceDto | null;

  @ApiProperty()
  debit!: string;

  @ApiProperty()
  credit!: string;
}

export class ManualJournalDetailDto extends ManualJournalRowDto {
  @ApiProperty({ type: DocumentLinkDto, nullable: true })
  journal!: DocumentLinkDto | null;

  @ApiProperty({ type: [ManualJournalLineDto] })
  lines!: ManualJournalLineDto[];

  @ApiProperty()
  createdBy!: string;

  @ApiProperty()
  createdAt!: Date;

  @ApiProperty()
  version!: number;

  @ApiProperty({ enum: MANUAL_JOURNAL_COMMANDS, enumName: 'ManualJournalCommand', isArray: true })
  commands!: ManualJournalCommand[];

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  decidableStepId!: string | null;

  @ApiProperty({ type: [ApprovalHistoryDto] })
  approvals!: ApprovalHistoryDto[];
}
