import { applyDecorators, Get, HttpCode, Post, Put, type Type } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
} from '@nestjs/swagger';
import { RequirePermission } from '../auth/auth.decorators.js';
import type { Permission } from '../auth/roles.js';
import { ApiIdempotencyKey } from '../idempotency/idempotency-key.decorator.js';
import { ErrorDto } from './error.dto.js';

/*
 * Tiga bentuk endpoint dokumen dan laporan. Hak akses wajib disebut, jadi tidak bisa terlupa.
 */

interface Endpoint {
  operationId: string;
  summary: string;
  permission: Permission;
}

const common = ({ operationId, summary, permission }: Endpoint, path: string) =>
  applyDecorators(
    RequirePermission(permission),
    ApiOperation({ operationId, summary }),
    ApiForbiddenResponse({ type: ErrorDto }),
    ApiBadRequestResponse({ type: ErrorDto }),
    ...(path.includes(':id') ? [ApiNotFoundResponse({ type: ErrorDto })] : []),
  );

/** GET yang mengembalikan `type`. */
export const ReadEndpoint = (path: string, endpoint: Endpoint & { type: Type | [Type] }) =>
  applyDecorators(Get(path), ApiOkResponse({ type: endpoint.type }), common(endpoint, path));

/** POST yang membuat dokumen dan mengembalikan `type`. Pakai bersama `@IdempotencyKey()`. */
export const CreateEndpoint = (path: string, endpoint: Endpoint & { type: Type }) =>
  applyDecorators(
    Post(path),
    ApiIdempotencyKey(),
    ApiCreatedResponse({ type: endpoint.type }),
    ApiConflictResponse({ type: ErrorDto }),
    common(endpoint, path),
  );

/** POST atau PUT tanpa isi jawaban. */
export const CommandEndpoint = (path: string, endpoint: Endpoint & { method?: 'put' }) =>
  applyDecorators(
    endpoint.method === 'put' ? Put(path) : Post(path),
    HttpCode(204),
    ApiNoContentResponse(),
    ApiConflictResponse({ type: ErrorDto }),
    common(endpoint, path),
  );
