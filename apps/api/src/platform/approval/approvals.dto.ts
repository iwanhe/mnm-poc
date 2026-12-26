import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsISO8601, IsNotEmpty, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import { ROLE_CODES, type RoleCode } from '../auth/roles.js';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export class InboxItemDto {
  @ApiProperty({ format: 'uuid' })
  stepId!: string;

  @ApiProperty()
  docType!: string;

  @ApiProperty({ format: 'uuid' })
  docId!: string;

  @ApiProperty()
  docNo!: string;

  @ApiProperty()
  title!: string;

  @ApiProperty({ type: String, nullable: true })
  amount!: string | null;

  @ApiProperty({ type: String, nullable: true })
  businessUnit!: string | null;

  @ApiProperty()
  submittedBy!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  submittedAt!: Date;

  @ApiProperty()
  level!: number;

  @ApiProperty()
  totalLevels!: number;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Nama yang diwakili, bila memutuskan sebagai pengganti',
  })
  onBehalfOf!: string | null;
}

export class ApproveDto {
  @ApiPropertyOptional({ maxLength: 500 })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class RejectDto {
  @ApiProperty({ maxLength: 500 })
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  reason!: string;
}

export class CreateDelegationDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  delegateId!: string;

  @ApiProperty({ format: 'date', example: '2026-12-28' })
  @IsISO8601({ strict: true })
  @MaxLength(10)
  startsOn!: string;

  @ApiProperty({ format: 'date', example: '2027-01-03', description: 'Termasuk tanggal ini' })
  @IsISO8601({ strict: true })
  @MaxLength(10)
  endsOn!: string;
}

export class DelegationDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  delegator!: string;

  @ApiProperty()
  delegate!: string;

  @ApiProperty()
  givenByMe!: boolean;

  @ApiProperty({ format: 'date' })
  startsOn!: string;

  @ApiProperty({ format: 'date' })
  endsOn!: string;
}

export class CandidateDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  displayName!: string;
}

export class ApprovalHistoryStepDto {
  @ApiProperty()
  level!: number;

  @ApiProperty({ enum: ROLE_CODES, enumName: 'RoleCode' })
  roleCode!: RoleCode;

  @ApiProperty()
  roleName!: string;

  @ApiProperty({ enum: ['WAITING', 'PENDING', 'APPROVED', 'REJECTED', 'SKIPPED'] })
  status!: 'WAITING' | 'PENDING' | 'APPROVED' | 'REJECTED' | 'SKIPPED';

  @ApiProperty({ type: String, nullable: true })
  assignee!: string | null;

  @ApiProperty({ type: String, nullable: true })
  actedBy!: string | null;

  @ApiProperty({ type: String, nullable: true })
  onBehalfOf!: string | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  actedAt!: Date | null;

  @ApiProperty({ type: String, nullable: true })
  note!: string | null;
}

export class ApprovalHistoryDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ enum: ['PENDING', 'APPROVED', 'REJECTED', 'WITHDRAWN'] })
  status!: 'PENDING' | 'APPROVED' | 'REJECTED' | 'WITHDRAWN';

  @ApiProperty()
  submittedBy!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  submittedAt!: Date;

  @ApiProperty({ type: [ApprovalHistoryStepDto] })
  steps!: ApprovalHistoryStepDto[];
}
