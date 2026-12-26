import { Module } from '@nestjs/common';
import { FinanceModule } from '../finance/finance.module.js';
import { ReservationService } from './reservation.service.js';
import { TransfersController } from './transfers.controller.js';
import { TransfersService } from './transfers.service.js';
import { LotsController } from './lots.controller.js';
import { StockController } from './stock.controller.js';
import { StockPostingService } from './stock-posting.service.js';

@Module({
  imports: [FinanceModule],
  controllers: [LotsController, StockController, TransfersController],
  providers: [ReservationService, StockPostingService, TransfersService],
  exports: [ReservationService, StockPostingService],
})
export class InventoryModule {}
