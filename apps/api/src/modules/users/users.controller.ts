import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { Actor, RequirePermission } from '../../platform/auth/auth.decorators.js';
import type { ActorContext } from '../../platform/db/actor-context.js';
import { ErrorDto } from '../../platform/http/error.dto.js';
import { PageQuery, VersionDto } from '../../platform/http/fields.js';
import {
  CreateUserDto,
  TemporaryPasswordDto,
  UpdateUserDto,
  UserFormOptionsDto,
  UserPageDto,
} from './users.dto.js';
import { UsersService } from './users.service.js';

@ApiTags('users')
@Controller('users')
@ApiForbiddenResponse({ type: ErrorDto })
export class UsersController {
  constructor(@Inject(UsersService) private readonly users: UsersService) {}

  @Get()
  @RequirePermission('user.read')
  @ApiOperation({ operationId: 'listUsers', summary: 'Daftar user beserta role dan BU' })
  @ApiOkResponse({ type: UserPageDto })
  list(@Actor() ctx: ActorContext, @Query() query: PageQuery): Promise<UserPageDto> {
    return this.users.list(ctx, query);
  }

  @Get('form-options')
  @RequirePermission('user.manage')
  @ApiOperation({ operationId: 'getUserFormOptions', summary: 'Pilihan role dan BU' })
  @ApiOkResponse({ type: UserFormOptionsDto })
  formOptions(@Actor() ctx: ActorContext): Promise<UserFormOptionsDto> {
    return this.users.formOptions(ctx);
  }

  @Post()
  @RequirePermission('user.manage')
  @ApiOperation({ operationId: 'createUser', summary: 'Buat user dengan password sementara' })
  @ApiCreatedResponse({ type: TemporaryPasswordDto })
  @ApiBadRequestResponse({ type: ErrorDto })
  @ApiConflictResponse({ type: ErrorDto })
  async create(
    @Actor() ctx: ActorContext,
    @Body() body: CreateUserDto,
  ): Promise<TemporaryPasswordDto> {
    return { temporaryPassword: await this.users.create(ctx, body) };
  }

  @Put(':id')
  @HttpCode(204)
  @RequirePermission('user.manage')
  @ApiOperation({ operationId: 'updateUser', summary: 'Ubah nama, role, dan BU' })
  @ApiNoContentResponse()
  @ApiBadRequestResponse({ type: ErrorDto })
  @ApiNotFoundResponse({ type: ErrorDto })
  @ApiConflictResponse({ type: ErrorDto })
  update(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateUserDto,
  ): Promise<void> {
    return this.users.update(ctx, id, body);
  }

  @Post(':id/deactivate')
  @HttpCode(204)
  @RequirePermission('user.manage')
  @ApiOperation({ operationId: 'deactivateUser', summary: 'Nonaktifkan dan akhiri semua sesinya' })
  @ApiNoContentResponse()
  @ApiConflictResponse({ type: ErrorDto })
  deactivate(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: VersionDto,
  ): Promise<void> {
    return this.users.setActive(ctx, id, body.version, false);
  }

  @Post(':id/activate')
  @HttpCode(204)
  @RequirePermission('user.manage')
  @ApiOperation({ operationId: 'activateUser', summary: 'Aktifkan kembali' })
  @ApiNoContentResponse()
  @ApiConflictResponse({ type: ErrorDto })
  activate(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: VersionDto,
  ): Promise<void> {
    return this.users.setActive(ctx, id, body.version, true);
  }

  @Post(':id/reset-password')
  @HttpCode(200)
  @RequirePermission('user.manage')
  @ApiOperation({ operationId: 'resetUserPassword', summary: 'Buat password sementara baru' })
  @ApiOkResponse({ type: TemporaryPasswordDto })
  @ApiConflictResponse({ type: ErrorDto })
  async resetPassword(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: VersionDto,
  ): Promise<TemporaryPasswordDto> {
    return { temporaryPassword: await this.users.resetPassword(ctx, id, body.version) };
  }
}
