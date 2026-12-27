import { Body, Controller, Inject, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Actor } from '../../platform/auth/auth.decorators.js';
import type { ActorContext } from '../../platform/db/actor-context.js';
import { DbService } from '../../platform/db/db.service.js';
import { CommandEndpoint, CreateEndpoint, ReadEndpoint } from '../../platform/http/endpoints.js';
import { IdempotencyKey } from '../../platform/idempotency/idempotency-key.decorator.js';
import { IdempotencyService } from '../../platform/idempotency/idempotency.service.js';
import { CreatedDocumentDto } from '../inventory/transfers.dto.js';
import {
  BillableDocumentDto,
  CancelCustomerInvoiceDto,
  CreateCustomerInvoiceDto,
  CustomerInvoiceDetailDto,
  CustomerInvoicePageDto,
  ListCustomerInvoicesQuery,
  UpdateCustomerInvoiceDto,
} from './customer-invoices.dto.js';
import { CustomerInvoices } from './customer-invoices.service.js';

const READ = 'receivable.read';
const MANAGE = 'receivable.manage';

@ApiTags('receivables')
@Controller()
export class CustomerInvoicesController {
  constructor(
    @Inject(DbService) private readonly db: DbService,
    @Inject(CustomerInvoices) private readonly invoices: CustomerInvoices,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
  ) {}

  @ReadEndpoint('billable-documents', {
    operationId: 'listBillableDocuments',
    summary: 'Surat jalan, klaim progres, dan retensi yang belum difaktur',
    permission: READ,
    type: [BillableDocumentDto],
  })
  billable(@Actor() ctx: ActorContext): Promise<BillableDocumentDto[]> {
    return this.db.run(ctx, (tx) => this.invoices.billable(tx, ctx));
  }

  @ReadEndpoint('customer-invoices', {
    operationId: 'listCustomerInvoices',
    summary: 'Faktur customer di BU user',
    permission: READ,
    type: CustomerInvoicePageDto,
  })
  list(
    @Actor() ctx: ActorContext,
    @Query() query: ListCustomerInvoicesQuery,
  ): Promise<CustomerInvoicePageDto> {
    return this.db.run(ctx, (tx) => this.invoices.list(tx, ctx, query));
  }

  @ReadEndpoint('customer-invoices/:id', {
    operationId: 'getCustomerInvoice',
    summary: 'Isi faktur dan sisa piutangnya',
    permission: READ,
    type: CustomerInvoiceDetailDto,
  })
  detail(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<CustomerInvoiceDetailDto> {
    return this.db.run(ctx, (tx) => this.invoices.detail(tx, ctx, id));
  }

  @CreateEndpoint('customer-invoices', {
    operationId: 'createCustomerInvoice',
    summary: 'Terbitkan faktur dan catat piutangnya',
    permission: MANAGE,
    type: CreatedDocumentDto,
  })
  create(
    @Actor() ctx: ActorContext,
    @IdempotencyKey() key: string,
    @Body() body: CreateCustomerInvoiceDto,
  ): Promise<CreatedDocumentDto> {
    return this.idempotency.document(ctx, 'customer-invoice.create', key, body, (tx) =>
      this.invoices.create(tx, ctx, body),
    );
  }

  @CommandEndpoint('customer-invoices/:id', {
    operationId: 'updateCustomerInvoice',
    summary: 'Isi nomor faktur pajak dan catatan',
    permission: MANAGE,
    method: 'put',
  })
  update(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateCustomerInvoiceDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.invoices.update(tx, ctx, id, body));
  }

  @CommandEndpoint('customer-invoices/:id/cancel', {
    operationId: 'cancelCustomerInvoice',
    summary: 'Batalkan dan balik jurnalnya; sumbernya bisa difaktur lagi',
    permission: MANAGE,
  })
  cancel(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: CancelCustomerInvoiceDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.invoices.cancel(tx, ctx, id, body));
  }
}
