import { ConflictException, Injectable } from '@nestjs/common';
import type { Tx } from '../../platform/db/db.service.js';
import { Decimal } from '../../platform/db/sql.js';
import type { MaterialGroup } from '../master-data/reference.dto.js';

type Amount = InstanceType<typeof Decimal>;

export interface BatchMaterial {
  itemId: string;
  code: string;
  name: string;
  group: MaterialGroup;
  qty: Amount;
  /** Urutan batch yang membuat material ini. Null: diambil dari stok. */
  madeBy: number | null;
}

export interface BatchOperation {
  name: string;
  /** Null: dikerjakan vendor. */
  workCenterId: string | null;
  machineHours: Amount;
  labourHours: Amount;
  subconPrice: Amount | null;
}

/** Satu kali pembuatan satu item. Batch pertama membuat item yang diminta. */
export interface Batch {
  itemId: string;
  code: string;
  recipeVersionId: string;
  qty: Amount;
  materials: BatchMaterial[];
  operations: BatchOperation[];
}

const ROUND_UP = Decimal.ROUND_UP;

/** Kebutuhan material dan jam dari recipe yang berlaku, dipakai estimasi dan Job Order. */
@Injectable()
export class RecipeExplosion {
  /**
   * Material yang punya recipe berlaku di BU yang sama ikut diuraikan (REQ-17.15). Recipe yang
   * saling memakai sudah ditolak saat approval, jadi penelusurannya pasti selesai.
   */
  async explode(
    tx: Tx,
    { itemId, businessUnitId, qty }: { itemId: string; businessUnitId: string; qty: Amount },
  ): Promise<[Batch, ...Batch[]]> {
    const batches: Batch[] = [];
    const add = async (item: string, amount: Amount): Promise<number | null> => {
      const version = await tx.recipeVersion.findFirst({
        where: { status: 'APPROVED', recipe: { itemId: item, businessUnitId } },
        include: {
          recipe: { select: { item: { select: { code: true } } } },
          components: {
            where: { kind: 'MATERIAL' },
            orderBy: { lineNo: 'asc' },
            include: { item: { include: { itemCategory: true } } },
          },
          operations: { orderBy: { seqNo: 'asc' } },
        },
      });
      if (!version) return null;
      const batch: Batch = {
        itemId: item,
        code: version.recipe.item.code,
        recipeVersionId: version.id,
        qty: amount,
        materials: [],
        operations: version.operations.map((operation) => {
          const machineHours = operation.outputPerHour
            ? amount
                .dividedBy(operation.outputPerHour)
                .plus(operation.setupHours)
                .toDecimalPlaces(6, ROUND_UP)
            : new Decimal(0);
          return {
            name: operation.name,
            workCenterId: operation.workCenterId,
            machineHours,
            labourHours: machineHours.times(operation.workers),
            subconPrice: operation.subconPrice,
          };
        }),
      };
      const index = batches.push(batch) - 1;
      for (const component of version.components) {
        // Qty sebanding dengan hasil, ditambah waste, lalu make-ready yang tetap (REQ-17.4).
        const need = component.qty
          .times(amount)
          .dividedBy(version.outputQty)
          .times(component.scrapPct.dividedBy(100).plus(1))
          .plus(component.setupQty)
          .toDecimalPlaces(6, ROUND_UP);
        batch.materials.push({
          itemId: component.itemId,
          code: component.item.code,
          name: component.item.name,
          group: component.item.itemCategory.materialGroup as MaterialGroup,
          qty: need,
          madeBy: await add(component.itemId, need),
        });
      }
      return index;
    };
    if ((await add(itemId, qty)) === null) {
      throw new ConflictException({
        code: 'RECIPE_MISSING',
        message: 'Item ini belum punya recipe yang disetujui. Minta PPIC menyiapkannya.',
      });
    }
    return batches as [Batch, ...Batch[]];
  }
}
