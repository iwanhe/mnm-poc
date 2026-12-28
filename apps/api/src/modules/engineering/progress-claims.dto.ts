import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsInt,
  Matches,
  ValidateNested,
} from 'class-validator';
import { ApprovalHistoryDto } from '../../platform/approval/approvals.dto.js';
import { DocumentLinkDto } from '../../platform/documents/document-link.dto.js';
import {
  DateField,
  IdField,
  OptionalText,
  PercentField,
  TextField,
  VersionDto,
} from '../../platform/http/fields.js';

export const CLAIM_STATUSES = [
  'DRAFT',
  'SUBMITTED',
  'REJECTED',
  'CERTIFIED',
  'ACCEPTED',
  'CANCELLED',
] as const;
export type ClaimStatus = (typeof CLAIM_STATUSES)[number];

export const CLAIM_COMMANDS = [
  'update',
  'attach',
  'submit',
  'withdraw',
  'cancel',
  'accept',
  'return',
] as const;
export type ClaimCommand = (typeof CLAIM_COMMANDS)[number];

export const EVIDENCE_KINDS = ['PROGRESS', 'BAST'] as const;
export type EvidenceKind = (typeof EVIDENCE_KINDS)[number];

const AMOUNT = '^\\d{1,14}(\\.\\d{1,2})?$';

export class ContractAmountInput {
  @IdField()
  wbsId!: string;

  @ApiProperty({ pattern: AMOUNT, example: '1500000' })
  @Matches(new RegExp(AMOUNT))
  amount!: string;
}

export class SaveContractAmountsDto extends VersionDto {
  @ApiProperty({ type: [ContractAmountInput] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => ContractAmountInput)
  lines!: ContractAmountInput[];
}

export class ClaimLineInput {
  @IdField()
  wbsId!: string;

  @PercentField()
  pct!: string;
}

export class ClaimContentDto {
  @DateField()
  claimDate!: string;

  @TextField(500)
  description!: string;

  @OptionalText(500)
  correctionReason!: string | null;

  @ApiProperty({
    type: [ClaimLineInput],
    description: 'Persen kumulatif; yang tidak berubah diabaikan',
  })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => ClaimLineInput)
  lines!: ClaimLineInput[];
}

export class UpdateClaimDto extends ClaimContentDto {
  @ApiProperty()
  @IsInt()
  version!: number;
}

export class ClaimReasonDto extends VersionDto {
  @TextField(500)
  reason!: string;
}

export class AcceptClaimDto extends VersionDto {
  @TextField(50)
  bastNo!: string;

  @DateField()
  bastDate!: string;
}

export class ProgressLineDto {
  @ApiProperty({ format: 'uuid' })
  wbsId!: string;

  @ApiProperty()
  code!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty({ description: 'Bagian nilai kontrak pekerjaan ini' })
  contractAmount!: string;

  @ApiProperty({ description: 'Sudah pernah diklaim, jadi bagiannya tidak bisa diubah' })
  claimed!: boolean;

  @ApiProperty({ description: 'Persen yang sudah disetujui customer' })
  pct!: string;

  @ApiProperty({ description: 'Nilai yang sudah disetujui customer' })
  accepted!: string;
}

export class ClaimRowDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  claimNo!: string;

  @ApiProperty({ enum: CLAIM_STATUSES, enumName: 'ClaimStatus' })
  status!: ClaimStatus;

  @ApiProperty({ format: 'date' })
  claimDate!: string;

  @ApiProperty()
  description!: string;

  @ApiProperty({ description: 'Tambahan nilai dibanding klaim sebelumnya, tanpa PPN' })
  grossAmount!: string;

  @ApiProperty()
  retentionAmount!: string;

  @ApiProperty({ description: 'Yang bisa ditagih sekarang' })
  netAmount!: string;
}

export class ProjectProgressDto {
  @ApiProperty()
  contractValue!: string;

  @ApiProperty({ description: 'Disetujui customer, termasuk retensi' })
  accepted!: string;

  @ApiProperty()
  retained!: string;

  @ApiProperty({ description: 'Persen dari nilai kontrak' })
  pct!: string;

  @ApiProperty({ type: [ProgressLineDto] })
  lines!: ProgressLineDto[];

  @ApiProperty({ type: [ClaimRowDto] })
  claims!: ClaimRowDto[];

  @ApiProperty({ description: 'Bagian nilai kontrak masih bisa diubah' })
  canSetAmounts!: boolean;

  @ApiProperty()
  canClaim!: boolean;
}

export class ClaimLineDto {
  @ApiProperty({ format: 'uuid' })
  wbsId!: string;

  @ApiProperty()
  code!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty()
  previousPct!: string;

  @ApiProperty()
  pct!: string;

  @ApiProperty()
  amount!: string;
}

export class EvidenceDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ enum: EVIDENCE_KINDS, enumName: 'EvidenceKind' })
  kind!: EvidenceKind;

  @ApiProperty()
  fileName!: string;

  @ApiProperty()
  sizeBytes!: number;

  @ApiProperty()
  createdBy!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: Date;

  @ApiProperty()
  removable!: boolean;
}

export class ClaimDetailDto extends ClaimRowDto {
  @ApiProperty({ type: DocumentLinkDto })
  project!: DocumentLinkDto;

  @ApiProperty()
  projectName!: string;

  @ApiProperty({ type: String, nullable: true })
  correctionReason!: string | null;

  @ApiProperty({ type: String, nullable: true })
  bastNo!: string | null;

  @ApiProperty({ type: String, format: 'date', nullable: true })
  bastDate!: string | null;

  @ApiProperty({ type: [ClaimLineDto] })
  lines!: ClaimLineDto[];

  @ApiProperty({ type: [EvidenceDto] })
  evidence!: EvidenceDto[];

  @ApiProperty()
  createdBy!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: Date;

  @ApiProperty()
  version!: number;

  @ApiProperty({ enum: CLAIM_COMMANDS, enumName: 'ClaimCommand', isArray: true })
  commands!: ClaimCommand[];

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  decidableStepId!: string | null;

  @ApiProperty({ type: [ApprovalHistoryDto] })
  approvals!: ApprovalHistoryDto[];
}
