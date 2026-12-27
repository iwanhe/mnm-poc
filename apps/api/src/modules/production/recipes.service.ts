import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  type OnModuleInit,
} from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client.js';
import { ApprovalService } from '../../platform/approval/approval.service.js';
import { assertCanActIn, readableBusinessUnits } from '../../platform/auth/bu-access.js';
import { permissionsOf } from '../../platform/auth/roles.js';
import type { ActorContext } from '../../platform/db/actor-context.js';
import type { Tx } from '../../platform/db/db.service.js';
import {
  assertEditable,
  documentNotFound,
  DocumentsService,
  EDITABLE,
  wrongStatus,
} from '../../platform/documents/documents.service.js';
import { requireStockItems } from '../inventory/goods-access.js';
import { reference, stockItem, toStockItem } from '../inventory/stock-select.js';
import type { CreatedDocumentDto } from '../inventory/transfers.dto.js';
import type {
  CreateRecipeDto,
  ListRecipesQuery,
  RecipeCommand,
  RecipeContentDto,
  RecipePageDto,
  RecipeStatus,
  RecipeVersionDto,
} from './recipes.dto.js';

/** BU yang memproduksi dengan recipe. Engineering memakai BOQ per proyek. */
const RECIPE_UNITS: Record<string, { multiLevel: boolean }> = {
  PRT: { multiLevel: true },
  LEM: { multiLevel: false },
};

const link = { id: true, versionNo: true, status: true } as const;

const full = {
  ...link,
  recipeId: true,
  outputQty: true,
  notes: true,
  createdAt: true,
  version: true,
  creator: { select: { displayName: true } },
  recipe: {
    select: {
      recipeNo: true,
      itemId: true,
      businessUnitId: true,
      item: stockItem,
      businessUnit: reference,
      versions: { select: link, orderBy: { versionNo: 'desc' } },
    },
  },
  components: {
    select: {
      kind: true,
      itemId: true,
      item: stockItem,
      qty: true,
      scrapPct: true,
      setupQty: true,
    },
    orderBy: { lineNo: 'asc' },
  },
  operations: {
    select: {
      name: true,
      workCenterId: true,
      workCenter: reference,
      setupHours: true,
      outputPerHour: true,
      workers: true,
      subconPrice: true,
    },
    orderBy: { seqNo: 'asc' },
  },
} as const satisfies Prisma.RecipeVersionSelect;

type Full = Prisma.RecipeVersionGetPayload<{ select: typeof full }>;

/** Recipe berversi. Versi yang disetujui tidak pernah berubah; versi baru menggantikannya. */
@Injectable()
export class RecipesService implements OnModuleInit {
  constructor(
    @Inject(ApprovalService) private readonly approvals: ApprovalService,
    @Inject(DocumentsService) private readonly documents: DocumentsService,
  ) {}

  onModuleInit(): void {
    const setStatus = (tx: Tx, id: string, status: RecipeStatus) =>
      tx.recipeVersion.update({
        where: { id, status: 'SUBMITTED' },
        data: { status, version: { increment: 1 } },
      });
    this.approvals.register('RC', {
      onApproved: async (tx, _, { docId }) => {
        const { recipeId, recipe } = await tx.recipeVersion.findUniqueOrThrow({
          where: { id: docId },
          select: { recipeId: true, recipe: true },
        });
        // Dua recipe yang saling memakai tidak boleh disetujui bersamaan.
        await tx.$executeRaw`
          select pg_advisory_xact_lock(hashtextextended('recipe/' || ${recipe.businessUnitId}, 0))`;
        await this.assertNoLoop(tx, recipe, docId);
        await tx.recipeVersion.updateMany({
          where: { recipeId, status: 'APPROVED' },
          data: { status: 'OBSOLETE', version: { increment: 1 } },
        });
        await setStatus(tx, docId, 'APPROVED');
      },
      onRejected: async (tx, _, { docId }) => void (await setStatus(tx, docId, 'REJECTED')),
      onWithdrawn: async (tx, _, { docId }) => void (await setStatus(tx, docId, 'DRAFT')),
    });
  }

  async list(tx: Tx, ctx: ActorContext, query: ListRecipesQuery): Promise<RecipePageDto> {
    const { search, status, page, pageSize } = query;
    const contains = { contains: search ?? '', mode: 'insensitive' } as const;
    const where: Prisma.RecipeWhereInput = {
      businessUnitId: readableBusinessUnits(ctx),
      ...(status && { versions: { some: { status } } }),
      ...(search && {
        OR: [{ recipeNo: contains }, { item: { OR: [{ code: contains }, { name: contains }] } }],
      }),
    };
    const rows = await tx.recipe.findMany({
      where,
      select: {
        id: true,
        recipeNo: true,
        item: stockItem,
        businessUnit: reference,
        versions: { select: link, orderBy: { versionNo: 'desc' } },
      },
      orderBy: { id: 'desc' },
      skip: (page - 1) * pageSize,
      take: pageSize,
    });
    return {
      items: rows.map(({ versions, item, ...row }) => ({
        ...row,
        item: toStockItem(item),
        approved: versions.map(toLink).find((version) => version.status === 'APPROVED') ?? null,
        latest: toLink(versions[0]!),
      })),
      total: await tx.recipe.count({ where }),
    };
  }

  async detail(tx: Tx, ctx: ActorContext, id: string): Promise<RecipeVersionDto> {
    const row = await tx.recipeVersion.findFirst({
      where: { id, recipe: { businessUnitId: readableBusinessUnits(ctx) } },
      select: full,
    });
    if (!row) throw documentNotFound();
    const { recipe } = row;
    const of = (kind: string) => row.components.filter((component) => component.kind === kind);
    return {
      ...toLink(row),
      recipeId: row.recipeId,
      recipeNo: recipe.recipeNo,
      item: toStockItem(recipe.item),
      businessUnit: recipe.businessUnit,
      outputQty: row.outputQty.toFixed(),
      notes: row.notes,
      createdBy: row.creator.displayName,
      createdAt: row.createdAt,
      version: row.version,
      materials: of('MATERIAL').map((line) => ({
        item: toStockItem(line.item),
        qty: line.qty.toFixed(),
        scrapPct: line.scrapPct.toFixed(),
        setupQty: line.setupQty.toFixed(),
      })),
      byProducts: of('BY_PRODUCT').map((line) => ({
        item: toStockItem(line.item),
        qty: line.qty.toFixed(),
      })),
      operations: row.operations.map((operation) => ({
        name: operation.name,
        workCenter: operation.workCenter,
        setupHours: operation.setupHours.toFixed(),
        outputPerHour: operation.outputPerHour?.toFixed() ?? null,
        workers: operation.workers,
        subconPrice: operation.subconPrice?.toFixed() ?? null,
      })),
      versions: recipe.versions.map(toLink),
      commands: commandsFor(ctx, row),
      decidableStepId: await this.approvals.decidableStepOf(tx, ctx, id),
      approvals: await this.approvals.history(tx, 'RC', id),
    };
  }

  /** Hasilnya id versi pertama. */
  async create(
    tx: Tx,
    ctx: ActorContext,
    { itemId, businessUnitId, ...content }: CreateRecipeDto,
  ): Promise<CreatedDocumentDto> {
    assertCanActIn(ctx, businessUnitId);
    await requireStockItems(tx, [{ itemId }]);
    if (await tx.recipe.count({ where: { itemId } })) throw recipeExists();
    await this.assertContent(tx, { itemId, businessUnitId }, content);
    const recipeNo = await this.documents.nextNumber(tx, ctx, 'RC', businessUnitId);
    const { organizationId } = ctx;
    const [recipe] = await tx.recipe.createManyAndReturn({
      data: { organizationId, recipeNo, itemId, businessUnitId },
      select: { id: true },
      skipDuplicates: true,
    });
    if (!recipe) throw recipeExists();
    const id = await this.addVersion(tx, ctx, recipe.id, 1, content);
    await this.documents.record(tx, ctx, 'recipe_version', 'created', id, { recipeNo });
    return { id, docNo: `${recipeNo} v1` };
  }

  async update(
    tx: Tx,
    ctx: ActorContext,
    id: string,
    version: number,
    content: RecipeContentDto,
  ): Promise<void> {
    const row = await this.lock(tx, ctx, id, version);
    assertEditable(row.status);
    await this.assertContent(tx, row.recipe, content);
    await tx.recipeComponent.deleteMany({ where: { versionId: id } });
    await tx.recipeOperation.deleteMany({ where: { versionId: id } });
    await this.writeContent(tx, ctx, id, content);
    await tx.recipeVersion.update({
      where: { id },
      data: {
        outputQty: content.outputQty,
        notes: content.notes ?? null,
        version: { increment: 1 },
      },
    });
    await this.documents.record(tx, ctx, 'recipe_version', 'updated', id);
  }

  async submit(tx: Tx, ctx: ActorContext, id: string, version: number): Promise<void> {
    const row = await this.lock(tx, ctx, id, version);
    assertEditable(row.status);
    const { recipe } = row;
    // Master bisa berubah sejak draft disimpan.
    await this.assertContent(tx, recipe, {
      materials: row.components.filter(({ kind }) => kind === 'MATERIAL'),
      byProducts: row.components.filter(({ kind }) => kind === 'BY_PRODUCT'),
      operations: row.operations.map((operation) => ({
        ...operation,
        setupHours: operation.setupHours.toFixed(),
      })),
    });
    await this.assertNoLoop(tx, recipe, id);
    await this.approvals.submit(tx, ctx, {
      docType: 'RC',
      docId: id,
      docNo: `${recipe.recipeNo} v${row.versionNo}`,
      title: `Recipe ${recipe.item.name}`.slice(0, 200),
      businessUnitId: recipe.businessUnitId,
      steps: [{ role: 'PRODUCTION_MANAGER' }],
    });
    await this.setStatus(tx, id, 'SUBMITTED');
  }

  withdraw(tx: Tx, ctx: ActorContext, id: string): Promise<void> {
    return this.approvals.withdraw(tx, ctx, 'RC', id);
  }

  /** Versi baru dengan isi yang sama, untuk diubah. Versi lama tetap berlaku sampai diganti. */
  async revise(tx: Tx, ctx: ActorContext, id: string): Promise<CreatedDocumentDto> {
    const row = await this.lock(tx, ctx, id);
    const { recipe } = row;
    await tx.$queryRaw`select 1 from production.recipe where id = ${row.recipeId}::uuid for update`;
    const versions = await tx.recipeVersion.findMany({
      where: { recipeId: row.recipeId },
      orderBy: { versionNo: 'desc' },
    });
    if (!revisable(row, versions)) {
      throw wrongStatus('Selesaikan dulu versi yang sedang disiapkan');
    }
    const versionNo = versions[0]!.versionNo + 1;
    const material = (kind: string) =>
      row.components
        .filter((component) => component.kind === kind)
        .map((component) => ({
          itemId: component.itemId,
          qty: component.qty.toFixed(),
          scrapPct: component.scrapPct.toFixed(),
          setupQty: component.setupQty.toFixed(),
        }));
    const newId = await this.addVersion(tx, ctx, row.recipeId, versionNo, {
      outputQty: row.outputQty.toFixed(),
      notes: row.notes,
      materials: material('MATERIAL'),
      byProducts: material('BY_PRODUCT'),
      operations: row.operations.map((operation) => ({
        name: operation.name,
        workCenterId: operation.workCenterId,
        setupHours: operation.setupHours.toFixed(),
        outputPerHour: operation.outputPerHour?.toFixed() ?? null,
        workers: operation.workers,
        subconPrice: operation.subconPrice?.toFixed() ?? null,
      })),
    });
    await this.documents.record(tx, ctx, 'recipe_version', 'created', newId, {
      copiedFrom: row.versionNo,
    });
    return { id: newId, docNo: `${recipe.recipeNo} v${versionNo}` };
  }

  /** Menghentikan versi yang berlaku tanpa pengganti. */
  async retire(
    tx: Tx,
    ctx: ActorContext,
    id: string,
    version: number,
    reason: string,
  ): Promise<void> {
    const row = await this.lock(tx, ctx, id, version);
    if (row.status !== 'APPROVED')
      throw wrongStatus('Hanya versi yang berlaku yang bisa dihentikan');
    await this.setStatus(tx, id, 'OBSOLETE');
    await this.documents.record(tx, ctx, 'recipe_version', 'retired', id, { reason });
  }

  private async lock(tx: Tx, ctx: ActorContext, id: string, version?: number): Promise<Full> {
    await this.documents.lock(tx, 'recipe_version', id, version);
    const row = await tx.recipeVersion.findUniqueOrThrow({ where: { id }, select: full });
    assertCanActIn(ctx, row.recipe.businessUnitId);
    return row;
  }

  private async setStatus(tx: Tx, id: string, status: RecipeStatus): Promise<void> {
    await tx.recipeVersion.update({
      where: { id },
      data: { status, version: { increment: 1 } },
    });
  }

  private async assertContent(
    tx: Tx,
    { itemId, businessUnitId }: { itemId: string; businessUnitId: string },
    content: {
      materials: {
        itemId: string;
        qty: string | Prisma.Decimal;
        setupQty: string | Prisma.Decimal;
      }[];
      byProducts: { itemId: string }[];
      operations: {
        workCenterId: string | null;
        setupHours: string;
        outputPerHour: unknown;
        workers: number;
        subconPrice: unknown;
      }[];
    },
  ): Promise<void> {
    const { code } = await tx.businessUnit.findUniqueOrThrow({ where: { id: businessUnitId } });
    const unit = RECIPE_UNITS[code];
    if (!unit) throw invalid('UNIT_WITHOUT_RECIPE', 'Business Unit ini tidak memakai recipe');
    const { materials, byProducts, operations } = content;
    if ([...materials, ...byProducts].some((line) => line.itemId === itemId)) {
      throw invalid(
        'RECIPE_LOOP',
        'Item yang dibuat tidak bisa menjadi material atau by-product-nya',
      );
    }
    await requireStockItems(tx, materials);
    if (byProducts.length > 0) await requireStockItems(tx, byProducts);
    if (materials.some((line) => Number(line.qty) + Number(line.setupQty) === 0)) {
      throw invalid('MATERIAL_WITHOUT_QTY', 'Isi qty atau qty make-ready di setiap material');
    }
    if (!unit.multiLevel) {
      const made = await tx.recipe.findFirst({
        where: { businessUnitId, itemId: { in: materials.map((line) => line.itemId) } },
        select: { item: true },
      });
      if (made) {
        throw invalid(
          'SINGLE_LEVEL_ONLY',
          `Recipe BU ini satu tingkat, sedangkan ${made.item.code} punya recipe sendiri`,
        );
      }
    }
    for (const operation of operations) {
      const inHouse = operation.workCenterId !== null && operation.workCenterId !== undefined;
      const complete = inHouse
        ? operation.outputPerHour != null && operation.subconPrice == null
        : operation.subconPrice != null &&
          operation.outputPerHour == null &&
          operation.workers === 0 &&
          Number(operation.setupHours) === 0;
      if (!complete) {
        throw invalid(
          'OPERATION_INCOMPLETE',
          'Proses di mesin sendiri butuh hasil per jam. Proses vendor hanya butuh harga per satuan.',
        );
      }
    }
    const centers = [...new Set(operations.flatMap((operation) => operation.workCenterId ?? []))];
    const known = await tx.workCenter.count({
      where: { id: { in: centers }, businessUnitId, active: true },
    });
    if (known !== centers.length) {
      throw invalid('WORK_CENTER_UNKNOWN', 'Ada mesin yang tidak aktif atau milik BU lain');
    }
  }

  /** Menelusuri recipe yang berlaku dari material versi ini sampai kembali ke itemnya sendiri. */
  private async assertNoLoop(
    tx: Tx,
    { itemId, businessUnitId }: { itemId: string; businessUnitId: string },
    versionId: string,
  ): Promise<void> {
    const [loop] = await tx.$queryRaw<{ code: string }[]>`
      with recursive uses as (
        select item_id from production.recipe_component
         where version_id = ${versionId}::uuid and kind = 'MATERIAL'
        union
        select c.item_id
          from uses u
          join production.recipe r on r.item_id = u.item_id
           and r.business_unit_id = ${businessUnitId}::uuid
          join production.recipe_version v on v.recipe_id = r.id and v.status = 'APPROVED'
          join production.recipe_component c on c.version_id = v.id and c.kind = 'MATERIAL'
      )
      select i.code from uses u join mdm.item i on i.id = u.item_id
       where u.item_id = ${itemId}::uuid`;
    if (loop) {
      throw new ConflictException({
        code: 'RECIPE_LOOP',
        message: `Material recipe ini dibuat dari ${loop.code} sendiri, jadi tidak pernah selesai`,
      });
    }
  }

  private async addVersion(
    tx: Tx,
    ctx: ActorContext,
    recipeId: string,
    versionNo: number,
    content: RecipeContentDto,
  ): Promise<string> {
    const { id } = await tx.recipeVersion.create({
      data: {
        organizationId: ctx.organizationId,
        recipeId,
        versionNo,
        outputQty: content.outputQty,
        notes: content.notes ?? null,
        createdBy: ctx.userId,
      },
      select: { id: true },
    });
    await this.writeContent(tx, ctx, id, content);
    return id;
  }

  private async writeContent(
    tx: Tx,
    { organizationId }: ActorContext,
    versionId: string,
    { materials, byProducts, operations }: RecipeContentDto,
  ): Promise<void> {
    await tx.recipeComponent.createMany({
      data: [
        ...materials.map((line) => ({ ...line, kind: 'MATERIAL' })),
        ...byProducts.map(({ itemId, qty }) => ({
          itemId,
          qty,
          kind: 'BY_PRODUCT',
          scrapPct: '0',
          setupQty: '0',
        })),
      ].map((line, index) => ({ ...line, organizationId, versionId, lineNo: index + 1 })),
    });
    await tx.recipeOperation.createMany({
      data: operations.map((operation, index) => ({
        ...operation,
        organizationId,
        versionId,
        seqNo: (index + 1) * 10,
      })),
    });
  }
}

const toLink = ({ id, versionNo, status }: { id: string; versionNo: number; status: string }) => ({
  id,
  versionNo,
  status: status as RecipeStatus,
});

const isOpen = ({ status }: { status: string }) => [...EDITABLE, 'SUBMITTED'].includes(status);

/** Versi baru selalu disalin dari versi yang berlaku, atau dari yang terakhir bila tidak ada. */
const revisable = (row: { id: string }, versions: { id: string; status: string }[]) => {
  const source = versions.find(({ status }) => status === 'APPROVED') ?? versions[0];
  return !versions.some(isOpen) && source?.id === row.id;
};

function commandsFor(ctx: ActorContext, row: Full): RecipeCommand[] {
  if (!ctx.buIds.includes(row.recipe.businessUnitId)) return [];
  const permissions = permissionsOf(ctx.roles);
  const creates = permissions.includes('recipe.create');
  const retires = permissions.includes('recipe.retire');
  return [
    ...(creates && EDITABLE.includes(row.status) ? (['update', 'submit'] as const) : []),
    ...(creates && row.status === 'SUBMITTED' ? (['withdraw'] as const) : []),
    ...(creates && revisable(row, row.recipe.versions) ? (['revise'] as const) : []),
    ...(retires && row.status === 'APPROVED' ? (['retire'] as const) : []),
  ];
}

const invalid = (code: string, message: string) => new BadRequestException({ code, message });

const recipeExists = () =>
  new ConflictException({
    code: 'RECIPE_EXISTS',
    message: 'Item ini sudah punya recipe. Buat versi baru dari recipe itu.',
  });
