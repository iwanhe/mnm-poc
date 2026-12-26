import { describe, expect, it } from 'vitest';
import {
  formatDate,
  formatDateTime,
  formatDecimal,
  formatRupiah,
  parseDecimal,
  subtractDecimal,
  today,
} from './format';

// Intl memakai spasi khusus di beberapa tempat.
const plain = (text: string) => text.replace(/\s/g, ' ');

describe('format', () => {
  it('menampilkan waktu dalam WIB, tanggal apa adanya', () => {
    expect(plain(formatDateTime('2026-12-31T18:30:00Z'))).toBe('1 Jan 2027, 01.30 WIB');
    expect(formatDate('2026-12-31')).toBe('31 Des 2026');
    expect(today()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it.each([
    ['500', '500'],
    ['1.000', '1000'],
    ['1.234.567,89', '1234567.89'],
    ['0,002', '0.002'],
    ['0.5', null],
    ['1,000.5', null],
    ['12.34', null],
    ['-1', null],
    ['', null],
  ])('parseDecimal %s -> %s', (text, expected) => {
    expect(parseDecimal(text)).toBe(expected);
    if (expected) expect(parseDecimal(formatDecimal(expected))).toBe(expected);
  });

  it('tidak membulatkan nilai besar', () => {
    expect(plain(formatRupiah('123456789012345678.91'))).toBe('Rp 123.456.789.012.345.678,91');
    expect(plain(formatRupiah('7400000.00'))).toBe('Rp 7.400.000');
  });
});

describe('subtractDecimal', () => {
  it.each([
    ['10', '4', '6'],
    ['0.3', '0.1', '0.2'],
    ['10', '10', '0'],
    ['1', '1.5', '-0.5'],
    ['100000000000.000001', '0.000001', '100000000000'],
  ])('%s - %s = %s', (a, b, expected) => {
    expect(subtractDecimal(a, b)).toBe(expected);
  });
});
