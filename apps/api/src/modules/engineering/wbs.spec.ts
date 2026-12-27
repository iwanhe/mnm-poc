import { describe, expect, it } from 'vitest';
import { compareCodes } from './wbs.js';

describe('urutan kode WBS', () => {
  it('menurut angka, dengan induk sebelum turunannya', () => {
    expect(['2', '1.10', '1.9', '1', '10', '1.9.1'].sort(compareCodes)).toEqual([
      '1',
      '1.9',
      '1.9.1',
      '1.10',
      '2',
      '10',
    ]);
  });
});
