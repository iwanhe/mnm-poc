import { Module } from '@nestjs/common';
import { FinanceModule } from '../finance/finance.module.js';
import { MasterDataModule } from '../master-data/master-data.module.js';
import { CustomerInvoicesController } from './customer-invoices.controller.js';
import { CustomerInvoices } from './customer-invoices.service.js';

@Module({
  imports: [FinanceModule, MasterDataModule],
  controllers: [CustomerInvoicesController],
  providers: [CustomerInvoices],
})
export class ReceivablesModule {}
