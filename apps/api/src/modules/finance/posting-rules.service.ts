import { ConflictException, Injectable } from '@nestjs/common';
import type { Tx } from '../../platform/db/db.service.js';
import { sql } from '../../platform/db/sql.js';
import type { PostingPurpose } from './finance.dto.js';

export const PURPOSE_LABELS: Record<PostingPurpose, string> = {
  INVENTORY: 'persediaan',
  RECEIPT: 'penerimaan pembelian',
  WIP: 'barang dalam proses',
  MACHINE_ABSORBED: 'biaya mesin yang diserap',
  LABOUR_ABSORBED: 'biaya tenaga kerja yang diserap',
  OVERHEAD_ABSORBED: 'overhead yang diserap',
  PROJECT_COST: 'biaya proyek',
  COGS: 'harga pokok penjualan',
  REVENUE: 'pendapatan',
  UNBILLED: 'piutang belum ditagih',
  ISSUE: 'pemakaian barang',
  MISC_IN: 'barang masuk lain-lain',
  MISC_OUT: 'barang keluar lain-lain',
  COUNT_ADJ_IN: 'selisih lebih opname',
  COUNT_ADJ_OUT: 'selisih kurang opname',
  COST_VARIANCE: 'selisih harga persediaan',
  PAYABLE: 'utang usaha',
  VENDOR_ADVANCE: 'uang muka vendor',
  RECEIVABLE: 'piutang usaha',
  RETENTION: 'piutang retensi',
  CONTRACT_BALANCE: 'tagihan kontrak proyek',
  CUSTOMER_ADVANCE: 'uang muka customer',
  SALES_RETURN: 'retur dan potongan penjualan',
  PROJECT_LOSS: 'rugi proyek yang dicadangkan',
  LOSS_PROVISION: 'cadangan rugi proyek',
  RETAINED_EARNINGS: 'saldo laba',
};

/**
 * Akun dengan kegunaan ini punya buku pembantu di modul lain, jadi hanya boleh berubah lewat
 * modulnya (REQ-24.1).
 */
export const CONTROLLED_PURPOSES: readonly PostingPurpose[] = [
  'INVENTORY',
  'RECEIPT',
  'WIP',
  'MACHINE_ABSORBED',
  'LABOUR_ABSORBED',
  'OVERHEAD_ABSORBED',
  'PROJECT_COST',
  'UNBILLED',
  'PAYABLE',
  'VENDOR_ADVANCE',
  'RECEIVABLE',
  'RETENTION',
  'CONTRACT_BALANCE',
  'CUSTOMER_ADVANCE',
  'LOSS_PROVISION',
];

/** Akun yang diisi hasil pembagian biaya, jadi tidak bisa sekaligus menjadi sumbernya. */
export const ALLOCATION_PURPOSES: readonly PostingPurpose[] = [
  'MACHINE_ABSORBED',
  'LABOUR_ABSORBED',
  'OVERHEAD_ABSORBED',
  'PROJECT_COST',
  'COGS',
];

export interface PostingKey {
  purpose: PostingPurpose;
  itemCategoryId?: string | null | undefined;
  businessUnitId: string;
  reasonCodeId?: string | null | undefined;
}

@Injectable()
export class PostingRules {
  /**
   * Menjalankan perubahan aturan, dan membatalkannya bila stok yang sudah bernilai berpindah akun
   * persediaan. Nilai lamanya akan tertinggal di akun sebelumnya.
   */
  async guardInventory<T>(tx: Tx, change: () => Promise<T>): Promise<T> {
    const before = await inventoryAccounts(tx);
    const result = await change();
    const after = await inventoryAccounts(tx);
    if (JSON.stringify(before) !== JSON.stringify(after)) {
      throw new ConflictException({
        code: 'INVENTORY_ACCOUNT_IN_USE',
        message:
          'Perubahan ini memindahkan akun persediaan untuk item yang masih punya nilai stok. ' +
          'Batasi aturannya ke kategori atau BU yang belum punya stok.',
      });
    }
    return result;
  }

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
         and (item_category_id is null or item_category_id = ${key.itemCategoryId ?? null}::uuid)
         and (business_unit_id is null or business_unit_id = ${key.businessUnitId}::uuid)
       order by reason_code_id is null, item_category_id is null, business_unit_id is null
       limit 1`);
    if (rule) return rule.accountId;

    const category = key.itemCategoryId
      ? await tx.itemCategory.findUnique({
          where: { id: key.itemCategoryId },
          select: { name: true },
        })
      : null;
    throw new ConflictException({
      code: 'POSTING_RULE_MISSING',
      message:
        `Akun untuk ${PURPOSE_LABELS[key.purpose]}${category ? ` kategori ${category.name}` : ''} belum diatur. ` +
        'Minta Finance melengkapi aturan posting.',
    });
  }
}

/** Akun persediaan yang berlaku untuk setiap kategori dan BU yang punya nilai stok. */
const inventoryAccounts = (tx: Tx) =>
  tx.$queryRaw<{ category: string; unit: string; account: string | null }[]>`
    select k.item_category_id as category, k.business_unit_id as unit,
           (select r.account_id
              from finance.posting_rule r
             where r.active and r.purpose = 'INVENTORY' and r.reason_code_id is null
               and (r.item_category_id is null or r.item_category_id = k.item_category_id)
               and (r.business_unit_id is null or r.business_unit_id = k.business_unit_id)
             order by r.item_category_id is null, r.business_unit_id is null
             limit 1) as account
      from (select distinct i.item_category_id, v.business_unit_id
              from inventory.item_valuation v join mdm.item i on i.id = v.item_id
             where v.total_value > 0) k
     order by 1, 2`;
