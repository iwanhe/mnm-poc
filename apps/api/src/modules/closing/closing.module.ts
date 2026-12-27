import { Module } from '@nestjs/common';
import { FinanceModule } from '../finance/finance.module.js';
import { MonthEndController } from './month-end.controller.js';
import { MonthEnd } from './month-end.service.js';
import { PeriodClosingController } from './period-closing.controller.js';
import { PeriodClosing } from './period-closing.service.js';

@Module({
  imports: [FinanceModule],
  controllers: [MonthEndController, PeriodClosingController],
  providers: [MonthEnd, PeriodClosing],
})
export class ClosingModule {}
