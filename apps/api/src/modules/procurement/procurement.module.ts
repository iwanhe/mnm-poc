import { Module } from '@nestjs/common';
import { EngineeringModule } from '../engineering/engineering.module.js';
import { FinanceModule } from '../finance/finance.module.js';
import { InventoryModule } from '../inventory/inventory.module.js';
import { MasterDataModule } from '../master-data/master-data.module.js';
import { GoodsReceiptsController } from './goods-receipts.controller.js';
import { GoodsReceiptsService } from './goods-receipts.service.js';
import { PurchaseOrdersController } from './purchase-orders.controller.js';
import { PurchaseOrdersService } from './purchase-orders.service.js';
import { PurchaseRequisitionsController } from './purchase-requisitions.controller.js';
import { PurchaseRequisitionsService } from './purchase-requisitions.service.js';
import { RequisitionLines } from './requisition-lines.service.js';
import { RfqsController } from './rfqs.controller.js';
import { RfqsService } from './rfqs.service.js';
import { ServiceReceiptsController } from './service-receipts.controller.js';
import { ServiceReceiptsService } from './service-receipts.service.js';

@Module({
  imports: [EngineeringModule, FinanceModule, InventoryModule, MasterDataModule],
  controllers: [
    GoodsReceiptsController,
    PurchaseOrdersController,
    PurchaseRequisitionsController,
    RfqsController,
    ServiceReceiptsController,
  ],
  providers: [
    GoodsReceiptsService,
    PurchaseOrdersService,
    PurchaseRequisitionsService,
    RequisitionLines,
    RfqsService,
    ServiceReceiptsService,
  ],
})
export class ProcurementModule {}
