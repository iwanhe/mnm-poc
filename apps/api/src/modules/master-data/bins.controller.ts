import {
  BadRequestException,
  Body,
  Controller,
  Inject,
  Param,
  ParseUUIDPipe,
  Query,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Actor } from '../../platform/auth/auth.decorators.js';
import { assertCanActIn, readableBusinessUnits } from '../../platform/auth/bu-access.js';
import type { ActorContext } from '../../platform/db/actor-context.js';
import { DbService, type Tx } from '../../platform/db/db.service.js';
import { CreateMaster, ListMaster, SetMasterActive } from './master-endpoints.js';
import { codeTaken, MasterRecords, pageOf } from './master-records.service.js';
import { BinPageDto, CreateBinDto, ListBinsQuery, SetActiveDto } from './organization.dto.js';

/** Bin hanya punya kode, jadi tidak ada yang bisa diubah selain statusnya. */
@ApiTags('master-data')
@Controller('bins')
export class BinsController {
  constructor(
    @Inject(DbService) private readonly db: DbService,
    @Inject(MasterRecords) private readonly records: MasterRecords,
  ) {}

  @ListMaster('Bin', BinPageDto)
  list(@Actor() ctx: ActorContext, @Query() query: ListBinsQuery): Promise<BinPageDto> {
    const where = {
      active: query.active,
      code: { contains: query.search ?? '', mode: 'insensitive' as const },
      locationId: query.locationId,
      location: { warehouse: { businessUnitId: readableBusinessUnits(ctx) } },
    };
    const { skip, take } = pageOf(query);
    return this.db.run(ctx, async (tx) => ({
      items: await tx.bin.findMany({
        where,
        select: {
          id: true,
          code: true,
          active: true,
          version: true,
          location: { select: { id: true, code: true, name: true } },
        },
        orderBy: { code: query.sort.startsWith('-') ? 'desc' : 'asc' },
        skip,
        take,
      }),
      total: await tx.bin.count({ where }),
    }));
  }

  @CreateMaster('Bin')
  create(@Actor() ctx: ActorContext, @Body() body: CreateBinDto): Promise<void> {
    return this.db.run(ctx, async (tx) => {
      await this.records.requireActive(tx, 'location', body.locationId);
      if (!(await this.locationOf(tx, ctx, body.locationId)).binControl) {
        throw new BadRequestException({
          code: 'BIN_NOT_ALLOWED',
          message: 'Lokasi ini tidak memakai bin',
        });
      }
      const [created] = await tx.bin.createManyAndReturn({
        data: { organizationId: ctx.organizationId, ...body },
        select: { id: true },
        skipDuplicates: true,
      });
      if (!created) throw codeTaken(body.code);
      await this.records.record(tx, ctx, 'bin', 'created', created.id, { ...body });
    });
  }

  @SetMasterActive('Bin')
  setActive(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version, active }: SetActiveDto,
  ): Promise<void> {
    return this.db.run(ctx, async (tx) => {
      await this.records.lock(tx, 'bin', id, version);
      const { locationId } = await tx.bin.findUniqueOrThrow({ where: { id } });
      await this.locationOf(tx, ctx, locationId);
      if (active) await this.records.requireActive(tx, 'location', locationId);
      await this.records.setActive(tx, ctx, 'bin', id, active);
    });
  }

  private async locationOf(tx: Tx, ctx: ActorContext, id: string) {
    const location = await tx.location.findUniqueOrThrow({
      where: { id },
      select: { binControl: true, warehouse: { select: { businessUnitId: true } } },
    });
    assertCanActIn(ctx, location.warehouse.businessUnitId);
    return location;
  }
}
