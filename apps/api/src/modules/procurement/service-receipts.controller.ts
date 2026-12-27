import { Body, Controller, Inject, Param, ParseUUIDPipe } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Actor } from '../../platform/auth/auth.decorators.js';
import type { ActorContext } from '../../platform/db/actor-context.js';
import { DbService } from '../../platform/db/db.service.js';
import { CommandEndpoint, CreateEndpoint } from '../../platform/http/endpoints.js';
import { IdempotencyKey } from '../../platform/idempotency/idempotency-key.decorator.js';
import { IdempotencyService } from '../../platform/idempotency/idempotency.service.js';
import { CreatedDocumentDto } from '../inventory/transfers.dto.js';
import { CancelServiceReceiptDto, CreateServiceReceiptDto } from './service-receipts.dto.js';
import { ServiceReceiptsService } from './service-receipts.service.js';

const CREATE = 'service-receipt.create';

@ApiTags('service-receipts')
@Controller('service-receipts')
export class ServiceReceiptsController {
  constructor(
    @Inject(DbService) private readonly db: DbService,
    @Inject(ServiceReceiptsService) private readonly receipts: ServiceReceiptsService,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
  ) {}

  @CreateEndpoint('', {
    operationId: 'createServiceReceipt',
    summary: 'Terima jasa vendor untuk Job, sebagian atau penuh; langsung menjadi biaya Job',
    permission: CREATE,
    type: CreatedDocumentDto,
  })
  create(
    @Actor() ctx: ActorContext,
    @IdempotencyKey() key: string,
    @Body() body: CreateServiceReceiptDto,
  ): Promise<CreatedDocumentDto> {
    return this.idempotency.document(ctx, 'service-receipt.create', key, body, (tx) =>
      this.receipts.create(tx, ctx, body),
    );
  }

  @CommandEndpoint(':id/cancel', {
    operationId: 'cancelServiceReceipt',
    summary: 'Batalkan penerimaan jasa, dan sisa PO terbuka lagi',
    permission: CREATE,
  })
  cancel(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version, reason }: CancelServiceReceiptDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.receipts.cancel(tx, ctx, id, version, reason));
  }
}
