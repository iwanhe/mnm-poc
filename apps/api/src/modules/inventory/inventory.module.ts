import { Module } from '@nestjs/common';
import { FinanceModule } from '../finance/finance.module.js';
import { LotsController } from './lots.controller.js';
import { StockController } from './stock.controller.js';
import { StockPostingService } from './stock-posting.service.js';

@Module({
  imports: [FinanceModule],
  controllers: [LotsController, StockController],
  providers: [StockPostingService],
  exports: [StockPostingService],
})
export class InventoryModule {}
