import { BadRequestException, createParamDecorator, type ExecutionContext } from '@nestjs/common';
import { ApiHeader } from '@nestjs/swagger';
import { isUUID } from 'class-validator';
import type { AppRequest } from '../http/request-context.js';

/**
 * Isi header `Idempotency-Key`. Request tanpa header ini ditolak.
 * Web membuat satu UUID setiap kali form dibuka, dan memakainya lagi saat mengirim ulang.
 */
export const IdempotencyKey = createParamDecorator((_: unknown, context: ExecutionContext) => {
  const key = context.switchToHttp().getRequest<AppRequest>().get('idempotency-key');
  if (!key || !isUUID(key)) {
    throw new BadRequestException({
      code: 'IDEMPOTENCY_KEY_REQUIRED',
      message: 'Header Idempotency-Key wajib diisi dengan UUID',
    });
  }
  return key.toLowerCase();
});

/** Mendokumentasikan header itu di OpenAPI. Pasang di endpoint yang memakai `@IdempotencyKey()`. */
export const ApiIdempotencyKey = () =>
  ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    schema: { type: 'string', format: 'uuid' },
  });
