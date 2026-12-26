import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayUnique,
  IsArray,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { RoleDto } from '../../platform/auth/auth.dto.js';
import { ROLE_CODES, type RoleCode } from '../../platform/auth/roles.js';
import { BusinessUnitDto } from '../organization/business-units.controller.js';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export class ListUsersQuery {
  @ApiPropertyOptional({ maxLength: 100, description: 'Cari di username dan nama' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(100)
  search?: string;

  @ApiPropertyOptional({ type: Number, minimum: 1, default: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(10_000)
  page = 1;

  @ApiPropertyOptional({ type: Number, minimum: 1, maximum: 100, default: 25 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize = 25;
}

class UserAccessDto {
  @ApiProperty({ maxLength: 100 })
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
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
}

export class CreateUserDto extends UserAccessDto {
  @ApiProperty({ pattern: '^[a-z0-9._-]{3,50}$' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() : value))
  @Matches(/^[a-z0-9._-]{3,50}$/)
  username!: string;
}

export class VersionDto {
  @ApiProperty({ description: 'Versi yang terakhir dibaca; ditolak bila data sudah berubah' })
  @IsInt()
  version!: number;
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

export class UserFormOptionsDto {
  @ApiProperty({ type: [RoleOptionDto] })
  roles!: RoleOptionDto[];

  @ApiProperty({ type: [BusinessUnitDto] })
  businessUnits!: BusinessUnitDto[];
}

export class TemporaryPasswordDto {
  @ApiProperty({ description: 'Hanya dikirim sekali; tidak disimpan' })
  temporaryPassword!: string;
}
