import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { ArrayUnique, IsArray, IsIn, IsInt, IsUUID, Matches } from 'class-validator';
import { RoleDto } from '../../platform/auth/auth.dto.js';
import { ROLE_CODES, type RoleCode } from '../../platform/auth/roles.js';
import { TextField } from '../../platform/http/fields.js';
import { BusinessUnitDto, ReferenceDto } from '../master-data/organization.dto.js';

class UserAccessDto {
  @TextField()
  displayName!: string;

  @ApiProperty({ enum: ROLE_CODES, enumName: 'RoleCode', isArray: true })
  @IsArray()
  @ArrayUnique()
  @IsIn(ROLE_CODES, { each: true })
  roles!: RoleCode[];

  @ApiProperty({ type: [String], format: 'uuid' })
  @IsArray()
  @ArrayUnique()
  @IsUUID(undefined, { each: true })
  businessUnitIds!: string[];

  @ApiPropertyOptional({
    type: [String],
    format: 'uuid',
    description: 'Tempat user mengajukan permintaan; untuk supervisor, departemen yang ia setujui',
  })
  @IsArray()
  @ArrayUnique()
  @IsUUID(undefined, { each: true })
  departmentIds: string[] = [];
}

export class CreateUserDto extends UserAccessDto {
  @ApiProperty({ pattern: '^[a-z0-9._-]{3,50}$' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() : value))
  @Matches(/^[a-z0-9._-]{3,50}$/)
  username!: string;
}

export class UpdateUserDto extends UserAccessDto {
  @ApiProperty({ description: 'Versi yang terakhir dibaca; ditolak bila data sudah berubah' })
  @IsInt()
  version!: number;
}

export class UserDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  username!: string;

  @ApiProperty()
  displayName!: string;

  @ApiProperty()
  active!: boolean;

  @ApiProperty()
  version!: number;

  @ApiProperty({ type: [RoleDto] })
  roles!: RoleDto[];

  @ApiProperty({ type: [BusinessUnitDto] })
  businessUnits!: BusinessUnitDto[];

  @ApiProperty({ type: [ReferenceDto] })
  departments!: ReferenceDto[];
}

export class UserPageDto {
  @ApiProperty({ type: [UserDto] })
  items!: UserDto[];

  @ApiProperty()
  total!: number;
}

export class RoleOptionDto extends RoleDto {
  @ApiProperty({ enum: ['none', 'assigned', 'read-all'] })
  buAccess!: 'none' | 'assigned' | 'read-all';

  @ApiProperty({ description: 'Tidak boleh digabung dengan role lain' })
  exclusive!: boolean;
}

export class DepartmentOptionDto extends ReferenceDto {
  @ApiProperty({ type: String, format: 'uuid', nullable: true, description: 'Null = semua BU' })
  businessUnitId!: string | null;
}

export class UserFormOptionsDto {
  @ApiProperty({ type: [RoleOptionDto] })
  roles!: RoleOptionDto[];

  @ApiProperty({ type: [BusinessUnitDto] })
  businessUnits!: BusinessUnitDto[];

  @ApiProperty({ type: [DepartmentOptionDto] })
  departments!: DepartmentOptionDto[];
}

export class TemporaryPasswordDto {
  @ApiProperty({ description: 'Hanya dikirim sekali; tidak disimpan' })
  temporaryPassword!: string;
}
