import { Prisma } from '../../generated/prisma/client.js';

/** Potongan SQL berparameter untuk `tx.$queryRaw`. Nilai selalu dikirim sebagai parameter. */
export const { sql, empty } = Prisma;

/** Tanggal hari ini menurut kalender Jakarta. */
export const TODAY = sql`(now() at time zone 'Asia/Jakarta')::date`;
