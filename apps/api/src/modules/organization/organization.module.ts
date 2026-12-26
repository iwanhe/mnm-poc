import { Module } from '@nestjs/common';
import { BusinessUnitsController } from './business-units.controller.js';

@Module({ controllers: [BusinessUnitsController] })
export class OrganizationModule {}
