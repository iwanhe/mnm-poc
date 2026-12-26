import { ForbiddenException, Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client.js';
import { ApprovalService } from '../../platform/approval/approval.service.js';
import { permissionsOf } from '../../platform/auth/roles.js';
import type { ActorContext } from '../../platform/db/actor-context.js';
import type { Tx } from '../../platform/db/db.service.js';
import {
  assertEditable,
  documentNotFound,
  DocumentsService,
  wrongStatus,
} from '../../platform/documents/documents.service.js';
import { MasterRecords } from '../master-data/master-records.service.js';
import type {
  CreatedItemDto,
  CreatedRequestDto,
  ItemRequestDetailDto,
  ItemRequestDto,
  ItemRequestPageDto,
  ItemRequestStatus,
  ListItemRequestsQuery,
  SaveItemRequestDto,
} from './items.dto.js';
import { ItemsService } from './items.service.js';

const reference = { select: { id: true, code: true, name: true } } as const;
const fields = {
  id: true,
  requestNo: true,
  status: true,
  itemName: true,
  stockable: true,
  purpose: true,
  createdAt: true,
  version: true,
  uom: reference,
  itemCategory: { select: { ...reference.select, itemType: reference } },
  requester: { select: { displayName: true } },
} satisfies Prisma.ItemRequestSelect;

type Row = Prisma.ItemRequestGetPayload<{ select: typeof fields }>;

/** Status hanya berubah di service ini. Semua method berjalan di transaksi pemanggilnya. */
@Injectable()
export class ItemRequestsService implements OnModuleInit {
  constructor(
    @Inject(ApprovalService) private readonly approvals: ApprovalService,
    @Inject(DocumentsService) private readonly documents: DocumentsService,
    @Inject(MasterRecords) private readonly masters: MasterRecords,
    @Inject(ItemsService) private readonly items: ItemsService,
  ) {}

  onModuleInit(): void {
    const setStatus =
      (status: ItemRequestStatus) => async (tx: Tx, _: unknown, doc: { docId: string }) => {
        await tx.itemRequest.update({
          where: { id: doc.docId, status: 'SUBMITTED' },
          data: { status, version: { increment: 1 } },
        });
      };
    this.approvals.register('IR', {
      onApproved: setStatus('APPROVED'),
      onRejected: setStatus('REJECTED'),
      onWithdrawn: setStatus('DRAFT'),
    });
  }

  async list(tx: Tx, ctx: ActorContext, query: ListItemRequestsQuery): Promise<ItemRequestPageDto> {
    const { search, status, mine, page, pageSize } = query;
    const contains = { contains: search ?? '', mode: 'insensitive' } as const;
    const where: Prisma.ItemRequestWhereInput = {
      ...(status && { status }),
      ...(search && { OR: [{ requestNo: contains }, { itemName: contains }] }),
      ...((mine || !readsAll(ctx)) && { requestedBy: ctx.userId }),
    };
    const rows = await tx.itemRequest.findMany({
      where,
      select: fields,
      orderBy: { id: 'desc' },
      skip: (page - 1) * pageSize,
      take: pageSize,
    });
    return { items: rows.map(toDto), total: await tx.itemRequest.count({ where }) };
  }

  async detail(tx: Tx, ctx: ActorContext, id: string): Promise<ItemRequestDetailDto> {
    const row = await tx.itemRequest.findUnique({
      where: { id },
      select: { ...fields, requestedBy: true, itemCategoryId: true, item: reference },
    });
    if (!row || (row.requestedBy !== ctx.userId && !readsAll(ctx))) throw documentNotFound();
    const { requestedBy, itemCategoryId, item, ...request } = row;
    return {
      ...toDto(request),
      mine: requestedBy === ctx.userId,
      item,
      similarItems: item ? [] : await similarItems(tx, itemCategoryId, row.itemName),
      decidableStepId: await this.approvals.decidableStepOf(tx, ctx, id),
      approvals: await this.approvals.history(tx, 'IR', id),
    };
  }

  async create(tx: Tx, ctx: ActorContext, input: SaveItemRequestDto): Promise<CreatedRequestDto> {
    await this.requireMasters(tx, input);
    const requestNo = await this.documents.nextNumber(tx, ctx, 'IR');
    const { id } = await tx.itemRequest.create({
      data: { ...input, requestNo, organizationId: ctx.organizationId, requestedBy: ctx.userId },
      select: { id: true },
    });
    await this.documents.record(tx, ctx, 'item_request', 'created', id, { requestNo, ...input });
    return { id, requestNo };
  }

  async update(
    tx: Tx,
    ctx: ActorContext,
    id: string,
    version: number,
    input: SaveItemRequestDto,
  ): Promise<void> {
    await this.lockOwnDraft(tx, ctx, id, version);
    await this.requireMasters(tx, input);
    await tx.itemRequest.update({
      where: { id },
      data: { ...input, version: { increment: 1 } },
    });
    await this.documents.record(tx, ctx, 'item_request', 'updated', id, { ...input });
  }

  /** REQ-4.12: Master Data, lalu Finance bila item tidak masuk stok. */
  async submit(tx: Tx, ctx: ActorContext, id: string, version: number): Promise<void> {
    const request = await this.lockOwnDraft(tx, ctx, id, version);
    await this.requireMasters(tx, request);
    await this.approvals.submit(tx, ctx, {
      docType: 'IR',
      docId: id,
      docNo: request.requestNo,
      title: request.itemName,
      businessUnitId: null,
      steps: [
        { role: 'MASTER_DATA' },
        ...(request.stockable ? [] : [{ role: 'FINANCE' as const }]),
      ],
    });
    await tx.itemRequest.update({
      where: { id },
      data: { status: 'SUBMITTED', version: { increment: 1 } },
    });
  }

  async withdraw(tx: Tx, ctx: ActorContext, id: string): Promise<void> {
    await this.approvals.withdraw(tx, ctx, 'IR', id);
  }

  /** REQ-4.14: membuat item dari request yang sudah disetujui, tepat satu kali. */
  async createItem(
    tx: Tx,
    ctx: ActorContext,
    id: string,
    version: number,
  ): Promise<CreatedItemDto> {
    await this.documents.lock(tx, 'item_request', id, version);
    const request = await tx.itemRequest.findUniqueOrThrow({ where: { id } });
    if (request.status !== 'APPROVED') {
      throw wrongStatus('Item hanya bisa dibuat dari request yang sudah disetujui');
    }
    const item = await this.items.create(tx, ctx, {
      name: request.itemName,
      itemCategoryId: request.itemCategoryId,
      uomId: request.uomId,
      stockable: request.stockable,
      minStock: '0',
      erpItemCode: null,
    });
    await tx.itemRequest.update({
      where: { id },
      data: { status: 'ITEM_CREATED', itemId: item.id, version: { increment: 1 } },
    });
    await this.documents.record(tx, ctx, 'item_request', 'item_created', id, {
      itemId: item.id,
      itemCode: item.code,
    });
    return item;
  }

  private async requireMasters(tx: Tx, request: { itemCategoryId: string; uomId: string }) {
    await this.masters.requireActive(tx, 'item_category', request.itemCategoryId);
    await this.masters.requireActive(tx, 'uom', request.uomId);
  }

  private async lockOwnDraft(tx: Tx, ctx: ActorContext, id: string, version: number) {
    await this.documents.lock(tx, 'item_request', id, version);
    const request = await tx.itemRequest.findUniqueOrThrow({ where: { id } });
    if (request.requestedBy !== ctx.userId) {
      if (!readsAll(ctx)) throw documentNotFound();
      throw new ForbiddenException({
        code: 'NOT_REQUESTER',
        message: 'Hanya pembuat request yang bisa melakukan ini',
      });
    }
    assertEditable(request.status);
    return request;
  }
}

const readsAll = (ctx: ActorContext) => permissionsOf(ctx.roles).includes('item-request-all.read');

function toDto({
  itemCategory: { itemType, ...itemCategory },
  requester,
  status,
  ...row
}: Row): ItemRequestDto {
  return {
    ...row,
    // Isinya dijamin check constraint item_request_status_ck.
    status: status as ItemRequestStatus,
    itemType,
    itemCategory,
    requestedBy: requester.displayName,
  };
}

/** REQ-4.13, diperluas ke nama yang saling memuat supaya variasi kecil ikut terlihat. */
function similarItems(tx: Tx, itemCategoryId: string, name: string) {
  return tx.$queryRaw<{ id: string; code: string; name: string }[]>`
    select id, code, name
      from (select id, code, name, lower(regexp_replace(name, '\\s+', ' ', 'g')) as existing,
                   lower(regexp_replace(${name}, '\\s+', ' ', 'g')) as wanted
              from mdm.item where item_category_id = ${itemCategoryId}::uuid and active) i
     where position(wanted in existing) > 0 or position(existing in wanted) > 0
     order by existing <> wanted, code
     limit 10`;
}
