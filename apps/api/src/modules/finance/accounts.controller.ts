import { Body, Controller, Inject, Param, ParseUUIDPipe, Query } from '@nestjs/common';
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
import {
  MasterRecords,
  matching,
  pageOf,
  stillInUse,
} from '../master-data/master-records.service.js';
import { SetActiveDto, UpdateNameDto } from '../master-data/organization.dto.js';
import {
  type AccountType,
  AccountPageDto,
  CreateAccountDto,
  ListAccountsQuery,
} from './finance.dto.js';

const MANAGE = 'finance-setup.manage';

/** Kode dan jenis akun tidak bisa diubah, karena menentukan arti jurnal yang sudah ada. */
@ApiTags('finance')
@Controller('accounts')
export class AccountsController {
  constructor(
    @Inject(DbService) private readonly db: DbService,
    @Inject(MasterRecords) private readonly records: MasterRecords,
  ) {}

  @ListMaster('Account', AccountPageDto, 'Accounts', 'finance.read')
  list(@Actor() ctx: ActorContext, @Query() query: ListAccountsQuery): Promise<AccountPageDto> {
    const where = { ...matching(query), ...(query.type && { type: query.type }) };
    return this.db.run(ctx, async (tx) => {
      const rows = await tx.account.findMany({
        where,
        select: { id: true, code: true, name: true, type: true, active: true, version: true },
        ...pageOf(query),
      });
      return {
        items: rows.map((row) => ({ ...row, type: row.type as AccountType })),
        total: await tx.account.count({ where }),
      };
    });
  }

  @CreateMaster('Account', MANAGE)
  create(@Actor() ctx: ActorContext, @Body() body: CreateAccountDto): Promise<void> {
    return this.db.run(ctx, (tx) =>
      this.records.create(tx, ctx, 'account', { ...body }, (data) =>
        tx.account.createManyAndReturn({ data, select: { id: true }, skipDuplicates: true }),
      ),
    );
  }

  @UpdateMaster('Account', MANAGE)
  update(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version, name }: UpdateNameDto,
  ): Promise<void> {
    return this.db.run(ctx, async (tx) => {
      await this.records.lock(tx, 'account', id, version);
      await this.records.update(tx, ctx, 'account', id, { name }, (data) =>
        tx.account.update({ where: { id }, data }),
      );
    });
  }

  @SetMasterActive('Account', MANAGE)
  setActive(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version, active }: SetActiveDto,
  ): Promise<void> {
    return this.db.run(ctx, async (tx) => {
      await this.records.lock(tx, 'account', id, version);
      if (!active && (await tx.postingRule.count({ where: { accountId: id, active: true } }))) {
        throw stillInUse('Akun ini masih dipakai aturan posting yang aktif');
      }
      if (!active && (await tx.taxRate.count({ where: { accountId: id, active: true } }))) {
        throw stillInUse('Akun ini masih dipakai tarif pajak yang aktif');
      }
      await this.records.setActive(tx, ctx, 'account', id, active);
    });
  }
}
