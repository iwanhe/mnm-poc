import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsEmail, IsIn, IsInt, IsOptional, IsUUID, Matches, MaxLength } from 'class-validator';
import { ApprovalHistoryDto } from '../../platform/approval/approvals.dto.js';
import {
  BooleanFilter,
  DigitsField,
  emptyToNull,
  NpwpField,
  OptionalText,
  PageQuery,
  PhoneField,
  TextField,
} from '../../platform/http/fields.js';
import { ReferenceDto } from '../master-data/organization.dto.js';

const VERSION = 'Versi yang terakhir dibaca; ditolak bila data sudah berubah';
const HIDDEN = 'Selalu null bila user tidak punya hak `customer-tax-id.read`';

class CustomerDataDto {
  @ApiProperty()
  name!: string;

  @ApiProperty({ type: String, nullable: true, description: HIDDEN })
  npwp!: string | null;

  @ApiProperty({ type: String, nullable: true, description: HIDDEN })
  nitku!: string | null;

  @ApiProperty({ type: String, nullable: true })
  address!: string | null;

  @ApiProperty({ type: String, nullable: true })
  city!: string | null;

  @ApiProperty({ type: String, nullable: true })
  contactPerson!: string | null;

  @ApiProperty({ type: String, nullable: true })
  phone!: string | null;

  @ApiProperty({ type: String, nullable: true })
  email!: string | null;

  @ApiProperty({ type: ReferenceDto })
  paymentTerm!: ReferenceDto;
}

export class CustomerDto extends CustomerDataDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  code!: string;

  @ApiProperty()
  active!: boolean;

  @ApiProperty()
  version!: number;
}

export class CustomerPageDto {
  @ApiProperty({ type: [CustomerDto] })
  items!: CustomerDto[];

  @ApiProperty()
  total!: number;
}

/** REQ-4.16: format NPWP, telepon, dan email diperiksa. */
export class CustomerFieldsDto {
  @TextField()
  name!: string;

  @NpwpField()
  npwp!: string | null;

  @DigitsField(/^\d{22}$/, 'Nomor identitas tempat kegiatan usaha, 22 angka')
  nitku!: string | null;

  @OptionalText(500)
  address!: string | null;

  @OptionalText(100)
  city!: string | null;

  @OptionalText(100)
  contactPerson!: string | null;

  @PhoneField()
  phone!: string | null;

  @ApiProperty({ type: String, format: 'email', nullable: true })
  @Transform(emptyToNull)
  @IsOptional()
  @IsEmail()
  @MaxLength(100)
  email!: string | null;

  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  paymentTermId!: string;
}

export class CreateCustomerDto extends CustomerFieldsDto {
  @ApiProperty({
    type: String,
    pattern: '^[A-Z0-9_-]{1,20}$',
    nullable: true,
    description: 'Kosong berarti dibuat otomatis, misalnya C-00001',
  })
  @Transform((params) => {
    const value = emptyToNull(params);
    return typeof value === 'string' ? value.toUpperCase() : value;
  })
  @IsOptional()
  @Matches(/^[A-Z0-9_-]{1,20}$/)
  code!: string | null;
}

export class UpdateCustomerDto extends CustomerFieldsDto {
  @ApiProperty({ description: VERSION })
  @IsInt()
  version!: number;
}

// Request customer

export const CUSTOMER_REQUEST_STATUSES = ['DRAFT', 'SUBMITTED', 'REJECTED', 'APPLIED'] as const;
export type CustomerRequestStatus = (typeof CUSTOMER_REQUEST_STATUSES)[number];

export class CustomerRequestRowDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  requestNo!: string;

  @ApiProperty({ enum: ['NEW', 'UPDATE'] })
  type!: 'NEW' | 'UPDATE';

  @ApiProperty({ enum: CUSTOMER_REQUEST_STATUSES, enumName: 'CustomerRequestStatus' })
  status!: CustomerRequestStatus;

  @ApiProperty()
  name!: string;

  @ApiProperty({ type: ReferenceDto, nullable: true })
  customer!: ReferenceDto | null;

  @ApiProperty()
  requestedBy!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: Date;

  @ApiProperty()
  version!: number;
}

export class CustomerRequestPageDto {
  @ApiProperty({ type: [CustomerRequestRowDto] })
  items!: CustomerRequestRowDto[];

  @ApiProperty()
  total!: number;
}

export class ListCustomerRequestsQuery extends PageQuery {
  @ApiPropertyOptional({ enum: CUSTOMER_REQUEST_STATUSES, enumName: 'CustomerRequestStatus' })
  @IsOptional()
  @IsIn(CUSTOMER_REQUEST_STATUSES)
  status?: CustomerRequestStatus;

  @BooleanFilter('Hanya milik sendiri')
  mine?: boolean;
}

export class CreateCustomerRequestDto extends CustomerFieldsDto {
  @ApiProperty({
    type: String,
    format: 'uuid',
    nullable: true,
    description: 'Customer yang diubah. Null berarti customer baru',
  })
  @IsOptional()
  @IsUUID()
  customerId!: string | null;
}

export class UpdateCustomerRequestDto extends CustomerFieldsDto {
  @ApiProperty({ description: VERSION })
  @IsInt()
  version!: number;
}

export class CustomerRequestDetailDto extends CustomerRequestRowDto {
  @ApiProperty()
  mine!: boolean;

  @ApiProperty({ type: CustomerDataDto })
  proposed!: CustomerDataDto;

  @ApiProperty({
    type: CustomerDataDto,
    nullable: true,
    description: 'Data customer sekarang, hanya untuk request perubahan yang belum diterapkan',
  })
  current!: CustomerDataDto | null;

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  decidableStepId!: string | null;

  @ApiProperty({ type: [ApprovalHistoryDto] })
  approvals!: ApprovalHistoryDto[];
}
