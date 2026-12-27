import { Body, Controller, Inject, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Actor } from '../../platform/auth/auth.decorators.js';
import type { ActorContext } from '../../platform/db/actor-context.js';
import { DbService } from '../../platform/db/db.service.js';
import { CommandEndpoint, CreateEndpoint, ReadEndpoint } from '../../platform/http/endpoints.js';
import { VersionDto } from '../../platform/http/fields.js';
import { IdempotencyKey } from '../../platform/idempotency/idempotency-key.decorator.js';
import { IdempotencyService } from '../../platform/idempotency/idempotency.service.js';
import { CreatedDocumentDto } from '../inventory/transfers.dto.js';
import {
  InvoiceDetailDto,
  InvoicePageDto,
  InvoiceReasonDto,
  ListInvoicesQuery,
  ListUnbilledReceiptsQuery,
  SaveInvoiceDto,
  UnbilledReceiptDto,
  UpdateInvoiceDto,
} from './vendor-invoices.dto.js';
import { VendorInvoices } from './vendor-invoices.service.js';

const READ = 'payable.read';
const MANAGE = 'payable.manage';

@ApiTags('payables')
@Controller()
export class VendorInvoicesController {
  constructor(
    @Inject(DbService) private readonly db: DbService,
    @Inject(VendorInvoices) private readonly invoices: VendorInvoices,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
  ) {}

  @ReadEndpoint('unbilled-receipts', {
    operationId: 'listUnbilledReceipts',
    summary: 'Barang dan jasa yang sudah diterima dan belum difaktur vendor',
    permission: READ,
    type: [UnbilledReceiptDto],
  })
  unbilled(
    @Actor() ctx: ActorContext,
    @Query() query: ListUnbilledReceiptsQuery,
  ): Promise<UnbilledReceiptDto[]> {
    return this.db.run(ctx, (tx) => this.invoices.unbilled(tx, ctx, query));
  }

  @ReadEndpoint('vendor-invoices', {
    operationId: 'listVendorInvoices',
    summary: 'Faktur vendor di BU user',
    permission: READ,
    type: InvoicePageDto,
  })
  list(@Actor() ctx: ActorContext, @Query() query: ListInvoicesQuery): Promise<InvoicePageDto> {
    return this.db.run(ctx, (tx) => this.invoices.list(tx, ctx, query));
  }

  @ReadEndpoint('vendor-invoices/:id', {
    operationId: 'getVendorInvoice',
    summary: 'Isi faktur, dibandingkan dengan PO dan penerimaannya',
    permission: READ,
    type: InvoiceDetailDto,
  })
  detail(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<InvoiceDetailDto> {
    return this.db.run(ctx, (tx) => this.invoices.detail(tx, ctx, id));
  }

  @CreateEndpoint('vendor-invoices', {
    operationId: 'createVendorInvoice',
    summary: 'Catat faktur atas penerimaan, atau biaya umum tanpa PO',
    permission: MANAGE,
    type: CreatedDocumentDto,
  })
  create(
    @Actor() ctx: ActorContext,
    @IdempotencyKey() key: string,
    @Body() body: SaveInvoiceDto,
  ): Promise<CreatedDocumentDto> {
    return this.idempotency.document(ctx, 'vendor-invoice.create', key, body, (tx) =>
      this.invoices.create(tx, ctx, body),
    );
  }

  @CommandEndpoint('vendor-invoices/:id', {
    operationId: 'updateVendorInvoice',
    summary: 'Ubah draft atau yang ditolak',
    permission: MANAGE,
    method: 'put',
  })
  update(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateInvoiceDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.invoices.update(tx, ctx, id, body));
  }

  @CommandEndpoint('vendor-invoices/:id/submit', {
    operationId: 'submitVendorInvoice',
    summary: 'Cocokkan lalu bukukan; yang berbeda harga dan tanpa PO diajukan dulu',
    permission: MANAGE,
  })
  submit(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version }: VersionDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.invoices.submit(tx, ctx, id, version));
  }

  @CommandEndpoint('vendor-invoices/:id/withdraw', {
    operationId: 'withdrawVendorInvoice',
    summary: 'Tarik kembali menjadi draft',
    permission: MANAGE,
  })
  withdraw(@Actor() ctx: ActorContext, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    return this.db.run(ctx, (tx) => this.invoices.withdraw(tx, ctx, id));
  }

  @CommandEndpoint('vendor-invoices/:id/cancel', {
    operationId: 'cancelVendorInvoice',
    summary: 'Batalkan; yang sudah dibukukan dibalik jurnalnya',
    permission: MANAGE,
  })
  cancel(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: InvoiceReasonDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.invoices.cancel(tx, ctx, id, body));
  }
}
