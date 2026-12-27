import { ApiProperty } from '@nestjs/swagger';
import { DateFilter, IdField, IdFilter, PageQuery } from '../../platform/http/fields.js';
import { ReferenceDto } from '../master-data/organization.dto.js';

export const STATEMENT_KEYS = ['neraca-saldo', 'laba-rugi', 'neraca', 'arus-kas'] as const;
export type StatementKey = (typeof STATEMENT_KEYS)[number];

export class StatementQuery {
  @DateFilter('Default awal tahun. Tidak dipakai neraca')
  from?: string;

  @DateFilter('Default hari ini')
  to?: string;

  @IdFilter('Business Unit')
  businessUnitId?: string;
}

/** Judul kelompok, isi, atau jumlah. */
export const STATEMENT_ROW_KINDS = ['SECTION', 'LINE', 'TOTAL'] as const;
export type StatementRowKind = (typeof STATEMENT_ROW_KINDS)[number];

export class StatementRowDto {
  @ApiProperty({ enum: STATEMENT_ROW_KINDS, enumName: 'StatementRowKind' })
  kind!: StatementRowKind;

  @ApiProperty()
  label!: string;

  @ApiProperty({ type: String, format: 'uuid', nullable: true, description: 'Untuk buku besarnya' })
  accountId!: string | null;

  @ApiProperty({ type: [String], description: 'Sebanyak kolomnya. Kosong untuk judul kelompok' })
  amounts!: string[];
}

export class StatementDto {
  @ApiProperty({ enum: STATEMENT_KEYS, enumName: 'StatementKey' })
  key!: StatementKey;

  @ApiProperty()
  title!: string;

  @ApiProperty({ type: String, format: 'date', nullable: true })
  from!: string | null;

  @ApiProperty({ format: 'date' })
  to!: string;

  @ApiProperty()
  asOf!: Date;

  @ApiProperty({ type: [String] })
  businessUnits!: string[];

  @ApiProperty({ type: [String] })
  columns!: string[];

  @ApiProperty({ type: [StatementRowDto] })
  rows!: StatementRowDto[];
}

export class LedgerQuery extends PageQuery {
  @IdField()
  accountId!: string;

  @DateFilter('Dari tanggal')
  from?: string;

  @DateFilter('Sampai tanggal')
  to?: string;

  @IdFilter('Business Unit')
  businessUnitId?: string;
}

export class LedgerEntryDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  journalId!: string;

  @ApiProperty()
  journalNo!: string;

  @ApiProperty({ format: 'date' })
  journalDate!: string;

  @ApiProperty()
  description!: string;

  @ApiProperty()
  businessUnit!: string;

  @ApiProperty()
  debit!: string;

  @ApiProperty()
  credit!: string;

  @ApiProperty({ description: 'Saldo debit setelah baris ini' })
  balance!: string;
}

export class LedgerDto {
  @ApiProperty({ type: ReferenceDto })
  account!: ReferenceDto;

  @ApiProperty({ description: 'Saldo debit sebelum tanggal awal' })
  opening!: string;

  @ApiProperty()
  closing!: string;

  @ApiProperty({ type: [LedgerEntryDto] })
  items!: LedgerEntryDto[];

  @ApiProperty()
  total!: number;
}
