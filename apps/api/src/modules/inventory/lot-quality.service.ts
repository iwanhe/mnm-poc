import { ConflictException, Inject, Injectable } from '@nestjs/common';
import { assertCanActIn } from '../../platform/auth/bu-access.js';
import type { ActorContext } from '../../platform/db/actor-context.js';
import type { Tx } from '../../platform/db/db.service.js';
import { DocumentsService } from '../../platform/documents/documents.service.js';
import type { LotQualityStatus } from './stock.types.js';

/** Satu-satunya penulis status mutu lot, supaya riwayatnya selalu lengkap (REQ-5.9). */
@Injectable()
export class LotQuality {
  constructor(@Inject(DocumentsService) private readonly documents: DocumentsService) {}

  /**
   * Mengunci lot dan memeriksa tugas user. Status berlaku untuk seluruh lot, jadi user harus
   * bertugas di semua BU yang menyimpannya.
   */
  async lock(tx: Tx, ctx: ActorContext, id: string, version?: number) {
    await this.documents.lock(tx, 'item_lot', id, version);
    const lot = await tx.itemLot.findUniqueOrThrow({
      where: { id },
      select: {
        id: true,
        lotNo: true,
        itemId: true,
        qualityStatus: true,
        item: { select: { name: true } },
      },
    });
    const units = await tx.warehouse.findMany({
      where: {
        locations: { some: { stockBalances: { some: { lotId: id, qtyOnHand: { gt: 0 } } } } },
      },
      select: { businessUnitId: true },
    });
    for (const { businessUnitId } of units) assertCanActIn(ctx, businessUnitId);
    return { ...lot, businessUnitIds: units.map(({ businessUnitId }) => businessUnitId) };
  }

  /** K-11: yang menguji lot tidak boleh memutuskan lot itu, walau punya kedua role. */
  async assertNotInspector(tx: Tx, ctx: ActorContext, lotId: string): Promise<void> {
    const inspected = await tx.inspection.count({ where: { lotId, inspectedBy: ctx.userId } });
    if (inspected > 0) {
      throw new ConflictException({
        code: 'INSPECTOR_CANNOT_DECIDE',
        message: 'Anda pernah mengisi hasil uji lot ini, jadi keputusannya harus dari orang lain',
      });
    }
  }

  /** Lot-nya harus sudah terkunci. Status yang sama tidak menambah riwayat. */
  async change(
    tx: Tx,
    ctx: ActorContext,
    lot: { id: string; qualityStatus: string },
    status: LotQualityStatus,
    note: string | null,
  ): Promise<void> {
    await tx.itemLot.update({
      where: { id: lot.id },
      data: { qualityStatus: status, version: { increment: 1 } },
    });
    if (lot.qualityStatus === status) return;
    await tx.lotStatusChange.create({
      data: {
        organizationId: ctx.organizationId,
        lotId: lot.id,
        oldStatus: lot.qualityStatus,
        newStatus: status,
        note,
        changedBy: ctx.userId,
      },
    });
  }
}
