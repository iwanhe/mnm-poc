import { BadRequestException, ConflictException, Inject, Injectable } from '@nestjs/common';
import type { ActorContext } from '../../platform/db/actor-context.js';
import type { Tx } from '../../platform/db/db.service.js';
import { MasterRecords } from '../master-data/master-records.service.js';
import type { CreatedItemDto, CreateItemDto } from './items.dto.js';

@Injectable()
export class ItemsService {
  constructor(@Inject(MasterRecords) private readonly records: MasterRecords) {}

  /** Membuat item dengan kode otomatis (REQ-4.8) dan nilai bawaan tipe serta kategori (REQ-4.10). */
  async create(tx: Tx, ctx: ActorContext, input: CreateItemDto): Promise<CreatedItemDto> {
    const { itemCategoryId, uomId, name, minStock, erpItemCode } = input;
    await this.records.requireActive(tx, 'item_category', itemCategoryId);
    await this.records.requireActive(tx, 'uom', uomId);
    const { itemType, ...category } = await tx.itemCategory.findUniqueOrThrow({
      where: { id: itemCategoryId },
      select: { code: true, costClass: true, itemType: true },
    });
    const stockable = input.stockable ?? itemType.stockable;
    const lotControl = input.lotControl ?? (stockable && itemType.lotControl);
    assertLotRule({ stockable, lotControl });

    // Terakhir, karena item lain di kategori ini menunggu sampai transaksi selesai.
    const [sequence] = await tx.$queryRaw<{ lastNo: number }[]>`
      insert into mdm.item_sequence as s (organization_id, item_category_id, last_no)
      values (${ctx.organizationId}::uuid, ${itemCategoryId}::uuid, 1)
      on conflict (organization_id, item_category_id) do update set last_no = s.last_no + 1
      returning last_no as "lastNo"`;
    const code = `${itemType.code}.${category.code}.${String(sequence!.lastNo).padStart(10, '0')}`;

    const data = {
      code,
      name,
      itemCategoryId,
      uomId,
      stockable,
      lotControl,
      costClass: category.costClass,
      minStock,
      erpItemCode: erpItemCode ?? null,
    };
    const item = await erpCodeUnique(() =>
      tx.item.create({
        data: { ...data, organizationId: ctx.organizationId },
        select: { id: true, code: true },
      }),
    );
    await this.records.record(tx, ctx, 'item', 'created', item.id, data);
    return item;
  }
}

export function assertLotRule(item: { stockable: boolean; lotControl: boolean }): void {
  if (item.lotControl && !item.stockable) {
    throw new BadRequestException({
      code: 'LOT_WITHOUT_STOCK',
      message: 'Item yang tidak masuk stok tidak bisa memakai lot',
    });
  }
}

/** Kode item sendiri selalu unik, jadi pelanggaran unik hanya bisa berasal dari kode ERP. */
export async function erpCodeUnique<T>(save: () => Promise<T>): Promise<T> {
  try {
    return await save();
  } catch (error) {
    if ((error as { code?: unknown }).code !== 'P2002') throw error;
    throw new ConflictException({
      code: 'ERP_CODE_TAKEN',
      message: 'Kode ERP ini sudah dipakai item lain',
    });
  }
}
