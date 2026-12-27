import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayNotEmpty, IsArray, ValidateNested } from 'class-validator';
import { ApprovalHistoryDto } from '../../platform/approval/approvals.dto.js';
import { IdField, OptionalId, TextField, VersionDto } from '../../platform/http/fields.js';
import { PositiveQuantity, StockItemDto } from '../inventory/stock.dto.js';
import { ReferenceDto } from '../master-data/organization.dto.js';
import { DocumentLinkDto } from '../../platform/documents/document-link.dto.js';

export class MaterialNeedDto {
  @ApiProperty({ type: StockItemDto })
  item!: StockItemDto;

  @ApiProperty()
  qtyRequired!: string;

  @ApiProperty({ description: 'Dipesan dan masih di gudang' })
  qtyReserved!: string;

  @ApiProperty({ description: 'Sudah di lokasi staging Job' })
  qtyStaged!: string;

  @ApiProperty()
  qtyIssued!: string;

  @ApiProperty({ description: 'Belum dipesan dan belum dipakai' })
  qtyShort!: string;

  @ApiProperty({ description: 'Ada di Purchase Requisition untuk Job ini' })
  qtyRequested!: string;

  @ApiProperty({ type: DocumentLinkDto, nullable: true, description: 'Job turunan pembuatnya' })
  madeBy!: DocumentLinkDto | null;
}

export class HeldStockDto {
  @ApiProperty({ format: 'uuid' })
  balanceId!: string;

  @ApiProperty({ type: StockItemDto })
  item!: StockItemDto;

  @ApiProperty({ type: ReferenceDto })
  location!: ReferenceDto;

  @ApiProperty({ type: String, nullable: true })
  binCode!: string | null;

  @ApiProperty({ type: String, nullable: true })
  lotNo!: string | null;

  @ApiProperty({ type: String, nullable: true, description: 'Pemilik, bila milik customer' })
  owner!: string | null;

  @ApiProperty()
  qty!: string;

  @ApiProperty()
  staged!: boolean;
}

export class JobIssueDto {
  @ApiProperty({ format: 'uuid' })
  ledgerId!: string;

  @ApiProperty()
  txnNo!: string;

  @ApiProperty({ format: 'date' })
  txnDate!: string;

  @ApiProperty({ type: StockItemDto })
  item!: StockItemDto;

  @ApiProperty({ type: String, nullable: true })
  lotNo!: string | null;

  @ApiProperty()
  qty!: string;

  @ApiProperty({ description: 'Yang belum dikembalikan' })
  qtyLeft!: string;

  @ApiProperty()
  createdBy!: string;
}

export const ADDITION_STATUSES = ['SUBMITTED', 'APPROVED', 'REJECTED', 'WITHDRAWN'] as const;
export type AdditionStatus = (typeof ADDITION_STATUSES)[number];

export class MaterialAdditionRowDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  additionNo!: string;

  @ApiProperty({ enum: ADDITION_STATUSES, enumName: 'AdditionStatus' })
  status!: AdditionStatus;

  @ApiProperty({ type: StockItemDto })
  item!: StockItemDto;

  @ApiProperty()
  qty!: string;

  @ApiProperty()
  reason!: string;

  @ApiProperty()
  requestedBy!: string;
}

export class MaterialAdditionDto extends MaterialAdditionRowDto {
  @ApiProperty({ type: DocumentLinkDto })
  job!: DocumentLinkDto;

  @ApiProperty({ type: ReferenceDto })
  businessUnit!: ReferenceDto;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: Date;

  @ApiProperty({ description: 'Pengaju bisa menarik yang masih menunggu' })
  withdrawable!: boolean;

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  decidableStepId!: string | null;

  @ApiProperty({ type: [ApprovalHistoryDto] })
  approvals!: ApprovalHistoryDto[];
}

export const MATERIAL_COMMANDS = ['reserve', 'stage', 'issue', 'add', 'request'] as const;
export type MaterialCommand = (typeof MATERIAL_COMMANDS)[number];

export class JobMaterialsDto {
  @ApiProperty({ description: 'Versi Job, untuk command berikutnya' })
  version!: number;

  @ApiProperty({ format: 'uuid', description: 'Gudang tempat stoknya dipesan' })
  warehouseId!: string;

  @ApiProperty({ type: [MaterialNeedDto] })
  needs!: MaterialNeedDto[];

  @ApiProperty({ type: [HeldStockDto] })
  held!: HeldStockDto[];

  @ApiProperty({ type: [JobIssueDto] })
  issues!: JobIssueDto[];

  @ApiProperty({ type: [MaterialAdditionRowDto] })
  additions!: MaterialAdditionRowDto[];

  @ApiProperty({ type: [DocumentLinkDto] })
  requisitions!: DocumentLinkDto[];

  @ApiProperty({ enum: MATERIAL_COMMANDS, isArray: true })
  commands!: MaterialCommand[];
}

export class HeldLineInput {
  @IdField()
  balanceId!: string;

  @PositiveQuantity()
  qty!: string;
}

export class HeldLinesDto extends VersionDto {
  @ApiProperty({ type: [HeldLineInput] })
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => HeldLineInput)
  lines!: HeldLineInput[];
}

export class StageDto extends HeldLinesDto {
  @ApiProperty({
    type: String,
    format: 'uuid',
    nullable: true,
    description: 'Lokasi vendor. Kosong berarti staging Job',
  })
  @OptionalId()
  toLocationId!: string | null;
}

export class UnstageDto extends HeldLinesDto {
  @IdField()
  toLocationId!: string;

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  @OptionalId()
  toBinId!: string | null;
}

export class ReturnIssueDto extends VersionDto {
  @IdField()
  ledgerId!: string;

  @PositiveQuantity()
  qty!: string;
}

export class CreateAdditionDto {
  @IdField()
  itemId!: string;

  @PositiveQuantity()
  qty!: string;

  @TextField(500)
  reason!: string;
}
