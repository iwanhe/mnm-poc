import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsOptional,
  Matches,
  ValidateNested,
} from 'class-validator';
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
import { AmountField } from '../payables/vendor-payments.dto.js';
import { CUSTOMER_INVOICE_STATUSES, type CustomerInvoiceStatus } from './customer-invoices.dto.js';

export const RECEIPT_COMMANDS = ['allocate', 'cancel'] as const;
export type CustomerReceiptCommand = (typeof RECEIPT_COMMANDS)[number];

const MONEY = '^\\d{1,14}(\\.\\d{1,2})?$';
const MoneyField = (description: string) => (target: object, key: string) => {
  ApiProperty({ pattern: MONEY, example: '0', description })(target, key);
  Matches(new RegExp(MONEY))(target, key);
};

export class AllocationInput {
  @IdField()
  invoiceId!: string;

  @MoneyField('Uang yang melunasi faktur ini')
  amount!: string;

  @OptionalId()
  withheldRateId!: string | null;

  @MoneyField('PPh yang dipotong customer')
  withheldAmount!: string;

  @OptionalText(50)
  withheldNo!: string | null;
}

export class CustomerCreateReceiptDto {
  @IdField()
  customerId!: string;

  @IdField()
  businessUnitId!: string;

  @IdField()
  bankAccountId!: string;

  @DateField()
  receiptDate!: string;

  @TextField(100)
  reference!: string;

  @AmountField()
  amount!: string;

  @OptionalText(500)
  notes!: string | null;

  @ApiProperty({ type: [AllocationInput], description: 'Sisanya menjadi uang muka customer' })
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => AllocationInput)
  allocations!: AllocationInput[];
}

export class CustomerAllocateReceiptDto extends VersionDto {
  @DateField()
  allocationDate!: string;

  @ApiProperty({ type: [AllocationInput] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => AllocationInput)
  allocations!: AllocationInput[];
}

export class CustomerReceiptReasonDto extends VersionDto {
  @TextField(500)
  reason!: string;
}

export class ReceivableInvoiceDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  invoiceNo!: string;

  @ApiProperty({ type: ReferenceDto })
  customer!: ReferenceDto;

  @ApiProperty({ type: ReferenceDto })
  businessUnit!: ReferenceDto;

  @ApiProperty({ format: 'date' })
  dueDate!: string;

  @ApiProperty()
  outstanding!: string;
}

export class CustomerFilterQuery {
  @IdFilter('Hanya customer ini')
  customerId?: string;

  @IdFilter('Hanya BU ini')
  businessUnitId?: string;
}

export class CustomerReceiptRowDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  receiptNo!: string;

  @ApiProperty({ enum: CUSTOMER_INVOICE_STATUSES, enumName: 'CustomerInvoiceStatus' })
  status!: CustomerInvoiceStatus;

  @ApiProperty({ type: ReferenceDto })
  customer!: ReferenceDto;

  @ApiProperty({ type: ReferenceDto })
  businessUnit!: ReferenceDto;

  @ApiProperty({ type: ReferenceDto })
  bankAccount!: ReferenceDto;

  @ApiProperty({ format: 'date' })
  receiptDate!: string;

  @ApiProperty()
  reference!: string;

  @ApiProperty()
  amount!: string;

  @ApiProperty({ description: 'Belum dialokasikan, jadi masih uang muka customer' })
  remaining!: string;
}

export class CustomerReceiptPageDto {
  @ApiProperty({ type: [CustomerReceiptRowDto] })
  items!: CustomerReceiptRowDto[];

  @ApiProperty()
  total!: number;
}

export class ListCustomerReceiptsQuery extends PageQuery {
  @ApiPropertyOptional({ enum: CUSTOMER_INVOICE_STATUSES, enumName: 'CustomerInvoiceStatus' })
  @IsOptional()
  @IsIn(CUSTOMER_INVOICE_STATUSES)
  status?: CustomerInvoiceStatus;
}

export class ReceiptAllocationDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ type: DocumentLinkDto })
  invoice!: DocumentLinkDto;

  @ApiProperty({ format: 'date' })
  allocationDate!: string;

  @ApiProperty()
  amount!: string;

  @ApiProperty()
  withheldAmount!: string;

  @ApiProperty({ type: String, nullable: true })
  withheldNo!: string | null;

  @ApiProperty({ type: DocumentLinkDto })
  journal!: DocumentLinkDto;
}

export class CustomerReceiptDetailDto extends CustomerReceiptRowDto {
  @ApiProperty({ type: String, nullable: true })
  notes!: string | null;

  @ApiProperty({ type: DocumentLinkDto })
  journal!: DocumentLinkDto;

  @ApiProperty({ type: [ReceiptAllocationDto] })
  allocations!: ReceiptAllocationDto[];

  @ApiProperty()
  createdBy!: string;

  @ApiProperty()
  createdAt!: Date;

  @ApiProperty()
  version!: number;

  @ApiProperty({ enum: RECEIPT_COMMANDS, enumName: 'CustomerReceiptCommand', isArray: true })
  commands!: CustomerReceiptCommand[];
}
