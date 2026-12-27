import { ApiProperty } from '@nestjs/swagger';
import { ArrayMaxSize, ArrayUnique, IsArray, IsUUID } from 'class-validator';
import { DocumentLinkDto } from '../../platform/documents/document-link.dto.js';
import { PageQuery, TextField } from '../../platform/http/fields.js';
import { ReferenceDto } from '../master-data/organization.dto.js';

export class StatementLineDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'date' })
  date!: string;

  @ApiProperty()
  description!: string;

  @ApiProperty({ type: String, nullable: true })
  reference!: string | null;

  @ApiProperty({ description: 'Positif uang masuk, negatif uang keluar' })
  amount!: string;
}

export class BankEntryDto {
  @ApiProperty({ format: 'uuid', description: 'Baris jurnalnya' })
  id!: string;

  @ApiProperty({ type: DocumentLinkDto })
  journal!: DocumentLinkDto;

  @ApiProperty({ format: 'date' })
  date!: string;

  @ApiProperty({ type: ReferenceDto })
  businessUnit!: ReferenceDto;

  @ApiProperty({ type: String, nullable: true, description: 'Null untuk BU yang bukan tugas user' })
  description!: string | null;

  @ApiProperty({ description: 'Positif uang masuk, negatif uang keluar' })
  amount!: string;
}

export class LastImportDto {
  @ApiProperty()
  fileName!: string;

  @ApiProperty()
  importedRows!: number;

  @ApiProperty({ description: 'Baris yang sudah pernah diimpor' })
  skippedRows!: number;

  @ApiProperty()
  createdBy!: string;

  @ApiProperty()
  createdAt!: Date;
}

export class ReconciliationDto {
  @ApiProperty({ type: ReferenceDto })
  bankAccount!: ReferenceDto;

  @ApiProperty({ description: 'Saldo akunnya di buku besar' })
  bookBalance!: string;

  @ApiProperty({ type: String, nullable: true, description: 'Saldo di mutasi terakhir' })
  bankBalance!: string | null;

  @ApiProperty({ type: String, format: 'date', nullable: true, description: 'Mutasi terakhir' })
  bankDate!: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Beda yang tidak dijelaskan oleh yang belum cocok. Null bila saldo bank tidak ada',
  })
  difference!: string | null;

  @ApiProperty({ type: LastImportDto, nullable: true })
  lastImport!: LastImportDto | null;

  @ApiProperty({ type: [StatementLineDto], description: 'Mutasi yang belum ada jurnalnya' })
  statementLines!: StatementLineDto[];

  @ApiProperty({ type: [BankEntryDto], description: 'Jurnal yang belum ada mutasinya' })
  entries!: BankEntryDto[];

  @ApiProperty()
  canManage!: boolean;
}

const Ids = (description: string) => (target: object, key: string) => {
  ApiProperty({ type: [String], format: 'uuid', description })(target, key);
  IsArray()(target, key);
  ArrayMaxSize(200)(target, key);
  ArrayUnique()(target, key);
  IsUUID(undefined, { each: true })(target, key);
};

export class MatchBankDto {
  @Ids('Baris mutasi bank')
  statementLineIds!: string[];

  @Ids('Baris jurnal')
  journalLineIds!: string[];
}

export class UnmatchBankDto {
  @TextField(500)
  reason!: string;
}

export class BankMatchDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  automatic!: boolean;

  @ApiProperty()
  createdBy!: string;

  @ApiProperty()
  createdAt!: Date;

  @ApiProperty({ type: [StatementLineDto] })
  statementLines!: StatementLineDto[];

  @ApiProperty({ type: [BankEntryDto] })
  entries!: BankEntryDto[];
}

export class BankMatchPageDto {
  @ApiProperty({ type: [BankMatchDto] })
  items!: BankMatchDto[];

  @ApiProperty()
  total!: number;
}

export class ListBankMatchesQuery extends PageQuery {}
