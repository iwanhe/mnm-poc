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

  it.each(['abc', '0', '70000', '80.5'])('menolak PORT %s', (PORT) => {
    expect(() => loadConfig({ PORT })).toThrow('PORT');
  });

  const production = {
    NODE_ENV: 'production',
    DATABASE_URL: 'postgres://mbms_app:x@db/mbms',
    ORGANIZATION_ID: '01980000-0000-7000-8000-0000000000aa',
    WEB_ORIGIN: 'https://mbms.contoh.id',
    UPLOAD_DIR: '/srv/mbms/uploads',
  };

  it('memakai cookie secure di produksi', () => {
    expect(loadConfig(production).secureCookies).toBe(true);
    expect(loadConfig({}).secureCookies).toBe(false);
  });

  it('tidak butuh folder lampiran bila memakai Netlify Blobs', () => {
    const { UPLOAD_DIR: _, ...rest } = production;
    expect(loadConfig({ ...rest, UPLOAD_STORE: 'netlify-blobs' }).uploadStore).toBe(
      'netlify-blobs',
    );
    expect(loadConfig(production).uploadStore).toBe('disk');
  });

  it.each([
    ['UPLOAD_STORE', 's3'],
    ['DATABASE_POOL_MAX', '0'],
    ['DATABASE_CONNECT_TIMEOUT_MS', 'lama'],
    ['DATABASE_URL', undefined],
    ['UPLOAD_DIR', undefined],
    ['ORGANIZATION_ID', undefined],
    ['ORGANIZATION_ID', 'mnm'],
    ['WEB_ORIGIN', undefined],
    ['WEB_ORIGIN', 'http://mbms.contoh.id'],
    ['WEB_ORIGIN', 'https://mbms.contoh.id/login'],
  ])('menolak start di produksi bila %s = %s', (name, value) => {
    expect(() => loadConfig({ ...production, [name]: value })).toThrow(name);
  });
});
