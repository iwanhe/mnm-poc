import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
} from 'class-validator';
import {
  BooleanFilter,
  CodeField,
  emptyToNull,
  MasterQuery,
  TextField,
  VersionDto,
} from '../../platform/http/fields.js';

export const LOCATION_TYPES = [
  'RM',
  'FG',
  'FG_INSPECTION',
  'WIP_STAGING',
  'WASTE',
  'AVAL',
  'RETUR',
  'HOLD',
  'SPAREPART',
  'SPAREPART_2ND',
  'BBM',
  'TRIAL_RND',
  'IN_TRANSIT',
  'DEPT_LOAN',
  'SUBCON',
  'GENERAL',
] as const;
export type LocationType = (typeof LOCATION_TYPES)[number];

export class ReferenceDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  code!: string;

  @ApiProperty()
  name!: string;
}

export class MyDepartmentDto extends ReferenceDto {
  @ApiProperty({ type: String, format: 'uuid', nullable: true, description: 'Null = semua BU' })
  businessUnitId!: string | null;
}

export class BusinessUnitDto extends ReferenceDto {}

export class MasterDto extends ReferenceDto {
  @ApiProperty()
  active!: boolean;

  @ApiProperty()
  version!: number;
}

export class SetActiveDto extends VersionDto {
  @ApiProperty()
  @IsBoolean()
  active!: boolean;
}

// Business Unit

export class BusinessUnitMasterDto extends MasterDto {}

export class BusinessUnitPageDto {
  @ApiProperty({ type: [BusinessUnitMasterDto] })
  items!: BusinessUnitMasterDto[];

  @ApiProperty()
  total!: number;
}

export class CreateBusinessUnitDto {
  @CodeField(10)
  code!: string;

  @TextField()
  name!: string;
}

export class UpdateNameDto extends VersionDto {
  @TextField()
  name!: string;
}

// Departemen

export class DepartmentDto extends MasterDto {
  @ApiProperty({ type: ReferenceDto, nullable: true, description: 'Null berarti semua BU' })
  businessUnit!: ReferenceDto | null;
}

export class DepartmentPageDto {
  @ApiProperty({ type: [DepartmentDto] })
  items!: DepartmentDto[];

  @ApiProperty()
  total!: number;
}

export class ByBusinessUnitQuery extends MasterQuery {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  businessUnitId?: string;
}

export class CreateDepartmentDto {
  @CodeField(20)
  code!: string;

  @TextField()
  name!: string;

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  @IsOptional()
  @IsUUID()
  businessUnitId!: string | null;
}

// Gudang

export class WarehouseDto extends MasterDto {
  @ApiProperty({ type: ReferenceDto })
  businessUnit!: ReferenceDto;

  @ApiProperty({ type: String, nullable: true })
  address!: string | null;
}

export class WarehousePageDto {
  @ApiProperty({ type: [WarehouseDto] })
  items!: WarehouseDto[];

  @ApiProperty()
  total!: number;
}

class WarehouseFieldsDto {
  @TextField()
  name!: string;

  @ApiProperty({
    type: String,
    maxLength: 500,
    nullable: true,
    description: 'Menentukan apakah transfer antar gudang melewati status dalam perjalanan',
  })
  @Transform(emptyToNull)
  @IsOptional()
  @IsString()
  @MaxLength(500)
  address!: string | null;
}

export class CreateWarehouseDto extends WarehouseFieldsDto {
  @CodeField(20)
  code!: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  businessUnitId!: string;
}

export class UpdateWarehouseDto extends WarehouseFieldsDto {
  @ApiProperty({ description: 'Versi yang terakhir dibaca; ditolak bila data sudah berubah' })
  @IsInt()
  version!: number;
}

// Lokasi

export class LocationDto extends MasterDto {
  @ApiProperty({ type: ReferenceDto })
  warehouse!: ReferenceDto;

  @ApiProperty({ enum: LOCATION_TYPES, enumName: 'LocationType' })
  type!: LocationType;

  @ApiProperty({ type: String, nullable: true })
  ioCode!: string | null;

  @ApiProperty({ description: 'Stok di lokasi ini wajib dicatat per bin' })
  binControl!: boolean;
}

export class LocationPageDto {
  @ApiProperty({ type: [LocationDto] })
  items!: LocationDto[];

  @ApiProperty()
  total!: number;
}

export class ListLocationsQuery extends MasterQuery {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  warehouseId?: string;

  @ApiPropertyOptional({ enum: LOCATION_TYPES, enumName: 'LocationType' })
  @IsOptional()
  @IsIn(LOCATION_TYPES)
  type?: LocationType;

  @BooleanFilter('Hanya lokasi yang memakai bin, atau yang tidak')
  binControl?: boolean;
}

class LocationFieldsDto {
  @TextField()
  name!: string;

  @ApiProperty({ enum: LOCATION_TYPES, enumName: 'LocationType' })
  @IsIn(LOCATION_TYPES)
  type!: LocationType;

  @ApiProperty({ type: String, pattern: '^[A-Z0-9]{3}$', nullable: true })
  @Transform((params) => {
    const value = emptyToNull(params);
    return typeof value === 'string' ? value.toUpperCase() : value;
  })
  @IsOptional()
  @Matches(/^[A-Z0-9]{3}$/)
  ioCode!: string | null;

  @ApiProperty()
  @IsBoolean()
  binControl!: boolean;
}

export class CreateLocationDto extends LocationFieldsDto {
  @CodeField(30)
  code!: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  warehouseId!: string;
}

export class UpdateLocationDto extends LocationFieldsDto {
  @ApiProperty({ description: 'Versi yang terakhir dibaca; ditolak bila data sudah berubah' })
  @IsInt()
  version!: number;
}

// Bin

export class BinDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  code!: string;

  @ApiProperty({ type: ReferenceDto })
  location!: ReferenceDto;

  @ApiProperty()
  active!: boolean;

  @ApiProperty()
  version!: number;
}

export class BinPageDto {
  @ApiProperty({ type: [BinDto] })
  items!: BinDto[];

  @ApiProperty()
  total!: number;
}

export class ListBinsQuery extends MasterQuery {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  locationId?: string;
}

export class CreateBinDto {
  @CodeField(30)
  code!: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  locationId!: string;
}
