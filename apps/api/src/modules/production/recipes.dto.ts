import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  Matches,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { ApprovalHistoryDto } from '../../platform/approval/approvals.dto.js';
import {
  emptyToNull,
  IdField,
  OptionalId,
  OptionalText,
  PageQuery,
  PercentField,
  QuantityField,
  TextField,
  VersionDto,
} from '../../platform/http/fields.js';
import { PositiveQuantity, StockItemDto } from '../inventory/stock.dto.js';
import { ReferenceDto } from '../master-data/organization.dto.js';

export const RECIPE_STATUSES = ['DRAFT', 'SUBMITTED', 'REJECTED', 'APPROVED', 'OBSOLETE'] as const;
export type RecipeStatus = (typeof RECIPE_STATUSES)[number];

export class RecipeVersionLinkDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  versionNo!: number;

  @ApiProperty({ enum: RECIPE_STATUSES, enumName: 'RecipeStatus' })
  status!: RecipeStatus;
}

export class RecipeRowDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  recipeNo!: string;

  @ApiProperty({ type: StockItemDto, description: 'Item yang dibuat' })
  item!: StockItemDto;

  @ApiProperty({ type: ReferenceDto })
  businessUnit!: ReferenceDto;

  @ApiProperty({ type: RecipeVersionLinkDto, nullable: true, description: 'Versi yang berlaku' })
  approved!: RecipeVersionLinkDto | null;

  @ApiProperty({ type: RecipeVersionLinkDto, description: 'Versi terbaru' })
  latest!: RecipeVersionLinkDto;
}

export class RecipePageDto {
  @ApiProperty({ type: [RecipeRowDto] })
  items!: RecipeRowDto[];

  @ApiProperty()
  total!: number;
}

export class ListRecipesQuery extends PageQuery {
  @ApiPropertyOptional({ enum: RECIPE_STATUSES, enumName: 'RecipeStatus' })
  @IsOptional()
  @IsIn(RECIPE_STATUSES)
  status?: RecipeStatus;
}

export class RecipeMaterialDto {
  @ApiProperty({ type: StockItemDto })
  item!: StockItemDto;

  @ApiProperty()
  qty!: string;

  @ApiProperty()
  scrapPct!: string;

  @ApiProperty()
  setupQty!: string;
}

export class RecipeByProductDto {
  @ApiProperty({ type: StockItemDto })
  item!: StockItemDto;

  @ApiProperty()
  qty!: string;
}

export class RecipeOperationDto {
  @ApiProperty()
  name!: string;

  @ApiProperty({ type: ReferenceDto, nullable: true, description: 'Null: dikerjakan vendor' })
  workCenter!: ReferenceDto | null;

  @ApiProperty()
  setupHours!: string;

  @ApiProperty({ type: String, nullable: true })
  outputPerHour!: string | null;

  @ApiProperty()
  workers!: number;

  @ApiProperty({ type: String, nullable: true })
  subconPrice!: string | null;
}

export const RECIPE_COMMANDS = ['update', 'submit', 'withdraw', 'revise', 'retire'] as const;
export type RecipeCommand = (typeof RECIPE_COMMANDS)[number];

export class RecipeVersionDto extends RecipeVersionLinkDto {
  @ApiProperty({ format: 'uuid' })
  recipeId!: string;

  @ApiProperty()
  recipeNo!: string;

  @ApiProperty({ type: StockItemDto })
  item!: StockItemDto;

  @ApiProperty({ type: ReferenceDto })
  businessUnit!: ReferenceDto;

  @ApiProperty({ description: 'Jumlah hasil untuk qty material di bawah' })
  outputQty!: string;

  @ApiProperty({ type: String, nullable: true })
  notes!: string | null;

  @ApiProperty()
  createdBy!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: Date;

  @ApiProperty()
  version!: number;

  @ApiProperty({ type: [RecipeMaterialDto] })
  materials!: RecipeMaterialDto[];

  @ApiProperty({ type: [RecipeByProductDto] })
  byProducts!: RecipeByProductDto[];

  @ApiProperty({ type: [RecipeOperationDto] })
  operations!: RecipeOperationDto[];

  @ApiProperty({ type: [RecipeVersionLinkDto], description: 'Semua versi, yang terbaru dulu' })
  versions!: RecipeVersionLinkDto[];

  @ApiProperty({ enum: RECIPE_COMMANDS, isArray: true })
  commands!: RecipeCommand[];

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  decidableStepId!: string | null;

  @ApiProperty({ type: [ApprovalHistoryDto] })
  approvals!: ApprovalHistoryDto[];
}

export class RecipeMaterialInput {
  @IdField()
  itemId!: string;

  @QuantityField()
  qty!: string;

  @PercentField()
  scrapPct!: string;

  @QuantityField()
  setupQty!: string;
}

export class RecipeByProductInput {
  @IdField()
  itemId!: string;

  @PositiveQuantity()
  qty!: string;
}

const OPTIONAL_POSITIVE = '^(?=.*[1-9])\\d{1,12}(\\.\\d{1,6})?$';

export class RecipeOperationInput {
  @TextField(100)
  name!: string;

  @OptionalId()
  workCenterId!: string | null;

  @QuantityField()
  setupHours!: string;

  @ApiProperty({ type: String, nullable: true, pattern: OPTIONAL_POSITIVE })
  @Transform(emptyToNull)
  @IsOptional()
  @Matches(new RegExp(OPTIONAL_POSITIVE))
  outputPerHour!: string | null;

  @ApiProperty({ minimum: 0, maximum: 99 })
  @IsInt()
  @Min(0)
  @Max(99)
  workers!: number;

  @ApiProperty({ type: String, nullable: true, pattern: OPTIONAL_POSITIVE })
  @Transform(emptyToNull)
  @IsOptional()
  @Matches(new RegExp(OPTIONAL_POSITIVE))
  subconPrice!: string | null;
}

export class RecipeContentDto {
  @PositiveQuantity()
  outputQty!: string;

  @OptionalText(1000)
  notes!: string | null;

  @ApiProperty({ type: [RecipeMaterialInput] })
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => RecipeMaterialInput)
  materials!: RecipeMaterialInput[];

  @ApiProperty({ type: [RecipeByProductInput] })
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => RecipeByProductInput)
  byProducts!: RecipeByProductInput[];

  @ApiProperty({ type: [RecipeOperationInput] })
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => RecipeOperationInput)
  operations!: RecipeOperationInput[];
}

export class CreateRecipeDto extends RecipeContentDto {
  @IdField()
  itemId!: string;

  @IdField()
  businessUnitId!: string;
}

export class UpdateRecipeVersionDto extends RecipeContentDto {
  @ApiProperty()
  @IsInt()
  version!: number;
}

export class RetireRecipeDto extends VersionDto {
  @TextField(500)
  reason!: string;
}
