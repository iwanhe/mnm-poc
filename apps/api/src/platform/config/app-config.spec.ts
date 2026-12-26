import { describe, expect, it } from 'vitest';
import { loadConfig } from './app-config.js';

describe('loadConfig', () => {
  it('memakai database lokal dengan role runtime di luar produksi', () => {
    const config = loadConfig({});
    expect(config.port).toBe(3001);
    expect(config.databaseUrl).toBe('postgres://mbms_app:mbms_app_local@127.0.0.1:5432/mbms');
  });

  it('mengikuti MBMS_DB_PORT', () => {
    expect(loadConfig({ MBMS_DB_PORT: '5433' }).databaseUrl).toContain('127.0.0.1:5433/');
  });

  it('menolak start di produksi tanpa DATABASE_URL', () => {
    expect(() => loadConfig({ NODE_ENV: 'production' })).toThrow('DATABASE_URL');
  });

  it.each(['abc', '0', '70000', '80.5'])('menolak PORT %s', (PORT) => {
    expect(() => loadConfig({ PORT })).toThrow('PORT');
  });
});
