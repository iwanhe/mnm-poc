/** 40P01 = deadlock, 40001 = serialization failure. PostgreSQL sudah membatalkan transaksinya. */
const RETRYABLE_SQLSTATES = new Set(['40P01', '40001']);

/** Aman diulang dari awal karena tidak ada perubahan yang tersimpan. */
export function isRetryableError(error: unknown): boolean {
  const sqlState = sqlStateOf(error);
  return sqlState !== undefined && RETRYABLE_SQLSTATES.has(sqlState);
}

interface DriverError {
  cause?: { originalCode?: string };
}

/**
 * Prisma menaruh SQLSTATE di tempat berbeda: `meta.driverAdapterError` untuk error query
 * (P2034 maupun P2010), atau langsung di `cause` untuk error saat commit.
 */
export function sqlStateOf(error: unknown): string | undefined {
  if (!(error instanceof Error)) return undefined;
  const { meta, cause } = error as Error &
    DriverError & { meta?: { driverAdapterError?: DriverError } };
  return meta?.driverAdapterError?.cause?.originalCode ?? cause?.originalCode;
}
