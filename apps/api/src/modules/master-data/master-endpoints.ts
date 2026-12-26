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
import { ErrorDto } from '../../platform/http/error.dto.js';

/*
 * Empat endpoint yang bentuknya sama untuk setiap master. `name` dipakai sebagai operationId,
 * misalnya `Warehouse` menjadi `createWarehouse`.
 */

export const ListMaster = (name: string, type: Type, plural = `${name}s`) =>
  applyDecorators(
    Get(),
    RequirePermission('master-data.read'),
    ApiOperation({ operationId: `list${plural}`, summary: 'Daftar, disaring menurut BU user' }),
    ApiOkResponse({ type }),
    ApiForbiddenResponse({ type: ErrorDto }),
  );

const command = (operationId: string, summary: string) =>
  applyDecorators(
    HttpCode(204),
    RequirePermission('master-data.manage'),
    ApiOperation({ operationId, summary }),
    ApiNoContentResponse(),
    ApiBadRequestResponse({ type: ErrorDto }),
    ApiForbiddenResponse({ type: ErrorDto }),
    ApiConflictResponse({ type: ErrorDto }),
  );

export const CreateMaster = (name: string) =>
  applyDecorators(Post(), command(`create${name}`, 'Buat'));

export const UpdateMaster = (name: string) =>
  applyDecorators(
    Put(':id'),
    command(`update${name}`, 'Ubah. Kode dan induknya tidak bisa diubah'),
    ApiNotFoundResponse({ type: ErrorDto }),
  );

export const SetMasterActive = (name: string) =>
  applyDecorators(
    Put(':id/active'),
    command(`set${name}Active`, 'Aktifkan atau nonaktifkan'),
    ApiNotFoundResponse({ type: ErrorDto }),
  );
