import { resolve } from 'node:path';
import { isUUID } from 'class-validator';
import { databaseUrls } from './database-urls.js';
import { organizationId } from './organization-id.js';

/** Tempat lampiran: folder di server, atau Netlify Blobs bila berjalan di Netlify. */
export type UploadStore = 'disk' | 'netlify-blobs';

export interface AppConfig {
  port: number;
  databaseUrl: string;
  databasePoolMax: number;
  /** Database yang tidur saat sepi, seperti Neon, butuh waktu lebih lama untuk menyambung. */
  databaseConnectTimeoutMs: number;
  /** Satu instalasi melayani satu organisasi. Dipakai sebelum user diketahui. */
  organizationId: string;
  /** Alamat web yang boleh mengirim request pengubah data. */
  webOrigin: string;
  /** Proxy yang header X-Forwarded-For-nya dipercaya (format `trust proxy` Express). */
  trustProxy: string;
  secureCookies: boolean;
  uploadStore: UploadStore;
  /** Folder lampiran untuk `disk`. Di produksi berada di volume yang ikut dicadangkan. */
  uploadDir: string;
}

export const APP_CONFIG = Symbol('APP_CONFIG');

export function loadConfig(env: NodeJS.ProcessEnv): AppConfig {
  const isProduction = env.NODE_ENV === 'production';

  const port = Number(env.PORT ?? 3001);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('PORT harus bilangan bulat 1-65535');
  }

  const orgId = organizationId(env);
  if (!isUUID(orgId)) throw new Error('ORGANIZATION_ID harus berupa UUID');

  const webOrigin = env.WEB_ORIGIN ?? (isProduction ? '' : 'http://localhost:3000');
  if (!URL.canParse(webOrigin) || new URL(webOrigin).origin !== webOrigin) {
    throw new Error('WEB_ORIGIN harus berupa origin tanpa path, misalnya https://mbms.contoh.id');
  }
  if (isProduction && !webOrigin.startsWith('https://')) {
    throw new Error('WEB_ORIGIN harus memakai https di produksi');
  }

  const uploadStore = env.UPLOAD_STORE ?? 'disk';
  if (uploadStore !== 'disk' && uploadStore !== 'netlify-blobs') {
    throw new Error('UPLOAD_STORE harus disk atau netlify-blobs');
  }
  const uploadDir = env.UPLOAD_DIR ?? (isProduction ? '' : 'var/uploads');
  if (!uploadDir && uploadStore === 'disk') throw new Error('UPLOAD_DIR wajib diisi di produksi');

  return {
    port,
    databaseUrl: databaseUrls(env).app,
    databasePoolMax: positive(env, 'DATABASE_POOL_MAX', 10),
    databaseConnectTimeoutMs: positive(env, 'DATABASE_CONNECT_TIMEOUT_MS', 2_000),
    organizationId: orgId,
    webOrigin,
    trustProxy: env.TRUST_PROXY ?? 'loopback',
    secureCookies: isProduction,
    uploadStore,
    uploadDir: resolve(uploadDir),
  };
}

function positive(env: NodeJS.ProcessEnv, name: string, fallback: number): number {
  const value = Number(env[name] ?? fallback);
  if (!Number.isInteger(value) || value < 1)
    throw new Error(`${name} harus bilangan bulat positif`);
  return value;
}
