import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayNotEmpty, IsArray, ValidateNested } from 'class-validator';
import {
  DateField,
  IdField,
  OptionalId,
  PageQuery,
  TextField,
  VersionDto,
} from '../../platform/http/fields.js';
import {
  OptionalLotNo,
  PositiveQuantity,
  StockBinDto,
  StockItemDto,
  StockLotDto,
} from '../inventory/stock.dto.js';
import { ReferenceDto } from '../master-data/organization.dto.js';
import { DocumentLinkDto } from '../../platform/documents/document-link.dto.js';

export class ReceiptRowDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  grNo!: string;

  @ApiProperty({ format: 'date' })
  receiptDate!: string;

  @ApiProperty({ description: 'Nomor surat jalan vendor' })
  deliveryNote!: string;

  @ApiProperty({ type: DocumentLinkDto })
  order!: DocumentLinkDto;

  @ApiProperty({ type: ReferenceDto })
  vendor!: ReferenceDto;

  @ApiProperty({ type: ReferenceDto })
  warehouse!: ReferenceDto;

  @ApiProperty()
  receivedBy!: string;
}

export class ReceiptPageDto {
  @ApiProperty({ type: [ReceiptRowDto] })
  items!: ReceiptRowDto[];

  @ApiProperty()
  total!: number;
}

export class ReceiptLineDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  txnNo!: string;

  @ApiProperty({ type: StockItemDto })
  item!: StockItemDto;

  @ApiProperty({ type: ReferenceDto })
  location!: ReferenceDto;

  @ApiProperty({ type: StockBinDto, nullable: true })
  bin!: StockBinDto | null;

  @ApiProperty({ type: StockLotDto, nullable: true })
  lot!: StockLotDto | null;

  @ApiProperty()
  qty!: string;

  @ApiProperty()
  qtyReturned!: string;

  @ApiProperty({ type: String, nullable: true, description: 'Null bila user tidak boleh melihat' })
  value!: string | null;
}

export class ReceiptDetailDto extends ReceiptRowDto {
  @ApiProperty({ type: [ReceiptLineDto] })
  lines!: ReceiptLineDto[];

  @ApiProperty({ description: 'Kirim kembali saat meretur' })
  orderVersion!: number;

  @ApiProperty({ description: 'User ini bisa meretur ke vendor' })
  returnable!: boolean;
}

export class ListReceiptsQuery extends PageQuery {}

export class ReceiptLineInput {
  @IdField()
  orderLineId!: string;

  @PositiveQuantity()
  qty!: string;

  @IdField()
  locationId!: string;

  @OptionalId()
  binId!: string | null;

  @OptionalLotNo()
  lotNo!: string | null;
}

export class CreateReceiptDto extends VersionDto {
  @IdField()
  orderId!: string;

  @DateField()
  receiptDate!: string;

  @TextField(50)
  deliveryNote!: string;

  @ApiProperty({
    type: [ReceiptLineInput],
    description: 'Satu baris PO boleh dibagi ke beberapa lot atau lokasi',
  })
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => ReceiptLineInput)
  lines!: ReceiptLineInput[];
}

export class ReturnToVendorDto extends VersionDto {
  @IdField()
  lineId!: string;

  @PositiveQuantity()
  qty!: string;

  @TextField(100)
  reason!: string;
}
