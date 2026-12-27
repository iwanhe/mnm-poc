import { Module } from '@nestjs/common';
import { MasterDataModule } from '../master-data/master-data.module.js';
import { AccountsController } from './accounts.controller.js';
import { BankAccountsController } from './bank-accounts.controller.js';
import { FiscalPeriodsController } from './fiscal-periods.controller.js';
import { JournalService } from './journal.service.js';
import { ManualJournalsController } from './manual-journals.controller.js';
import { ManualJournals } from './manual-journals.service.js';
import { JournalsController } from './journals.controller.js';
import { PostingRulesController } from './posting-rules.controller.js';
import { TaxRatesController } from './tax-rates.controller.js';
import { PostingRules } from './posting-rules.service.js';

@Module({
  imports: [MasterDataModule],
  controllers: [
    AccountsController,
    BankAccountsController,
    FiscalPeriodsController,
    JournalsController,
    ManualJournalsController,
    PostingRulesController,
    TaxRatesController,
  ],
  providers: [JournalService, ManualJournals, PostingRules],
  exports: [JournalService, PostingRules],
})
export class FinanceModule {}
