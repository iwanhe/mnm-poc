import { Module } from '@nestjs/common';
import { FinanceModule } from '../finance/finance.module.js';
import { ItemCosts } from './item-costs.service.js';
import { ReservationService } from './reservation.service.js';
import { TransfersController } from './transfers.controller.js';
import { TransfersService } from './transfers.service.js';
import { MasterDataModule } from '../master-data/master-data.module.js';
import { IssueRequestsController } from './issue-requests.controller.js';
import { IssueRequestsService } from './issue-requests.service.js';
import { ToolLoansController } from './tool-loans.controller.js';
import { ToolLoansService } from './tool-loans.service.js';
import { AvalConversionsController } from './aval-conversions.controller.js';
import { StockCountsController } from './stock-counts.controller.js';
import { StockCountsService } from './stock-counts.service.js';
import { LotQuality } from './lot-quality.service.js';
import { LotsController } from './lots.controller.js';
import { StockController } from './stock.controller.js';
import { StockPostingService } from './stock-posting.service.js';

@Module({
  imports: [FinanceModule, MasterDataModule],
  controllers: [
    AvalConversionsController,
    StockCountsController,
    IssueRequestsController,
    ToolLoansController,
    LotsController,
    StockController,
    TransfersController,
  ],
  providers: [
    ItemCosts,
    LotQuality,
    StockCountsService,
    IssueRequestsService,
    ToolLoansService,
    ReservationService,
    StockPostingService,
    TransfersService,
  ],
  exports: [ItemCosts, LotQuality, ReservationService, StockPostingService],
})
export class InventoryModule {}
