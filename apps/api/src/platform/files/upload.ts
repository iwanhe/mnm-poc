import { createHash } from 'node:crypto';
import { applyDecorators, BadRequestException, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBody, ApiConsumes, ApiPayloadTooLargeResponse } from '@nestjs/swagger';
import { ErrorDto } from '../http/error.dto.js';

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

/** Yang dikirim browser, sebelum diperiksa. */
export interface RawUpload {
  originalname: string;
  buffer: Buffer;
}

export interface Upload {
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
}

/** Satu berkas di isian `file`, paling besar 10 MB. */
export const FileUpload = () =>
  applyDecorators(
    UseInterceptors(
      FileInterceptor('file', { limits: { fileSize: MAX_UPLOAD_BYTES, files: 1, fields: 0 } }),
    ),
    ApiConsumes('multipart/form-data'),
    ApiBody({
      schema: {
        type: 'object',
        required: ['file'],
        properties: { file: { type: 'string', format: 'binary' } },
      },
    }),
    ApiPayloadTooLargeResponse({ type: ErrorDto }),
  );

const SIGNATURES: [mimeType: string, start: Buffer][] = [
  ['application/pdf', Buffer.from('%PDF-')],
  ['image/jpeg', Buffer.from([0xff, 0xd8, 0xff])],
  ['image/png', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])],
];

/** Jenisnya dibaca dari isi berkas, bukan dari nama atau pengakuan browser. */
export function inspectUpload(file: RawUpload | undefined): Upload {
  if (!file || file.buffer.length === 0) throw invalid('FILE_REQUIRED', 'Pilih berkasnya dulu');
  const { buffer } = file;
  const found = SIGNATURES.find(([, start]) => buffer.subarray(0, start.length).equals(start));
  if (!found) throw invalid('FILE_TYPE', 'Berkas harus PDF, JPG, atau PNG');
  return {
    fileName: cleanName(file.originalname),
    mimeType: found[0],
    sizeBytes: buffer.length,
    sha256: createHash('sha256').update(buffer).digest('hex'),
  };
}

/** Selalu diunduh, tidak dibuka di alamat aplikasi. */
export const downloadOf = (file: { fileName: string; mimeType: string }) => ({
  type: file.mimeType,
  disposition: `attachment; filename*=UTF-8''${encodeURIComponent(file.fileName).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`,
});

/** Multer membaca nama berkas sebagai latin1. */
export function cleanName(name: string): string {
  const text = Buffer.from(name, 'latin1').toString('utf8');
  const base = text.split(/[\\/]/).at(-1)!;
  return (
    base
      .replace(/[\p{Cc}\p{Cf}]/gu, '')
      .trim()
      .slice(-200) || 'berkas'
  );
}

const invalid = (code: string, message: string) => new BadRequestException({ code, message });
