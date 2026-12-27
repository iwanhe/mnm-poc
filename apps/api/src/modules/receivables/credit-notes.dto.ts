import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, Matches } from 'class-validator';
import { ApprovalHistoryDto } from '../../platform/approval/approvals.dto.js';
import { DocumentLinkDto } from '../../platform/documents/document-link.dto.js';
import {
  DateField,
  OptionalId,
  OptionalText,
  PageQuery,
  TextField,
} from '../../platform/http/fields.js';
import { ReferenceDto } from '../master-data/organization.dto.js';
import { AMOUNT } from '../payables/vendor-payments.dto.js';
import { CREDIT_NOTE_STATUSES, type CreditNoteStatus } from './customer-invoices.dto.js';

export const CREDIT_NOTE_COMMANDS = ['withdraw', 'cancel'] as const;
export type CreditNoteCommand = (typeof CREDIT_NOTE_COMMANDS)[number];

export class CreateCreditNoteDto {
  @OptionalId()
  returnId!: string | null;

  @OptionalId()
  invoiceId!: string | null;

  @ApiProperty({
    type: String,
    pattern: AMOUNT,
    nullable: true,
    description: 'Potongan sebelum PPN, hanya untuk koreksi administratif',
  })
  @IsOptional()
  @Matches(new RegExp(AMOUNT))
  amount!: string | null;

  @DateField()
  creditDate!: string;

  @TextField(500)
  reason!: string;

  @OptionalText(50)
  taxNoteNo!: string | null;
}

export class CreditNoteRowDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  noteNo!: string;

  @ApiProperty({ enum: CREDIT_NOTE_STATUSES, enumName: 'CreditNoteStatus' })
  status!: CreditNoteStatus;

  @ApiProperty({ type: ReferenceDto })
  customer!: ReferenceDto;

  @ApiProperty({ type: ReferenceDto })
  businessUnit!: ReferenceDto;

  @ApiProperty({ type: DocumentLinkDto })
  invoice!: DocumentLinkDto;

  @ApiProperty({ type: DocumentLinkDto, nullable: true, description: 'Null: administratif' })
  customerReturn!: DocumentLinkDto | null;

  @ApiProperty({ format: 'date' })
  creditDate!: string;

  @ApiProperty()
  totalAmount!: string;
}

export class CreditNotePageDto {
  @ApiProperty({ type: [CreditNoteRowDto] })
  items!: CreditNoteRowDto[];

  @ApiProperty()
  total!: number;
}

export class ListCreditNotesQuery extends PageQuery {
  @ApiPropertyOptional({ enum: CREDIT_NOTE_STATUSES, enumName: 'CreditNoteStatus' })
  @IsOptional()
  @IsIn(CREDIT_NOTE_STATUSES)
  status?: CreditNoteStatus;
}

export class CreditNoteDetailDto extends CreditNoteRowDto {
  @ApiProperty()
  reason!: string;

  @ApiProperty({ type: String, nullable: true })
  taxNoteNo!: string | null;

  @ApiProperty()
  netAmount!: string;

  @ApiProperty()
  vatAmount!: string;

  @ApiProperty({ type: DocumentLinkDto, nullable: true })
  journal!: DocumentLinkDto | null;

  @ApiProperty()
  createdBy!: string;

  @ApiProperty()
  createdAt!: Date;

  @ApiProperty()
  version!: number;

  @ApiProperty({ enum: CREDIT_NOTE_COMMANDS, enumName: 'CreditNoteCommand', isArray: true })
  commands!: CreditNoteCommand[];

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  decidableStepId!: string | null;

  @ApiProperty({ type: [ApprovalHistoryDto] })
  approvals!: ApprovalHistoryDto[];
}
