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
import { MasterQuery } from '../../platform/http/fields.js';
import { reference } from '../inventory/stock-select.js';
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
import { BankAccountPageDto, CreateBankAccountDto, UpdateBankAccountDto } from './finance.dto.js';

const MANAGE = 'finance-setup.manage';

/** Akunnya tidak bisa diubah, dan tidak dipakai rekening lain. */
@ApiTags('finance')
@Controller('bank-accounts')
export class BankAccountsController {
  constructor(
    @Inject(DbService) private readonly db: DbService,
    @Inject(MasterRecords) private readonly records: MasterRecords,
  ) {}

  @ListMaster('BankAccount', BankAccountPageDto, 'BankAccounts', 'finance.read')
  list(@Actor() ctx: ActorContext, @Query() query: MasterQuery): Promise<BankAccountPageDto> {
    const where = matching(query);
    return this.db.run(ctx, async (tx) => ({
      items: await tx.bankAccount.findMany({
        where,
        select: {
          id: true,
          code: true,
          name: true,
          bankName: true,
          accountNo: true,
          account: reference,
          active: true,
          version: true,
        },
        ...pageOf(query),
      }),
      total: await tx.bankAccount.count({ where }),
    }));
  }

  @CreateMaster('BankAccount', MANAGE)
  create(@Actor() ctx: ActorContext, @Body() body: CreateBankAccountDto): Promise<void> {
    return this.db.run(ctx, async (tx) => {
      const { accountId } = body;
      await this.records.requireActive(tx, 'account', accountId);
      const account = await tx.account.findUniqueOrThrow({
        where: { id: accountId },
        include: { bankAccount: true },
      });
      if (account.type !== 'ASSET') {
        throw new BadRequestException({
          code: 'ACCOUNT_NOT_ASSET',
          message: 'Rekening bank dan kas memakai akun aset',
        });
      }
      if (account.bankAccount) {
        throw stillInUse(`Akun ini sudah dipakai rekening ${account.bankAccount.name}`);
      }
      await this.records.create(tx, ctx, 'bank_account', { ...body }, (data) =>
        tx.bankAccount.createManyAndReturn({ data, select: { id: true }, skipDuplicates: true }),
      );
    });
  }

  @UpdateMaster('BankAccount', MANAGE)
  update(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version, ...content }: UpdateBankAccountDto,
  ): Promise<void> {
    return this.db.run(ctx, async (tx) => {
      await this.records.lock(tx, 'bank_account', id, version);
      await this.records.update(tx, ctx, 'bank_account', id, content, (data) =>
        tx.bankAccount.update({ where: { id }, data }),
      );
    });
  }

  @SetMasterActive('BankAccount', MANAGE)
  setActive(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version, active }: SetActiveDto,
  ): Promise<void> {
    return this.db.run(ctx, async (tx) => {
      await this.records.lock(tx, 'bank_account', id, version);
      await this.records.setActive(tx, ctx, 'bank_account', id, active);
    });
  }
}
