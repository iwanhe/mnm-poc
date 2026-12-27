import { Module } from '@nestjs/common';
import { FinanceModule } from '../finance/finance.module.js';
import { InventoryModule } from '../inventory/inventory.module.js';
import { MasterDataModule } from '../master-data/master-data.module.js';
import { ProductionModule } from '../production/production.module.js';
import { BudgetControl } from './budget-control.service.js';
import { ProgressClaimsController } from './progress-claims.controller.js';
import { ProgressClaims } from './progress-claims.service.js';
import { ProjectBudgetsController } from './project-budgets.controller.js';
import { ProjectBudgets } from './project-budgets.service.js';
import { ProjectForecastsController } from './project-forecasts.controller.js';
import { ProjectForecasts } from './project-forecasts.service.js';
import { ProjectsController } from './projects.controller.js';
import { ProjectsService } from './projects.service.js';
import { WorkOrdersController } from './work-orders.controller.js';
import { WorkOrdersService } from './work-orders.service.js';

@Module({
  imports: [FinanceModule, InventoryModule, MasterDataModule, ProductionModule],
  controllers: [
    ProgressClaimsController,
    ProjectBudgetsController,
    ProjectForecastsController,
    ProjectsController,
    WorkOrdersController,
  ],
  providers: [
    BudgetControl,
    ProgressClaims,
    ProjectBudgets,
    ProjectForecasts,
    ProjectsService,
    WorkOrdersService,
  ],
  exports: [BudgetControl],
})
export class EngineeringModule {}
