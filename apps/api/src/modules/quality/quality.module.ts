import { Module } from '@nestjs/common';
import { InventoryModule } from '../inventory/inventory.module.js';
import { MasterDataModule } from '../master-data/master-data.module.js';
import { InspectionsService } from './inspections.service.js';
import { QcSpecsService } from './qc-specs.service.js';
import { QualityController } from './quality.controller.js';

@Module({
  imports: [InventoryModule, MasterDataModule],
  controllers: [QualityController],
  providers: [InspectionsService, QcSpecsService],
})
export class QualityModule {}
