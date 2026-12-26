export interface AppConfig {
  port: number;
  databaseUrl: string;
}

export const APP_CONFIG = Symbol('APP_CONFIG');

const LOCAL_DATABASE_URL = 'postgres://mbms:mbms_local@127.0.0.1:5432/mbms';

export function loadConfig(env: NodeJS.ProcessEnv): AppConfig {
  const port = Number(env.PORT ?? 3001);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('PORT harus bilangan bulat 1-65535');
  }

  const databaseUrl =
    env.DATABASE_URL ?? (env.NODE_ENV === 'production' ? undefined : LOCAL_DATABASE_URL);
  if (!databaseUrl) {
    throw new Error('DATABASE_URL wajib diisi di produksi');
  }

  return { port, databaseUrl };
}
