import { ApiProperty } from '@nestjs/swagger';
import { ApprovalHistoryDto } from '../../platform/approval/approvals.dto.js';
import { PERIOD_STATUSES, type PeriodStatus } from '../finance/finance.dto.js';
import { ReferenceDto } from '../master-data/organization.dto.js';

export const CLOSING_COMMANDS = ['close', 'reopen', 'withdraw'] as const;
export type ClosingCommand = (typeof CLOSING_COMMANDS)[number];

export class ClosingCheckDto {
  @ApiProperty({ description: 'Yang diperiksa' })
  name!: string;

  @ApiProperty({ type: ReferenceDto, nullable: true, description: 'Null berarti semua BU' })
  businessUnit!: ReferenceDto | null;

  @ApiProperty({ type: String, nullable: true, description: 'Saldo menurut dokumennya' })
  subledger!: string | null;

  @ApiProperty({ type: String, nullable: true, description: 'Saldo menurut buku besar' })
  ledger!: string | null;

  @ApiProperty({ type: String, nullable: true, description: 'Null berarti sudah beres' })
  problem!: string | null;
}

export class PeriodClosingDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'date' })
  month!: string;

  @ApiProperty({ enum: PERIOD_STATUSES, enumName: 'PeriodStatus' })
  status!: PeriodStatus;

  @ApiProperty({ type: [ClosingCheckDto], description: 'Kosong bila periodenya sudah ditutup' })
  checks!: ClosingCheckDto[];

  @ApiProperty({ description: 'Masalah di BU yang tidak bisa dibaca user ini' })
  hiddenProblems!: number;

  @ApiProperty({ type: String, nullable: true, description: 'Alasan minta dibuka kembali' })
  reopenReason!: string | null;

  @ApiProperty({ enum: CLOSING_COMMANDS, enumName: 'ClosingCommand', isArray: true })
  commands!: ClosingCommand[];

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  decidableStepId!: string | null;

  @ApiProperty({ type: [ApprovalHistoryDto] })
  approvals!: ApprovalHistoryDto[];
}
