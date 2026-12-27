import { Module } from '@nestjs/common';
import { EngineeringModule } from '../engineering/engineering.module.js';
import { FinanceModule } from '../finance/finance.module.js';
import { InventoryModule } from '../inventory/inventory.module.js';
import { MasterDataModule } from '../master-data/master-data.module.js';
import { InvoicePosting } from './invoice-posting.service.js';
import { VendorInvoicesController } from './vendor-invoices.controller.js';
import { VendorPaymentsController } from './vendor-payments.controller.js';
import { VendorPayments } from './vendor-payments.service.js';
import { VendorInvoices } from './vendor-invoices.service.js';

@Module({
  imports: [EngineeringModule, FinanceModule, InventoryModule, MasterDataModule],
  controllers: [VendorInvoicesController, VendorPaymentsController],
  providers: [InvoicePosting, VendorInvoices, VendorPayments],
})
export class PayablesModule {}
