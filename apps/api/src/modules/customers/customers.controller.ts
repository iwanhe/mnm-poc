import { Body, Controller, Inject, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Actor } from '../../platform/auth/auth.decorators.js';
import type { ActorContext } from '../../platform/db/actor-context.js';
import { DbService } from '../../platform/db/db.service.js';
import { MasterQuery } from '../../platform/http/fields.js';
import {
  CreateMaster,
  ListMaster,
  SetMasterActive,
  UpdateMaster,
} from '../master-data/master-endpoints.js';
import { MasterRecords, matching, pageOf } from '../master-data/master-records.service.js';
import { SetActiveDto } from '../master-data/organization.dto.js';
import { CreateCustomerDto, CustomerPageDto, UpdateCustomerDto } from './customers.dto.js';
import { customerData, CustomersService } from './customers.service.js';
import { assertNoStock } from '../master-data/stock-guard.js';

@ApiTags('customers')
@Controller('customers')
export class CustomersController {
  constructor(
    @Inject(DbService) private readonly db: DbService,
    @Inject(MasterRecords) private readonly records: MasterRecords,
    @Inject(CustomersService) private readonly customers: CustomersService,
  ) {}

  @ListMaster('Customer', CustomerPageDto)
  list(@Actor() ctx: ActorContext, @Query() query: MasterQuery): Promise<CustomerPageDto> {
    const where = matching(query);
    return this.db.run(ctx, async (tx) => {
      const rows = await tx.customer.findMany({
        where,
        select: { id: true, code: true, active: true, version: true, ...customerData(ctx) },
        ...pageOf(query),
      });
      return {
        items: rows.map((row) => ({ ...row, npwp: row.npwp ?? null, nitku: row.nitku ?? null })),
        total: await tx.customer.count({ where }),
      };
    });
  }

  @CreateMaster('Customer')
  create(@Actor() ctx: ActorContext, @Body() body: CreateCustomerDto): Promise<void> {
    return this.db.run(ctx, async (tx) => {
      await this.customers.create(tx, ctx, body);
    });
  }

  @UpdateMaster('Customer')
  update(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version, ...changes }: UpdateCustomerDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.customers.update(tx, ctx, id, version, changes));
  }

  @SetMasterActive('Customer')
  setActive(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version, active }: SetActiveDto,
  ): Promise<void> {
    return this.db.run(ctx, async (tx) => {
      await this.records.lock(tx, 'customer', id, version);
      if (active) {
        const { paymentTermId } = await tx.customer.findUniqueOrThrow({ where: { id } });
        await this.records.requireActive(tx, 'payment_term', paymentTermId);
      } else {
        await assertNoStock(tx, { ownerCustomerId: id }, 'Customer ini masih punya stok titipan');
      }
      await this.records.setActive(tx, ctx, 'customer', id, active);
    });
  }
}
