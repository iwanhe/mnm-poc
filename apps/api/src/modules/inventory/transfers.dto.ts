import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  ValidateNested,
} from 'class-validator';
import {
  IdField,
  OptionalDate,
  OptionalId,
  OptionalText,
  PageQuery,
} from '../../platform/http/fields.js';
import { ReferenceDto } from '../master-data/organization.dto.js';
import { PositiveQuantity, StockBalanceDto, StockBinDto } from './stock.dto.js';

export const TRANSFER_TYPES = [
  'INTERNAL',
  'TO_PRODUCTION',
  'PRODUCTION_RETURN',
  'INTER_WAREHOUSE',
] as const;
export type TransferType = (typeof TRANSFER_TYPES)[number];

export const TRANSFER_STATUSES = [
  'DRAFT',
  'RESERVED',
  'IN_TRANSIT',
  'POSTED',
  'RECEIVED',
  'CANCELLED',
] as const;
export type TransferStatus = (typeof TRANSFER_STATUSES)[number];

export class TransferPlaceDto extends ReferenceDto {
  @ApiProperty({ type: ReferenceDto })
  businessUnit!: ReferenceDto;
}

export class TransferRowDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  transferNo!: string;

  @ApiProperty({ enum: TRANSFER_TYPES, enumName: 'TransferType' })
  type!: TransferType;

  @ApiProperty({ enum: TRANSFER_STATUSES, enumName: 'TransferStatus' })
  status!: TransferStatus;

  @ApiProperty({ type: TransferPlaceDto })
  from!: TransferPlaceDto;

  @ApiProperty({ type: TransferPlaceDto })
  to!: TransferPlaceDto;

  @ApiProperty({ description: 'BU asal dan tujuan berbeda (REQ-5.13)' })
  crossBusinessUnit!: boolean;

  @ApiProperty({ type: String, format: 'date', nullable: true })
  needDate!: string | null;

  @ApiProperty()
  createdBy!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: Date;

  @ApiProperty()
  version!: number;
}

export class TransferPageDto {
  @ApiProperty({ type: [TransferRowDto] })
  items!: TransferRowDto[];

  @ApiProperty()
  total!: number;
}

export class TransferLineDto {
  @ApiProperty({ type: StockBalanceDto, description: 'Saldo asal, dengan jumlah saat ini' })
  balance!: StockBalanceDto;

  @ApiProperty()
  qty!: string;
}

export const TRANSFER_COMMANDS = ['update', 'reserve', 'post', 'receive', 'cancel'] as const;
export type TransferCommand = (typeof TRANSFER_COMMANDS)[number];

export class TransferDetailDto extends TransferRowDto {
  @ApiProperty({ type: StockBinDto, nullable: true })
  toBin!: StockBinDto | null;

  @ApiProperty({ type: String, nullable: true })
  notes!: string | null;

  @ApiProperty({ type: [TransferLineDto] })
  lines!: TransferLineDto[];

  @ApiProperty({
    enum: TRANSFER_COMMANDS,
    isArray: true,
    description: 'Yang bisa dijalankan user ini sekarang',
  })
  commands!: TransferCommand[];
}

export class ListTransfersQuery extends PageQuery {
  @ApiPropertyOptional({ enum: TRANSFER_STATUSES, enumName: 'TransferStatus' })
  @IsOptional()
  @IsIn(TRANSFER_STATUSES)
  status?: TransferStatus;
}

export class TransferLineInput {
  @IdField()
  balanceId!: string;

  @PositiveQuantity()
  qty!: string;
}

export class CreateTransferDto {
  @ApiProperty({ enum: TRANSFER_TYPES, enumName: 'TransferType' })
  @IsIn(TRANSFER_TYPES)
  type!: TransferType;

  @IdField()
  toLocationId!: string;

  @OptionalId()
  toBinId!: string | null;

  @OptionalDate()
  needDate!: string | null;

  @OptionalText(500)
  notes!: string | null;

  @ApiProperty({ type: [TransferLineInput] })
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => TransferLineInput)
  lines!: TransferLineInput[];
}

export class UpdateTransferDto extends CreateTransferDto {
  @ApiProperty()
  @IsInt()
  version!: number;
}

/** Tujuan transfer bisa di BU yang tidak bisa dibaca user, jadi isinya dibatasi. */
export class TransferDestinationDto {
  @ApiProperty({ format: 'uuid' })
  locationId!: string;

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  binId!: string | null;

  @ApiProperty()
  label!: string;
}

export class CreatedDocumentDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  docNo!: string;
}
