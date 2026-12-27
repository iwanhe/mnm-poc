import { Module } from '@nestjs/common';
import { InventoryModule } from '../inventory/inventory.module.js';
import { MasterDataModule } from '../master-data/master-data.module.js';
import { ProductionModule } from '../production/production.module.js';
import { EstimatesController } from './estimates.controller.js';
import { EstimatesService } from './estimates.service.js';
import { InquiriesController } from './inquiries.controller.js';
import { InquiriesService } from './inquiries.service.js';
import { QuotationsController } from './quotations.controller.js';
import { QuotationsService } from './quotations.service.js';

@Module({
  imports: [InventoryModule, MasterDataModule, ProductionModule],
  controllers: [EstimatesController, InquiriesController, QuotationsController],
  providers: [EstimatesService, InquiriesService, QuotationsService],
})
export class SalesModule {}
