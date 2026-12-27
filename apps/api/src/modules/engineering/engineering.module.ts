import { Module } from '@nestjs/common';
import { MasterDataModule } from '../master-data/master-data.module.js';
import { ProjectBudgetsController } from './project-budgets.controller.js';
import { ProjectBudgets } from './project-budgets.service.js';
import { ProjectsController } from './projects.controller.js';
import { ProjectsService } from './projects.service.js';

@Module({
  imports: [MasterDataModule],
  controllers: [ProjectBudgetsController, ProjectsController],
  providers: [ProjectBudgets, ProjectsService],
})
export class EngineeringModule {}
