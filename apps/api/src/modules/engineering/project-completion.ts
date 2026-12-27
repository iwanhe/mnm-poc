import { Decimal } from '../../platform/db/sql.js';

type Amount = InstanceType<typeof Decimal>;

const ZERO = new Decimal(0);

/** Bagian pekerjaan yang selesai, dari biaya aktual dibagi perkiraan biaya akhir (K-17). */
export const completionOf = (actual: Amount, eac: Amount): Amount =>
  eac.greaterThan(0) ? Decimal.max(Decimal.min(actual.dividedBy(eac), 1), 0) : ZERO;

/** Kerugian dikurangi yang sudah tercermin di progres biaya sampai sekarang. */
export function provisionOf(price: Amount, actual: Amount, eac: Amount): Amount {
  const loss = eac.minus(price);
  if (loss.lessThanOrEqualTo(0)) return ZERO;
  return loss
    .times(new Decimal(1).minus(completionOf(actual, eac)))
    .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
}
