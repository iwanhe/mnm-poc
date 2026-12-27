import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, ValidateNested } from 'class-validator';
import { IdField, OptionalText } from '../../platform/http/fields.js';
import { PositiveQuantity, StockItemDto } from '../inventory/stock.dto.js';
import { ReferenceDto } from '../master-data/organization.dto.js';
import { MATERIAL_GROUPS } from '../master-data/reference.dto.js';
import { DocumentLinkDto } from '../../platform/documents/document-link.dto.js';

export const COST_TYPES = [...MATERIAL_GROUPS, 'LABOUR', 'MACHINE', 'SUBCON', 'OVERHEAD'] as const;
export type CostType = (typeof COST_TYPES)[number];

export class EstimateMaterialsQuery {
  @IdField()
  inquiryLineId!: string;
}

export class EstimateMaterialDto {
  @ApiProperty({ type: StockItemDto })
  item!: StockItemDto;

  @ApiProperty()
  qty!: string;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Null bila item ini belum pernah punya harga di BU-nya; harganya harus diisi',
  })
  averageCost!: string | null;
}

export class EstimatePriceInput {
  @IdField()
  itemId!: string;

  @PositiveQuantity()
  unitPrice!: string;
}

export class CreateEstimateDto {
  @IdField()
  inquiryLineId!: string;

  @OptionalText(500)
  notes!: string | null;

  @ApiProperty({
    type: [EstimatePriceInput],
    description: 'Hanya untuk material yang belum punya harga rata-rata',
  })
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => EstimatePriceInput)
  prices!: EstimatePriceInput[];
}

export class EstimateLineDto {
  @ApiProperty({ enum: COST_TYPES, enumName: 'CostType' })
  costType!: CostType;

  @ApiProperty({ description: 'Kode item yang dibuat di tingkat ini' })
  madeItem!: string;

  @ApiProperty()
  description!: string;

  @ApiProperty({ description: 'Qty material, jam, atau jumlah hasil untuk proses vendor' })
  qty!: string;

  @ApiProperty()
  unit!: string;

  @ApiProperty()
  unitCost!: string;

  @ApiProperty({ description: 'Harganya diisi sendiri, bukan harga rata-rata stok' })
  manualPrice!: boolean;

  @ApiProperty()
  amount!: string;
}

export class CostTotalDto {
  @ApiProperty({ enum: COST_TYPES, enumName: 'CostType' })
  costType!: CostType;

  @ApiProperty()
  amount!: string;
}

export class EstimateDetailDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  estimateNo!: string;

  @ApiProperty({ type: DocumentLinkDto })
  inquiry!: DocumentLinkDto;

  @ApiProperty({ type: ReferenceDto })
  customer!: ReferenceDto;

  @ApiProperty({ type: StockItemDto })
  item!: StockItemDto;

  @ApiProperty({ type: DocumentLinkDto })
  recipe!: DocumentLinkDto;

  @ApiProperty()
  qty!: string;

  @ApiProperty()
  totalCost!: string;

  @ApiProperty()
  unitCost!: string;

  @ApiProperty({ type: String, nullable: true })
  notes!: string | null;

  @ApiProperty()
  createdBy!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: Date;

  @ApiProperty({ type: [CostTotalDto] })
  totals!: CostTotalDto[];

  @ApiProperty({ type: [EstimateLineDto] })
  lines!: EstimateLineDto[];
}
