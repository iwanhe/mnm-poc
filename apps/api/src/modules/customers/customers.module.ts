import { Module } from '@nestjs/common';
import { MasterDataModule } from '../master-data/master-data.module.js';
import { CustomerRequestsController } from './customer-requests.controller.js';
import { CustomerRequestsService } from './customer-requests.service.js';
import { CustomersController } from './customers.controller.js';
import { CustomersService } from './customers.service.js';

@Module({
  imports: [MasterDataModule],
  controllers: [CustomersController, CustomerRequestsController],
  providers: [CustomersService, CustomerRequestsService],
})
export class CustomersModule {}
