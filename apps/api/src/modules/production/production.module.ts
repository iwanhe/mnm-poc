import { Module } from '@nestjs/common';
import { InventoryModule } from '../inventory/inventory.module.js';
import { MasterDataModule } from '../master-data/master-data.module.js';
import { JobMaterialsController, MaterialAdditionsController } from './job-materials.controller.js';
import { JobMaterials } from './job-materials.service.js';
import { JobsController } from './jobs.controller.js';
import { JobsService } from './jobs.service.js';
import { MaterialAdditionsService } from './material-additions.service.js';
import { RecipeExplosion } from './recipe-explosion.service.js';
import { RecipesController } from './recipes.controller.js';
import { RecipesService } from './recipes.service.js';
import { WorkCentersController } from './work-centers.controller.js';
import { WorkRatesController } from './work-rates.controller.js';
import { WorkRates } from './work-rates.service.js';

@Module({
  imports: [InventoryModule, MasterDataModule],
  controllers: [
    JobMaterialsController,
    JobsController,
    MaterialAdditionsController,
    RecipesController,
    WorkCentersController,
    WorkRatesController,
  ],
  providers: [
    JobMaterials,
    MaterialAdditionsService,
    JobsService,
    RecipeExplosion,
    RecipesService,
    WorkRates,
  ],
  exports: [JobsService, RecipeExplosion, WorkRates],
})
export class ProductionModule {}
