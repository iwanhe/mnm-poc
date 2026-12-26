import { databaseUrls } from './database-urls.js';

export interface AppConfig {
  port: number;
  databaseUrl: string;
}

export const APP_CONFIG = Symbol('APP_CONFIG');

export function loadConfig(env: NodeJS.ProcessEnv): AppConfig {
  const port = Number(env.PORT ?? 3001);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('PORT harus bilangan bulat 1-65535');
  }

  return { port, databaseUrl: databaseUrls(env).app };
}
