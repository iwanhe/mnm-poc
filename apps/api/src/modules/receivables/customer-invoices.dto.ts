import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsIn,
  IsOptional,
  IsUUID,
} from 'class-validator';
import { DocumentLinkDto } from '../../platform/documents/document-link.dto.js';
import {
  DateField,
  IdField,
  OptionalId,
  OptionalText,
  PageQuery,
  TextField,
  VersionDto,
} from '../../platform/http/fields.js';
import { ReferenceDto } from '../master-data/organization.dto.js';
import { InvoiceTaxDto, TaxAmountField } from '../payables/vendor-invoices.dto.js';

export const BILLING_KINDS = ['DELIVERY', 'PROGRESS', 'RETENTION'] as const;
export type BillingKind = (typeof BILLING_KINDS)[number];

export const CUSTOMER_INVOICE_STATUSES = ['POSTED', 'CANCELLED'] as const;
export type CustomerInvoiceStatus = (typeof CUSTOMER_INVOICE_STATUSES)[number];

export const CUSTOMER_INVOICE_COMMANDS = ['update', 'credit', 'cancel'] as const;
export type CustomerInvoiceCommand = (typeof CUSTOMER_INVOICE_COMMANDS)[number];

const KindProperty = () =>
  ApiProperty({
    enum: BILLING_KINDS,
    enumName: 'BillingKind',
    description: 'Surat jalan, klaim progres, atau retensi',
  });

export class BillableDocumentDto {
  @KindProperty()
  kind!: BillingKind;

  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  docNo!: string;

  @ApiProperty({ format: 'date' })
  docDate!: string;

  @ApiProperty({ type: String, format: 'date', nullable: true, description: 'Null: belum bisa' })
  billableFrom!: string | null;

  @ApiProperty({ type: ReferenceDto })
  customer!: ReferenceDto;

  @ApiProperty({ type: ReferenceDto })
  businessUnit!: ReferenceDto;

  @ApiProperty({ type: DocumentLinkDto, description: 'Sales Order atau proyeknya' })
  contract!: DocumentLinkDto;

  @ApiProperty({ description: 'Nomor PO atau kontrak dari customer' })
  reference!: string;

  @ApiProperty({ format: 'uuid' })
  paymentTermId!: string;

  @ApiProperty({ description: 'Yang ditagih, tanpa PPN dan retensi' })
  amount!: string;

  @ApiProperty()
  retentionAmount!: string;
}

export class CreateCustomerInvoiceDto {
  @KindProperty()
  @IsIn(BILLING_KINDS)
  kind!: BillingKind;

  @ApiProperty({ type: [String], format: 'uuid', description: 'Satu customer, BU, dan proyek' })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ArrayUnique()
  @IsUUID(undefined, { each: true })
  sourceIds!: string[];

  @DateField()
  invoiceDate!: string;

  @IdField()
  paymentTermId!: string;

  @OptionalText(50)
  taxInvoiceNo!: string | null;

  @OptionalId()
  vatRateId!: string | null;

  @TaxAmountField()
  vatAmount!: string | null;

  @OptionalText(500)
  notes!: string | null;
}

export class UpdateCustomerInvoiceDto extends VersionDto {
  @OptionalText(50)
  taxInvoiceNo!: string | null;

  @OptionalText(500)
  notes!: string | null;
}

export class CancelCustomerInvoiceDto extends VersionDto {
  @TextField(500)
  reason!: string;
}

export class CustomerInvoiceRowDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  invoiceNo!: string;

  @KindProperty()
  kind!: BillingKind;

  @ApiProperty({ enum: CUSTOMER_INVOICE_STATUSES, enumName: 'CustomerInvoiceStatus' })
  status!: CustomerInvoiceStatus;

  @ApiProperty({ type: ReferenceDto })
  customer!: ReferenceDto;

  @ApiProperty({ type: ReferenceDto })
  businessUnit!: ReferenceDto;

  @ApiProperty({ type: String, nullable: true })
  taxInvoiceNo!: string | null;

  @ApiProperty({ format: 'date' })
  invoiceDate!: string;

  @ApiProperty({ format: 'date' })
  dueDate!: string;

  @ApiProperty({ description: 'Yang harus dibayar customer' })
  totalAmount!: string;
}

export class CustomerInvoicePageDto {
  @ApiProperty({ type: [CustomerInvoiceRowDto] })
  items!: CustomerInvoiceRowDto[];

  @ApiProperty()
  total!: number;
}

export class ListCustomerInvoicesQuery extends PageQuery {
  @ApiPropertyOptional({ enum: CUSTOMER_INVOICE_STATUSES, enumName: 'CustomerInvoiceStatus' })
  @IsOptional()
  @IsIn(CUSTOMER_INVOICE_STATUSES)
  status?: CustomerInvoiceStatus;
}

export class CustomerInvoiceLineDto {
  @ApiProperty({ type: DocumentLinkDto, description: 'Surat jalan, klaim, atau faktur asalnya' })
  source!: DocumentLinkDto;

  @ApiProperty()
  description!: string;

  @ApiProperty({ type: String, nullable: true })
  qty!: string | null;

  @ApiProperty({ type: String, nullable: true })
  uom!: string | null;

  @ApiProperty({ type: String, nullable: true })
  unitPrice!: string | null;

  @ApiProperty()
  amount!: string;

  @ApiProperty()
  retentionAmount!: string;
}

export class InvoiceReceiptDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ type: DocumentLinkDto })
  receipt!: DocumentLinkDto;

  @ApiProperty({ format: 'date' })
  date!: string;

  @ApiProperty()
  amount!: string;

  @ApiProperty({ description: 'PPh yang dipotong customer' })
  withheldAmount!: string;
}

export const CREDIT_NOTE_STATUSES = ['SUBMITTED', 'POSTED', 'REJECTED', 'CANCELLED'] as const;
export type CreditNoteStatus = (typeof CREDIT_NOTE_STATUSES)[number];

export class InvoiceCreditDto {
  @ApiProperty({ type: DocumentLinkDto })
  note!: DocumentLinkDto;

  @ApiProperty({ enum: CREDIT_NOTE_STATUSES, enumName: 'CreditNoteStatus' })
  status!: CreditNoteStatus;

  @ApiProperty({ format: 'date' })
  date!: string;

  @ApiProperty()
  amount!: string;
}

export class CustomerInvoiceDetailDto extends CustomerInvoiceRowDto {
  @ApiProperty({ type: DocumentLinkDto, nullable: true })
  project!: DocumentLinkDto | null;

  @ApiProperty({ type: ReferenceDto })
  paymentTerm!: ReferenceDto;

  @ApiProperty()
  netAmount!: string;

  @ApiProperty({ type: InvoiceTaxDto, nullable: true })
  vat!: InvoiceTaxDto | null;

  @ApiProperty({ description: 'Ditahan customer sampai masa pemeliharaannya selesai' })
  retentionAmount!: string;

  @ApiProperty({ type: String, nullable: true, description: 'Null bila dibatalkan' })
  outstanding!: string | null;

  @ApiProperty({ type: [InvoiceReceiptDto] })
  receipts!: InvoiceReceiptDto[];

  @ApiProperty({
    type: [InvoiceCreditDto],
    description: 'Nota kredit yang berlaku atau menunggu keputusan',
  })
  credits!: InvoiceCreditDto[];

  @ApiProperty({ type: String, nullable: true })
  notes!: string | null;

  @ApiProperty({ type: DocumentLinkDto })
  journal!: DocumentLinkDto;

  @ApiProperty({ type: [CustomerInvoiceLineDto] })
  lines!: CustomerInvoiceLineDto[];

  @ApiProperty()
  createdBy!: string;

  @ApiProperty()
  createdAt!: Date;

  @ApiProperty()
  version!: number;

  @ApiProperty({
    enum: CUSTOMER_INVOICE_COMMANDS,
    enumName: 'CustomerInvoiceCommand',
    isArray: true,
  })
  commands!: CustomerInvoiceCommand[];
}
