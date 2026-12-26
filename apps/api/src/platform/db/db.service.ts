import { AsyncLocalStorage } from 'node:async_hooks';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { isUUID } from 'class-validator';
import { type Prisma, PrismaClient } from '../../generated/prisma/client.js';
import type { TenantContext } from './actor-context.js';
import { isRetryableError } from './retryable-error.js';

export type Tx = Prisma.TransactionClient;

const MAX_ATTEMPTS = 3;

/** Satu-satunya pintu ke database untuk modul bisnis. */
@Injectable()
export class DbService {
  private readonly logger = new Logger(DbService.name);
  private readonly activeTransaction = new AsyncLocalStorage<true>();

  constructor(@Inject(PrismaClient) private readonly prisma: PrismaClient) {}

  /**
   * Menjalankan `fn` dalam satu transaksi dengan konteks organisasi terpasang.
   *
   * `fn` bisa dijalankan ulang bila terjadi deadlock, jadi jangan mengirim email atau
   * memanggil layanan luar di dalamnya. Service yang dipanggil dari `fn` menerima `tx`,
   * bukan memanggil `run` lagi.
   */
  async run<T>(ctx: TenantContext, fn: (tx: Tx) => Promise<T>): Promise<T> {
    if (!isUUID(ctx.organizationId)) {
      throw new Error('Konteks organisasi tidak valid');
    }
    if (this.activeTransaction.getStore()) {
      throw new Error('DbService.run tidak boleh bersarang; teruskan tx ke service yang dipanggil');
    }

    for (let attempt = 1; ; attempt++) {
      try {
        return await this.activeTransaction.run(true, () => this.runOnce(ctx, fn));
      } catch (error) {
        if (attempt >= MAX_ATTEMPTS || !isRetryableError(error)) throw error;
        this.logger.warn(
          `Transaksi diulang (${attempt}/${MAX_ATTEMPTS - 1}) correlationId=${ctx.correlationId}`,
        );
        await pause(attempt);
      }
    }
  }

  /** Untuk health check; tidak menyentuh data bisnis. */
  async ping(): Promise<void> {
    await this.prisma.$queryRaw`select 1`;
  }

  private runOnce<T>(ctx: TenantContext, fn: (tx: Tx) => Promise<T>): Promise<T> {
    return this.prisma.$transaction(
      async (tx) => {
        // `true` membuat nilainya hilang saat transaksi selesai, jadi aman dengan connection pool.
        await tx.$executeRaw`select set_config('app.organization_id', ${ctx.organizationId}, true)`;
        return fn(tx);
      },
      { maxWait: 5_000, timeout: 15_000 },
    );
  }
}

/** Jeda acak supaya dua transaksi yang bertabrakan tidak bertabrakan lagi. */
function pause(attempt: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, Math.random() * 50 * attempt));
}
