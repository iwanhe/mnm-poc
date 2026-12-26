import { Module } from '@nestjs/common';
import { BinsController } from './bins.controller.js';
import { BusinessUnitsController } from './business-units.controller.js';
import { CurrenciesController } from './currencies.controller.js';
import { DepartmentsController } from './departments.controller.js';
import { ItemCategoriesController } from './item-categories.controller.js';
import { ItemTypesController } from './item-types.controller.js';
import { LocationsController } from './locations.controller.js';
import { PaymentTermsController } from './payment-terms.controller.js';
import { ReasonCodesController } from './reason-codes.controller.js';
import { UomConversionsController } from './uom-conversions.controller.js';
import { UomsController } from './uoms.controller.js';
import { VendorsController } from './vendors.controller.js';
import { WarehousesController } from './warehouses.controller.js';
import { UomConverter } from './uom-converter.service.js';
import { DepartmentAccess } from './department-access.service.js';
import { MasterRecords } from './master-records.service.js';

@Module({
  controllers: [
    BinsController,
    BusinessUnitsController,
    CurrenciesController,
    DepartmentsController,
    ItemCategoriesController,
    ItemTypesController,
    LocationsController,
    PaymentTermsController,
    ReasonCodesController,
    UomConversionsController,
    UomsController,
    VendorsController,
    WarehousesController,
  ],
  providers: [DepartmentAccess, MasterRecords, UomConverter],
  exports: [DepartmentAccess, MasterRecords, UomConverter],
})
export class MasterDataModule {}
