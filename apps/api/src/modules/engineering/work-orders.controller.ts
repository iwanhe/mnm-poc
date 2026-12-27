import { Body, Controller, Inject, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Actor } from '../../platform/auth/auth.decorators.js';
import type { ActorContext } from '../../platform/db/actor-context.js';
import { DbService } from '../../platform/db/db.service.js';
import { CommandEndpoint, CreateEndpoint, ReadEndpoint } from '../../platform/http/endpoints.js';
import { VersionDto } from '../../platform/http/fields.js';
import { IdempotencyKey } from '../../platform/idempotency/idempotency-key.decorator.js';
import { IdempotencyService } from '../../platform/idempotency/idempotency.service.js';
import { StockBalanceDto } from '../inventory/stock.dto.js';
import { CreatedDocumentDto } from '../inventory/transfers.dto.js';
import {
  AddWorkOrderMaterialDto,
  CancelWorkOrderReportDto,
  CreateWorkOrderDto,
  CreateWorkOrderReportDto,
  IssueWorkOrderDto,
  ListWorkOrdersQuery,
  ReturnWorkOrderMaterialDto,
  UpdateWorkOrderDto,
  WorkOrderDetailDto,
  WorkOrderPageDto,
  WorkOrderReasonDto,
} from './work-orders.dto.js';
import { WorkOrdersService } from './work-orders.service.js';

const READ = 'work-order.read';
const MANAGE = 'work-order.manage';
const ISSUE = 'work-order.issue';
const REPORT = 'work-order.report';

@ApiTags('work-orders')
@Controller('work-orders')
export class WorkOrdersController {
  constructor(
    @Inject(DbService) private readonly db: DbService,
    @Inject(WorkOrdersService) private readonly orders: WorkOrdersService,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
  ) {}

  @ReadEndpoint('', {
    operationId: 'listWorkOrders',
    summary: 'Work Order proyek di BU user',
    permission: READ,
    type: WorkOrderPageDto,
  })
  list(@Actor() ctx: ActorContext, @Query() query: ListWorkOrdersQuery): Promise<WorkOrderPageDto> {
    return this.db.run(ctx, (tx) => this.orders.list(tx, ctx, query));
  }

  @ReadEndpoint(':id', {
    operationId: 'getWorkOrder',
    summary: 'Rencana, material yang dikeluarkan, dan jam kerjanya',
    permission: READ,
    type: WorkOrderDetailDto,
  })
  detail(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<WorkOrderDetailDto> {
    return this.db.run(ctx, (tx) => this.orders.detail(tx, ctx, id));
  }

  @ReadEndpoint(':id/stock', {
    operationId: 'listWorkOrderStock',
    summary: 'Stok yang bisa dikeluarkan untuk material yang masih kurang',
    permission: ISSUE,
    type: [StockBalanceDto],
  })
  stock(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<StockBalanceDto[]> {
    return this.db.run(ctx, (tx) => this.orders.usableStock(tx, ctx, id));
  }

  @CreateEndpoint('', {
    operationId: 'createWorkOrder',
    summary: 'Buat draft untuk satu pekerjaan proyek',
    permission: MANAGE,
    type: CreatedDocumentDto,
  })
  create(
    @Actor() ctx: ActorContext,
    @IdempotencyKey() key: string,
    @Body() body: CreateWorkOrderDto,
  ): Promise<CreatedDocumentDto> {
    return this.idempotency.document(ctx, 'work-order.create', key, body, (tx) =>
      this.orders.create(tx, ctx, body),
    );
  }

  @CreateEndpoint(':id/reports', {
    operationId: 'createWorkOrderReport',
    summary: 'Laporkan jam kerja; langsung menjadi biaya proyek',
    permission: REPORT,
    type: CreatedDocumentDto,
  })
  report(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @IdempotencyKey() key: string,
    @Body() body: CreateWorkOrderReportDto,
  ): Promise<CreatedDocumentDto> {
    return this.idempotency.document(ctx, 'work-order.report', key, { id, ...body }, (tx) =>
      this.orders.report(tx, ctx, id, body),
    );
  }

  @CommandEndpoint(':id', {
    operationId: 'updateWorkOrder',
    summary: 'Ubah draft',
    permission: MANAGE,
    method: 'put',
  })
  update(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateWorkOrderDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.orders.update(tx, ctx, id, body));
  }

  @CommandEndpoint(':id/release', {
    operationId: 'releaseWorkOrder',
    summary: 'Rilis; rencana jamnya mengurangi anggaran yang tersedia',
    permission: MANAGE,
  })
  release(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: VersionDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.orders.release(tx, ctx, id, body));
  }

  @CommandEndpoint(':id/cancel', {
    operationId: 'cancelWorkOrder',
    summary: 'Batalkan yang belum punya biaya',
    permission: MANAGE,
  })
  cancel(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: WorkOrderReasonDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.orders.cancel(tx, ctx, id, body));
  }

  @CommandEndpoint(':id/materials', {
    operationId: 'addWorkOrderMaterial',
    summary: 'Tambah rencana material setelah dirilis',
    permission: MANAGE,
  })
  addMaterial(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: AddWorkOrderMaterialDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.orders.addMaterial(tx, ctx, id, body));
  }

  @CommandEndpoint(':id/issue', {
    operationId: 'issueWorkOrder',
    summary: 'Keluarkan material; langsung menjadi biaya proyek',
    permission: ISSUE,
  })
  issue(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: IssueWorkOrderDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.orders.issue(tx, ctx, id, body));
  }

  @CommandEndpoint(':id/return', {
    operationId: 'returnWorkOrderMaterial',
    summary: 'Kembalikan material yang tidak jadi dipakai',
    permission: ISSUE,
  })
  returnMaterial(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ReturnWorkOrderMaterialDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.orders.returnMaterial(tx, ctx, id, body));
  }

  @CommandEndpoint(':id/reports/cancel', {
    operationId: 'cancelWorkOrderReport',
    summary: 'Batalkan laporan jam kerja',
    permission: REPORT,
  })
  cancelReport(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: CancelWorkOrderReportDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.orders.cancelReport(tx, ctx, id, body));
  }

  @CommandEndpoint(':id/complete', {
    operationId: 'completeWorkOrder',
    summary: 'Selesai; sisa rencana jamnya dilepas',
    permission: MANAGE,
  })
  complete(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: VersionDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.orders.complete(tx, ctx, id, body));
  }

  @CommandEndpoint(':id/resume', {
    operationId: 'resumeWorkOrder',
    summary: 'Lanjutkan yang sudah selesai',
    permission: MANAGE,
  })
  resume(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: VersionDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.orders.resume(tx, ctx, id, body));
  }
}
