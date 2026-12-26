import { BadRequestException, Body, Controller, Inject, Query } from '@nestjs/common';
import { ApiProperty, ApiTags } from '@nestjs/swagger';
import type { Prisma } from '../../generated/prisma/client.js';
import { Actor } from '../../platform/auth/auth.decorators.js';
import { assertCanActIn } from '../../platform/auth/bu-access.js';
import type { ActorContext } from '../../platform/db/actor-context.js';
import { DbService, type Tx } from '../../platform/db/db.service.js';
import { DocumentsService, today } from '../../platform/documents/documents.service.js';
import { CreateEndpoint, ReadEndpoint } from '../../platform/http/endpoints.js';
import { IdField, OptionalId, PageQuery, TextField } from '../../platform/http/fields.js';
import { IdempotencyKey } from '../../platform/idempotency/idempotency-key.decorator.js';
import { IdempotencyService } from '../../platform/idempotency/idempotency.service.js';
import { ReferenceDto } from '../master-data/organization.dto.js';
import { OptionalLotNo, PositiveQuantity, StockItemDto } from './stock.dto.js';
import { StockPostingService } from './stock-posting.service.js';
import { readableLocation, reference, stockItem, toStockItem } from './stock-select.js';
import { CreatedDocumentDto } from './transfers.dto.js';

class CreateAvalConversionDto {
  @IdField()
  sourceBalanceId!: string;

  @PositiveQuantity()
  sourceQty!: string;

  @IdField()
  targetItemId!: string;

  @IdField()
  targetLocationId!: string;

  @OptionalId()
  targetBinId!: string | null;

  @OptionalLotNo()
  targetLotNo!: string | null;

  @PositiveQuantity()
  weightKg!: string;

  @TextField(50)
  baNo!: string;
}

class AvalConversionDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  conversionNo!: string;

  @ApiProperty({ format: 'date' })
  conversionDate!: string;

  @ApiProperty({ type: StockItemDto })
  sourceItem!: StockItemDto;

  @ApiProperty()
  sourceQty!: string;

  @ApiProperty({ type: ReferenceDto })
  sourceLocation!: ReferenceDto;

  @ApiProperty({ type: StockItemDto })
  targetItem!: StockItemDto;

  @ApiProperty()
  weightKg!: string;

  @ApiProperty({ type: ReferenceDto })
  targetLocation!: ReferenceDto;

  @ApiProperty()
  baNo!: string;

  @ApiProperty()
  createdBy!: string;
}

class AvalConversionPageDto {
  @ApiProperty({ type: [AvalConversionDto] })
  items!: AvalConversionDto[];

  @ApiProperty()
  total!: number;
}

/** Waste ditimbang menjadi aval. Keduanya tanpa nilai, jadi tidak ada jurnal (REQ-5.27). */
@ApiTags('aval-conversions')
@Controller('aval-conversions')
export class AvalConversionsController {
  constructor(
    @Inject(DbService) private readonly db: DbService,
    @Inject(DocumentsService) private readonly documents: DocumentsService,
    @Inject(StockPostingService) private readonly stock: StockPostingService,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
  ) {}

  @ReadEndpoint('', {
    operationId: 'listAvalConversions',
    summary: 'Konversi aval di BU user, dari yang terbaru',
    permission: 'stock.read',
    type: AvalConversionPageDto,
  })
  list(@Actor() ctx: ActorContext, @Query() query: PageQuery): Promise<AvalConversionPageDto> {
    const { search, page, pageSize } = query;
    const contains = { contains: search ?? '', mode: 'insensitive' } as const;
    const where: Prisma.AvalConversionWhereInput = {
      targetLocation: readableLocation(ctx),
      ...(search && {
        OR: [
          { conversionNo: contains },
          { baNo: contains },
          { targetItem: { name: contains } },
          { sourceBalance: { item: { name: contains } } },
        ],
      }),
    };
    return this.db.run(ctx, async (tx) => {
      const rows = await tx.avalConversion.findMany({
        where,
        select: {
          id: true,
          conversionNo: true,
          conversionDate: true,
          sourceQty: true,
          weightKg: true,
          baNo: true,
          sourceBalance: { select: { item: stockItem, location: reference } },
          targetItem: stockItem,
          targetLocation: reference,
          creator: { select: { displayName: true } },
        },
        orderBy: { id: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      });
      return {
        items: rows.map(({ sourceBalance, creator, ...row }) => ({
          id: row.id,
          conversionNo: row.conversionNo,
          conversionDate: row.conversionDate.toISOString().slice(0, 10),
          sourceItem: toStockItem(sourceBalance.item),
          sourceQty: row.sourceQty.toFixed(),
          sourceLocation: sourceBalance.location,
          targetItem: toStockItem(row.targetItem),
          weightKg: row.weightKg.toFixed(),
          targetLocation: row.targetLocation,
          baNo: row.baNo,
          createdBy: creator.displayName,
        })),
        total: await tx.avalConversion.count({ where }),
      };
    });
  }

  @CreateEndpoint('', {
    operationId: 'createAvalConversion',
    summary: 'Konversi waste menjadi aval; langsung diposting hari ini',
    permission: 'stock.post',
    type: CreatedDocumentDto,
  })
  create(
    @Actor() ctx: ActorContext,
    @IdempotencyKey() key: string,
    @Body() body: CreateAvalConversionDto,
  ): Promise<CreatedDocumentDto> {
    return this.idempotency.document(ctx, 'aval-conversion.create', key, body, (tx) =>
      this.convert(tx, ctx, body),
    );
  }

  private async convert(
    tx: Tx,
    ctx: ActorContext,
    { targetLotNo, ...input }: CreateAvalConversionDto,
  ): Promise<CreatedDocumentDto> {
    const place = { select: { id: true, type: true, warehouse: true } } as const;
    const source = await tx.stockBalance.findUnique({
      where: { id: input.sourceBalanceId },
      include: { location: place },
    });
    const target = await tx.location.findUnique({
      where: { id: input.targetLocationId },
      ...place,
    });
    const targetItem = await tx.item.findUnique({
      where: { id: input.targetItemId },
      include: { uom: true },
    });
    const businessUnitId = source?.location.warehouse.businessUnitId;
    if (!source || !businessUnitId || source.location.type !== 'WASTE' || target?.type !== 'AVAL') {
      throw invalid('PLACE_UNKNOWN', 'Asalnya harus lokasi waste, dan tujuannya lokasi aval');
    }
    assertCanActIn(ctx, businessUnitId);
    assertCanActIn(ctx, target.warehouse.businessUnitId);
    if (targetItem?.uom.code !== 'KG') {
      throw invalid('TARGET_NOT_KG', 'Item aval harus bersatuan KG, karena dicatat dari timbangan');
    }

    const conversionDate = await today(tx);
    const conversionNo = await this.documents.nextNumber(tx, ctx, 'AV', businessUnitId);
    const id = await tx.$queryRaw<{ id: string }[]>`select uuidv7() as id`.then(([row]) => row!.id);
    const [, received] = await this.stock.post(tx, ctx, {
      txnDate: conversionDate,
      source: { type: 'AV', id, no: conversionNo },
      moves: [
        {
          txnType: 'CONV_OUT',
          itemId: source.itemId,
          qty: input.sourceQty,
          locationId: source.locationId,
          binId: source.binId,
          lotId: source.lotId,
          ownerCustomerId: source.ownerCustomerId,
          reference: input.baNo,
        },
        {
          txnType: 'CONV_IN',
          itemId: input.targetItemId,
          qty: input.weightKg,
          locationId: input.targetLocationId,
          binId: input.targetBinId,
          lotNo: targetLotNo,
          reference: input.baNo,
        },
      ],
    });
    await tx.avalConversion.create({
      data: {
        ...input,
        id,
        targetBinId: input.targetBinId ?? null,
        targetLotId: received!.lotId,
        conversionNo,
        conversionDate: new Date(conversionDate),
        organizationId: ctx.organizationId,
        createdBy: ctx.userId,
      },
    });
    await this.documents.record(tx, ctx, 'aval_conversion', 'posted', id, { conversionNo });
    return { id, docNo: conversionNo };
  }
}

const invalid = (code: string, message: string) => new BadRequestException({ code, message });
