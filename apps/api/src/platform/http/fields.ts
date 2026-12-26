import { applyDecorators } from '@nestjs/common';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsISO8601,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const toBoolean = ({ value }: { value: unknown }) =>
  value === 'true' ? true : value === 'false' ? false : value;

/** Isian opsional: teks kosong disimpan sebagai null. */
export const emptyToNull = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() || null : value;

/** Teks wajib, spasi di ujung dibuang. */
export const TextField = (maxLength = 100) =>
  applyDecorators(
    ApiProperty({ maxLength }),
    Transform(trim),
    IsString(),
    IsNotEmpty(),
    MaxLength(maxLength),
  );

/** Teks opsional; kosong disimpan sebagai null. */
export const OptionalText = (maxLength: number) =>
  applyDecorators(
    ApiProperty({ type: String, maxLength, nullable: true }),
    Transform(emptyToNull),
    IsOptional(),
    IsString(),
    MaxLength(maxLength),
  );

/** Nomor opsional yang disimpan sebagai angka saja, misalnya NPWP. */
export const DigitsField = (pattern: RegExp, description: string) =>
  applyDecorators(
    ApiProperty({ type: String, nullable: true, description }),
    Transform((params) => {
      const value = emptyToNull(params);
      return typeof value === 'string' ? value.replace(/[.\- ]/g, '') : value;
    }),
    IsOptional(),
    Matches(pattern),
  );

export const NpwpField = () => DigitsField(/^\d{15,16}$/, '15 atau 16 angka');

export const PhoneField = () =>
  applyDecorators(
    ApiProperty({ type: String, nullable: true }),
    Transform(emptyToNull),
    IsOptional(),
    Matches(/^[0-9+() -]{6,25}$/),
  );

/** Kode master: huruf besar, angka, `-`, dan `_`. Huruf kecil diubah otomatis. */
export const CodeField = (maxLength: number) => CodePattern(`^[A-Z0-9_-]{1,${maxLength}}$`);

/** Kode dengan pola sendiri, misalnya segmen kode item. */
export const CodePattern = (pattern: string) =>
  applyDecorators(
    ApiProperty({ pattern }),
    Transform(({ value }) => (typeof value === 'string' ? value.trim().toUpperCase() : value)),
    Matches(new RegExp(pattern)),
  );

/** Kuantitas nol atau lebih, dikirim sebagai teks supaya tidak dibulatkan. */
export const QuantityField = () => {
  const pattern = '^\\d{1,12}(\\.\\d{1,6})?$';
  return applyDecorators(ApiProperty({ pattern, example: '12.5' }), Matches(new RegExp(pattern)));
};

/** Persen 0 sampai 100, maksimal dua desimal. */
export const PercentField = () => {
  const pattern = '^(100(\\.0{1,2})?|\\d{1,2}(\\.\\d{1,2})?)$';
  return applyDecorators(ApiProperty({ pattern, example: '2.5' }), Matches(new RegExp(pattern)));
};

/** Id data lain yang wajib dipilih. */
export const IdField = () => applyDecorators(ApiProperty({ format: 'uuid' }), IsUUID());

/** Id data lain yang boleh kosong. */
export const OptionalId = () =>
  applyDecorators(
    ApiProperty({ type: String, format: 'uuid', nullable: true }),
    Transform(emptyToNull),
    IsOptional(),
    IsUUID(),
  );

const isDate = [Matches(/^\d{4}-\d{2}-\d{2}$/), IsISO8601({ strict: true })];

/** Tanggal `YYYY-MM-DD` menurut kalender Jakarta. */
export const DateField = () => applyDecorators(ApiProperty({ format: 'date' }), ...isDate);

/** Tanggal opsional; kosong disimpan sebagai null. */
export const OptionalDate = () =>
  applyDecorators(
    ApiProperty({ type: String, format: 'date', nullable: true }),
    Transform(emptyToNull),
    IsOptional(),
    ...isDate,
  );

export const DateFilter = (description: string) =>
  applyDecorators(ApiPropertyOptional({ format: 'date', description }), IsOptional(), ...isDate);

export const IdFilter = (description: string) =>
  applyDecorators(ApiPropertyOptional({ format: 'uuid', description }), IsOptional(), IsUUID());

/** Filter ya/tidak di query string. */
export const BooleanFilter = (description: string) =>
  applyDecorators(
    ApiPropertyOptional({ type: Boolean, description }),
    IsOptional(),
    Transform(toBoolean),
    IsBoolean(),
  );

/** Parameter yang sama untuk semua daftar. */
export class PageQuery {
  @ApiPropertyOptional({ maxLength: 100 })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(100)
  search?: string;

  @ApiPropertyOptional({ type: Number, minimum: 1, default: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(10_000)
  page = 1;

  @ApiPropertyOptional({ type: Number, minimum: 1, maximum: 100, default: 25 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize = 25;
}

export const MASTER_SORTS = ['code', '-code', 'name', '-name'] as const;

/** Daftar master: ditambah filter status dan urutan. */
export class MasterQuery extends PageQuery {
  @BooleanFilter('Hanya yang aktif, atau hanya yang nonaktif')
  active?: boolean;

  @ApiPropertyOptional({ enum: MASTER_SORTS, default: 'code', description: '`-` berarti menurun' })
  @IsIn(MASTER_SORTS)
  sort: (typeof MASTER_SORTS)[number] = 'code';
}

export class VersionDto {
  @ApiProperty({ description: 'Versi yang terakhir dibaca; ditolak bila data sudah berubah' })
  @IsInt()
  version!: number;
}
