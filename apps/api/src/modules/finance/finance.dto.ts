import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsInt, IsOptional, Max, Min } from 'class-validator';
import {
  CodeField,
  CodePattern,
  DateFilter,
  IdField,
  IdFilter,
  MasterQuery,
  OptionalId,
  OptionalText,
  PageQuery,
  PercentField,
  TextField,
  VersionDto,
} from '../../platform/http/fields.js';
import { SOURCE_PAGES, type SourcePage } from './journal-sources.js';
import { MasterDto, ReferenceDto, UpdateNameDto } from '../master-data/organization.dto.js';

// Akun

export const ACCOUNT_TYPES = ['ASSET', 'LIABILITY', 'EQUITY', 'REVENUE', 'EXPENSE'] as const;
export type AccountType = (typeof ACCOUNT_TYPES)[number];

/** Biaya yang diserap ke Job dan proyek lewat tarif per jam. */
export const COST_POOLS = ['MACHINE', 'LABOUR', 'OVERHEAD'] as const;
export type CostPool = (typeof COST_POOLS)[number];

const CostPoolField = () => (target: object, key: string) => {
  ApiPropertyOptional({
    enum: COST_POOLS,
    enumName: 'CostPool',
    nullable: true,
    description: 'Hanya akun beban. Isinya dibagi ke Job dan proyek tiap akhir bulan',
  })(target, key);
  IsOptional()(target, key);
  IsIn(COST_POOLS)(target, key);
};

/** Kelompok akun neraca di laporan arus kas. */
export const CASH_FLOW_GROUPS = ['OPERATING', 'INVESTING', 'FINANCING'] as const;
export type CashFlowGroup = (typeof CASH_FLOW_GROUPS)[number];

const CashFlowField = () => (target: object, key: string) => {
  ApiPropertyOptional({
    enum: CASH_FLOW_GROUPS,
    enumName: 'CashFlowGroup',
    nullable: true,
    description: 'Hanya akun neraca. Kosong berarti ekuitas pendanaan, selain itu operasi',
  })(target, key);
  IsOptional()(target, key);
  IsIn(CASH_FLOW_GROUPS)(target, key);
};

export class AccountDto extends MasterDto {
  @ApiProperty({ enum: ACCOUNT_TYPES, enumName: 'AccountType' })
  type!: AccountType;

  @ApiProperty({ enum: COST_POOLS, enumName: 'CostPool', nullable: true })
  costPool!: CostPool | null;

  @ApiProperty({ enum: CASH_FLOW_GROUPS, enumName: 'CashFlowGroup', nullable: true })
  cashFlow!: CashFlowGroup | null;
}

export class AccountPageDto {
  @ApiProperty({ type: [AccountDto] })
  items!: AccountDto[];

  @ApiProperty()
  total!: number;
}

export class ListAccountsQuery extends MasterQuery {
  @ApiPropertyOptional({ enum: ACCOUNT_TYPES, enumName: 'AccountType' })
  @IsOptional()
  @IsIn(ACCOUNT_TYPES)
  type?: AccountType;
}

export class CreateAccountDto {
  @CodePattern('^[A-Z0-9][A-Z0-9.-]{0,19}$')
  code!: string;

  @TextField()
  name!: string;

  @ApiProperty({ enum: ACCOUNT_TYPES, enumName: 'AccountType' })
  @IsIn(ACCOUNT_TYPES)
  type!: AccountType;

  @CostPoolField()
  costPool?: CostPool | null;

  @CashFlowField()
  cashFlow?: CashFlowGroup | null;
}

export class UpdateAccountDto extends UpdateNameDto {
  @CashFlowField()
  cashFlow?: CashFlowGroup | null;

  @CostPoolField()
  costPool?: CostPool | null;
}

// Periode

export const PERIOD_STATUSES = ['OPEN', 'CLOSED'] as const;
export type PeriodStatus = (typeof PERIOD_STATUSES)[number];

export class FiscalPeriodDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'date', description: 'Tanggal 1 bulan itu' })
  month!: string;

  @ApiProperty({ enum: PERIOD_STATUSES, enumName: 'PeriodStatus' })
  status!: PeriodStatus;

  @ApiProperty()
  journalCount!: number;

  @ApiProperty({ description: 'Bulannya sudah lewat dan semua periode sebelumnya sudah ditutup' })
  canClose!: boolean;

  @ApiProperty({ description: 'Periode tertutup yang paling akhir' })
  canReopen!: boolean;
}

export class CreateFiscalYearDto {
  @ApiProperty({ minimum: 2020, maximum: 2100 })
  @IsInt()
  @Min(2020)
  @Max(2100)
  year!: number;
}

export class ReopenPeriodDto {
  @TextField(500)
  reason!: string;
}

// Aturan posting

/**
 * Kegunaan akun di jurnal stok. `INVENTORY` adalah akun persediaannya, yang lain akun lawannya
 * untuk setiap jenis transaksi.
 */
export const POSTING_PURPOSES = [
  'INVENTORY',
  'RECEIPT',
  'WIP',
  'MACHINE_ABSORBED',
  'LABOUR_ABSORBED',
  'OVERHEAD_ABSORBED',
  'PROJECT_COST',
  'COGS',
  'REVENUE',
  'UNBILLED',
  'ISSUE',
  'MISC_IN',
  'MISC_OUT',
  'COUNT_ADJ_IN',
  'COUNT_ADJ_OUT',
  'COST_VARIANCE',
  'PAYABLE',
  'VENDOR_ADVANCE',
  'RECEIVABLE',
  'RETENTION',
  'CONTRACT_BALANCE',
  'CUSTOMER_ADVANCE',
  'SALES_RETURN',
  'PROJECT_LOSS',
  'LOSS_PROVISION',
  'RETAINED_EARNINGS',
] as const;

/** Akunnya satu per BU, tanpa kategori item. */
export const JOB_PURPOSES: readonly string[] = [
  'WIP',
  'MACHINE_ABSORBED',
  'LABOUR_ABSORBED',
  'OVERHEAD_ABSORBED',
  'PROJECT_COST',
  'PAYABLE',
  'VENDOR_ADVANCE',
  'RECEIVABLE',
  'RETENTION',
  'CONTRACT_BALANCE',
  'CUSTOMER_ADVANCE',
  'SALES_RETURN',
  'PROJECT_LOSS',
  'LOSS_PROVISION',
  'RETAINED_EARNINGS',
];
export type PostingPurpose = (typeof POSTING_PURPOSES)[number];

export class PostingRuleDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ enum: POSTING_PURPOSES, enumName: 'PostingPurpose' })
  purpose!: PostingPurpose;

  @ApiProperty({ type: ReferenceDto, nullable: true, description: 'Null berarti semua alasan' })
  reasonCode!: ReferenceDto | null;

  @ApiProperty({ type: ReferenceDto, nullable: true, description: 'Null berarti semua kategori' })
  itemCategory!: ReferenceDto | null;

  @ApiProperty({ type: ReferenceDto, nullable: true, description: 'Null berarti semua BU' })
  businessUnit!: ReferenceDto | null;

  @ApiProperty({ type: ReferenceDto })
  account!: ReferenceDto;

  @ApiProperty()
  active!: boolean;

  @ApiProperty()
  version!: number;
}

export class PostingRulePageDto {
  @ApiProperty({ type: [PostingRuleDto] })
  items!: PostingRuleDto[];

  @ApiProperty()
  total!: number;
}

export class ListPostingRulesQuery extends MasterQuery {
  @ApiPropertyOptional({ enum: POSTING_PURPOSES, enumName: 'PostingPurpose' })
  @IsOptional()
  @IsIn(POSTING_PURPOSES)
  purpose?: PostingPurpose;
}

export class CreatePostingRuleDto {
  @ApiProperty({ enum: POSTING_PURPOSES, enumName: 'PostingPurpose' })
  @IsIn(POSTING_PURPOSES)
  purpose!: PostingPurpose;

  @OptionalId()
  reasonCodeId!: string | null;

  @OptionalId()
  itemCategoryId!: string | null;

  @OptionalId()
  businessUnitId!: string | null;

  @IdField()
  accountId!: string;
}

export class UpdatePostingRuleDto extends VersionDto {
  @IdField()
  accountId!: string;
}

// Pajak

/** PPN masukan dan keluaran, PPh yang dipotong dari vendor, dan PPh yang dipotong customer. */
export const TAX_KINDS = ['VAT_INPUT', 'VAT_OUTPUT', 'WITHHOLDING', 'WITHHELD'] as const;
export type TaxKind = (typeof TAX_KINDS)[number];

export class TaxRateDto extends MasterDto {
  @ApiProperty({ enum: TAX_KINDS, enumName: 'TaxKind' })
  kind!: TaxKind;

  @ApiProperty({ description: 'Persen dari dasar pengenaan pajak' })
  rate!: string;

  @ApiProperty({ type: ReferenceDto })
  account!: ReferenceDto;
}

export class TaxRatePageDto {
  @ApiProperty({ type: [TaxRateDto] })
  items!: TaxRateDto[];

  @ApiProperty()
  total!: number;
}

export class ListTaxRatesQuery extends MasterQuery {
  @ApiPropertyOptional({ enum: TAX_KINDS, enumName: 'TaxKind' })
  @IsOptional()
  @IsIn(TAX_KINDS)
  kind?: TaxKind;
}

export class CreateTaxRateDto {
  @CodeField(20)
  code!: string;

  @TextField()
  name!: string;

  @ApiProperty({ enum: TAX_KINDS, enumName: 'TaxKind' })
  @IsIn(TAX_KINDS)
  kind!: TaxKind;

  @PercentField()
  rate!: string;

  @IdField()
  accountId!: string;
}

// Rekening bank dan kas

export class BankAccountDto extends MasterDto {
  @ApiProperty({ type: String, nullable: true })
  bankName!: string | null;

  @ApiProperty({ type: String, nullable: true })
  accountNo!: string | null;

  @ApiProperty({ type: ReferenceDto })
  account!: ReferenceDto;
}

export class BankAccountPageDto {
  @ApiProperty({ type: [BankAccountDto] })
  items!: BankAccountDto[];

  @ApiProperty()
  total!: number;
}

class BankAccountContentDto {
  @TextField()
  name!: string;

  @OptionalText(100)
  bankName!: string | null;

  @OptionalText(40)
  accountNo!: string | null;
}

export class CreateBankAccountDto extends BankAccountContentDto {
  @CodeField(20)
  code!: string;

  @IdField()
  accountId!: string;
}

export class UpdateBankAccountDto extends BankAccountContentDto {
  @ApiProperty()
  @IsInt()
  version!: number;
}

// Jurnal

export class JournalRowDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  journalNo!: string;

  @ApiProperty({ format: 'date' })
  journalDate!: string;

  @ApiProperty()
  description!: string;

  @ApiProperty({ type: ReferenceDto })
  businessUnit!: ReferenceDto;

  @ApiProperty()
  total!: string;

  @ApiProperty()
  sourceType!: string;

  @ApiProperty({ format: 'uuid' })
  sourceId!: string;
}

export class JournalPageDto {
  @ApiProperty({ type: [JournalRowDto] })
  items!: JournalRowDto[];

  @ApiProperty()
  total!: number;
}

export class JournalLineDto {
  @ApiProperty({ type: ReferenceDto })
  account!: ReferenceDto;

  @ApiProperty({ type: ReferenceDto })
  businessUnit!: ReferenceDto;

  @ApiProperty({ type: ReferenceDto, nullable: true })
  department!: ReferenceDto | null;

  @ApiProperty({ type: String, nullable: true })
  jobNo!: string | null;

  @ApiProperty()
  debit!: string;

  @ApiProperty()
  credit!: string;
}

export class JournalLinkDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  journalNo!: string;
}

export class JournalSourceDto {
  @ApiProperty({ enum: SOURCE_PAGES, enumName: 'SourcePage' })
  page!: SourcePage;

  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  docNo!: string;
}

export class JournalDetailDto extends JournalRowDto {
  @ApiProperty({
    type: JournalSourceDto,
    nullable: true,
    description: 'Dokumen asalnya, bila punya halaman sendiri',
  })
  source!: JournalSourceDto | null;

  @ApiProperty()
  createdBy!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: Date;

  @ApiProperty({ type: JournalLinkDto, nullable: true, description: 'Jurnal yang dibalik' })
  reverses!: JournalLinkDto | null;

  @ApiProperty({ type: JournalLinkDto, nullable: true, description: 'Jurnal pembaliknya' })
  reversedBy!: JournalLinkDto | null;

  @ApiProperty({ type: [JournalLineDto] })
  lines!: JournalLineDto[];
}

export class ListJournalsQuery extends PageQuery {
  @DateFilter('Tanggal jurnal mulai')
  from?: string;

  @DateFilter('Tanggal jurnal sampai')
  to?: string;

  @IdFilter('Hanya BU ini')
  businessUnitId?: string;
}
