import { Body, Controller, Inject, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Actor } from '../../platform/auth/auth.decorators.js';
import type { ActorContext } from '../../platform/db/actor-context.js';
import { DbService } from '../../platform/db/db.service.js';
import { MasterQuery } from '../../platform/http/fields.js';
import { CreateMaster, ListMaster, SetMasterActive, UpdateMaster } from './master-endpoints.js';
import { MasterRecords, matching, pageOf, stillInUse } from './master-records.service.js';
import { SetActiveDto } from './organization.dto.js';
import { CreatePaymentTermDto, PaymentTermPageDto, UpdatePaymentTermDto } from './reference.dto.js';

@ApiTags('master-data')
@Controller('payment-terms')
export class PaymentTermsController {
  constructor(
    @Inject(DbService) private readonly db: DbService,
    @Inject(MasterRecords) private readonly records: MasterRecords,
  ) {}

  @ListMaster('PaymentTerm', PaymentTermPageDto)
  list(@Actor() ctx: ActorContext, @Query() query: MasterQuery): Promise<PaymentTermPageDto> {
    const where = matching(query);
    return this.db.run(ctx, async (tx) => ({
      items: await tx.paymentTerm.findMany({
        where,
        select: { id: true, code: true, name: true, active: true, version: true, days: true },
        ...pageOf(query),
      }),
      total: await tx.paymentTerm.count({ where }),
    }));
  }

  @CreateMaster('PaymentTerm')
  create(@Actor() ctx: ActorContext, @Body() body: CreatePaymentTermDto): Promise<void> {
    return this.db.run(ctx, async (tx) => {
      await this.records.create(tx, ctx, 'payment_term', { ...body }, (row) =>
        tx.paymentTerm.createManyAndReturn({
          data: row,
          select: { id: true },
          skipDuplicates: true,
        }),
      );
    });
  }

  @UpdateMaster('PaymentTerm')
  update(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version, ...changes }: UpdatePaymentTermDto,
  ): Promise<void> {
    return this.db.run(ctx, async (tx) => {
      await this.records.lock(tx, 'payment_term', id, version);
      await this.records.update(tx, ctx, 'payment_term', id, { ...changes }, (data) =>
        tx.paymentTerm.update({ where: { id }, data }),
      );
    });
  }

  @SetMasterActive('PaymentTerm')
  setActive(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version, active }: SetActiveDto,
  ): Promise<void> {
    return this.db.run(ctx, async (tx) => {
      await this.records.lock(tx, 'payment_term', id, version);
      if (!active && (await tx.vendor.count({ where: { paymentTermId: id, active: true } }))) {
        throw stillInUse('Termin ini masih dipakai vendor yang aktif');
      }
      if (!active && (await tx.customer.count({ where: { paymentTermId: id, active: true } }))) {
        throw stillInUse('Termin ini masih dipakai customer yang aktif');
      }
      await this.records.setActive(tx, ctx, 'payment_term', id, active);
    });
  }
}
