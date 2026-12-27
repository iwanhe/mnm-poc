import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsInt, Max, Min, ValidateNested } from 'class-validator';
import { DocumentLinkDto } from '../../platform/documents/document-link.dto.js';
import {
  DateField,
  IdField,
  OptionalId,
  OptionalText,
  QuantityField,
  TextField,
  VersionDto,
} from '../../platform/http/fields.js';
import {
  OptionalLotNo,
  PositiveQuantity,
  StockItemDto,
  StockLotDto,
} from '../inventory/stock.dto.js';
import { ReferenceDto } from '../master-data/organization.dto.js';

export class OperationProgressDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty({ type: ReferenceDto, nullable: true, description: 'Null: dikerjakan vendor' })
  workCenter!: ReferenceDto | null;

  @ApiProperty()
  plannedMachineHours!: string;

  @ApiProperty()
  plannedLabourHours!: string;

  @ApiProperty()
  machineHours!: string;

  @ApiProperty()
  labourHours!: string;

  @ApiProperty()
  qtyGood!: string;

  @ApiProperty()
  qtyReject!: string;
}

export class ReportCostDto {
  @ApiProperty()
  machine!: string;

  @ApiProperty()
  labour!: string;

  @ApiProperty()
  overhead!: string;
}

export const REPORT_STATUSES = ['POSTED', 'CANCELLED'] as const;
export type ReportStatus = (typeof REPORT_STATUSES)[number];

export class ReportSideOutputDto {
  @ApiProperty({ type: StockItemDto })
  item!: StockItemDto;

  @ApiProperty()
  qty!: string;

  @ApiProperty({ type: ReferenceDto })
  location!: ReferenceDto;

  @ApiProperty({ type: String, nullable: true, description: 'Qty asal sebelum dikonversi' })
  reference!: string | null;
}

export class ProductionReportDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  reportNo!: string;

  @ApiProperty({ enum: REPORT_STATUSES, enumName: 'ReportStatus' })
  status!: ReportStatus;

  @ApiProperty()
  operation!: string;

  @ApiProperty({ format: 'date' })
  reportDate!: string;

  @ApiProperty({ minimum: 1, maximum: 3 })
  shift!: number;

  @ApiProperty()
  qtyGood!: string;

  @ApiProperty()
  qtyReject!: string;

  @ApiProperty()
  machineHours!: string;

  @ApiProperty()
  labourHours!: string;

  @ApiProperty({ type: ReportCostDto, nullable: true, description: 'Null bila tidak berhak' })
  cost!: ReportCostDto | null;

  @ApiProperty({ type: [ReportSideOutputDto] })
  sideOutputs!: ReportSideOutputDto[];

  @ApiProperty({ type: String, nullable: true })
  notes!: string | null;

  @ApiProperty()
  createdBy!: string;

  @ApiProperty()
  version!: number;
}

export class JobOutputDto {
  @ApiProperty({ format: 'uuid' })
  ledgerId!: string;

  @ApiProperty()
  txnNo!: string;

  @ApiProperty({ format: 'date' })
  txnDate!: string;

  @ApiProperty({ type: StockLotDto, nullable: true })
  lot!: StockLotDto | null;

  @ApiProperty({ type: ReferenceDto })
  location!: ReferenceDto;

  @ApiProperty()
  qty!: string;

  @ApiProperty({ description: 'Sudah dibatalkan' })
  cancelled!: boolean;

  @ApiProperty()
  createdBy!: string;
}

export class JobServiceDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  receiptNo!: string;

  @ApiProperty({ type: DocumentLinkDto })
  order!: DocumentLinkDto;

  @ApiProperty()
  vendor!: string;

  @ApiProperty()
  itemName!: string;

  @ApiProperty({ format: 'date' })
  receiptDate!: string;

  @ApiProperty()
  qty!: string;

  @ApiProperty()
  cancelled!: boolean;
}

export const PRODUCTION_COMMANDS = ['report', 'receive', 'complete', 'resume'] as const;
export type ProductionCommand = (typeof PRODUCTION_COMMANDS)[number];

export class JobProductionDto {
  @ApiProperty({ description: 'Versi Job, untuk command berikutnya' })
  version!: number;

  @ApiProperty({ format: 'uuid' })
  warehouseId!: string;

  @ApiProperty({ type: DocumentLinkDto })
  job!: DocumentLinkDto;

  @ApiProperty({ type: StockItemDto })
  item!: StockItemDto;

  @ApiProperty({ description: 'Itemnya wajib memakai lot' })
  lotControl!: boolean;

  @ApiProperty()
  qtyPlanned!: string;

  @ApiProperty({ description: 'Hasil baik proses terakhir' })
  qtyGood!: string;

  @ApiProperty({ description: 'Sudah masuk stok' })
  qtyReceived!: string;

  @ApiProperty({ type: [OperationProgressDto] })
  operations!: OperationProgressDto[];

  @ApiProperty({ type: [ProductionReportDto] })
  reports!: ProductionReportDto[];

  @ApiProperty({ type: [JobOutputDto] })
  outputs!: JobOutputDto[];

  @ApiProperty({ type: [JobServiceDto], description: 'Jasa vendor' })
  services!: JobServiceDto[];

  @ApiProperty({ enum: PRODUCTION_COMMANDS, isArray: true })
  commands!: ProductionCommand[];
}

export class SideOutputInput {
  @IdField()
  itemId!: string;

  @PositiveQuantity()
  qty!: string;

  @ApiProperty({ type: String, format: 'uuid', nullable: true, description: 'Kosong: satuan stok' })
  @OptionalId()
  uomId!: string | null;

  @IdField()
  locationId!: string;

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  @OptionalId()
  binId!: string | null;
}

export class CreateReportDto {
  @IdField()
  operationId!: string;

  @DateField()
  reportDate!: string;

  @ApiProperty({ minimum: 1, maximum: 3 })
  @IsInt()
  @Min(1)
  @Max(3)
  shift!: number;

  @QuantityField()
  qtyGood!: string;

  @QuantityField()
  qtyReject!: string;

  @QuantityField()
  machineHours!: string;

  @QuantityField()
  labourHours!: string;

  @OptionalText(500)
  notes!: string | null;

  @ApiProperty({ type: [SideOutputInput], description: 'Waste dan hasil samping' })
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => SideOutputInput)
  sideOutputs!: SideOutputInput[];
}

export class CancelReportDto extends VersionDto {
  @TextField(100)
  reason!: string;
}

export class ReceiveOutputDto extends VersionDto {
  @PositiveQuantity()
  qty!: string;

  @OptionalLotNo()
  lotNo!: string | null;

  @IdField()
  locationId!: string;

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  @OptionalId()
  binId!: string | null;
}

export class CancelOutputDto extends VersionDto {
  @IdField()
  ledgerId!: string;

  @TextField(100)
  reason!: string;
}
