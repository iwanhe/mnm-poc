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
import { DbService, type Tx } from '../../platform/db/db.service.js';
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
import { SetActiveDto } from '../master-data/organization.dto.js';
import {
  type AccountType,
  type CashFlowGroup,
  type CostPool,
  AccountPageDto,
  CreateAccountDto,
  ListAccountsQuery,
  UpdateAccountDto,
} from './finance.dto.js';

import { ALLOCATION_PURPOSES } from './posting-rules.service.js';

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
        select: {
          id: true,
          code: true,
          name: true,
          type: true,
          costPool: true,
          cashFlow: true,
          active: true,
          version: true,
        },
        ...pageOf(query),
      });
      return {
        items: rows.map((row) => ({
          ...row,
          type: row.type as AccountType,
          costPool: row.costPool as CostPool | null,
          cashFlow: row.cashFlow as CashFlowGroup | null,
        })),
        total: await tx.account.count({ where }),
      };
    });
  }

  @CreateMaster('Account', MANAGE)
  create(@Actor() ctx: ActorContext, @Body() body: CreateAccountDto): Promise<void> {
    return this.db.run(ctx, (tx) => {
      assertPoolType(body.type, body.costPool);
      assertCashFlowType(body.type, body.cashFlow);
      return this.records.create(tx, ctx, 'account', { ...body }, (data) =>
        tx.account.createManyAndReturn({ data, select: { id: true }, skipDuplicates: true }),
      );
    });
  }

  @UpdateMaster('Account', MANAGE)
  update(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version, name, costPool, cashFlow }: UpdateAccountDto,
  ): Promise<void> {
    return this.db.run(ctx, async (tx) => {
      await this.records.lock(tx, 'account', id, version);
      if (costPool) await assertPool(tx, id, costPool);
      const { type } = await tx.account.findUniqueOrThrow({ where: { id } });
      assertCashFlowType(type, cashFlow);
      // Tidak dikirim berarti tidak berubah.
      const changes = {
        name,
        ...(costPool !== undefined && { costPool }),
        ...(cashFlow !== undefined && { cashFlow }),
      };
      await this.records.update(tx, ctx, 'account', id, changes, (data) =>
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

function assertCashFlowType(type: string, cashFlow: CashFlowGroup | null | undefined): void {
  if (cashFlow && (type === 'REVENUE' || type === 'EXPENSE')) {
    throw new BadRequestException({
      code: 'CASH_FLOW_TYPE',
      message: 'Pendapatan dan beban masuk arus kas lewat laba bersih, jadi tidak dikelompokkan',
    });
  }
}

function assertPoolType(type: string, costPool: CostPool | null | undefined): void {
  if (costPool && type !== 'EXPENSE') {
    throw new BadRequestException({
      code: 'COST_POOL_TYPE',
      message: 'Hanya akun beban yang bisa dibagi ke Job dan proyek',
    });
  }
}

async function assertPool(tx: Tx, accountId: string, costPool: CostPool): Promise<void> {
  const account = await tx.account.findUniqueOrThrow({
    where: { id: accountId },
    include: { postingRules: { where: { purpose: { in: [...ALLOCATION_PURPOSES] } }, take: 1 } },
  });
  assertPoolType(account.type, costPool);
  if (account.postingRules.length > 0) {
    throw new BadRequestException({
      code: 'COST_POOL_CIRCULAR',
      message: 'Akun ini menerima hasil pembagian biaya, jadi tidak bisa menjadi sumbernya',
    });
  }
}
