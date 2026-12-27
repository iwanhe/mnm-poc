import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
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
  IdFilter,
  OptionalId,
  OptionalText,
  PageQuery,
  TextField,
  VersionDto,
} from '../../platform/http/fields.js';
import { ReferenceDto } from '../master-data/organization.dto.js';
import { PAYMENT_STATUSES, type PaymentStatus } from './vendor-invoices.dto.js';

export const PAYMENT_KINDS = ['INVOICE', 'ADVANCE'] as const;
export type PaymentKind = (typeof PAYMENT_KINDS)[number];

export const PAYMENT_COMMANDS = ['update', 'submit', 'withdraw', 'pay', 'cancel'] as const;
export type PaymentCommand = (typeof PAYMENT_COMMANDS)[number];

export const AMOUNT = '^(?!0+(\\.0+)?$)\\d{1,14}(\\.\\d{1,2})?$';
export const AmountField = () => (target: object, key: string) => {
  ApiProperty({ pattern: AMOUNT, example: '1500000' })(target, key);
  Matches(new RegExp(AMOUNT))(target, key);
};

export class PaymentLineInput {
  @IdField()
  invoiceId!: string;

  @AmountField()
  amount!: string;
}

export class SaveVendorPaymentDto {
  @IdField()
  vendorId!: string;

  @IdField()
  businessUnitId!: string;

  @IdField()
  bankAccountId!: string;

  @ApiProperty({ type: [PaymentLineInput], description: 'Kosong berarti uang muka' })
  @IsArray()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => PaymentLineInput)
  invoices!: PaymentLineInput[];

  @ApiProperty({ type: String, pattern: AMOUNT, nullable: true, description: 'Nilai uang muka' })
  @IsOptional()
  @Matches(new RegExp(AMOUNT))
  advanceAmount!: string | null;

  @OptionalId()
  orderId!: string | null;

  @OptionalText(500)
  notes!: string | null;
}

export class UpdateVendorPaymentDto extends SaveVendorPaymentDto {
  @ApiProperty()
  @IsInt()
  version!: number;
}

export class PayVendorDto extends VersionDto {
  @DateField()
  paymentDate!: string;

  @TextField(100)
  reference!: string;
}

export class PaymentReasonDto extends VersionDto {
  @TextField(500)
  reason!: string;
}

export class PaymentRowDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  paymentNo!: string;

  @ApiProperty({ enum: PAYMENT_KINDS, enumName: 'PaymentKind' })
  kind!: PaymentKind;

  @ApiProperty({ enum: PAYMENT_STATUSES, enumName: 'PaymentStatus' })
  status!: PaymentStatus;

  @ApiProperty({ type: ReferenceDto })
  vendor!: ReferenceDto;

  @ApiProperty({ type: ReferenceDto })
  businessUnit!: ReferenceDto;

  @ApiProperty({ type: ReferenceDto })
  bankAccount!: ReferenceDto;

  @ApiProperty()
  amount!: string;

  @ApiProperty({ type: String, format: 'date', nullable: true })
  paymentDate!: string | null;
}

export class PaymentPageDto {
  @ApiProperty({ type: [PaymentRowDto] })
  items!: PaymentRowDto[];

  @ApiProperty()
  total!: number;
}

export class ListPaymentsQuery extends PageQuery {
  @ApiPropertyOptional({ enum: PAYMENT_STATUSES, enumName: 'PaymentStatus' })
  @IsOptional()
  @IsIn(PAYMENT_STATUSES)
  status?: PaymentStatus;
}

export class PaymentLineDto {
  @ApiProperty({ type: DocumentLinkDto })
  invoice!: DocumentLinkDto;

  @ApiProperty()
  vendorInvoiceNo!: string;

  @ApiProperty({ format: 'date' })
  dueDate!: string;

  @ApiProperty({ description: 'Sisa utang sekarang, sebelum pembayaran yang belum keluar' })
  outstanding!: string;

  @ApiProperty()
  amount!: string;
}

export class PaymentDetailDto extends PaymentRowDto {
  @ApiProperty({ type: DocumentLinkDto, nullable: true, description: 'PO uang muka' })
  order!: DocumentLinkDto | null;

  @ApiProperty({ type: String, nullable: true, description: 'Nomor transfer atau bukti bank' })
  reference!: string | null;

  @ApiProperty({ type: String, nullable: true })
  notes!: string | null;

  @ApiProperty({ type: [PaymentLineDto] })
  lines!: PaymentLineDto[];

  @ApiProperty({ type: String, nullable: true, description: 'Uang muka yang belum dipotong' })
  remaining!: string | null;

  @ApiProperty({ type: DocumentLinkDto, nullable: true })
  journal!: DocumentLinkDto | null;

  @ApiProperty()
  createdBy!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: Date;

  @ApiProperty()
  version!: number;

  @ApiProperty({ enum: PAYMENT_COMMANDS, enumName: 'PaymentCommand', isArray: true })
  commands!: PaymentCommand[];

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  decidableStepId!: string | null;

  @ApiProperty({ type: [ApprovalHistoryDto] })
  approvals!: ApprovalHistoryDto[];
}

export class PayableInvoiceDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  invoiceNo!: string;

  @ApiProperty()
  vendorInvoiceNo!: string;

  @ApiProperty({ type: ReferenceDto })
  vendor!: ReferenceDto;

  @ApiProperty({ type: ReferenceDto })
  businessUnit!: ReferenceDto;

  @ApiProperty({ format: 'date' })
  dueDate!: string;

  @ApiProperty({ description: 'Sisa utang yang belum diajukan untuk dibayar' })
  payable!: string;
}

export class VendorFilterQuery {
  @IdFilter('Hanya vendor ini')
  vendorId?: string;

  @IdFilter('Hanya BU ini')
  businessUnitId?: string;
}

export class OpenAdvanceDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  paymentNo!: string;

  @ApiProperty({ format: 'date' })
  paymentDate!: string;

  @ApiProperty({ type: ReferenceDto })
  vendor!: ReferenceDto;

  @ApiProperty({ type: ReferenceDto })
  businessUnit!: ReferenceDto;

  @ApiProperty()
  amount!: string;

  @ApiProperty()
  remaining!: string;
}

export class ApplyAdvanceDto extends VersionDto {
  @IdField()
  paymentId!: string;

  @AmountField()
  amount!: string;

  @DateField()
  applicationDate!: string;
}
