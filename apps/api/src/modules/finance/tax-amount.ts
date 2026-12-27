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
  const rate = await tx.taxRate.findUnique({ where: { id: rateId } });
  if (!rate?.active || rate.kind !== kind) {
    throw invalid('TAX_RATE_INVALID', 'Tarif pajak tidak dikenal, nonaktif, atau bukan jenisnya');
  }
  if (base.isZero()) {
    throw invalid('TAX_NOT_APPLICABLE', 'PPh dipotong dari jasa, dan faktur ini tidak memuat jasa');
  }
  const computed = base.times(rate.rate).dividedBy(100).toDecimalPlaces(0, Decimal.ROUND_HALF_UP);
  if (written === null) return computed;
  if (computed.minus(written).abs().greaterThan(TAX_ROUNDING)) {
    throw invalid(
      'TAX_MISMATCH',
      `${rate.name} seharusnya sekitar ${rupiah(computed)}, tetapi tertulis ${rupiah(new Decimal(written))}`,
    );
  }
  return new Decimal(written);
}

const invalid = (code: string, message: string) => new BadRequestException({ code, message });
