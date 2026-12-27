import { describe, expect, it } from 'vitest';
import { readStatement } from './bank-statement-csv.js';

const read = (text: string) => readStatement(Buffer.from(text));
const code = (text: string | Buffer | undefined) => {
  try {
    readStatement(typeof text === 'string' ? Buffer.from(text) : text);
    return 'ok';
  } catch (error) {
    const { code, message } = (error as { response: { code: string; message: string } }).response;
    return code === 'ROW_INVALID' ? message : code;
  }
};
const HEADER = 'Tanggal;Keterangan;Referensi;Keluar;Masuk;Saldo\n';

describe('mutasi bank', () => {
  it('membaca gaya Indonesia dan Inggris', () => {
    expect(
      read(`\uFEFF${HEADER}31/12/2026;"TRF; PT ""A""";R-1;;1.500.000,50;2.000.000,5\r\n\r\n`),
    ).toMatchObject([
      {
        txnDate: '2026-12-31',
        description: 'TRF; PT "A"',
        reference: 'R-1',
        amount: '1500000.50',
        balance: '2000000.50',
      },
    ]);
    expect(
      read('date,description,debit,credit\n2026-12-01,Fee,"1,234.5",\n2/12/2026,Bunga,0,7'),
    ).toMatchObject([
      { txnDate: '2026-12-01', amount: '-1234.50', reference: null, balance: null },
      { txnDate: '2026-12-02', amount: '7.00' },
    ]);
  });

  it.each([
    ['1.234', '1234.00'],
    ['1,234', '1234.00'],
    ['12,34', '12.34'],
    ['1234567', '1234567.00'],
    ['Rp 1.000', '1000.00'],
    ['0012', '12.00'],
    ['1234.5', '1234.50'],
  ])('angka %s', (text, amount) => {
    expect(read(`tanggal;keterangan;keluar;masuk\n2026-12-01;x;;${text}`)[0]!.amount).toBe(amount);
  });

  it.each(['1.234.56', '1.23.456', 'abc', '1.2345', '1,234,56', '1.234.567.890.123.456'])(
    'angka %s ditolak',
    (text) => {
      expect(code(`tanggal;keterangan;keluar;masuk\n2026-12-01;x;;${text}`)).toBe(
        'Baris 2: angkanya tidak terbaca',
      );
    },
  );

  it('berkas dan baris yang salah ditolak dengan nomor barisnya', () => {
    expect(code(undefined)).toBe('FILE_REQUIRED');
    expect(code(Buffer.from([80, 75, 0, 1]))).toBe('FILE_TYPE');
    expect(code('a;b\n1;2')).toBe('COLUMNS_MISSING');
    expect(code(HEADER)).toBe('FILE_EMPTY');
    expect(code(`${HEADER}31/02/2026;x;;1;;`)).toMatch(/^Baris 2: tanggal/);
    expect(code(`${HEADER}01/02/2026;x;;1;;\n2026-12-01;x;;1;2;`)).toMatch(/^Baris 3: isi salah/);
    expect(code(`${HEADER}01/02/2026;x;;;;`)).toMatch(/^Baris 2: isi salah/);
    expect(code(`${HEADER}01/02/2026;x;;1;;y`)).toMatch(/^Baris 2: saldonya/);
  });

  it('yang terbaru di atas dibalik urutannya', () => {
    const rows = read(`${HEADER}2026-12-02;B;;;1;\n2026-12-01;A;;;1;`);
    expect(rows.map(({ description }) => description)).toEqual(['A', 'B']);
  });

  it('baris yang sama punya kunci yang sama di berkas lain, tetapi yang kembar tetap dua', () => {
    const row = '2026-12-01;Biaya;;10;;\n';
    const [one, two] = read(HEADER + row + row);
    expect(one!.rowKey).not.toBe(two!.rowKey);
    expect(read(`${HEADER}2026-11-01;Lain;;1;;\n${row}`)[1]!.rowKey).toBe(one!.rowKey);
  });
});
