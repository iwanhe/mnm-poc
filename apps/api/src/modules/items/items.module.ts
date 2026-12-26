import { Module } from '@nestjs/common';
import { MasterDataModule } from '../master-data/master-data.module.js';
import { ItemRequestsController } from './item-requests.controller.js';
import { ItemRequestsService } from './item-requests.service.js';
import { ItemsController } from './items.controller.js';
import { ItemsService } from './items.service.js';

@Module({
  imports: [MasterDataModule],
  controllers: [ItemsController, ItemRequestsController],
  providers: [ItemsService, ItemRequestsService],
})
export class ItemsModule {}
