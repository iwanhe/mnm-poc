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
import type { ActorContext } from '../../platform/db/actor-context.js';
import { DbService } from '../../platform/db/db.service.js';
import {
  CreateMaster,
  ListMaster,
  SetMasterActive,
  UpdateMaster,
} from '../master-data/master-endpoints.js';
import { MasterRecords, matching, pageOf } from '../master-data/master-records.service.js';
import { SetActiveDto, UpdateNameDto } from '../master-data/organization.dto.js';
import { reference } from '../inventory/stock-select.js';
import {
  CreateTaxRateDto,
  ListTaxRatesQuery,
  type TaxKind,
  TaxRatePageDto,
} from './finance.dto.js';

const MANAGE = 'finance-setup.manage';

/** Tarif dan akunnya tidak bisa diubah. Tarif baru dibuat sebagai baris baru, yang lama dinonaktifkan. */
@ApiTags('finance')
@Controller('tax-rates')
export class TaxRatesController {
  constructor(
    @Inject(DbService) private readonly db: DbService,
    @Inject(MasterRecords) private readonly records: MasterRecords,
  ) {}

  @ListMaster('TaxRate', TaxRatePageDto, 'TaxRates', 'finance.read')
  list(@Actor() ctx: ActorContext, @Query() query: ListTaxRatesQuery): Promise<TaxRatePageDto> {
    const where = { ...matching(query), ...(query.kind && { kind: query.kind }) };
    return this.db.run(ctx, async (tx) => {
      const rows = await tx.taxRate.findMany({
        where,
        select: {
          id: true,
          code: true,
          name: true,
          kind: true,
          rate: true,
          account: reference,
          active: true,
          version: true,
        },
        ...pageOf(query),
      });
      return {
        items: rows.map((row) => ({ ...row, kind: row.kind as TaxKind, rate: row.rate.toFixed() })),
        total: await tx.taxRate.count({ where }),
      };
    });
  }

  @CreateMaster('TaxRate', MANAGE)
  create(@Actor() ctx: ActorContext, @Body() body: CreateTaxRateDto): Promise<void> {
    if (Number(body.rate) === 0) {
      throw new BadRequestException({
        code: 'RATE_REQUIRED',
        message: 'Tarif harus lebih dari nol. Tanpa pajak berarti pajaknya dikosongkan di faktur.',
      });
    }
    return this.db.run(ctx, async (tx) => {
      await this.records.requireActive(tx, 'account', body.accountId);
      await this.records.create(tx, ctx, 'tax_rate', { ...body }, (data) =>
        tx.taxRate.createManyAndReturn({ data, select: { id: true }, skipDuplicates: true }),
      );
    });
  }

  @UpdateMaster('TaxRate', MANAGE)
  update(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version, name }: UpdateNameDto,
  ): Promise<void> {
    return this.db.run(ctx, async (tx) => {
      await this.records.lock(tx, 'tax_rate', id, version);
      await this.records.update(tx, ctx, 'tax_rate', id, { name }, (data) =>
        tx.taxRate.update({ where: { id }, data }),
      );
    });
  }

  @SetMasterActive('TaxRate', MANAGE)
  setActive(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version, active }: SetActiveDto,
  ): Promise<void> {
    return this.db.run(ctx, async (tx) => {
      await this.records.lock(tx, 'tax_rate', id, version);
      if (active) {
        const { accountId } = await tx.taxRate.findUniqueOrThrow({ where: { id } });
        await this.records.requireActive(tx, 'account', accountId);
      }
      await this.records.setActive(tx, ctx, 'tax_rate', id, active);
    });
  }
}
