import { describe, expect, it } from 'vitest';
import { formatDate, formatDateTime, formatRupiah, today } from './format';

// Intl memakai spasi khusus di beberapa tempat.
const plain = (text: string) => text.replace(/\s/g, ' ');

describe('format', () => {
  it('menampilkan waktu dalam WIB, tanggal apa adanya', () => {
    expect(plain(formatDateTime('2026-12-31T18:30:00Z'))).toBe('1 Jan 2027, 01.30 WIB');
    expect(formatDate('2026-12-31')).toBe('31 Des 2026');
    expect(today()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('tidak membulatkan nilai besar', () => {
    expect(plain(formatRupiah('123456789012345678.91'))).toBe('Rp 123.456.789.012.345.678,91');
    expect(plain(formatRupiah('7400000.00'))).toBe('Rp 7.400.000');
  });
});
