import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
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
  emptyToNull,
  IdField,
  IdFilter,
  OptionalId,
  OptionalText,
  PageQuery,
  TextField,
  VersionDto,
} from '../../platform/http/fields.js';
import { PositiveQuantity, StockItemDto } from '../inventory/stock.dto.js';
import { ReferenceDto } from '../master-data/organization.dto.js';

export const INVOICE_KINDS = ['ORDER', 'GENERAL'] as const;
export type InvoiceKind = (typeof INVOICE_KINDS)[number];

export const INVOICE_STATUSES = ['DRAFT', 'SUBMITTED', 'REJECTED', 'POSTED', 'CANCELLED'] as const;
export type InvoiceStatus = (typeof INVOICE_STATUSES)[number];

export const INVOICE_COMMANDS = ['update', 'submit', 'withdraw', 'cancel'] as const;
export type InvoiceCommand = (typeof INVOICE_COMMANDS)[number];

const PRICE = '^\\d{1,12}(\\.\\d{1,6})?$';
const AMOUNT = '^\\d{1,14}(\\.\\d{1,2})?$';

const PriceField = () => (target: object, key: string) => {
  ApiProperty({ pattern: PRICE, example: '1500' })(target, key);
  Matches(new RegExp(PRICE))(target, key);
};

/** Nilai pajak di faktur. Kosong berarti dihitung dari tarifnya. */
export const TaxAmountField = () => (target: object, key: string) => {
  ApiProperty({ type: String, pattern: AMOUNT, nullable: true })(target, key);
  Transform(emptyToNull)(target, key);
  IsOptional()(target, key);
  Matches(new RegExp(AMOUNT))(target, key);
};

export class OrderInvoiceLineInput {
  @IdField()
  receiptId!: string;

  @PositiveQuantity()
  qty!: string;

  @PriceField()
  unitPrice!: string;
}

export class GeneralInvoiceLineInput {
  @IdField()
  accountId!: string;

  @OptionalId()
  departmentId!: string | null;

  @TextField(200)
  description!: string;

  @PositiveQuantity()
  qty!: string;

  @PriceField()
  unitPrice!: string;
}

class InvoiceHeaderDto {
  @IdField()
  vendorId!: string;

  @IdField()
  businessUnitId!: string;

  @TextField(50)
  vendorInvoiceNo!: string;

  @DateField()
  invoiceDate!: string;

  @DateField()
  postingDate!: string;

  @IdField()
  paymentTermId!: string;

  @OptionalId()
  vatRateId!: string | null;

  @TaxAmountField()
  vatAmount!: string | null;

  @OptionalId()
  withholdingRateId!: string | null;

  @TaxAmountField()
  withholdingAmount!: string | null;

  @OptionalText(500)
  notes!: string | null;
}

export class SaveInvoiceDto extends InvoiceHeaderDto {
  @ApiProperty({ type: [OrderInvoiceLineInput], description: 'Untuk faktur atas penerimaan PO' })
  @IsArray()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => OrderInvoiceLineInput)
  receipts!: OrderInvoiceLineInput[];

  @ApiProperty({ type: [GeneralInvoiceLineInput], description: 'Untuk biaya umum tanpa PO' })
  @IsArray()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => GeneralInvoiceLineInput)
  expenses!: GeneralInvoiceLineInput[];
}

export class UpdateInvoiceDto extends SaveInvoiceDto {
  @ApiProperty()
  @IsInt()
  version!: number;
}

export class InvoiceReasonDto extends VersionDto {
  @TextField(500)
  reason!: string;
}

export class UnbilledReceiptDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ type: ReferenceDto })
  vendor!: ReferenceDto;

  @ApiProperty({ type: ReferenceDto })
  businessUnit!: ReferenceDto;

  @ApiProperty({ type: DocumentLinkDto })
  order!: DocumentLinkDto;

  @ApiProperty()
  receiptNo!: string;

  @ApiProperty({ format: 'date' })
  receiptDate!: string;

  @ApiProperty({ description: 'Nomor surat jalan atau berita acara vendor' })
  reference!: string;

  @ApiProperty({ type: StockItemDto })
  item!: StockItemDto;

  @ApiProperty({ description: 'Yang belum difaktur' })
  qty!: string;

  @ApiProperty({ description: 'Harga PO' })
  unitPrice!: string;

  @ApiProperty()
  amount!: string;
}

export class ListUnbilledReceiptsQuery {
  @IdFilter('Hanya vendor ini')
  vendorId?: string;

  @IdFilter('Hanya BU ini')
  businessUnitId?: string;
}

export class InvoiceRowDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  invoiceNo!: string;

  @ApiProperty({ enum: INVOICE_KINDS, enumName: 'InvoiceKind' })
  kind!: InvoiceKind;

  @ApiProperty({ enum: INVOICE_STATUSES, enumName: 'InvoiceStatus' })
  status!: InvoiceStatus;

  @ApiProperty({ type: ReferenceDto })
  vendor!: ReferenceDto;

  @ApiProperty({ type: ReferenceDto })
  businessUnit!: ReferenceDto;

  @ApiProperty()
  vendorInvoiceNo!: string;

  @ApiProperty({ format: 'date' })
  invoiceDate!: string;

  @ApiProperty({ format: 'date' })
  dueDate!: string;

  @ApiProperty({ description: 'Yang harus dibayar' })
  totalAmount!: string;
}

export class InvoicePageDto {
  @ApiProperty({ type: [InvoiceRowDto] })
  items!: InvoiceRowDto[];

  @ApiProperty()
  total!: number;
}

export class ListInvoicesQuery extends PageQuery {
  @ApiPropertyOptional({ enum: INVOICE_STATUSES, enumName: 'InvoiceStatus' })
  @IsOptional()
  @IsIn(INVOICE_STATUSES)
  status?: InvoiceStatus;
}

export class InvoiceTaxDto {
  @ApiProperty({ type: ReferenceDto })
  rate!: ReferenceDto;

  @ApiProperty()
  pct!: string;

  @ApiProperty()
  amount!: string;
}

export class InvoiceLineDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ type: String, format: 'uuid', nullable: true, description: 'Baris penerimaannya' })
  receiptId!: string | null;

  @ApiProperty({ type: DocumentLinkDto, nullable: true })
  order!: DocumentLinkDto | null;

  @ApiProperty({ type: String, nullable: true })
  receiptNo!: string | null;

  @ApiProperty({ type: ReferenceDto, nullable: true, description: 'Akun biaya, untuk biaya umum' })
  account!: ReferenceDto | null;

  @ApiProperty({ type: ReferenceDto, nullable: true })
  department!: ReferenceDto | null;

  @ApiProperty()
  description!: string;

  @ApiProperty({ type: String, nullable: true })
  uom!: string | null;

  @ApiProperty()
  qty!: string;

  @ApiProperty({ type: String, nullable: true, description: 'Yang diterima dan belum difaktur' })
  openQty!: string | null;

  @ApiProperty()
  unitPrice!: string;

  @ApiProperty({ type: String, nullable: true, description: 'Harga PO' })
  orderPrice!: string | null;

  @ApiProperty()
  amount!: string;

  @ApiProperty({ description: 'Nilai faktur dikurangi nilai penerimaannya' })
  variance!: string;
}

export const PAYMENT_STATUSES = [
  'DRAFT',
  'SUBMITTED',
  'REJECTED',
  'APPROVED',
  'PAID',
  'CANCELLED',
] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const SETTLEMENT_KINDS = ['PAYMENT', 'ADVANCE'] as const;

export class InvoiceBalanceDto {
  @ApiProperty()
  paid!: string;

  @ApiProperty({ description: 'Dipotong dari uang muka' })
  applied!: string;

  @ApiProperty({ description: 'Sudah diajukan untuk dibayar, dan uangnya belum keluar' })
  pending!: string;

  @ApiProperty()
  outstanding!: string;
}

export class InvoicePaymentDto {
  @ApiProperty({ format: 'uuid', description: 'Id potongan, bila dari uang muka' })
  id!: string;

  @ApiProperty({ enum: SETTLEMENT_KINDS, enumName: 'SettlementKind' })
  kind!: (typeof SETTLEMENT_KINDS)[number];

  @ApiProperty({ type: DocumentLinkDto })
  payment!: DocumentLinkDto;

  @ApiProperty({ enum: PAYMENT_STATUSES, enumName: 'PaymentStatus' })
  status!: PaymentStatus;

  @ApiProperty({ type: String, format: 'date', nullable: true })
  date!: string | null;

  @ApiProperty()
  amount!: string;
}

export class InvoiceDetailDto extends InvoiceRowDto {
  @ApiProperty({ format: 'date' })
  postingDate!: string;

  @ApiProperty({ type: ReferenceDto })
  paymentTerm!: ReferenceDto;

  @ApiProperty()
  netAmount!: string;

  @ApiProperty({ type: InvoiceTaxDto, nullable: true })
  vat!: InvoiceTaxDto | null;

  @ApiProperty({ type: InvoiceTaxDto, nullable: true })
  withholding!: InvoiceTaxDto | null;

  @ApiProperty({ type: String, nullable: true })
  notes!: string | null;

  @ApiProperty({ type: [InvoiceLineDto] })
  lines!: InvoiceLineDto[];

  @ApiProperty({
    type: InvoiceBalanceDto,
    nullable: true,
    description: 'Null bila belum dibukukan',
  })
  balance!: InvoiceBalanceDto | null;

  @ApiProperty({ type: [InvoicePaymentDto] })
  payments!: InvoicePaymentDto[];

  @ApiProperty({ type: DocumentLinkDto, nullable: true })
  journal!: DocumentLinkDto | null;

  @ApiProperty()
  createdBy!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: Date;

  @ApiProperty()
  version!: number;

  @ApiProperty({ enum: INVOICE_COMMANDS, enumName: 'InvoiceCommand', isArray: true })
  commands!: InvoiceCommand[];

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  decidableStepId!: string | null;

  @ApiProperty({ type: [ApprovalHistoryDto] })
  approvals!: ApprovalHistoryDto[];
}
