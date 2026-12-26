import type { Request, Response } from 'express';
import type { AppConfig } from '../config/app-config.js';
import { SESSION_MAX_HOURS } from './auth.policy.js';

// Awalan __Host- membuat browser menolak cookie yang dipasang dari subdomain lain.
const cookieName = (config: AppConfig) =>
  config.secureCookies ? '__Host-mbms_session' : 'mbms_session';

const attributes = (config: AppConfig) =>
  ({ httpOnly: true, secure: config.secureCookies, sameSite: 'lax', path: '/' }) as const;

export function setSessionCookie(response: Response, config: AppConfig, token: string): void {
  const maxAge = SESSION_MAX_HOURS * 3_600_000;
  response.cookie(cookieName(config), token, { ...attributes(config), maxAge });
}

export function clearSessionCookie(response: Response, config: AppConfig): void {
  response.clearCookie(cookieName(config), attributes(config));
}

export function readSessionCookie(request: Request, config: AppConfig): string | undefined {
  const prefix = `${cookieName(config)}=`;
  return request.headers.cookie
    ?.split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(prefix))
    ?.slice(prefix.length);
}
