import { Prisma } from '../../generated/prisma/client.js';

/** Potongan SQL berparameter untuk `tx.$queryRaw`. Nilai selalu dikirim sebagai parameter. */
export const { sql, empty, join, Decimal } = Prisma;

/** Tanggal hari ini menurut kalender Jakarta. */
export const TODAY = sql`(now() at time zone 'Asia/Jakarta')::date`;

/**
 * Nama tabel atau kolom yang tidak bisa dikirim sebagai parameter.
 * Hanya untuk konstanta di kode; jangan pernah untuk nilai dari user.
 */
export const constantSql = (text: string) => Prisma.raw(text);
