import { describe, expect, it } from 'vitest';
import { hashPassword, passwordProblem, verifyPassword } from './password.js';

describe('hash password', () => {
  it('cocok hanya dengan password yang sama, dengan salt berbeda setiap kali', async () => {
    const [first, second] = await Promise.all([hashPassword('rahasia'), hashPassword('rahasia')]);
    expect(first).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
    expect(first).not.toBe(second);
    expect(await verifyPassword('rahasia', first)).toBe(true);
    expect(await verifyPassword('Rahasia', first)).toBe(false);
  });

  it('membaca hash standar dari implementasi lain', async () => {
    // Dibuat dengan argon2-cffi (Python).
    const hash =
      '$argon2id$v=19$m=19456,t=2,p=1$6SFl8c/J+QOh41ifUihQEA$Z0TszD83YTTjd0AyDo9IUBAaW26C9zj6zJZliDaa4OM';
    expect(await verifyPassword('kata sandi uji', hash)).toBe(true);
  });
});

describe('aturan password', () => {
  it.each([
    ['11 karakter', 'abcdefghijk', 'minimal 12'],
    ['129 karakter', 'abcdefgh'.repeat(17).slice(0, 129), 'maksimal 128'],
    ['memuat username', 'xx-Budi.Santoso-xx', 'username'],
    ['karakter berulang', 'aaaabbbbcccc', 'mudah ditebak'],
  ])('menolak %s', (_, password, reason) => {
    expect(passwordProblem(password, 'budi.santoso')).toContain(reason);
  });

  it('menerima 12 karakter dan kalimat panjang', () => {
    expect(passwordProblem('abcdefghijkl', 'budi')).toBeUndefined();
    expect(passwordProblem('kopi pagi di gudang tujuh', 'budi')).toBeUndefined();
  });
});
