import { ConflictException, Injectable } from '@nestjs/common';
import type { ActorContext } from '../../platform/db/actor-context.js';
import type { Tx } from '../../platform/db/db.service.js';
import { Decimal } from '../../platform/db/sql.js';
import { insufficient } from './stock-posting.service.js';

type Decimal = InstanceType<typeof Decimal>;

interface Source {
  type: string;
  id: string;
}

/**
 * Pesanan mengurangi stok yang tersedia, bukan stok fisik. Baris saldonya sama dengan yang dikunci
 * saat pengeluaran, jadi pesanan dan pengeluaran bersamaan tidak bisa melebihi stok.
 */
@Injectable()
export class ReservationService {
  async reserve(
    tx: Tx,
    ctx: ActorContext,
    source: Source,
    lines: { balanceId: string; qty: string }[],
  ): Promise<void> {
    for (const { balanceId, qty } of inLockOrder(lines)) {
      const booked = await tx.$executeRaw`
        update inventory.stock_balance set qty_reserved = qty_reserved + ${qty}::numeric
         where id = ${balanceId}::uuid and qty_on_hand - qty_reserved >= ${qty}::numeric`;
      if (booked === 0) {
        const balance = await tx.stockBalance.findUniqueOrThrow({ where: { id: balanceId } });
        throw await insufficient(tx, balance.itemId, balance, qty);
      }
    }
    await tx.stockReservation.createMany({
      data: lines.map((line) => ({
        ...line,
        organizationId: ctx.organizationId,
        sourceType: source.type,
        sourceId: source.id,
      })),
    });
  }

  /** Melepas pesanan yang tidak jadi dipakai. */
  async release(tx: Tx, source: Source): Promise<void> {
    const reservations = await this.close(tx, source, 'RELEASED');
    for (const { balanceId, qty } of inLockOrder(reservations)) {
      await tx.stockBalance.update({
        where: { id: balanceId },
        data: { qtyReserved: { decrement: qty } },
      });
    }
  }

  /** Dipanggil setelah posting dengan `reserved: true`, yang sudah mengurangi saldonya. */
  async consume(tx: Tx, source: Source): Promise<void> {
    await this.close(tx, source, 'CONSUMED');
  }

  /** Pesanan yang masih berlaku, digabung per saldo. */
  async held(tx: Tx, { type, id }: Source): Promise<Map<string, Decimal>> {
    const rows = await tx.stockReservation.groupBy({
      by: ['balanceId'],
      where: { sourceType: type, sourceId: id, status: 'ACTIVE' },
      _sum: { qty: true },
    });
    return new Map(rows.map((row) => [row.balanceId, row._sum.qty!]));
  }

  /**
   * Mengurangi sebagian pesanan. Untuk `CONSUMED`, panggil setelah posting dengan `reserved: true`;
   * untuk `RELEASED`, stoknya kembali tersedia. Dokumennya harus sudah terkunci.
   */
  async take(
    tx: Tx,
    { type, id }: Source,
    lines: { balanceId: string; qty: Decimal }[],
    status: 'CONSUMED' | 'RELEASED',
  ): Promise<void> {
    for (const { balanceId, qty } of inLockOrder(lines)) {
      let left = qty;
      const rows = await tx.stockReservation.findMany({
        where: { sourceType: type, sourceId: id, balanceId, status: 'ACTIVE' },
        orderBy: { id: 'asc' },
      });
      for (const row of rows) {
        if (left.lessThanOrEqualTo(0)) break;
        const used = Decimal.min(left, row.qty);
        left = left.minus(used);
        if (used.equals(row.qty)) {
          await tx.stockReservation.update({
            where: { id: row.id },
            data: { status, version: { increment: 1 } },
          });
          continue;
        }
        await tx.stockReservation.update({
          where: { id: row.id },
          data: { qty: row.qty.minus(used), version: { increment: 1 } },
        });
        const { organizationId } = row;
        await tx.stockReservation.create({
          data: { organizationId, balanceId, sourceType: type, sourceId: id, qty: used, status },
        });
      }
      if (left.greaterThan(0)) {
        throw new ConflictException({
          code: 'RESERVATION_EXCEEDS',
          message: 'Qty melebihi yang dipesan untuk dokumen ini',
        });
      }
      if (status === 'RELEASED') {
        await tx.stockBalance.update({
          where: { id: balanceId },
          data: { qtyReserved: { decrement: qty } },
        });
      }
    }
  }

  private close(tx: Tx, { type, id }: Source, status: 'CONSUMED' | 'RELEASED') {
    return tx.stockReservation.updateManyAndReturn({
      where: { sourceType: type, sourceId: id, status: 'ACTIVE' },
      data: { status, version: { increment: 1 } },
      select: { balanceId: true, qty: true },
    });
  }
}

/** Urutan tetap, supaya dua dokumen yang memesan saldo yang sama tidak saling menunggu. */
const inLockOrder = <T extends { balanceId: string }>(lines: T[]): T[] =>
  [...lines].sort((a, b) => (a.balanceId < b.balanceId ? -1 : 1));
