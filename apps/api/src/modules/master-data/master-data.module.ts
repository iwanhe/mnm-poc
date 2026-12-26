import { Module } from '@nestjs/common';
import { BinsController } from './bins.controller.js';
import { BusinessUnitsController } from './business-units.controller.js';
import { DepartmentsController } from './departments.controller.js';
import { LocationsController } from './locations.controller.js';
import { MasterRecords } from './master-records.service.js';
import { WarehousesController } from './warehouses.controller.js';

@Module({
  controllers: [
    BusinessUnitsController,
    DepartmentsController,
    WarehousesController,
    LocationsController,
    BinsController,
  ],
  providers: [MasterRecords],
})
export class MasterDataModule {}
