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
  CustomerAllocateReceiptDto,
  CustomerCreateReceiptDto,
  CustomerFilterQuery,
  ListCustomerReceiptsQuery,
  CustomerReceiptDetailDto,
  CustomerReceiptPageDto,
  CustomerReceiptReasonDto,
  ReceivableInvoiceDto,
} from './customer-receipts.dto.js';
import { CustomerReceipts } from './customer-receipts.service.js';

const READ = 'receivable.read';
const MANAGE = 'receivable.manage';

@ApiTags('receivables')
@Controller()
export class CustomerReceiptsController {
  constructor(
    @Inject(DbService) private readonly db: DbService,
    @Inject(CustomerReceipts) private readonly receipts: CustomerReceipts,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
  ) {}

  @ReadEndpoint('receivable-invoices', {
    operationId: 'listReceivableInvoices',
    summary: 'Faktur customer yang belum lunas',
    permission: READ,
    type: [ReceivableInvoiceDto],
  })
  receivable(
    @Actor() ctx: ActorContext,
    @Query() query: CustomerFilterQuery,
  ): Promise<ReceivableInvoiceDto[]> {
    return this.db.run(ctx, (tx) => this.receipts.receivable(tx, ctx, query));
  }

  @ReadEndpoint('customer-receipts', {
    operationId: 'listCustomerReceipts',
    summary: 'Penerimaan kas dari customer di BU user',
    permission: READ,
    type: CustomerReceiptPageDto,
  })
  list(
    @Actor() ctx: ActorContext,
    @Query() query: ListCustomerReceiptsQuery,
  ): Promise<CustomerReceiptPageDto> {
    return this.db.run(ctx, (tx) => this.receipts.list(tx, ctx, query));
  }

  @ReadEndpoint('customer-receipts/:id', {
    operationId: 'getCustomerReceipt',
    summary: 'Penerimaan dan faktur yang dilunasinya',
    permission: READ,
    type: CustomerReceiptDetailDto,
  })
  detail(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<CustomerReceiptDetailDto> {
    return this.db.run(ctx, (tx) => this.receipts.detail(tx, ctx, id));
  }

  @CreateEndpoint('customer-receipts', {
    operationId: 'createCustomerReceipt',
    summary: 'Catat uang masuk, dengan atau tanpa alokasi ke faktur',
    permission: MANAGE,
    type: CreatedDocumentDto,
  })
  create(
    @Actor() ctx: ActorContext,
    @IdempotencyKey() key: string,
    @Body() body: CustomerCreateReceiptDto,
  ): Promise<CreatedDocumentDto> {
    return this.idempotency.document(ctx, 'customer-receipt.create', key, body, (tx) =>
      this.receipts.create(tx, ctx, body),
    );
  }

  @CommandEndpoint('customer-receipts/:id/allocations', {
    operationId: 'allocateCustomerReceipt',
    summary: 'Alokasikan sisanya ke faktur, atau catat bukti potong PPh yang menyusul',
    permission: MANAGE,
  })
  allocate(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: CustomerAllocateReceiptDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.receipts.allocate(tx, ctx, id, body));
  }

  @CommandEndpoint('customer-receipts/:id/allocations/:allocationId/cancel', {
    operationId: 'cancelReceiptAllocation',
    summary: 'Batalkan satu alokasi; uangnya kembali menjadi uang muka',
    permission: MANAGE,
  })
  cancelAllocation(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('allocationId', ParseUUIDPipe) allocationId: string,
    @Body() body: CustomerReceiptReasonDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) =>
      this.receipts.cancelAllocation(tx, ctx, id, allocationId, body),
    );
  }

  @CommandEndpoint('customer-receipts/:id/cancel', {
    operationId: 'cancelCustomerReceipt',
    summary: 'Batalkan penerimaan dan semua alokasinya',
    permission: MANAGE,
  })
  cancel(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: CustomerReceiptReasonDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.receipts.cancel(tx, ctx, id, body));
  }
}
