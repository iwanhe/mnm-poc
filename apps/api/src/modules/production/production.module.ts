import { Module } from '@nestjs/common';
import { FinanceModule } from '../finance/finance.module.js';
import { InventoryModule } from '../inventory/inventory.module.js';
import { MasterDataModule } from '../master-data/master-data.module.js';
import { JobMaterialsController, MaterialAdditionsController } from './job-materials.controller.js';
import { JobProductionController } from './job-production.controller.js';
import { JobProduction } from './job-production.service.js';
import { JobClosing } from './job-closing.service.js';
import { JobCostController } from './job-cost.controller.js';
import { JobCosting } from './job-costing.service.js';
import { JobMaterials } from './job-materials.service.js';
import { JobsController } from './jobs.controller.js';
import { JobsService } from './jobs.service.js';
import { MaterialAdditionsService } from './material-additions.service.js';
import { RecipeExplosion } from './recipe-explosion.service.js';
import { RecipesController } from './recipes.controller.js';
import { RecipesService } from './recipes.service.js';
import { StandardCostsController } from './standard-costs.controller.js';
import { StandardCosts } from './standard-costs.service.js';
import { WorkCentersController } from './work-centers.controller.js';
import { WorkRatesController } from './work-rates.controller.js';
import { WorkRates } from './work-rates.service.js';

@Module({
  imports: [FinanceModule, InventoryModule, MasterDataModule],
  controllers: [
    JobCostController,
    JobMaterialsController,
    JobProductionController,
    JobsController,
    MaterialAdditionsController,
    RecipesController,
    StandardCostsController,
    WorkCentersController,
    WorkRatesController,
  ],
  providers: [
    JobClosing,
    JobCosting,
    JobMaterials,
    JobProduction,
    MaterialAdditionsService,
    JobsService,
    RecipeExplosion,
    RecipesService,
    StandardCosts,
    WorkRates,
  ],
  exports: [JobsService, RecipeExplosion, WorkRates],
})
export class ProductionModule {}
