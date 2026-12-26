import { applyDecorators, Get, HttpCode, Post, Put, type Type } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
} from '@nestjs/swagger';
import { RequirePermission } from '../../platform/auth/auth.decorators.js';
import type { Permission } from '../../platform/auth/roles.js';
import { ErrorDto } from '../../platform/http/error.dto.js';

/*
 * Empat endpoint yang bentuknya sama untuk setiap master. `name` dipakai sebagai operationId,
 * misalnya `Warehouse` menjadi `createWarehouse`.
 */

export const ListMaster = (
  name: string,
  type: Type,
  plural = `${name}s`,
  permission: Permission = 'master-data.read',
) =>
  applyDecorators(
    Get(),
    RequirePermission(permission),
    ApiOperation({ operationId: `list${plural}`, summary: 'Daftar, disaring menurut BU user' }),
    ApiOkResponse({ type }),
    ApiForbiddenResponse({ type: ErrorDto }),
  );

const command = (operationId: string, summary: string, permission: Permission) =>
  applyDecorators(
    HttpCode(204),
    RequirePermission(permission),
    ApiOperation({ operationId, summary }),
    ApiNoContentResponse(),
    ApiBadRequestResponse({ type: ErrorDto }),
    ApiForbiddenResponse({ type: ErrorDto }),
    ApiConflictResponse({ type: ErrorDto }),
  );

const MANAGE = 'master-data.manage';

export const CreateMaster = (name: string, permission: Permission = MANAGE) =>
  applyDecorators(Post(), command(`create${name}`, 'Buat', permission));

export const UpdateMaster = (name: string, permission: Permission = MANAGE) =>
  applyDecorators(
    Put(':id'),
    command(`update${name}`, 'Ubah. Kode dan induknya tidak bisa diubah', permission),
    ApiNotFoundResponse({ type: ErrorDto }),
  );

export const SetMasterActive = (name: string, permission: Permission = MANAGE) =>
  applyDecorators(
    Put(':id/active'),
    command(`set${name}Active`, 'Aktifkan atau nonaktifkan', permission),
    ApiNotFoundResponse({ type: ErrorDto }),
  );
