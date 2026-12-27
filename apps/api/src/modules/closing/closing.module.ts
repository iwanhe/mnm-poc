import { Module } from '@nestjs/common';
import { FinanceModule } from '../finance/finance.module.js';
import { MonthEndController } from './month-end.controller.js';
import { MonthEnd } from './month-end.service.js';

@Module({
  imports: [FinanceModule],
  controllers: [MonthEndController],
  providers: [MonthEnd],
})
export class ClosingModule {}
