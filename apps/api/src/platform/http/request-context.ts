import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import type { TenantContext } from '../db/actor-context.js';

export interface AppRequest extends Request {
  tenant: TenantContext;
  /** Diisi SessionGuard; selalu ada di endpoint yang tidak @Public(). */
  user?: AuthenticatedUser;
}

export function requestContext(organizationId: string) {
  return (request: Request, response: Response, next: NextFunction): void => {
    const correlationId = randomUUID();
    (request as AppRequest).tenant = { organizationId, correlationId, ip: request.ip };
    response.setHeader('X-Correlation-Id', correlationId);
    // Jawaban API berisi data milik user, jadi tidak boleh disimpan cache mana pun.
    response.setHeader('Cache-Control', 'no-store');
    next();
  };
}
