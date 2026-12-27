import { applyDecorators } from '@nestjs/common';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsUUID, Matches } from 'class-validator';
import {
  CodeField,
  DateField,
  IdField,
  MasterQuery,
  TextField,
  VersionDto,
} from '../../platform/http/fields.js';
import { MasterDto, ReferenceDto } from '../master-data/organization.dto.js';

export class WorkCenterDto extends MasterDto {
  @ApiProperty({ type: ReferenceDto })
  businessUnit!: ReferenceDto;
}

export class WorkCenterPageDto {
  @ApiProperty({ type: [WorkCenterDto] })
  items!: WorkCenterDto[];

  @ApiProperty()
  total!: number;
}

export class ListWorkCentersQuery extends MasterQuery {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  businessUnitId?: string;
}

export class CreateWorkCenterDto {
  @CodeField(20)
  code!: string;

  @TextField()
  name!: string;

  @IdField()
  businessUnitId!: string;
}

export class UpdateWorkCenterDto extends VersionDto {
  @TextField()
  name!: string;
}

/** Rupiah nol atau lebih, maksimal dua desimal seperti di jurnal. */
const RateField = (description: string) => {
  const pattern = '^\\d{1,12}(\\.\\d{1,2})?$';
  return applyDecorators(
    ApiProperty({ pattern, example: '150000', description }),
    Matches(new RegExp(pattern)),
  );
};

export class CreateWorkRateDto {
  @IdField()
  workCenterId!: string;

  @DateField()
  validFrom!: string;

  @RateField('Rupiah per jam mesin')
  machineRate!: string;

  @RateField('Rupiah per jam orang')
  labourRate!: string;

  @RateField('Overhead, Rupiah per jam mesin')
  overheadRate!: string;
}

export class WorkRateDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ type: ReferenceDto })
  workCenter!: ReferenceDto;

  @ApiProperty({ format: 'date' })
  validFrom!: string;

  @ApiProperty()
  machineRate!: string;

  @ApiProperty()
  labourRate!: string;

  @ApiProperty()
  overheadRate!: string;

  @ApiProperty({ description: 'Tarif yang dipakai untuk transaksi hari ini' })
  current!: boolean;

  @ApiProperty()
  createdBy!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: Date;
}

export class WorkRatePageDto {
  @ApiProperty({ type: [WorkRateDto] })
  items!: WorkRateDto[];

  @ApiProperty()
  total!: number;
}
