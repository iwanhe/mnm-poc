import { Body, Controller, Inject, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Actor } from '../../platform/auth/auth.decorators.js';
import type { ActorContext } from '../../platform/db/actor-context.js';
import { DbService } from '../../platform/db/db.service.js';
import { MasterQuery } from '../../platform/http/fields.js';
import { CreateMaster, ListMaster, SetMasterActive, UpdateMaster } from './master-endpoints.js';
import { MasterRecords, matching, pageOf } from './master-records.service.js';
import { SetActiveDto, UpdateNameDto } from './organization.dto.js';
import { CreateCurrencyDto, CurrencyPageDto } from './reference.dto.js';

@ApiTags('master-data')
@Controller('currencies')
export class CurrenciesController {
  constructor(
    @Inject(DbService) private readonly db: DbService,
    @Inject(MasterRecords) private readonly records: MasterRecords,
  ) {}

  @ListMaster('Currency', CurrencyPageDto, 'Currencies')
  list(@Actor() ctx: ActorContext, @Query() query: MasterQuery): Promise<CurrencyPageDto> {
    const where = matching(query);
    return this.db.run(ctx, async (tx) => ({
      items: await tx.currency.findMany({
        where,
        select: { id: true, code: true, name: true, active: true, version: true },
        ...pageOf(query),
      }),
      total: await tx.currency.count({ where }),
    }));
  }

  @CreateMaster('Currency')
  create(@Actor() ctx: ActorContext, @Body() body: CreateCurrencyDto): Promise<void> {
    return this.db.run(ctx, async (tx) => {
      await this.records.create(tx, ctx, 'currency', { ...body }, (row) =>
        tx.currency.createManyAndReturn({ data: row, select: { id: true }, skipDuplicates: true }),
      );
    });
  }

  @UpdateMaster('Currency')
  update(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version, ...changes }: UpdateNameDto,
  ): Promise<void> {
    return this.db.run(ctx, async (tx) => {
      await this.records.lock(tx, 'currency', id, version);
      await this.records.update(tx, ctx, 'currency', id, { ...changes }, (data) =>
        tx.currency.update({ where: { id }, data }),
      );
    });
  }

  @SetMasterActive('Currency')
  setActive(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version, active }: SetActiveDto,
  ): Promise<void> {
    return this.db.run(ctx, async (tx) => {
      await this.records.lock(tx, 'currency', id, version);
      await this.records.setActive(tx, ctx, 'currency', id, active);
    });
  }
}
