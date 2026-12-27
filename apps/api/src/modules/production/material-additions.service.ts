import { BadRequestException, Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client.js';
import { ApprovalService } from '../../platform/approval/approval.service.js';
import { assertCanActIn, readableBusinessUnits } from '../../platform/auth/bu-access.js';
import type { ActorContext } from '../../platform/db/actor-context.js';
import type { Tx } from '../../platform/db/db.service.js';
import {
  documentNotFound,
  DocumentsService,
  wrongStatus,
} from '../../platform/documents/documents.service.js';
import { reference, stockItem, toStockItem } from '../inventory/stock-select.js';
import type { CreatedDocumentDto } from '../inventory/transfers.dto.js';
import type {
  AdditionStatus,
  CreateAdditionDto,
  MaterialAdditionDto,
  MaterialAdditionRowDto,
} from './job-materials.dto.js';
import { RUNNING } from './job-stock.js';

export const additionRow = {
  id: true,
  additionNo: true,
  status: true,
  item: stockItem,
  qty: true,
  reason: true,
  requester: { select: { displayName: true } },
} as const satisfies Prisma.MaterialAdditionSelect;

/** Material di luar kebutuhan recipe: kertas ke Direktur, selain itu ke Manajer Produksi (K-09). */
@Injectable()
export class MaterialAdditionsService implements OnModuleInit {
  constructor(
    @Inject(ApprovalService) private readonly approvals: ApprovalService,
    @Inject(DocumentsService) private readonly documents: DocumentsService,
  ) {}

  onModuleInit(): void {
    this.approvals.register('XM', {
      onApproved: async (tx, _, { docId }) => {
        const { jobId, itemId, qty } = await setStatus(tx, docId, 'APPROVED');
        const { organizationId, materials } = await this.lockRunning(tx, jobId);
        await tx.jobMaterial.upsert({
          where: { organizationId_jobId_itemId: { organizationId, jobId, itemId } },
          create: {
            organizationId,
            jobId,
            itemId,
            lineNo: Math.max(0, ...materials.map(({ lineNo }) => lineNo)) + 1,
            qtyRequired: qty,
          },
          update: { qtyRequired: { increment: qty } },
        });
        await tx.job.update({ where: { id: jobId }, data: { version: { increment: 1 } } });
      },
      onRejected: async (tx, _, { docId }) => void (await setStatus(tx, docId, 'REJECTED')),
      onWithdrawn: async (tx, _, { docId }) => void (await setStatus(tx, docId, 'WITHDRAWN')),
    });
  }

  async detail(tx: Tx, ctx: ActorContext, id: string): Promise<MaterialAdditionDto> {
    const row = await tx.materialAddition.findFirst({
      where: { id, job: { businessUnitId: readableBusinessUnits(ctx) } },
      select: {
        ...additionRow,
        requestedBy: true,
        createdAt: true,
        job: { select: { id: true, jobNo: true, businessUnit: reference } },
      },
    });
    if (!row) throw documentNotFound();
    return {
      ...toAdditionRow(row),
      job: { id: row.job.id, docNo: row.job.jobNo },
      businessUnit: row.job.businessUnit,
      createdAt: row.createdAt,
      withdrawable: row.status === 'SUBMITTED' && row.requestedBy === ctx.userId,
      decidableStepId: await this.approvals.decidableStepOf(tx, ctx, id),
      approvals: await this.approvals.history(tx, 'XM', id),
    };
  }

  async create(
    tx: Tx,
    ctx: ActorContext,
    jobId: string,
    { itemId, qty, reason }: CreateAdditionDto,
  ): Promise<CreatedDocumentDto> {
    const job = await this.lockRunning(tx, jobId);
    assertCanActIn(ctx, job.businessUnitId);
    const item = await tx.item.findUnique({
      where: { id: itemId },
      select: {
        name: true,
        active: true,
        stockable: true,
        uom: { select: { code: true } },
        itemCategory: { select: { materialGroup: true } },
      },
    });
    if (!item?.active || !item.stockable || itemId === job.itemId) {
      throw new BadRequestException({
        code: 'ITEM_INVALID',
        message: 'Pilih item stok yang aktif, selain barang yang dibuat Job ini',
      });
    }
    const additionNo = await this.documents.nextNumber(tx, ctx, 'XM', job.businessUnitId);
    const { id } = await tx.materialAddition.create({
      data: {
        organizationId: ctx.organizationId,
        additionNo,
        jobId,
        itemId,
        qty,
        reason,
        requestedBy: ctx.userId,
      },
      select: { id: true },
    });
    await this.documents.record(tx, ctx, 'material_addition', 'created', id, { additionNo });
    await this.approvals.submit(tx, ctx, {
      docType: 'XM',
      docId: id,
      docNo: additionNo,
      title: `Tambahan Job ${job.jobNo}: ${item.name}, ${qty} ${item.uom.code}`.slice(0, 200),
      businessUnitId: job.businessUnitId,
      steps: [
        {
          role: item.itemCategory.materialGroup === 'PAPER' ? 'DIRECTOR' : 'PRODUCTION_MANAGER',
        },
      ],
    });
    return { id, docNo: additionNo };
  }

  withdraw(tx: Tx, ctx: ActorContext, id: string): Promise<void> {
    return this.approvals.withdraw(tx, ctx, 'XM', id);
  }

  private async lockRunning(tx: Tx, jobId: string) {
    await this.documents.lock(tx, 'job', jobId);
    const job = await tx.job.findUniqueOrThrow({
      where: { id: jobId },
      include: { materials: { select: { lineNo: true } } },
    });
    if (!RUNNING.includes(job.status)) {
      throw wrongStatus('Tambahan material hanya untuk Job yang sudah disetujui dan belum selesai');
    }
    return job;
  }
}

const setStatus = (tx: Tx, id: string, status: AdditionStatus) =>
  tx.materialAddition.update({
    where: { id, status: 'SUBMITTED' },
    data: { status, version: { increment: 1 } },
  });

export const toAdditionRow = (
  row: Prisma.MaterialAdditionGetPayload<{ select: typeof additionRow }>,
): MaterialAdditionRowDto => ({
  id: row.id,
  additionNo: row.additionNo,
  status: row.status as AdditionStatus,
  item: toStockItem(row.item),
  qty: row.qty.toFixed(),
  reason: row.reason,
  requestedBy: row.requester.displayName,
});
