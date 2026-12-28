import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { DocumentLinkDto } from '../../platform/documents/document-link.dto.js';
import {
  DateField,
  IdField,
  OptionalId,
  OptionalText,
  PageQuery,
  PercentField,
  TextField,
  VersionDto,
} from '../../platform/http/fields.js';
import { OptionalPositive, PositiveQuantity, StockItemDto } from '../inventory/stock.dto.js';
import { ReferenceDto } from '../master-data/organization.dto.js';
import {
  PROJECT_COST_TYPES,
  ProjectBudgetLinkDto,
  type ProjectCostType,
} from './project-budgets.dto.js';

export const PROJECT_STATUSES = ['PLANNING', 'ACTIVE', 'CLOSED', 'CANCELLED'] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];

export const PROJECT_COMMANDS = ['update', 'cancel', 'plan', 'budget'] as const;
export type ProjectCommand = (typeof PROJECT_COMMANDS)[number];

export class ProjectRowDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  projectNo!: string;

  @ApiProperty({ enum: PROJECT_STATUSES, enumName: 'ProjectStatus' })
  status!: ProjectStatus;

  @ApiProperty()
  name!: string;

  @ApiProperty({ type: ReferenceDto })
  customer!: ReferenceDto;

  @ApiProperty({ format: 'date' })
  startDate!: string;

  @ApiProperty({ format: 'date' })
  endDate!: string;

  @ApiProperty({ type: String, nullable: true, description: 'Tanpa PPN. Null: tidak punya hak' })
  contractValue!: string | null;

  @ApiProperty({
    type: Boolean,
    nullable: true,
    description: 'Diperkirakan rugi. Null: tidak punya hak',
  })
  losing!: boolean | null;

  @ApiProperty()
  version!: number;
}

export class ProjectPageDto {
  @ApiProperty({ type: [ProjectRowDto] })
  items!: ProjectRowDto[];

  @ApiProperty()
  total!: number;
}

export class ListProjectsQuery extends PageQuery {
  @ApiPropertyOptional({ enum: PROJECT_STATUSES, enumName: 'ProjectStatus' })
  @IsOptional()
  @IsIn(PROJECT_STATUSES)
  status?: ProjectStatus;
}

/** Quotation yang diterima customer dan belum menjadi SO atau proyek. */
export class ProjectSourceDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  quotationNo!: string;

  @ApiProperty()
  customer!: string;

  @ApiProperty()
  description!: string;

  @ApiProperty()
  amount!: string;
}

export class WbsDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  code!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  parentId!: string | null;

  @ApiProperty({ description: 'Tingkat terbawah, tempat anggaran dan biaya dicatat' })
  leaf!: boolean;

  @ApiProperty({ description: 'Belum dipakai BOQ, anggaran, atau pekerjaan di bawahnya' })
  removable!: boolean;

  @ApiProperty({ type: String, nullable: true, description: 'Anggaran yang berlaku' })
  budget!: string | null;
}

class BoqSizeDto {
  @ApiProperty({ type: String, nullable: true, description: 'Panjang, milimeter' })
  lengthMm!: string | null;

  @ApiProperty({ type: String, nullable: true, description: 'Lebar, milimeter' })
  widthMm!: string | null;

  @ApiProperty({ type: String, nullable: true, description: 'Tebal, milimeter' })
  thicknessMm!: string | null;

  @ApiProperty({ type: String, nullable: true, description: 'Massa jenis, kg per meter kubik' })
  density!: string | null;
}

export class BoqLineDto extends BoqSizeDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  wbsId!: string;

  @ApiProperty()
  wbsCode!: string;

  @ApiProperty({ type: StockItemDto, nullable: true })
  item!: StockItemDto | null;

  @ApiProperty()
  description!: string;

  @ApiProperty()
  qty!: string;

  @ApiProperty({ type: ReferenceDto })
  uom!: ReferenceDto;

  @ApiProperty({ type: String, nullable: true, description: 'Kilogram untuk seluruh qty' })
  weightKg!: string | null;
}

export class ContractAdditionDto extends DocumentLinkDto {
  @ApiProperty({ format: 'date', description: 'Tanggal diterima customer' })
  acceptedOn!: string;

  @ApiProperty({ type: String, nullable: true, description: 'Rupiah, tanpa PPN' })
  amount!: string | null;
}

export class ProjectDetailDto extends ProjectRowDto {
  @ApiProperty({ type: ReferenceDto })
  businessUnit!: ReferenceDto;

  @ApiProperty({ type: DocumentLinkDto })
  quotation!: DocumentLinkDto;

  @ApiProperty({ type: ReferenceDto })
  paymentTerm!: ReferenceDto;

  @ApiProperty()
  contractNo!: string;

  @ApiProperty({ format: 'date' })
  contractDate!: string;

  @ApiProperty()
  retentionPct!: string;

  @ApiProperty()
  maintenanceMonths!: number;

  @ApiProperty({ type: String, nullable: true })
  notes!: string | null;

  @ApiProperty()
  createdBy!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: Date;

  @ApiProperty({ type: String, nullable: true, description: 'Jumlah anggaran yang berlaku' })
  budget!: string | null;

  @ApiProperty({ type: [WbsDto] })
  wbs!: WbsDto[];

  @ApiProperty({ type: [BoqLineDto] })
  boq!: BoqLineDto[];

  @ApiProperty({
    type: [ContractAdditionDto],
    description: 'Quotation tambahan yang sudah termasuk di nilai kontrak',
  })
  additions!: ContractAdditionDto[];

  @ApiProperty({ type: [ProjectBudgetLinkDto], description: 'Terbaru lebih dulu' })
  budgets!: ProjectBudgetLinkDto[];

  @ApiProperty({ enum: PROJECT_COMMANDS, enumName: 'ProjectCommand', isArray: true })
  commands!: ProjectCommand[];
}

export class CostControlLineDto {
  @ApiProperty({ format: 'uuid' })
  wbsId!: string;

  @ApiProperty()
  wbsCode!: string;

  @ApiProperty()
  wbsName!: string;

  @ApiProperty({ enum: PROJECT_COST_TYPES, enumName: 'ProjectCostType' })
  costType!: ProjectCostType;

  @ApiProperty({ description: 'Versi yang berlaku' })
  budget!: string;

  @ApiProperty({ description: 'Sudah diminta atau dipesan, belum diterima' })
  committed!: string;

  @ApiProperty({ description: 'Sudah diterima untuk pekerjaan ini, belum dipakai' })
  inStock!: string;

  @ApiProperty({ description: 'Sudah menjadi biaya di buku besar' })
  actual!: string;

  @ApiProperty()
  available!: string;
}

export class ProjectContentDto {
  @TextField(200)
  name!: string;

  @TextField(50)
  contractNo!: string;

  @DateField()
  contractDate!: string;

  @PercentField()
  retentionPct!: string;

  @ApiProperty({ description: 'Masa pemeliharaan, bulan' })
  @IsInt()
  @Min(0)
  @Max(120)
  maintenanceMonths!: number;

  @DateField()
  startDate!: string;

  @DateField()
  endDate!: string;

  @OptionalText(1000)
  notes!: string | null;
}

export class CreateProjectDto extends ProjectContentDto {
  @IdField()
  quotationId!: string;
}

export class UpdateProjectDto extends ProjectContentDto {
  @ApiProperty()
  @IsInt()
  version!: number;
}

export class CancelProjectDto extends VersionDto {
  @TextField(500)
  reason!: string;
}

export class RenameWbsDto {
  @TextField(200)
  name!: string;
}

export class CreateWbsDto extends RenameWbsDto {
  @OptionalId()
  parentId!: string | null;
}

export class BoqLineInput {
  @IdField()
  wbsId!: string;

  @OptionalId()
  itemId!: string | null;

  @TextField(200)
  description!: string;

  @PositiveQuantity()
  qty!: string;

  @IdField()
  uomId!: string;

  @OptionalPositive('Panjang, milimeter')
  lengthMm!: string | null;

  @OptionalPositive('Lebar, milimeter')
  widthMm!: string | null;

  @OptionalPositive('Tebal, milimeter')
  thicknessMm!: string | null;

  @OptionalPositive('Massa jenis, kg per meter kubik')
  density!: string | null;
}

export class SaveBoqDto extends VersionDto {
  @ApiProperty({ type: [BoqLineInput] })
  @IsArray()
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => BoqLineInput)
  lines!: BoqLineInput[];
}
