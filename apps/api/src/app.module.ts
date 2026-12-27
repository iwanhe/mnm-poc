import { Module } from '@nestjs/common';
import { CustomersModule } from './modules/customers/customers.module.js';
import { CashModule } from './modules/cash/cash.module.js';
import { ClosingModule } from './modules/closing/closing.module.js';
import { EngineeringModule } from './modules/engineering/engineering.module.js';
import { FinanceModule } from './modules/finance/finance.module.js';
import { InventoryModule } from './modules/inventory/inventory.module.js';
import { ItemsModule } from './modules/items/items.module.js';
import { MasterDataModule } from './modules/master-data/master-data.module.js';
import { PayablesModule } from './modules/payables/payables.module.js';
import { ReceivablesModule } from './modules/receivables/receivables.module.js';
import { ProcurementModule } from './modules/procurement/procurement.module.js';
import { ProductionModule } from './modules/production/production.module.js';
import { QualityModule } from './modules/quality/quality.module.js';
import { ReportsModule } from './modules/reports/reports.module.js';
import { SalesModule } from './modules/sales/sales.module.js';
import { StatementsModule } from './modules/statements/statements.module.js';
import { UsersModule } from './modules/users/users.module.js';
import { ApprovalModule } from './platform/approval/approval.module.js';
import { AuditModule } from './platform/audit/audit.module.js';
import { AuthModule } from './platform/auth/auth.module.js';
import { ConfigModule } from './platform/config/config.module.js';
import { DatabaseModule } from './platform/db/database.module.js';
import { DocumentsModule } from './platform/documents/documents.module.js';
import { FilesModule } from './platform/files/files.module.js';
import { HealthModule } from './platform/health/health.module.js';
import { IdempotencyModule } from './platform/idempotency/idempotency.module.js';
import { NumberingModule } from './platform/numbering/numbering.module.js';

@Module({
  imports: [
    ConfigModule,
    DatabaseModule,
    AuditModule,
    AuthModule,
    HealthModule,
    NumberingModule,
    IdempotencyModule,
    ApprovalModule,
    DocumentsModule,
    FilesModule,
    MasterDataModule,
    ItemsModule,
    CustomersModule,
    EngineeringModule,
    FinanceModule,
    InventoryModule,
    PayablesModule,
    ReceivablesModule,
    CashModule,
    ClosingModule,
    ProcurementModule,
    ProductionModule,
    QualityModule,
    ReportsModule,
    SalesModule,
    StatementsModule,
    UsersModule,
  ],
})
export class AppModule {}
