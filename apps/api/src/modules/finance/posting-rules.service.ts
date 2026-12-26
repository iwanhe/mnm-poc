import { ConflictException, Injectable } from '@nestjs/common';
import type { Tx } from '../../platform/db/db.service.js';
import { sql } from '../../platform/db/sql.js';
import type { PostingPurpose } from './finance.dto.js';

export const PURPOSE_LABELS: Record<PostingPurpose, string> = {
  INVENTORY: 'persediaan',
  RECEIPT: 'penerimaan pembelian',
  PROD_RECEIPT: 'hasil produksi',
  ISSUE: 'pemakaian barang',
  MISC_IN: 'barang masuk lain-lain',
  MISC_OUT: 'barang keluar lain-lain',
  COUNT_ADJ_IN: 'selisih lebih opname',
  COUNT_ADJ_OUT: 'selisih kurang opname',
};

export interface PostingKey {
  purpose: PostingPurpose;
  itemCategoryId: string;
  businessUnitId: string;
  reasonCodeId?: string | null | undefined;
}

@Injectable()
export class PostingRules {
  /**
   * Akun untuk satu sisi jurnal. Aturan yang menyebut alasan menang atas yang menyebut kategori,
   * dan keduanya menang atas yang hanya menyebut BU. Tanpa aturan, transaksinya ditolak.
   */
  async accountFor(tx: Tx, key: PostingKey): Promise<string> {
    const [rule] = await tx.$queryRaw<{ accountId: string }[]>(sql`
      select account_id as "accountId"
        from finance.posting_rule
       where active and purpose = ${key.purpose}
         and (reason_code_id is null or reason_code_id = ${key.reasonCodeId ?? null}::uuid)
         and (item_category_id is null or item_category_id = ${key.itemCategoryId}::uuid)
         and (business_unit_id is null or business_unit_id = ${key.businessUnitId}::uuid)
       order by reason_code_id is null, item_category_id is null, business_unit_id is null
       limit 1`);
    if (rule) return rule.accountId;

    const category = await tx.itemCategory.findUnique({
      where: { id: key.itemCategoryId },
      select: { name: true },
    });
    throw new ConflictException({
      code: 'POSTING_RULE_MISSING',
      message:
        `Akun untuk ${PURPOSE_LABELS[key.purpose]} kategori ${category?.name ?? '-'} belum diatur. ` +
        'Minta Finance melengkapi aturan posting.',
    });
  }
}
