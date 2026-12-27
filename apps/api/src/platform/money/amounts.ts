import { BadRequestException } from '@nestjs/common';
import { Decimal } from '../db/sql.js';

/** Di atas nilai ini, PR dan PO juga butuh persetujuan Direktur. */
const DIRECTOR_APPROVAL_ABOVE = 50_000_000;
/** Batas kolom nilai di database. */
const AMOUNT_LIMIT = '1e16';

type Amount = InstanceType<typeof Decimal>;

/** Nilai satu baris dalam Rupiah, dibulatkan dua desimal seperti di jurnal. */
export const lineAmount = (qty: Amount | string, price: Amount | string): Amount =>
  new Decimal(qty).times(price).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

export function totalOf(amounts: Amount[]): Amount {
  const total = amounts.reduce((sum, amount) => sum.plus(amount), new Decimal(0));
  if (total.greaterThanOrEqualTo(AMOUNT_LIMIT)) {
    throw new BadRequestException({
      code: 'AMOUNT_TOO_LARGE',
      message: 'Nilai dokumen terlalu besar. Periksa lagi qty dan harganya.',
    });
  }
  return total;
}

export const rupiah = (amount: Amount): string =>
  `Rp${new Intl.NumberFormat('id-ID', { maximumFractionDigits: 2 }).format(amount.toNumber())}`;

export const needsDirector = (total: Amount): boolean => total.greaterThan(DIRECTOR_APPROVAL_ABOVE);
