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
import { ApprovalHistoryDto } from '../../platform/approval/approvals.dto.js';
import {
  BooleanFilter,
  CodeField,
  emptyToNull,
  MasterQuery,
  PageQuery,
  QuantityField,
  TextField,
} from '../../platform/http/fields.js';
import { MasterDto, ReferenceDto } from '../master-data/organization.dto.js';

const VERSION = 'Versi yang terakhir dibaca; ditolak bila data sudah berubah';

// Item

export class ItemDto extends MasterDto {
  @ApiProperty({ type: ReferenceDto })
  itemType!: ReferenceDto;

  @ApiProperty({ type: ReferenceDto })
  itemCategory!: ReferenceDto;

  @ApiProperty({ type: ReferenceDto, description: 'Satuan stok' })
  uom!: ReferenceDto;

  @ApiProperty()
  stockable!: boolean;

  @ApiProperty()
  lotControl!: boolean;

  @ApiProperty()
  costClass!: string;

  @ApiProperty()
  minStock!: string;

  @ApiProperty({ type: String, nullable: true })
  erpItemCode!: string | null;

  @ApiProperty({ type: String, nullable: true, description: 'Nomor request asalnya' })
  requestNo!: string | null;
}

export class ItemPageDto {
  @ApiProperty({ type: [ItemDto] })
  items!: ItemDto[];

  @ApiProperty()
  total!: number;
}

export class ListItemsQuery extends MasterQuery {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  itemTypeId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  itemCategoryId?: string;

  @BooleanFilter('Hanya item yang masuk stok, atau yang tidak')
  stockable?: boolean;
}

class ItemFieldsDto {
  @TextField(200)
  name!: string;

  @QuantityField()
  minStock!: string;

  @ApiProperty({ type: String, pattern: '^[A-Za-z0-9._/-]{1,40}$', nullable: true })
  @Transform(emptyToNull)
  @IsOptional()
  @Matches(/^[A-Za-z0-9._/-]{1,40}$/)
  erpItemCode!: string | null;
}

export class CreateItemDto extends ItemFieldsDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  itemCategoryId!: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  uomId!: string;

  @ApiPropertyOptional({ description: 'Bawaannya dari tipe item' })
  @IsOptional()
  @IsBoolean()
  stockable?: boolean;

  @ApiPropertyOptional({ description: 'Bawaannya dari tipe item' })
  @IsOptional()
  @IsBoolean()
  lotControl?: boolean;
}

export class UpdateItemDto extends ItemFieldsDto {
  @ApiProperty()
  @IsBoolean()
  stockable!: boolean;

  @ApiProperty()
  @IsBoolean()
  lotControl!: boolean;

  @CodeField(20)
  costClass!: string;

  @ApiProperty({ description: VERSION })
  @IsInt()
  version!: number;
}

export class CreatedItemDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  code!: string;
}

// Request item

export const ITEM_REQUEST_STATUSES = [
  'DRAFT',
  'SUBMITTED',
  'APPROVED',
  'REJECTED',
  'ITEM_CREATED',
] as const;
export type ItemRequestStatus = (typeof ITEM_REQUEST_STATUSES)[number];

export class ItemRequestDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  requestNo!: string;

  @ApiProperty({ enum: ITEM_REQUEST_STATUSES, enumName: 'ItemRequestStatus' })
  status!: ItemRequestStatus;

  @ApiProperty()
  itemName!: string;

  @ApiProperty({ type: ReferenceDto })
  itemType!: ReferenceDto;

  @ApiProperty({ type: ReferenceDto })
  itemCategory!: ReferenceDto;

  @ApiProperty({ type: ReferenceDto })
  uom!: ReferenceDto;

  @ApiProperty()
  stockable!: boolean;

  @ApiProperty()
  purpose!: string;

  @ApiProperty()
  requestedBy!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: Date;

  @ApiProperty()
  version!: number;
}

export class ItemRequestPageDto {
  @ApiProperty({ type: [ItemRequestDto] })
  items!: ItemRequestDto[];

  @ApiProperty()
  total!: number;
}

export class ListItemRequestsQuery extends PageQuery {
  @ApiPropertyOptional({ enum: ITEM_REQUEST_STATUSES, enumName: 'ItemRequestStatus' })
  @IsOptional()
  @IsIn(ITEM_REQUEST_STATUSES)
  status?: ItemRequestStatus;

  @BooleanFilter('Hanya milik sendiri')
  mine?: boolean;
}

export class SaveItemRequestDto {
  @TextField(200)
  itemName!: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  itemCategoryId!: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  uomId!: string;

  @ApiProperty({ description: 'False untuk item expense atau aset; butuh approval Finance' })
  @IsBoolean()
  stockable!: boolean;

  @ApiProperty({ maxLength: 1000 })
  @Transform(emptyToNull)
  @IsString()
  @MaxLength(1000)
  purpose!: string;
}

export class UpdateItemRequestDto extends SaveItemRequestDto {
  @ApiProperty({ description: VERSION })
  @IsInt()
  version!: number;
}

export class CreatedRequestDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  requestNo!: string;
}

export class ItemRequestDetailDto extends ItemRequestDto {
  @ApiProperty({ description: 'Dibuat oleh user ini' })
  mine!: boolean;

  @ApiProperty({ type: ReferenceDto, nullable: true, description: 'Item yang dibuat' })
  item!: ReferenceDto | null;

  @ApiProperty({
    type: [ReferenceDto],
    description: 'Item aktif di kategori yang sama dengan nama yang sama atau saling memuat',
  })
  similarItems!: ReferenceDto[];

  @ApiProperty({
    type: String,
    format: 'uuid',
    nullable: true,
    description: 'Langkah approval yang bisa diputuskan user ini sekarang',
  })
  decidableStepId!: string | null;

  @ApiProperty({ type: [ApprovalHistoryDto], description: 'Pengajuan terbaru lebih dulu' })
  approvals!: ApprovalHistoryDto[];
}
