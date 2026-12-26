import { Body, Controller, Inject, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Actor } from '../../platform/auth/auth.decorators.js';
import { permissionsOf } from '../../platform/auth/roles.js';
import type { ActorContext } from '../../platform/db/actor-context.js';
import { DbService } from '../../platform/db/db.service.js';

import { CreateMaster, ListMaster, SetMasterActive, UpdateMaster } from './master-endpoints.js';
import { MasterRecords, matching, pageOf } from './master-records.service.js';
import { SetActiveDto } from './organization.dto.js';
import {
  CreateVendorDto,
  ListVendorsQuery,
  UpdateVendorDto,
  VendorPageDto,
  type VendorType,
} from './reference.dto.js';

@ApiTags('master-data')
@Controller('vendors')
export class VendorsController {
  constructor(
    @Inject(DbService) private readonly db: DbService,
    @Inject(MasterRecords) private readonly records: MasterRecords,
  ) {}

  @ListMaster('Vendor', VendorPageDto)
  list(@Actor() ctx: ActorContext, @Query() query: ListVendorsQuery): Promise<VendorPageDto> {
    const where = { ...matching(query), type: query.type };
    const readsTaxId = permissionsOf(ctx.roles).includes('tax-id.read');
    return this.db.run(ctx, async (tx) => {
      const rows = await tx.vendor.findMany({
        where,
        select: {
          id: true,
          code: true,
          name: true,
          active: true,
          version: true,
          type: true,
          npwp: readsTaxId,
          city: true,
          phone: true,
          paymentTerm: { select: { id: true, code: true, name: true } },
        },
        ...pageOf(query),
      });
      return {
        items: rows.map((row) => ({
          ...row,
          npwp: row.npwp ?? null,
          type: row.type as VendorType,
        })),
        total: await tx.vendor.count({ where }),
      };
    });
  }

  @CreateMaster('Vendor')
  create(@Actor() ctx: ActorContext, @Body() body: CreateVendorDto): Promise<void> {
    return this.db.run(ctx, async (tx) => {
      if (body.paymentTermId)
        await this.records.requireActive(tx, 'payment_term', body.paymentTermId);
      await this.records.create(tx, ctx, 'vendor', { ...body }, (row) =>
        tx.vendor.createManyAndReturn({ data: row, select: { id: true }, skipDuplicates: true }),
      );
    });
  }

  @UpdateMaster('Vendor')
  update(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version, ...changes }: UpdateVendorDto,
  ): Promise<void> {
    return this.db.run(ctx, async (tx) => {
      await this.records.lock(tx, 'vendor', id, version);
      if (changes.paymentTermId)
        await this.records.requireActive(tx, 'payment_term', changes.paymentTermId);
      await this.records.update(tx, ctx, 'vendor', id, { ...changes }, (data) =>
        tx.vendor.update({ where: { id }, data }),
      );
    });
  }

  @SetMasterActive('Vendor')
  setActive(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version, active }: SetActiveDto,
  ): Promise<void> {
    return this.db.run(ctx, async (tx) => {
      await this.records.lock(tx, 'vendor', id, version);
      const { paymentTermId } = await tx.vendor.findUniqueOrThrow({ where: { id } });
      if (active && paymentTermId)
        await this.records.requireActive(tx, 'payment_term', paymentTermId);
      await this.records.setActive(tx, ctx, 'vendor', id, active);
    });
  }
}
