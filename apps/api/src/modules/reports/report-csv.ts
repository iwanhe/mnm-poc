import type { ReportDto, ReportQuery } from './reports.dto.js';

const dateTime = new Intl.DateTimeFormat('id-ID', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Asia/Jakarta',
});

/**
 * CSV untuk Excel berbahasa Indonesia: pemisah titik koma, desimal koma, dan BOM supaya huruf
 * non-ASCII terbaca benar. Keterangan laporan ditulis di atas tabelnya.
 */
export function toCsv(
  {
    title,
    asOf,
    businessUnits,
    columns,
    rows,
    totals,
  }: Pick<ReportDto, 'title' | 'asOf' | 'businessUnits' | 'columns' | 'rows' | 'totals'>,
  { search, from, to }: Pick<ReportQuery, 'search' | 'from' | 'to'>,
): string {
  const lines: string[][] = [
    [text(title)],
    ['Waktu data', `${dateTime.format(asOf)} WIB`],
    ['Business Unit', text(businessUnits.join(', '))],
    ...(search ? [['Pencarian', text(search)]] : []),
    ...(from || to ? [['Periode', `${from ?? 'awal'} s.d. ${to ?? 'sekarang'}`]] : []),
    [],
    columns.map(({ label }) => label),
    ...rows.map((row) => row.map((cell, index) => format(cell, columns[index]!.type))),
    ...(totals.some((total) => total !== null)
      ? [totals.map((total, index) => (index === 0 ? 'Jumlah' : format(total, 'money')))]
      : []),
  ];
  return `\uFEFF${lines.map((line) => line.map(quote).join(';')).join('\r\n')}\r\n`;
}

function format(cell: string | null, type: ReportDto['columns'][number]['type']): string {
  if (cell === null) return '';
  return type === 'number' || type === 'money' ? cell.replace('.', ',') : text(cell);
}

/** Teks yang diawali tanda ini dijalankan Excel sebagai rumus, padahal isinya diketik user. */
const text = (value: string) => (/^[=+\-@\t\r]/.test(value) ? `'${value}` : value);

const quote = (value: string) =>
  /[";\r\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
