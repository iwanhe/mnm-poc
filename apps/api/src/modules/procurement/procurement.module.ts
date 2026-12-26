import { Module } from '@nestjs/common';
import { MasterDataModule } from '../master-data/master-data.module.js';
import { PurchaseOrdersController } from './purchase-orders.controller.js';
import { PurchaseOrdersService } from './purchase-orders.service.js';
import { PurchaseRequisitionsController } from './purchase-requisitions.controller.js';
import { PurchaseRequisitionsService } from './purchase-requisitions.service.js';
import { RequisitionLines } from './requisition-lines.service.js';
import { RfqsController } from './rfqs.controller.js';
import { RfqsService } from './rfqs.service.js';

@Module({
  imports: [MasterDataModule],
  controllers: [PurchaseOrdersController, PurchaseRequisitionsController, RfqsController],
  providers: [PurchaseOrdersService, PurchaseRequisitionsService, RequisitionLines, RfqsService],
})
export class ProcurementModule {}
