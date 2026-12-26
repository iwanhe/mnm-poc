import { Module } from '@nestjs/common';
import { MasterDataModule } from '../master-data/master-data.module.js';
import { AccountsController } from './accounts.controller.js';
import { FiscalPeriodsController } from './fiscal-periods.controller.js';
import { JournalService } from './journal.service.js';
import { JournalsController } from './journals.controller.js';
import { PostingRulesController } from './posting-rules.controller.js';
import { PostingRules } from './posting-rules.service.js';

@Module({
  imports: [MasterDataModule],
  controllers: [
    AccountsController,
    FiscalPeriodsController,
    JournalsController,
    PostingRulesController,
  ],
  providers: [JournalService, PostingRules],
  exports: [JournalService, PostingRules],
})
export class FinanceModule {}
