import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type { AuthenticatedUser } from '../auth/auth.types.js';

export interface AppRequest extends Request {
  correlationId: string;
  /** Diisi SessionGuard; selalu ada di endpoint yang tidak @Public(). */
  user?: AuthenticatedUser;
}

export function requestContext(request: Request, response: Response, next: NextFunction): void {
  const correlationId = randomUUID();
  (request as AppRequest).correlationId = correlationId;
  response.setHeader('X-Correlation-Id', correlationId);
  // Jawaban API berisi data milik user, jadi tidak boleh disimpan cache mana pun.
  response.setHeader('Cache-Control', 'no-store');
  next();
}
