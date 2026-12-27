import { applyDecorators } from '@nestjs/common';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsIn, IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import {
  BooleanFilter,
  DateField,
  DateFilter,
  emptyToNull,
  IdField,
  IdFilter,
  OptionalId,
  OptionalText,
  PageQuery,
  TextField,
  VersionDto,
} from '../../platform/http/fields.js';
import {
  LOCATION_TYPES,
  type LocationType,
  ReferenceDto,
} from '../master-data/organization.dto.js';
import {
  LOT_QUALITY_STATUSES,
  type LotQualityStatus,
  STOCK_TXN_TYPES,
  type StockTxnType,
} from './stock.types.js';

export const POSITIVE_QTY = '^(?=.*[1-9])\\d{1,12}(\\.\\d{1,6})?$';

/** Kuantitas lebih dari nol, dikirim sebagai teks supaya tidak dibulatkan. */
export const PositiveQuantity = () =>
  applyDecorators(
    ApiProperty({ pattern: POSITIVE_QTY, example: '12.5' }),
    Matches(new RegExp(POSITIVE_QTY)),
  );

/** Angka positif yang boleh kosong, misalnya harga satuan dalam Rupiah. */
export const OptionalPositive = (description: string) =>
  applyDecorators(
    ApiProperty({ type: String, nullable: true, pattern: POSITIVE_QTY, description }),
    Transform(emptyToNull),
    IsOptional(),
    Matches(new RegExp(POSITIVE_QTY)),
  );

/** Nomor lot ditulis dengan huruf besar supaya tidak ganda karena beda huruf. */
export const OptionalLotNo = () =>
  applyDecorators(
    ApiProperty({ type: String, nullable: true, maxLength: 50 }),
    Transform((params) => {
      const value = emptyToNull(params);
      return typeof value === 'string' ? value.toUpperCase() : value;
    }),
    IsOptional(),
    IsString(),
    MaxLength(50),
  );

// Saldo

export class StockItemDto extends ReferenceDto {
  @ApiProperty({ description: 'Kode satuan stok' })
  uom!: string;
}

export class StockLotDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  lotNo!: string;

  @ApiProperty({ enum: LOT_QUALITY_STATUSES, enumName: 'LotQualityStatus' })
  qualityStatus!: LotQualityStatus;
}

export class StockBinDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  code!: string;
}

/** Tempat dan pemilik stok, dipakai saldo dan transaksi. */
class StockKeyDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ type: StockItemDto })
  item!: StockItemDto;

  @ApiProperty({ type: ReferenceDto })
  businessUnit!: ReferenceDto;

  @ApiProperty({ type: ReferenceDto })
  location!: ReferenceDto;

  @ApiProperty({ type: StockBinDto, nullable: true })
  bin!: StockBinDto | null;

  @ApiProperty({ type: StockLotDto, nullable: true })
  lot!: StockLotDto | null;

  @ApiProperty({ type: ReferenceDto, nullable: true, description: 'Null berarti perusahaan' })
  owner!: ReferenceDto | null;
}

export class StockBalanceDto extends StockKeyDto {
  @ApiProperty()
  qtyOnHand!: string;

  @ApiProperty({ description: 'Dikurangi yang dipesan; nol bila lotnya belum lolos QC' })
  qtyAvailable!: string;
}

export class StockBalancePageDto {
  @ApiProperty({ type: [StockBalanceDto] })
  items!: StockBalanceDto[];

  @ApiProperty()
  total!: number;
}

export class ListStockBalancesQuery extends PageQuery {
  @IdFilter('Hanya BU ini')
  businessUnitId?: string;

  @IdFilter('Hanya gudang ini')
  warehouseId?: string;

  @IdFilter('Hanya lokasi ini')
  locationId?: string;

  @ApiPropertyOptional({ enum: LOCATION_TYPES, enumName: 'LocationType' })
  @IsOptional()
  @IsIn(LOCATION_TYPES)
  locationType?: LocationType;

  @IdFilter('Hanya item ini')
  itemId?: string;

  @IdFilter('Hanya lot ini')
  lotId?: string;

  @BooleanFilter('Milik customer, atau milik perusahaan')
  customerOwned?: boolean;
}

// Transaksi

export class StockTransactionDto extends StockKeyDto {
  @ApiProperty()
  txnNo!: string;

  @ApiProperty({ enum: STOCK_TXN_TYPES, enumName: 'StockTxnType' })
  txnType!: StockTxnType;

  @ApiProperty({ format: 'date' })
  txnDate!: string;

  @ApiProperty({ description: 'Positif masuk, negatif keluar' })
  qty!: string;

  @ApiProperty({ type: String, nullable: true, description: 'Null bila user tidak boleh melihat' })
  value!: string | null;

  @ApiProperty({ type: ReferenceDto, nullable: true })
  reasonCode!: ReferenceDto | null;

  @ApiProperty({ type: String, nullable: true })
  reference!: string | null;

  @ApiProperty()
  createdBy!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: Date;

  @ApiProperty({ description: 'User ini bisa membaliknya' })
  reversible!: boolean;
}

export class StockTransactionPageDto {
  @ApiProperty({ type: [StockTransactionDto] })
  items!: StockTransactionDto[];

  @ApiProperty()
  total!: number;
}

export class ListStockTransactionsQuery extends PageQuery {
  @ApiPropertyOptional({ enum: STOCK_TXN_TYPES, enumName: 'StockTxnType' })
  @IsOptional()
  @IsIn(STOCK_TXN_TYPES)
  type?: StockTxnType;

  @IdFilter('Hanya BU ini')
  businessUnitId?: string;

  @DateFilter('Tanggal transaksi mulai')
  from?: string;

  @DateFilter('Tanggal transaksi sampai')
  to?: string;
}

const MISC_TYPES = ['MISC_IN', 'MISC_OUT'] as const;

export class CreateMiscTransactionDto {
  @ApiProperty({ enum: MISC_TYPES })
  @IsIn(MISC_TYPES)
  txnType!: (typeof MISC_TYPES)[number];

  @DateField()
  txnDate!: string;

  @IdField()
  itemId!: string;

  @PositiveQuantity()
  qty!: string;

  @IdField()
  locationId!: string;

  @OptionalId()
  binId!: string | null;

  @OptionalId()
  lotId!: string | null;

  @OptionalLotNo()
  lotNo!: string | null;

  @OptionalId()
  ownerCustomerId!: string | null;

  @IdField()
  reasonCodeId!: string;

  @OptionalPositive('Barang masuk bernilai. Kosong berarti memakai harga rata-rata saat ini')
  unitCost!: string | null;

  @OptionalId()
  departmentId!: string | null;

  @OptionalText(100)
  reference!: string | null;
}

export class CreatedTransactionDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  txnNo!: string;
}

export class ReverseTransactionDto {
  @TextField(100)
  reason!: string;
}

// Lot

export class LotDto extends StockLotDto {
  @ApiProperty({ type: StockItemDto })
  item!: StockItemDto;

  @ApiProperty({ description: 'Jumlah di semua lokasi yang boleh dibaca user' })
  qtyOnHand!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: Date;

  @ApiProperty()
  version!: number;
}

export class LotPageDto {
  @ApiProperty({ type: [LotDto] })
  items!: LotDto[];

  @ApiProperty()
  total!: number;
}

export class LotStatusChangeDto {
  @ApiProperty({ enum: LOT_QUALITY_STATUSES, enumName: 'LotQualityStatus' })
  oldStatus!: LotQualityStatus;

  @ApiProperty({ enum: LOT_QUALITY_STATUSES, enumName: 'LotQualityStatus' })
  newStatus!: LotQualityStatus;

  @ApiProperty({ type: String, nullable: true })
  note!: string | null;

  @ApiProperty()
  changedBy!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: Date;
}

export class LotDetailDto extends LotDto {
  @ApiProperty({ type: [LotStatusChangeDto] })
  history!: LotStatusChangeDto[];
}

export class ListLotsQuery extends PageQuery {
  @ApiPropertyOptional({ enum: LOT_QUALITY_STATUSES, enumName: 'LotQualityStatus' })
  @IsOptional()
  @IsIn(LOT_QUALITY_STATUSES)
  status?: LotQualityStatus;

  @IdFilter('Hanya item ini')
  itemId?: string;
}

export class ChangeLotStatusDto extends VersionDto {
  @ApiProperty({ enum: LOT_QUALITY_STATUSES, enumName: 'LotQualityStatus' })
  @IsIn(LOT_QUALITY_STATUSES)
  status!: LotQualityStatus;

  @OptionalText(500)
  note!: string | null;
}
