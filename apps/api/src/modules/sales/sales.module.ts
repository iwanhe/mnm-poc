import { Module } from '@nestjs/common';
import { InventoryModule } from '../inventory/inventory.module.js';
import { MasterDataModule } from '../master-data/master-data.module.js';
import { ProductionModule } from '../production/production.module.js';
import { EstimatesController } from './estimates.controller.js';
import { EstimatesService } from './estimates.service.js';
import { InquiriesController } from './inquiries.controller.js';
import { InquiriesService } from './inquiries.service.js';
import { PriceAgreementsController } from './price-agreements.controller.js';
import { PriceAgreementsService } from './price-agreements.service.js';
import { QuotationsController } from './quotations.controller.js';
import { QuotationsService } from './quotations.service.js';
import { SalesOrdersController } from './sales-orders.controller.js';
import { SalesOrdersService } from './sales-orders.service.js';

@Module({
  imports: [InventoryModule, MasterDataModule, ProductionModule],
  controllers: [
    EstimatesController,
    InquiriesController,
    PriceAgreementsController,
    QuotationsController,
    SalesOrdersController,
  ],
  providers: [
    EstimatesService,
    InquiriesService,
    PriceAgreementsService,
    QuotationsService,
    SalesOrdersService,
  ],
})
export class SalesModule {}
