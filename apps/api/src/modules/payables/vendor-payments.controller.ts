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
  ApplyAdvanceDto,
  ListPaymentsQuery,
  OpenAdvanceDto,
  PayableInvoiceDto,
  PaymentDetailDto,
  PaymentPageDto,
  PaymentReasonDto,
  PayVendorDto,
  SaveVendorPaymentDto,
  UpdateVendorPaymentDto,
  VendorFilterQuery,
} from './vendor-payments.dto.js';
import { VendorPayments } from './vendor-payments.service.js';

const READ = 'payable.read';
const MANAGE = 'payable.manage';

@ApiTags('payables')
@Controller()
export class VendorPaymentsController {
  constructor(
    @Inject(DbService) private readonly db: DbService,
    @Inject(VendorPayments) private readonly payments: VendorPayments,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
  ) {}

  @ReadEndpoint('payable-invoices', {
    operationId: 'listPayableInvoices',
    summary: 'Faktur yang masih bisa dibayar',
    permission: READ,
    type: [PayableInvoiceDto],
  })
  payable(
    @Actor() ctx: ActorContext,
    @Query() query: VendorFilterQuery,
  ): Promise<PayableInvoiceDto[]> {
    return this.db.run(ctx, (tx) => this.payments.payable(tx, ctx, query));
  }

  @ReadEndpoint('vendor-advances', {
    operationId: 'listOpenVendorAdvances',
    summary: 'Uang muka vendor yang belum habis dipotong',
    permission: READ,
    type: [OpenAdvanceDto],
  })
  openAdvances(
    @Actor() ctx: ActorContext,
    @Query() query: VendorFilterQuery,
  ): Promise<OpenAdvanceDto[]> {
    return this.db.run(ctx, (tx) => this.payments.openAdvances(tx, ctx, query));
  }

  @ReadEndpoint('vendor-payments', {
    operationId: 'listVendorPayments',
    summary: 'Pembayaran dan uang muka vendor di BU user',
    permission: READ,
    type: PaymentPageDto,
  })
  list(@Actor() ctx: ActorContext, @Query() query: ListPaymentsQuery): Promise<PaymentPageDto> {
    return this.db.run(ctx, (tx) => this.payments.list(tx, ctx, query));
  }

  @ReadEndpoint('vendor-payments/:id', {
    operationId: 'getVendorPayment',
    summary: 'Isi pembayaran dan persetujuannya',
    permission: READ,
    type: PaymentDetailDto,
  })
  detail(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<PaymentDetailDto> {
    return this.db.run(ctx, (tx) => this.payments.detail(tx, ctx, id));
  }

  @CreateEndpoint('vendor-payments', {
    operationId: 'createVendorPayment',
    summary: 'Siapkan pembayaran beberapa faktur, atau uang muka',
    permission: MANAGE,
    type: CreatedDocumentDto,
  })
  create(
    @Actor() ctx: ActorContext,
    @IdempotencyKey() key: string,
    @Body() body: SaveVendorPaymentDto,
  ): Promise<CreatedDocumentDto> {
    return this.idempotency.document(ctx, 'vendor-payment.create', key, body, (tx) =>
      this.payments.create(tx, ctx, body),
    );
  }

  @CommandEndpoint('vendor-payments/:id', {
    operationId: 'updateVendorPayment',
    summary: 'Ubah draft atau yang ditolak',
    permission: MANAGE,
    method: 'put',
  })
  update(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateVendorPaymentDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.payments.update(tx, ctx, id, body));
  }

  @CommandEndpoint('vendor-payments/:id/submit', {
    operationId: 'submitVendorPayment',
    summary: 'Ajukan ke Finance lain, dan Direktur di atas batasnya',
    permission: MANAGE,
  })
  submit(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version }: VersionDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.payments.submit(tx, ctx, id, version));
  }

  @CommandEndpoint('vendor-payments/:id/withdraw', {
    operationId: 'withdrawVendorPayment',
    summary: 'Tarik kembali menjadi draft',
    permission: MANAGE,
  })
  withdraw(@Actor() ctx: ActorContext, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    return this.db.run(ctx, (tx) => this.payments.withdraw(tx, ctx, id));
  }

  @CommandEndpoint('vendor-payments/:id/pay', {
    operationId: 'payVendor',
    summary: 'Catat uang yang sudah keluar',
    permission: MANAGE,
  })
  pay(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: PayVendorDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.payments.pay(tx, ctx, id, body));
  }

  @CommandEndpoint('vendor-payments/:id/cancel', {
    operationId: 'cancelVendorPayment',
    summary: 'Batalkan; yang sudah dibayar dibalik jurnalnya',
    permission: MANAGE,
  })
  cancel(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: PaymentReasonDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.payments.cancel(tx, ctx, id, body));
  }

  @CommandEndpoint('vendor-invoices/:id/advances', {
    operationId: 'applyVendorAdvance',
    summary: 'Potong uang muka dari faktur ini',
    permission: MANAGE,
  })
  apply(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ApplyAdvanceDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.payments.apply(tx, ctx, id, body));
  }

  @CommandEndpoint('vendor-invoices/:id/advances/:applicationId/cancel', {
    operationId: 'cancelVendorAdvanceApplication',
    summary: 'Batalkan potongan uang muka',
    permission: MANAGE,
  })
  cancelApplication(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('applicationId', ParseUUIDPipe) applicationId: string,
    @Body() body: PaymentReasonDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) =>
      this.payments.cancelApplication(tx, ctx, id, applicationId, body),
    );
  }
}
