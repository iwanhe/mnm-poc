import { Module } from '@nestjs/common';
import { BankReconciliationController } from './bank-reconciliation.controller.js';
import { BankReconciliation } from './bank-reconciliation.service.js';

@Module({
  controllers: [BankReconciliationController],
  providers: [BankReconciliation],
})
export class CashModule {}
