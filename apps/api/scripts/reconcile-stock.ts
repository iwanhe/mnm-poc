import { existsSync } from 'node:fs';
import { databaseUrls } from '../src/platform/config/database-urls.ts';
import { organizationId } from '../src/platform/config/organization-id.ts';
import { reconcileStock } from './reconcile.ts';

if (existsSync('.env')) process.loadEnvFile('.env');

/**
 * Rekonsiliasi harian stok ke GL. Jadwalkan sekali sehari, misalnya dengan cron. Keluar dengan
 * kode 1 bila ada selisih, supaya penjadwalnya bisa memberi peringatan.
 */
try {
  const results = await reconcileStock(databaseUrls(process.env).app, organizationId(process.env));
  for (const { businessUnit, difference, qtyMismatches, matched } of results) {
    const detail = `selisih nilai ${difference}, saldo qty berbeda ${qtyMismatches}`;
    console.log(`${businessUnit}: ${matched ? 'cocok' : `TIDAK COCOK (${detail})`}`);
  }
  if (results.some(({ matched }) => !matched)) process.exitCode = 1;
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
