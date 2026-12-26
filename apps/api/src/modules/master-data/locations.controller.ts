import { Body, Controller, Inject, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Actor } from '../../platform/auth/auth.decorators.js';
import { assertCanActIn, readableBusinessUnits } from '../../platform/auth/bu-access.js';
import type { ActorContext } from '../../platform/db/actor-context.js';
import { DbService, type Tx } from '../../platform/db/db.service.js';
import { CreateMaster, ListMaster, SetMasterActive, UpdateMaster } from './master-endpoints.js';
import { MasterRecords, matching, pageOf, stillInUse } from './master-records.service.js';
import { assertNoStock } from './stock-guard.js';
import {
  CreateLocationDto,
  ListLocationsQuery,
  LocationPageDto,
  type LocationType,
  SetActiveDto,
  UpdateLocationDto,
} from './organization.dto.js';

@ApiTags('master-data')
@Controller('locations')
export class LocationsController {
  constructor(
    @Inject(DbService) private readonly db: DbService,
    @Inject(MasterRecords) private readonly records: MasterRecords,
  ) {}

  @ListMaster('Location', LocationPageDto)
  list(@Actor() ctx: ActorContext, @Query() query: ListLocationsQuery): Promise<LocationPageDto> {
    const where = {
      ...matching(query),
      warehouse: { businessUnitId: readableBusinessUnits(ctx) },
      warehouseId: query.warehouseId,
      type: query.type,
      binControl: query.binControl,
    };
    return this.db.run(ctx, async (tx) => {
      const rows = await tx.location.findMany({
        where,
        select: {
          id: true,
          code: true,
          name: true,
          type: true,
          ioCode: true,
          binControl: true,
          active: true,
          version: true,
          warehouse: { select: { id: true, code: true, name: true } },
        },
        ...pageOf(query),
      });
      return {
        // Isinya dijamin check constraint location_type_ck.
        items: rows.map((row) => ({ ...row, type: row.type as LocationType })),
        total: await tx.location.count({ where }),
      };
    });
  }

  @CreateMaster('Location')
  create(@Actor() ctx: ActorContext, @Body() body: CreateLocationDto): Promise<void> {
    return this.db.run(ctx, async (tx) => {
      await this.records.requireActive(tx, 'warehouse', body.warehouseId);
      await this.assertCanActInWarehouse(tx, ctx, body.warehouseId);
      await this.records.create(tx, ctx, 'location', { ...body }, (row) =>
        tx.location.createManyAndReturn({ data: row, select: { id: true }, skipDuplicates: true }),
      );
    });
  }

  @UpdateMaster('Location')
  update(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version, ...changes }: UpdateLocationDto,
  ): Promise<void> {
    return this.db.run(ctx, async (tx) => {
      await this.lock(tx, ctx, id, version);
      if (!changes.binControl && (await tx.bin.count({ where: { locationId: id } }))) {
        throw stillInUse('Kontrol bin tidak bisa dimatikan karena lokasi ini sudah punya bin');
      }
      const location = await tx.location.findUniqueOrThrow({ where: { id } });
      if (location.type !== changes.type || location.binControl !== changes.binControl) {
        // Keduanya menentukan aturan dan nilai stok yang ada di sini.
        await assertNoStock(
          tx,
          { locationId: id },
          'Tipe dan kontrol bin tidak bisa diubah karena lokasi ini masih berisi stok',
        );
      }
      await this.records.update(tx, ctx, 'location', id, { ...changes }, (data) =>
        tx.location.update({ where: { id }, data }),
      );
    });
  }

  @SetMasterActive('Location')
  setActive(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version, active }: SetActiveDto,
  ): Promise<void> {
    return this.db.run(ctx, async (tx) => {
      const warehouseId = await this.lock(tx, ctx, id, version);
      if (active) {
        await this.records.requireActive(tx, 'warehouse', warehouseId);
      } else if (await tx.bin.count({ where: { locationId: id, active: true } })) {
        throw stillInUse('Lokasi ini masih punya bin yang aktif');
      } else {
        await assertNoStock(tx, { locationId: id }, 'Lokasi ini masih berisi stok');
      }
      await this.records.setActive(tx, ctx, 'location', id, active);
    });
  }

  private async lock(tx: Tx, ctx: ActorContext, id: string, version: number): Promise<string> {
    await this.records.lock(tx, 'location', id, version);
    const { warehouseId } = await tx.location.findUniqueOrThrow({ where: { id } });
    await this.assertCanActInWarehouse(tx, ctx, warehouseId);
    return warehouseId;
  }

  private async assertCanActInWarehouse(tx: Tx, ctx: ActorContext, id: string): Promise<void> {
    const { businessUnitId } = await tx.warehouse.findUniqueOrThrow({ where: { id } });
    assertCanActIn(ctx, businessUnitId);
  }
}
