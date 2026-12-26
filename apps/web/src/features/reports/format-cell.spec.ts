import { describe, expect, it } from 'vitest';
import { formatCell } from './format-cell';

describe('isi laporan', () => {
  it.each([
    ['text', 'PRT-RM', 'PRT-RM'],
    ['number', '1234.5', '1.234,5'],
    ['money', '-1500', '-Rp\u00a01.500'],
    ['date', '2026-12-27', '27 Des 2026'],
    ['month', '2026-12-01', 'Desember 2026'],
    ['datetime', '2026-12-27 02:05', '27 Des 2026 02.05'],
    ['text', null, '-'],
  ] as const)('%s %s menjadi %s', (type, value, expected) => {
    expect(formatCell(value, type)).toBe(expected);
  });
});
