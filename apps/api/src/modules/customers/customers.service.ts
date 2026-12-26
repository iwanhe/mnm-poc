import { Inject, Injectable } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client.js';
import { permissionsOf } from '../../platform/auth/roles.js';
import type { ActorContext } from '../../platform/db/actor-context.js';
import type { Tx } from '../../platform/db/db.service.js';
import { MasterRecords } from '../master-data/master-records.service.js';
import type { CreateCustomerDto, CustomerFieldsDto } from './customers.dto.js';

/** Kolom data customer yang boleh dilihat user ini. */
export function customerData(ctx: ActorContext) {
  const taxId = permissionsOf(ctx.roles).includes('customer-tax-id.read');
  return {
    name: true,
    npwp: taxId,
    nitku: taxId,
    address: true,
    city: true,
    contactPerson: true,
    phone: true,
    email: true,
    paymentTerm: { select: { id: true, code: true, name: true } },
  } as const satisfies Prisma.CustomerSelect;
}

@Injectable()
export class CustomersService {
  constructor(@Inject(MasterRecords) private readonly records: MasterRecords) {}

  async create(tx: Tx, ctx: ActorContext, input: CreateCustomerDto): Promise<string> {
    await this.records.requireActive(tx, 'payment_term', input.paymentTermId);
    const data = { ...input, code: input.code ?? (await this.nextCode(tx)) };
    let id = '';
    await this.records.create(tx, ctx, 'customer', data, async (row) => {
      const created = await tx.customer.createManyAndReturn({
        data: row,
        select: { id: true },
        skipDuplicates: true,
      });
      id = created[0]?.id ?? '';
      return created;
    });
    return id;
  }

  async update(
    tx: Tx,
    ctx: ActorContext,
    id: string,
    version: number,
    changes: CustomerFieldsDto,
  ): Promise<void> {
    await this.records.lock(tx, 'customer', id, version);
    await this.records.requireActive(tx, 'payment_term', changes.paymentTermId);
    await this.records.update(tx, ctx, 'customer', id, { ...changes }, (data) =>
      tx.customer.update({ where: { id }, data }),
    );
  }

  /** Setelah C-xxxxx terbesar. Pembuatan bersamaan bergiliran lewat advisory lock. */
  private async nextCode(tx: Tx): Promise<string> {
    await tx.$executeRaw`select pg_advisory_xact_lock(hashtext('mbms-customer-code'))`;
    const [row] = await tx.$queryRaw<{ last: number }[]>`
      select coalesce(max(substring(code from 3)::int), 0) as last
        from mdm.customer where code ~ '^C-[0-9]{5}$'`;
    return `C-${String(row!.last + 1).padStart(5, '0')}`;
  }
}
