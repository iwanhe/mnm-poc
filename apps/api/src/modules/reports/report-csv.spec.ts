import { describe, expect, it } from 'vitest';
import { toCsv } from './report-csv.js';

const report = {
  key: 'x',
  title: 'Nilai Persediaan',
  description: '',
  asOf: new Date('2026-12-27T17:30:00Z'),
  businessUnits: ['Lem', 'Printing'],
  hasPeriod: true,
  hasUnits: true,
  columns: [
    { label: 'Item', type: 'text' as const },
    { label: 'Nilai', type: 'money' as const },
  ],
  rows: [
    ['Kertas; "A3"', '-1234.5'],
    ['=1+1', null],
  ],
  totals: [null, '-1234.5'],
  total: 2,
};

describe('ekspor CSV', () => {
  it('memuat keterangan, angka berkoma, dan teks yang aman dibuka di Excel', () => {
    expect(toCsv(report, { search: '@x', from: '2026-01-01' })).toBe(
      '\uFEFF' +
        [
          'Nilai Persediaan',
          'Waktu data;28 Des 2026, 00.30 WIB',
          'Business Unit;Lem, Printing',
          "Pencarian;'@x",
          'Periode;2026-01-01 s.d. sekarang',
          '',
          'Item;Nilai',
          '"Kertas; ""A3""";-1234,5',
          "'=1+1;",
          'Jumlah;-1234,5',
          '',
        ].join('\r\n'),
    );
  });

  it('tanpa filter dan tanpa kolom jumlah, barisnya tidak ditulis', () => {
    const csv = toCsv({ ...report, totals: [null, null] }, {});
    expect(csv).not.toMatch(/Pencarian|Periode|Jumlah/);
  });
});
