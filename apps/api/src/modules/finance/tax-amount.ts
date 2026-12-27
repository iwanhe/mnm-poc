import { BadRequestException } from '@nestjs/common';
import type { Tx } from '../../platform/db/db.service.js';
import { Decimal } from '../../platform/db/sql.js';
import { rupiah } from '../../platform/money/amounts.js';
import type { TaxKind } from './finance.dto.js';

type Amount = InstanceType<typeof Decimal>;

/** Beda pembulatan pajak yang masih wajar antara faktur dan hitungan tarif. */
const TAX_ROUNDING = 100;

/** Pajak dari tarif di master. Yang tertulis di faktur boleh berbeda sebatas pembulatan. */
export async function taxOf(
  tx: Tx,
  kind: TaxKind,
  rateId: string | null,
  written: string | null,
  base: Amount,
): Promise<Amount> {
  if (!rateId) {
    if (written && Number(written) > 0) {
      throw invalid('TAX_RATE_REQUIRED', 'Pilih tarif pajaknya');
    }
    return new Decimal(0);
  }
  const rate = await activeRate(tx, kind, rateId);
  if (base.isZero()) {
    throw invalid('TAX_NOT_APPLICABLE', 'PPh dipotong dari jasa, dan faktur ini tidak memuat jasa');
  }
  const computed = computedOf(base, rate.rate);
  if (written === null) return computed;
  if (computed.minus(written).abs().greaterThan(TAX_ROUNDING)) {
    throw invalid(
      'TAX_MISMATCH',
      `${rate.name} seharusnya sekitar ${rupiah(computed)}, tetapi tertulis ${rupiah(new Decimal(written))}`,
    );
  }
  return new Decimal(written);
}

/** Pajak terbesar yang wajar dari dasar ini, dan akun tarifnya. Dipakai bila pajaknya bisa dicicil. */
export async function taxLimitOf(
  tx: Tx,
  kind: TaxKind,
  rateId: string | null,
  base: Amount,
): Promise<{ limit: Amount; accountId: string }> {
  if (!rateId) throw invalid('TAX_RATE_REQUIRED', 'Pilih tarif pajaknya');
  const { rate, accountId } = await activeRate(tx, kind, rateId);
  return { limit: computedOf(base, rate).plus(TAX_ROUNDING), accountId };
}

async function activeRate(tx: Tx, kind: TaxKind, id: string) {
  const rate = await tx.taxRate.findUnique({ where: { id } });
  if (!rate?.active || rate.kind !== kind) {
    throw invalid('TAX_RATE_INVALID', 'Tarif pajak tidak dikenal, nonaktif, atau bukan jenisnya');
  }
  return rate;
}

const computedOf = (base: Amount, rate: Amount): Amount =>
  base.times(rate).dividedBy(100).toDecimalPlaces(0, Decimal.ROUND_HALF_UP);

const invalid = (code: string, message: string) => new BadRequestException({ code, message });
