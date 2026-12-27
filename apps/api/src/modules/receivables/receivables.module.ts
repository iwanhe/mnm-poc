import { Module } from '@nestjs/common';
import { FinanceModule } from '../finance/finance.module.js';
import { MasterDataModule } from '../master-data/master-data.module.js';
import { CreditNotesController } from './credit-notes.controller.js';
import { CreditNotes } from './credit-notes.service.js';
import { CustomerInvoicesController } from './customer-invoices.controller.js';
import { CustomerInvoices } from './customer-invoices.service.js';
import { CustomerReceiptsController } from './customer-receipts.controller.js';
import { CustomerReceipts } from './customer-receipts.service.js';

@Module({
  imports: [FinanceModule, MasterDataModule],
  controllers: [CreditNotesController, CustomerInvoicesController, CustomerReceiptsController],
  providers: [CreditNotes, CustomerInvoices, CustomerReceipts],
})
export class ReceivablesModule {}
