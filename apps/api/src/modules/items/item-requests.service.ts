import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  type OnModuleInit,
} from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client.js';
import { ApprovalService } from '../../platform/approval/approval.service.js';
import { AuditService } from '../../platform/audit/audit.service.js';
import { permissionsOf } from '../../platform/auth/roles.js';
import type { ActorContext } from '../../platform/db/actor-context.js';
import type { Tx } from '../../platform/db/db.service.js';
import { NumberingService } from '../../platform/numbering/numbering.service.js';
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
    @Inject(NumberingService) private readonly numbering: NumberingService,
    @Inject(MasterRecords) private readonly masters: MasterRecords,
    @Inject(ItemsService) private readonly items: ItemsService,
    @Inject(AuditService) private readonly audit: AuditService,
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
    if (!row || (row.requestedBy !== ctx.userId && !readsAll(ctx))) throw notFound();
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
    const [today] = await tx.$queryRaw<{ date: string; org: string }[]>`
      select (now() at time zone 'Asia/Jakarta')::date::text as date, code as org
        from core.organization where id = ${ctx.organizationId}::uuid`;
    // Request item tidak milik satu BU, jadi nomornya memakai kode organisasi.
    const requestNo = await this.numbering.next(tx, ctx, 'IR', today!.org, today!.date);
    const { id } = await tx.itemRequest.create({
      data: { ...input, requestNo, organizationId: ctx.organizationId, requestedBy: ctx.userId },
      select: { id: true },
    });
    await this.record(tx, ctx, 'created', id, { requestNo, ...input });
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
    await this.record(tx, ctx, 'updated', id, { ...input });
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
    const request = await this.lock(tx, id, version);
    if (request.status !== 'APPROVED') {
      throw new ConflictException({
        code: 'REQUEST_NOT_APPROVED',
        message: 'Item hanya bisa dibuat dari request yang sudah disetujui',
      });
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
    await this.record(tx, ctx, 'item_created', id, { itemId: item.id, itemCode: item.code });
    return item;
  }

  private async requireMasters(tx: Tx, request: { itemCategoryId: string; uomId: string }) {
    await this.masters.requireActive(tx, 'item_category', request.itemCategoryId);
    await this.masters.requireActive(tx, 'uom', request.uomId);
  }

  private async lockOwnDraft(tx: Tx, ctx: ActorContext, id: string, version: number) {
    const request = await this.lock(tx, id, version, ctx);
    if (request.status !== 'DRAFT' && request.status !== 'REJECTED') {
      throw new ConflictException({
        code: 'REQUEST_LOCKED',
        message: 'Request hanya bisa diubah atau diajukan saat masih draft atau setelah ditolak',
      });
    }
    return request;
  }

  /** Mengunci request sampai transaksi selesai. `owner` diisi bila hanya pembuatnya yang boleh. */
  private async lock(tx: Tx, id: string, version: number, owner?: ActorContext) {
    await tx.$queryRaw`select 1 from mdm.item_request where id = ${id}::uuid for update`;
    const request = await tx.itemRequest.findUnique({ where: { id } });
    if (!request) throw notFound();
    if (owner && request.requestedBy !== owner.userId) {
      if (!readsAll(owner)) throw notFound();
      throw new ForbiddenException({
        code: 'NOT_REQUESTER',
        message: 'Hanya pembuat request yang bisa melakukan ini',
      });
    }
    if (request.version !== version) {
      throw new ConflictException({
        code: 'VERSION_CONFLICT',
        message: 'Request sudah berubah sejak dibuka. Muat ulang, lalu coba lagi.',
      });
    }
    return request;
  }

  private record(
    tx: Tx,
    ctx: ActorContext,
    change: string,
    entityId: string,
    details: Prisma.InputJsonObject,
  ): Promise<void> {
    return this.audit.record(tx, ctx, {
      action: `item_request.${change}`,
      actorUserId: ctx.userId,
      entityType: 'item_request',
      entityId,
      details,
    });
  }
}

const readsAll = (ctx: ActorContext) => permissionsOf(ctx.roles).includes('item-request-all.read');

function notFound(): NotFoundException {
  return new NotFoundException({ code: 'REQUEST_NOT_FOUND', message: 'Request tidak ditemukan' });
}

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
