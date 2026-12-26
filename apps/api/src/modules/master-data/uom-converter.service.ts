import { BadRequestException, Injectable } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client.js';
import type { Tx } from '../../platform/db/db.service.js';

/** Jumlah desimal kuantitas di seluruh aplikasi. */
const QUANTITY_SCALE = 6;

interface Conversion {
  itemId: string;
  fromUomId: string;
  toUomId: string;
  quantity: Prisma.Decimal;
}

@Injectable()
export class UomConverter {
  /**
   * Mengubah kuantitas ke satuan lain. Konversi khusus item didahulukan atas konversi standar
   * (REQ-4.6), dan keduanya berlaku dua arah.
   */
  async convert(tx: Tx, input: Conversion): Promise<Prisma.Decimal> {
    const { itemId, fromUomId, toUomId, quantity } = input;
    if (fromUomId === toUomId) return quantity;

    const [conversion] = await tx.uomConversion.findMany({
      where: {
        active: true,
        AND: [
          { OR: [{ itemId }, { itemId: null }] },
          {
            OR: [
              { fromUomId, toUomId },
              { fromUomId: toUomId, toUomId: fromUomId },
            ],
          },
        ],
      },
      orderBy: { itemId: { sort: 'asc', nulls: 'last' } },
      take: 1,
    });
    if (!conversion) {
      throw new BadRequestException({
        code: 'CONVERSION_MISSING',
        message: 'Belum ada konversi antara kedua satuan ini',
      });
    }
    const { factor } = conversion;
    const converted =
      conversion.fromUomId === fromUomId ? quantity.times(factor) : quantity.dividedBy(factor);
    return converted.toDecimalPlaces(QUANTITY_SCALE);
  }
}
