import { createHash } from 'node:crypto';
import { ConflictException, Inject, Injectable } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client.js';
import type { ActorContext } from '../db/actor-context.js';
import { DbService, type Tx } from '../db/db.service.js';

export interface IdempotentCommand {
  /** Nama tetap, misalnya `stock.post`. */
  operation: string;
  /** Dari `@IdempotencyKey()`. */
  key: string;
  /** Semua yang menentukan hasil, termasuk id dari alamat. */
  request: Prisma.InputJsonObject;
}

@Injectable()
export class IdempotencyService {
  constructor(@Inject(DbService) private readonly db: DbService) {}

  /** Bentuk ringkas untuk endpoint pembuat dokumen: membuka transaksi, lalu `run`. */
  document<T extends object>(
    ctx: ActorContext,
    operation: string,
    key: string,
    request: object,
    fn: (tx: Tx) => Promise<T>,
  ): Promise<T> {
    // Isi DTO sudah divalidasi dan hanya berisi nilai JSON.
    const command = { operation, key, request: { ...request } as Prisma.InputJsonObject };
    return this.db.run(ctx, (tx) =>
      this.run(tx, ctx, command, async () => ({ ...(await fn(tx)) }) as T & Prisma.InputJsonObject),
    );
  }

  /**
   * Menjalankan `fn` sekali untuk setiap key. Request ulang mendapat jawaban yang sama.
   *
   * Key disimpan di transaksi yang sama dengan perubahannya: bila `fn` gagal, key ikut batal
   * dan boleh dipakai lagi. Request ulang yang datang bersamaan menunggu yang pertama selesai.
   *
   * Jawaban disimpan di database, jadi jangan pakai untuk command yang mengembalikan rahasia.
   */
  async run<T extends Prisma.InputJsonObject>(
    tx: Tx,
    ctx: ActorContext,
    { operation, key, request }: IdempotentCommand,
    fn: () => Promise<T>,
  ): Promise<T> {
    const id = { organizationId: ctx.organizationId, userId: ctx.userId, operation, key };
    const requestHash = hashOf(request);

    const { count } = await tx.idempotencyKey.createMany({
      data: { ...id, requestHash },
      skipDuplicates: true,
    });
    if (count === 0) {
      const saved = await tx.idempotencyKey.findUniqueOrThrow({
        where: { organizationId_userId_operation_key: id },
      });
      if (!Buffer.from(saved.requestHash).equals(requestHash)) {
        throw new ConflictException({
          code: 'IDEMPOTENCY_KEY_REUSED',
          message: 'Isian berubah setelah dikirim. Muat ulang halaman, lalu kirim lagi.',
        });
      }
      return saved.response as T;
    }

    const response = await fn();
    await tx.idempotencyKey.update({
      where: { organizationId_userId_operation_key: id },
      data: { response },
    });
    return response;
  }
}

function hashOf(request: unknown) {
  return new Uint8Array(createHash('sha256').update(canonicalJson(request)).digest());
}

/** Urutan field tidak memengaruhi hash; urutan baris di dalam daftar tetap berpengaruh. */
function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (_, item: unknown) =>
    item && typeof item === 'object' && !Array.isArray(item)
      ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => (a < b ? -1 : 1)))
      : item,
  );
}
