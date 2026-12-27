import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsIn, IsInt, IsOptional, IsUUID, Matches, Max, Min } from 'class-validator';
import {
  CodeField,
  CodePattern,
  MasterQuery,
  NpwpField,
  OptionalText,
  PhoneField,
  TextField,
  PercentField,
} from '../../platform/http/fields.js';
import { MasterDto, ReferenceDto } from './organization.dto.js';

/** Pengelompokan biaya material di estimasi dan costing. */
export const MATERIAL_GROUPS = ['PAPER', 'INK', 'PLATE', 'OTHER'] as const;
export type MaterialGroup = (typeof MATERIAL_GROUPS)[number];

export const LOT_STATUSES = ['QUARANTINE', 'PASS'] as const;
export const REASON_DIRECTIONS = ['IN', 'OUT', 'BOTH'] as const;
export const VENDOR_TYPES = ['GOODS', 'SUBCON', 'SERVICE'] as const;
export type LotStatus = (typeof LOT_STATUSES)[number];
export type ReasonDirection = (typeof REASON_DIRECTIONS)[number];
export type VendorType = (typeof VENDOR_TYPES)[number];

const VERSION = 'Versi yang terakhir dibaca; ditolak bila data sudah berubah';

// Satuan

export class UomPageDto {
  @ApiProperty({ type: [MasterDto] })
  items!: MasterDto[];

  @ApiProperty()
  total!: number;
}

export class CreateUomDto {
  @CodeField(10)
  code!: string;

  @TextField(50)
  name!: string;
}

// Konversi satuan

export class UomConversionDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ type: ReferenceDto })
  fromUom!: ReferenceDto;

  @ApiProperty({ type: ReferenceDto })
  toUom!: ReferenceDto;

  @ApiProperty({ type: ReferenceDto, nullable: true, description: 'Null berarti konversi standar' })
  item!: ReferenceDto | null;

  @ApiProperty({ description: '1 satuan asal = factor x satuan tujuan' })
  factor!: string;

  @ApiProperty()
  active!: boolean;

  @ApiProperty()
  version!: number;
}

export class UomConversionPageDto {
  @ApiProperty({ type: [UomConversionDto] })
  items!: UomConversionDto[];

  @ApiProperty()
  total!: number;
}

/** Desimal dikirim sebagai teks supaya tidak dibulatkan. */
const FACTOR = /^(?=.*[1-9])\d{1,10}(\.\d{1,8})?$/;

export class CreateUomConversionDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  fromUomId!: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  toUomId!: string;

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  @IsOptional()
  @IsUUID()
  itemId!: string | null;

  @ApiProperty({ pattern: FACTOR.source, example: '500' })
  @Matches(FACTOR)
  factor!: string;
}

export class UpdateUomConversionDto {
  @ApiProperty({ pattern: FACTOR.source, example: '500' })
  @Matches(FACTOR)
  factor!: string;

  @ApiProperty({ description: VERSION })
  @IsInt()
  version!: number;
}

// Tipe item

export class ItemTypeDto extends MasterDto {
  @ApiProperty({ description: 'Bawaan untuk item baru' })
  stockable!: boolean;

  @ApiProperty({ description: 'Bawaan untuk item baru' })
  lotControl!: boolean;
}

export class ItemTypePageDto {
  @ApiProperty({ type: [ItemTypeDto] })
  items!: ItemTypeDto[];

  @ApiProperty()
  total!: number;
}

class ItemTypeFieldsDto {
  @TextField(50)
  name!: string;

  @ApiProperty()
  @IsBoolean()
  stockable!: boolean;

  @ApiProperty()
  @IsBoolean()
  lotControl!: boolean;
}

export class CreateItemTypeDto extends ItemTypeFieldsDto {
  @CodePattern('^[A-Z0-9]{2}$')
  code!: string;
}

export class UpdateItemTypeDto extends ItemTypeFieldsDto {
  @ApiProperty({ description: VERSION })
  @IsInt()
  version!: number;
}

// Kategori item

export class ItemCategoryDto extends MasterDto {
  @ApiProperty({ type: ReferenceDto })
  itemType!: ReferenceDto;

  @ApiProperty({ enum: LOT_STATUSES, enumName: 'LotStatus' })
  defaultLotStatus!: LotStatus;

  @ApiProperty()
  costClass!: string;

  @ApiProperty({ description: 'Kelebihan kiriman vendor yang masih diterima, dalam persen' })
  overReceiptPct!: string;

  @ApiProperty({ enum: MATERIAL_GROUPS, enumName: 'MaterialGroup' })
  materialGroup!: MaterialGroup;
}

export class ItemCategoryPageDto {
  @ApiProperty({ type: [ItemCategoryDto] })
  items!: ItemCategoryDto[];

  @ApiProperty()
  total!: number;
}

export class ListItemCategoriesQuery extends MasterQuery {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  itemTypeId?: string;
}

class ItemCategoryFieldsDto {
  @TextField()
  name!: string;

  @ApiProperty({ enum: LOT_STATUSES, enumName: 'LotStatus' })
  @IsIn(LOT_STATUSES)
  defaultLotStatus!: LotStatus;

  @CodeField(20)
  costClass!: string;

  @PercentField()
  overReceiptPct!: string;

  @ApiProperty({ enum: MATERIAL_GROUPS, enumName: 'MaterialGroup' })
  @IsIn(MATERIAL_GROUPS)
  materialGroup!: MaterialGroup;
}

export class CreateItemCategoryDto extends ItemCategoryFieldsDto {
  @CodePattern('^[A-Z0-9]{3}$')
  code!: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  itemTypeId!: string;
}

export class UpdateItemCategoryDto extends ItemCategoryFieldsDto {
  @ApiProperty({ description: VERSION })
  @IsInt()
  version!: number;
}

// Kode alasan

export class ReasonCodeDto extends MasterDto {
  @ApiProperty({ enum: REASON_DIRECTIONS, enumName: 'ReasonDirection' })
  direction!: ReasonDirection;

  @ApiProperty({ description: 'Transaksinya tidak punya nilai persediaan' })
  zeroValue!: boolean;

  @ApiProperty({ description: 'Stoknya tercatat milik customer' })
  customerOwned!: boolean;
}

export class ReasonCodePageDto {
  @ApiProperty({ type: [ReasonCodeDto] })
  items!: ReasonCodeDto[];

  @ApiProperty()
  total!: number;
}

class ReasonCodeFieldsDto {
  @TextField()
  name!: string;

  @ApiProperty({ enum: REASON_DIRECTIONS, enumName: 'ReasonDirection' })
  @IsIn(REASON_DIRECTIONS)
  direction!: ReasonDirection;

  @ApiProperty()
  @IsBoolean()
  zeroValue!: boolean;

  @ApiProperty({ description: 'Hanya boleh bila zeroValue' })
  @IsBoolean()
  customerOwned!: boolean;
}

export class CreateReasonCodeDto extends ReasonCodeFieldsDto {
  @CodeField(20)
  code!: string;
}

export class UpdateReasonCodeDto extends ReasonCodeFieldsDto {
  @ApiProperty({ description: VERSION })
  @IsInt()
  version!: number;
}

// Mata uang

export class CurrencyPageDto {
  @ApiProperty({ type: [MasterDto] })
  items!: MasterDto[];

  @ApiProperty()
  total!: number;
}

export class CreateCurrencyDto {
  @CodePattern('^[A-Z]{3}$')
  code!: string;

  @TextField(50)
  name!: string;
}

// Termin pembayaran

export class PaymentTermDto extends MasterDto {
  @ApiProperty()
  days!: number;
}

export class PaymentTermPageDto {
  @ApiProperty({ type: [PaymentTermDto] })
  items!: PaymentTermDto[];

  @ApiProperty()
  total!: number;
}

class PaymentTermFieldsDto {
  @TextField(50)
  name!: string;

  @ApiProperty({ minimum: 0, maximum: 365, description: 'Jatuh tempo, dihitung dari faktur' })
  @IsInt()
  @Min(0)
  @Max(365)
  days!: number;
}

export class CreatePaymentTermDto extends PaymentTermFieldsDto {
  @CodeField(20)
  code!: string;
}

export class UpdatePaymentTermDto extends PaymentTermFieldsDto {
  @ApiProperty({ description: VERSION })
  @IsInt()
  version!: number;
}

// Vendor

export class VendorDto extends MasterDto {
  @ApiProperty({ enum: VENDOR_TYPES, enumName: 'VendorType' })
  type!: VendorType;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Selalu null bila user tidak punya hak `tax-id.read`',
  })
  npwp!: string | null;

  @ApiProperty({ type: String, nullable: true })
  city!: string | null;

  @ApiProperty({ type: String, nullable: true })
  phone!: string | null;

  @ApiProperty({ type: ReferenceDto, nullable: true })
  paymentTerm!: ReferenceDto | null;
}

export class VendorPageDto {
  @ApiProperty({ type: [VendorDto] })
  items!: VendorDto[];

  @ApiProperty()
  total!: number;
}

export class ListVendorsQuery extends MasterQuery {
  @ApiPropertyOptional({ enum: VENDOR_TYPES, enumName: 'VendorType' })
  @IsOptional()
  @IsIn(VENDOR_TYPES)
  type?: VendorType;
}

class VendorFieldsDto {
  @TextField()
  name!: string;

  @ApiProperty({ enum: VENDOR_TYPES, enumName: 'VendorType' })
  @IsIn(VENDOR_TYPES)
  type!: VendorType;

  @NpwpField()
  npwp!: string | null;

  @OptionalText(100)
  city!: string | null;

  @PhoneField()
  phone!: string | null;

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  @IsOptional()
  @IsUUID()
  paymentTermId!: string | null;
}

export class CreateVendorDto extends VendorFieldsDto {
  @CodeField(20)
  code!: string;
}

export class UpdateVendorDto extends VendorFieldsDto {
  @ApiProperty({ description: VERSION })
  @IsInt()
  version!: number;
}
