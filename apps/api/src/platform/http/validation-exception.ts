import { BadRequestException } from '@nestjs/common';
import type { ValidationError } from 'class-validator';

const PROBLEMS: Record<string, string> = {
  arrayNotEmpty: 'wajib diisi',
  arrayUnique: 'berisi data ganda',
  isArray: 'harus berupa daftar',
  isBoolean: 'harus ya atau tidak',
  isIso8601: 'harus berupa tanggal YYYY-MM-DD',
  isIn: 'pilihan tidak dikenal',
  isEmail: 'bukan alamat email yang sah',
  isInt: 'harus berupa bilangan bulat',
  isNotEmpty: 'wajib diisi',
  isString: 'wajib diisi',
  isUuid: 'pilihan tidak dikenal',
  matches: 'formatnya tidak sesuai',
  max: 'terlalu besar',
  maxLength: 'terlalu panjang',
  min: 'terlalu kecil',
  minLength: 'terlalu pendek',
  whitelistValidation: 'tidak dikenal',
};

export function validationException(errors: ValidationError[]): BadRequestException {
  return new BadRequestException({
    code: 'VALIDATION_FAILED',
    message: 'Ada isian yang belum sesuai. Periksa lagi, lalu simpan.',
    details: { fields: errors.flatMap((error) => describe(error)) },
  });
}

/** Baris di dalam daftar ditulis sebagai `lines.0.qty`. */
function describe(error: ValidationError, parent = ''): { field: string; problem: string }[] {
  const field = `${parent}${error.property}`;
  // Jenis isian yang salah lebih menjelaskan daripada batasnya: "harus bilangan bulat", bukan
  // "terlalu besar".
  const failed = Object.keys(error.constraints ?? {});
  const constraint = failed.find((name) => name.startsWith('is')) ?? failed[0];
  return [
    ...(constraint ? [{ field, problem: PROBLEMS[constraint] ?? 'tidak sesuai' }] : []),
    ...(error.children ?? []).flatMap((child) => describe(child, `${field}.`)),
  ];
}
