import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Inject,
  Param,
  ParseUUIDPipe,
  Query,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Actor } from '../../platform/auth/auth.decorators.js';
import type { ActorContext } from '../../platform/db/actor-context.js';
import { DbService } from '../../platform/db/db.service.js';
import { MasterQuery } from '../../platform/http/fields.js';
import { CreateMaster, ListMaster, SetMasterActive, UpdateMaster } from './master-endpoints.js';
import { MasterRecords, matching } from './master-records.service.js';
import { SetActiveDto } from './organization.dto.js';
import {
  CreateUomConversionDto,
  UomConversionPageDto,
  UpdateUomConversionDto,
} from './reference.dto.js';

const uom = { select: { id: true, code: true, name: true } } as const;

/** Konversi standar. Konversi khusus item ditambahkan bersama master item. */
@ApiTags('master-data')
@Controller('uom-conversions')
export class UomConversionsController {
  constructor(
    @Inject(DbService) private readonly db: DbService,
    @Inject(MasterRecords) private readonly records: MasterRecords,
  ) {}

  @ListMaster('UomConversion', UomConversionPageDto)
  list(@Actor() ctx: ActorContext, @Query() query: MasterQuery): Promise<UomConversionPageDto> {
    const { page, pageSize, sort, active, search } = query;
    const either = matching({ ...query, active: undefined });
    const where = { active, ...(search && { OR: [{ fromUom: either }, { toUom: either }] }) };
    const direction = sort.startsWith('-') ? 'desc' : 'asc';
    return this.db.run(ctx, async (tx) => {
      const rows = await tx.uomConversion.findMany({
        where,
        select: { id: true, fromUom: uom, toUom: uom, factor: true, active: true, version: true },
        orderBy: [{ fromUom: { code: direction } }, { toUom: { code: direction } }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      });
      return {
        items: rows.map((row) => ({ ...row, factor: row.factor.toFixed() })),
        total: await tx.uomConversion.count({ where }),
      };
    });
  }

  @CreateMaster('UomConversion')
  create(@Actor() ctx: ActorContext, @Body() body: CreateUomConversionDto): Promise<void> {
    if (body.fromUomId === body.toUomId) {
      throw new BadRequestException({
        code: 'SAME_UOM',
        message: 'Satuan asal dan tujuan harus berbeda',
      });
    }
    return this.db.run(ctx, async (tx) => {
      await this.records.requireActive(tx, 'uom', body.fromUomId);
      await this.records.requireActive(tx, 'uom', body.toUomId);
      const [created] = await tx.uomConversion.createManyAndReturn({
        data: { ...body, organizationId: ctx.organizationId },
        select: { id: true },
        skipDuplicates: true,
      });
      if (!created) {
        throw new ConflictException({
          code: 'CONVERSION_EXISTS',
          message: 'Konversi untuk pasangan satuan ini sudah ada, mungkin dengan arah sebaliknya',
        });
      }
      await this.records.record(tx, ctx, 'uom_conversion', 'created', created.id, { ...body });
    });
  }

  @UpdateMaster('UomConversion')
  update(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version, factor }: UpdateUomConversionDto,
  ): Promise<void> {
    return this.db.run(ctx, async (tx) => {
      await this.records.lock(tx, 'uom_conversion', id, version);
      await this.records.update(tx, ctx, 'uom_conversion', id, { factor }, (data) =>
        tx.uomConversion.update({ where: { id }, data }),
      );
    });
  }

  @SetMasterActive('UomConversion')
  setActive(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version, active }: SetActiveDto,
  ): Promise<void> {
    return this.db.run(ctx, async (tx) => {
      await this.records.lock(tx, 'uom_conversion', id, version);
      if (active) {
        const row = await tx.uomConversion.findUniqueOrThrow({ where: { id } });
        await this.records.requireActive(tx, 'uom', row.fromUomId);
        await this.records.requireActive(tx, 'uom', row.toUomId);
      }
      await this.records.setActive(tx, ctx, 'uom_conversion', id, active);
    });
  }
}
