import { BadRequestException, ConflictException, Inject, Injectable } from '@nestjs/common';
import { assertCanActIn, readableBusinessUnits } from '../../platform/auth/bu-access.js';
import type { ActorContext } from '../../platform/db/actor-context.js';
import type { Tx } from '../../platform/db/db.service.js';
import { Decimal } from '../../platform/db/sql.js';
import { DocumentsService } from '../../platform/documents/documents.service.js';
import { reference, stockItem, toStockItem } from '../inventory/stock-select.js';
import type { ListOpenLinesQuery, OpenLinePageDto } from './purchase-orders.dto.js';

/** Qty yang diambil dari satu baris PR. */
export interface LineClaim {
  requisitionLineId: string;
  qty: string;
}

/** Baris PR yang disetujui sebagai sumber RFQ dan PO. */
@Injectable()
export class RequisitionLines {
  constructor(@Inject(DocumentsService) private readonly documents: DocumentsService) {}

  /** Yang disetujui dan belum seluruhnya masuk PO, yang paling cepat dibutuhkan lebih dulu. */
  async open(tx: Tx, ctx: ActorContext, query: ListOpenLinesQuery): Promise<OpenLinePageDto> {
    const { search, warehouseId, page, pageSize } = query;
    const contains = { contains: search ?? '', mode: 'insensitive' } as const;
    const where = {
      qtyOrdered: { lt: tx.purchaseRequisitionLine.fields.qty },
      requisition: {
        status: 'APPROVED',
        warehouse: { businessUnitId: readableBusinessUnits(ctx) },
        ...(warehouseId && { warehouseId }),
      },
      ...(search && {
        OR: [
          { requisition: { prNo: contains } },
          { item: { OR: [{ code: contains }, { name: contains }] } },
        ],
      }),
    };
    const rows = await tx.purchaseRequisitionLine.findMany({
      where,
      select: {
        id: true,
        item: stockItem,
        qty: true,
        qtyOrdered: true,
        estPrice: true,
        notes: true,
        requisition: {
          select: {
            id: true,
            prNo: true,
            needDate: true,
            department: reference,
            warehouse: reference,
          },
        },
      },
      orderBy: [{ requisition: { needDate: 'asc' } }, { id: 'asc' }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    });
    return {
      items: rows.map(({ requisition, qty, qtyOrdered, estPrice, item, ...line }) => ({
        ...line,
        requisitionId: requisition.id,
        prNo: requisition.prNo,
        needDate: requisition.needDate.toISOString().slice(0, 10),
        department: requisition.department,
        warehouse: requisition.warehouse,
        item: toStockItem(item),
        qtyOpen: qty.minus(qtyOrdered).toFixed(),
        estPrice: estPrice.toFixed(),
      })),
      total: await tx.purchaseRequisitionLine.count({ where }),
    };
  }

  /**
   * Mengunci PR asal baris-baris ini dan memastikan semuanya untuk satu gudang di BU user.
   * Dua PO yang mengambil baris yang sama berjalan bergantian.
   */
  async lock(tx: Tx, ctx: ActorContext, lineIds: string[]) {
    if (new Set(lineIds).size !== lineIds.length) {
      throw invalid('LINE_DUPLICATE', 'Baris PR yang sama cukup ditulis sekali');
    }
    const select = {
      id: true,
      requisitionId: true,
      item: { select: { code: true } },
      qty: true,
      qtyOrdered: true,
      requisition: {
        select: {
          status: true,
          wbsId: true,
          warehouse: { select: { id: true, businessUnitId: true } },
        },
      },
    } as const;
    const where = { id: { in: lineIds } };
    const found = await tx.purchaseRequisitionLine.findMany({ where, select });
    if (found.length !== lineIds.length) {
      throw invalid('LINE_UNKNOWN', 'Ada baris PR yang tidak dikenal. Muat ulang halaman ini.');
    }
    for (const id of [...new Set(found.map((line) => line.requisitionId))].sort()) {
      await this.documents.lock(tx, 'purchase_requisition', id);
    }
    // Dibaca lagi setelah dikunci.
    const lines = await tx.purchaseRequisitionLine.findMany({ where, select });
    const { warehouse } = lines[0]!.requisition;
    if (lines.some(({ requisition }) => requisition.warehouse.id !== warehouse.id)) {
      throw invalid('MIXED_WAREHOUSES', 'Semua baris harus untuk gudang penerima yang sama');
    }
    assertCanActIn(ctx, warehouse.businessUnitId);
    return { lines, warehouse };
  }

  /** `held` adalah qty yang sudah dipegang dokumen ini, jadi tidak perlu diperiksa lagi. */
  assertAvailable(
    lines: Awaited<ReturnType<RequisitionLines['lock']>>['lines'],
    claims: LineClaim[],
    held: ReadonlyMap<string, InstanceType<typeof Decimal>> = new Map(),
  ): void {
    for (const { requisitionLineId, qty } of claims) {
      const line = lines.find((row) => row.id === requisitionLineId)!;
      const more = new Decimal(qty).minus(held.get(requisitionLineId) ?? 0);
      if (more.lessThanOrEqualTo(0)) continue;
      if (more.greaterThan(line.qty.minus(line.qtyOrdered))) {
        throw new ConflictException({
          code: 'ORDER_EXCEEDS',
          message: `Qty ${line.item.code} melebihi sisa PR yang belum dipesan`,
        });
      }
      if (line.requisition.status !== 'APPROVED') {
        throw new ConflictException({
          code: 'REQUISITION_NOT_OPEN',
          message: `PR untuk ${line.item.code} belum disetujui atau sudah ditutup`,
        });
      }
    }
  }

  /**
   * Menghitung ulang qty yang sudah dipesan dan status PR-nya dari semua PO. Panggil setelah PO
   * atau barisnya berubah, dengan PR yang sudah dikunci.
   */
  async refresh(tx: Tx, lineIds: string[]): Promise<void> {
    await tx.$executeRaw`
      update procurement.purchase_requisition_line l
         set qty_ordered = (
               select coalesce(sum(case when o.status = 'CLOSED' then least(p.qty_received, p.qty)
                                        else p.qty end), 0)
                 from procurement.purchase_order_line p
                 join procurement.purchase_order o on o.id = p.order_id
                where p.requisition_line_id = l.id and o.status <> 'CANCELLED')
       where l.id = any(${lineIds}::uuid[])`;
    await tx.$executeRaw`
      update procurement.purchase_requisition r
         set status = s.status, version = r.version + 1, updated_at = now()
        from (select requisition_id,
                     case when bool_and(qty_ordered = qty) then 'ORDERED' else 'APPROVED' end as status
                from procurement.purchase_requisition_line group by requisition_id) s
       where s.requisition_id = r.id and r.status in ('APPROVED', 'ORDERED') and r.status <> s.status
         and r.id in (select requisition_id from procurement.purchase_requisition_line
                       where id = any(${lineIds}::uuid[]))`;
  }
}

const invalid = (code: string, message: string) => new BadRequestException({ code, message });
