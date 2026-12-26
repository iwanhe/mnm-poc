import { describe, expect, it } from 'vitest';
import { loadConfig } from './app-config.js';

describe('loadConfig', () => {
  it('memakai database lokal di luar produksi', () => {
    const config = loadConfig({});
    expect(config.port).toBe(3001);
    expect(config.databaseUrl).toContain('127.0.0.1:5432/mbms');
  });

  it('menolak start di produksi tanpa DATABASE_URL', () => {
    expect(() => loadConfig({ NODE_ENV: 'production' })).toThrow('DATABASE_URL');
  });

  it.each(['abc', '0', '70000', '80.5'])('menolak PORT %s', (PORT) => {
    expect(() => loadConfig({ PORT })).toThrow('PORT');
  });
});
