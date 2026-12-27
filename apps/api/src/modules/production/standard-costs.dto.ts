import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, Max, Min } from 'class-validator';
import { IdField, PageQuery } from '../../platform/http/fields.js';
import { StockItemDto } from '../inventory/stock.dto.js';
import { ReferenceDto } from '../master-data/organization.dto.js';
import { COST_TYPES, type CostType } from './cost-types.js';

export class ListStandardCostsQuery extends PageQuery {
  @ApiPropertyOptional({ type: Number })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  year?: number;
}

export class CalculateStandardCostsDto {
  @IdField()
  businessUnitId!: string;

  @ApiProperty()
  @IsInt()
  @Min(2020)
  @Max(2100)
  year!: number;
}

export class StandardCostLineDto {
  @ApiProperty({ enum: COST_TYPES, enumName: 'CostType' })
  costType!: CostType;

  @ApiProperty()
  unitCost!: string;
}

export class StandardCostDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ type: StockItemDto })
  item!: StockItemDto;

  @ApiProperty({ type: ReferenceDto })
  businessUnit!: ReferenceDto;

  @ApiProperty()
  year!: number;

  @ApiProperty({ description: 'Hasil satu kali pembuatan menurut recipe' })
  batchQty!: string;

  @ApiProperty({ type: String, nullable: true, description: 'Yang dihitung nol' })
  unpriced!: string | null;

  @ApiProperty()
  unitCost!: string;

  @ApiProperty({ type: [StandardCostLineDto] })
  lines!: StandardCostLineDto[];
}

export class StandardCostPageDto {
  @ApiProperty({ type: [StandardCostDto] })
  items!: StandardCostDto[];

  @ApiProperty()
  total!: number;
}
