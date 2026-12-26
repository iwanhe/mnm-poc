import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  type OnModuleInit,
} from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client.js';
import { ApprovalService } from '../../platform/approval/approval.service.js';
import { permissionsOf } from '../../platform/auth/roles.js';
import type { ActorContext } from '../../platform/db/actor-context.js';
import type { Tx } from '../../platform/db/db.service.js';
import {
  assertEditable,
  documentNotFound,
  DocumentsService,
} from '../../platform/documents/documents.service.js';
import type { CreatedRequestDto } from '../items/items.dto.js';
import { MasterRecords } from '../master-data/master-records.service.js';
import type {
  CreateCustomerRequestDto,
  CustomerFieldsDto,
  CustomerRequestDetailDto,
  CustomerRequestPageDto,
  CustomerRequestRowDto,
  CustomerRequestStatus,
  ListCustomerRequestsQuery,
} from './customers.dto.js';
import { customerData, CustomersService } from './customers.service.js';

const summary = {
  id: true,
  requestNo: true,
  type: true,
  status: true,
  name: true,
  createdAt: true,
  version: true,
  customer: { select: { id: true, code: true, name: true } },
  requester: { select: { displayName: true } },
} satisfies Prisma.CustomerRequestSelect;

type Row = Prisma.CustomerRequestGetPayload<{ select: typeof summary }>;

@Injectable()
export class CustomerRequestsService implements OnModuleInit {
  constructor(
    @Inject(ApprovalService) private readonly approvals: ApprovalService,
    @Inject(DocumentsService) private readonly documents: DocumentsService,
    @Inject(MasterRecords) private readonly masters: MasterRecords,
    @Inject(CustomersService) private readonly customers: CustomersService,
  ) {}

  onModuleInit(): void {
    const setStatus = (tx: Tx, id: string, status: CustomerRequestStatus, customerId?: string) =>
      tx.customerRequest.update({
        where: { id, status: 'SUBMITTED' },
        data: { status, version: { increment: 1 }, ...(customerId && { customerId }) },
      });
    this.approvals.register('CR', {
      // REQ-4.15: persetujuan langsung menerapkan data customer.
      onApproved: async (tx, ctx, { docId }) => {
        const customerId = await this.apply(tx, ctx, docId);
        await setStatus(tx, docId, 'APPLIED', customerId);
      },
      onRejected: async (tx, _, { docId }) => void (await setStatus(tx, docId, 'REJECTED')),
      onWithdrawn: async (tx, _, { docId }) => void (await setStatus(tx, docId, 'DRAFT')),
    });
  }

  async list(
    tx: Tx,
    ctx: ActorContext,
    query: ListCustomerRequestsQuery,
  ): Promise<CustomerRequestPageDto> {
    const { search, status, mine, page, pageSize } = query;
    const contains = { contains: search ?? '', mode: 'insensitive' } as const;
    const where: Prisma.CustomerRequestWhereInput = {
      ...(status && { status }),
      ...(search && { OR: [{ requestNo: contains }, { name: contains }] }),
      ...((mine || !readsAll(ctx)) && { requestedBy: ctx.userId }),
    };
    const rows = await tx.customerRequest.findMany({
      where,
      select: summary,
      orderBy: { id: 'desc' },
      skip: (page - 1) * pageSize,
      take: pageSize,
    });
    return { items: rows.map(toRow), total: await tx.customerRequest.count({ where }) };
  }

  async detail(tx: Tx, ctx: ActorContext, id: string): Promise<CustomerRequestDetailDto> {
    const select = customerData(ctx);
    const row = await tx.customerRequest.findUnique({
      where: { id },
      select: {
        ...summary,
        ...select,
        requestedBy: true,
        customer: { select: { id: true, code: true, ...select } },
      },
    });
    if (!row || (row.requestedBy !== ctx.userId && !readsAll(ctx))) throw documentNotFound();
    const mine = row.requestedBy === ctx.userId;
    const pending = row.type === 'UPDATE' && row.status !== 'APPLIED';
    return {
      ...toRow(row),
      mine,
      proposed: dataOf(row),
      current: pending && row.customer ? dataOf(row.customer) : null,
      decidableStepId: await this.approvals.decidableStepOf(tx, ctx, id),
      approvals: await this.approvals.history(tx, 'CR', id),
    };
  }

  async create(
    tx: Tx,
    ctx: ActorContext,
    { customerId, ...fields }: CreateCustomerRequestDto,
  ): Promise<CreatedRequestDto> {
    await this.masters.requireActive(tx, 'payment_term', fields.paymentTermId);
    if (customerId) await this.masters.requireActive(tx, 'customer', customerId);
    const requestNo = await this.documents.nextNumber(tx, ctx, 'CR');
    const { id } = await tx.customerRequest.create({
      data: {
        ...fields,
        requestNo,
        type: customerId ? 'UPDATE' : 'NEW',
        customerId: customerId ?? null,
        customerVersion: customerId ? await this.versionOf(tx, customerId) : null,
        organizationId: ctx.organizationId,
        requestedBy: ctx.userId,
      },
      select: { id: true },
    });
    await this.documents.record(tx, ctx, 'customer_request', 'created', id, {
      requestNo,
      customerId: customerId ?? null,
      ...fields,
    });
    return { id, requestNo };
  }

  async update(
    tx: Tx,
    ctx: ActorContext,
    id: string,
    version: number,
    fields: CustomerFieldsDto,
  ): Promise<void> {
    const { customerId, type } = await this.lockOwnDraft(tx, ctx, id, version);
    await this.masters.requireActive(tx, 'payment_term', fields.paymentTermId);
    await tx.customerRequest.update({
      where: { id },
      data: {
        ...fields,
        // Menyimpan ulang berarti pengaju sudah melihat data customer yang terbaru.
        ...(type === 'UPDATE' && { customerVersion: await this.versionOf(tx, customerId!) }),
        version: { increment: 1 },
      },
    });
    await this.documents.record(tx, ctx, 'customer_request', 'updated', id, { ...fields });
  }

  async submit(tx: Tx, ctx: ActorContext, id: string, version: number): Promise<void> {
    const request = await this.lockOwnDraft(tx, ctx, id, version);
    await this.masters.requireActive(tx, 'payment_term', request.paymentTermId);
    if (request.type === 'UPDATE') {
      const current = await this.versionOf(tx, request.customerId!);
      if (current !== request.customerVersion) throw customerChanged();
    }
    await this.approvals.submit(tx, ctx, {
      docType: 'CR',
      docId: id,
      docNo: request.requestNo,
      title: `${request.type === 'NEW' ? 'Customer baru' : 'Ubah customer'}: ${request.name}`,
      businessUnitId: null,
      steps: [{ role: 'MASTER_DATA' }],
    });
    await tx.customerRequest.update({
      where: { id },
      data: { status: 'SUBMITTED', version: { increment: 1 } },
    });
  }

  withdraw(tx: Tx, ctx: ActorContext, id: string): Promise<void> {
    return this.approvals.withdraw(tx, ctx, 'CR', id);
  }

  private async apply(tx: Tx, ctx: ActorContext, id: string): Promise<string> {
    const request = await tx.customerRequest.findUniqueOrThrow({ where: { id } });
    const { name, npwp, nitku, address, city, contactPerson, phone, email } = request;
    const { paymentTermId, customerId, customerVersion } = request;
    const fields = {
      name,
      npwp,
      nitku,
      address,
      city,
      contactPerson,
      phone,
      email,
      paymentTermId,
    };
    if (request.type === 'NEW') return this.customers.create(tx, ctx, { ...fields, code: null });
    if ((await this.versionOf(tx, customerId!)) !== customerVersion) throw customerChanged();
    await this.customers.update(tx, ctx, customerId!, customerVersion!, fields);
    return customerId!;
  }

  private async versionOf(tx: Tx, customerId: string): Promise<number> {
    return (await tx.customer.findUniqueOrThrow({ where: { id: customerId } })).version;
  }

  private async lockOwnDraft(tx: Tx, ctx: ActorContext, id: string, version: number) {
    await this.documents.lock(tx, 'customer_request', id, version);
    const request = await tx.customerRequest.findUniqueOrThrow({ where: { id } });
    if (request.requestedBy !== ctx.userId) {
      if (!readsAll(ctx)) throw documentNotFound();
      throw new ForbiddenException({
        code: 'NOT_REQUESTER',
        message: 'Hanya pembuat request yang bisa melakukan ini',
      });
    }
    assertEditable(request.status);
    return request;
  }
}

const readsAll = (ctx: ActorContext) =>
  permissionsOf(ctx.roles).includes('customer-request-all.read');

function customerChanged(): ConflictException {
  return new ConflictException({
    code: 'CUSTOMER_CHANGED',
    message:
      'Data customer sudah berubah sejak request ini dibuat. Tolak atau tarik request-nya, ' +
      'periksa ulang isinya, lalu ajukan lagi.',
  });
}

function toRow({ requester, ...row }: Row): CustomerRequestRowDto {
  const { id, requestNo, name, createdAt, version, customer } = row;
  return {
    id,
    requestNo,
    name,
    createdAt,
    version,
    // Isinya dijamin check constraint.
    type: row.type as 'NEW' | 'UPDATE',
    status: row.status as CustomerRequestStatus,
    customer: customer && { id: customer.id, code: customer.code, name: customer.name },
    requestedBy: requester.displayName,
  };
}

type Data = Prisma.CustomerGetPayload<{ select: ReturnType<typeof customerData> }>;

function dataOf(row: Data) {
  const { name, npwp, nitku, address, city, contactPerson, phone, email, paymentTerm } = row;
  return {
    name,
    npwp: npwp ?? null,
    nitku: nitku ?? null,
    address,
    city,
    contactPerson,
    phone,
    email,
    paymentTerm,
  };
}
