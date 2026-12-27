import { Module } from '@nestjs/common';
import { InventoryModule } from '../inventory/inventory.module.js';
import { MasterDataModule } from '../master-data/master-data.module.js';
import { RecipesController } from './recipes.controller.js';
import { RecipesService } from './recipes.service.js';
import { WorkCentersController } from './work-centers.controller.js';
import { WorkRatesController } from './work-rates.controller.js';
import { WorkRates } from './work-rates.service.js';

@Module({
  imports: [InventoryModule, MasterDataModule],
  controllers: [RecipesController, WorkCentersController, WorkRatesController],
  providers: [RecipesService, WorkRates],
  exports: [WorkRates],
})
export class ProductionModule {}
