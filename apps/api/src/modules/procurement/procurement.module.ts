import { Module } from '@nestjs/common';
import { MasterDataModule } from '../master-data/master-data.module.js';
import { PurchaseRequisitionsController } from './purchase-requisitions.controller.js';
import { PurchaseRequisitionsService } from './purchase-requisitions.service.js';

@Module({
  imports: [MasterDataModule],
  controllers: [PurchaseRequisitionsController],
  providers: [PurchaseRequisitionsService],
})
export class ProcurementModule {}
