import { ApiProperty } from '@nestjs/swagger';
import { DateFilter, IdFilter, PageQuery } from '../../platform/http/fields.js';
import { COLUMN_TYPES, type ColumnType } from './report-definitions.js';

export class ReportSummaryDto {
  @ApiProperty()
  key!: string;

  @ApiProperty()
  title!: string;

  @ApiProperty()
  description!: string;
}

export class ReportColumnDto {
  @ApiProperty()
  label!: string;

  @ApiProperty({ enum: COLUMN_TYPES, enumName: 'ReportColumnType' })
  type!: ColumnType;
}

export class ReportDto extends ReportSummaryDto {
  @ApiProperty({ type: String, format: 'date-time', description: 'Waktu data dibaca' })
  asOf!: Date;

  @ApiProperty({ type: [String], description: 'BU yang datanya termasuk' })
  businessUnits!: string[];

  @ApiProperty({ description: 'Bisa disaring menurut tanggal' })
  hasPeriod!: boolean;

  @ApiProperty({ description: 'Bisa disaring menurut BU' })
  hasUnits!: boolean;

  @ApiProperty({ type: [ReportColumnDto] })
  columns!: ReportColumnDto[];

  @ApiProperty({
    type: 'array',
    items: { type: 'array', items: { type: 'string', nullable: true } },
    description: 'Isi menurut urutan kolom. Angka sebagai teks desimal, tanggal YYYY-MM-DD.',
  })
  rows!: (string | null)[][];

  @ApiProperty({
    type: 'array',
    items: { type: 'string', nullable: true },
    description: 'Jumlah seluruh hasil filter; null untuk kolom yang tidak dijumlahkan',
  })
  totals!: (string | null)[];

  @ApiProperty()
  total!: number;
}

export class ReportQuery extends PageQuery {
  @IdFilter('Hanya BU ini')
  businessUnitId?: string;

  @DateFilter('Mulai tanggal')
  from?: string;

  @DateFilter('Sampai tanggal')
  to?: string;
}
