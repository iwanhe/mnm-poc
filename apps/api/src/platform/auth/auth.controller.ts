import { Body, Controller, Get, HttpCode, Inject, Post, Req, Res } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { APP_CONFIG, type AppConfig } from '../config/app-config.js';
import { ErrorDto } from '../http/error.dto.js';
import type { AppRequest } from '../http/request-context.js';
import { CurrentUser, OwnAccount, Public } from './auth.decorators.js';
import { ChangePasswordDto, CurrentUserDto, LoginDto } from './auth.dto.js';
import { AuthService } from './auth.service.js';
import type { AuthenticatedUser } from './auth.types.js';
import { permissionsOf, ROLE_CODES, ROLES } from './roles.js';
import { clearSessionCookie, setSessionCookie } from './session-cookie.js';

@ApiTags('auth')
@Controller('auth')
@OwnAccount()
export class AuthController {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  @Post('login')
  @Public()
  @HttpCode(204)
  @ApiOperation({ operationId: 'login', summary: 'Login dan pasang cookie sesi' })
  @ApiNoContentResponse()
  @ApiUnauthorizedResponse({ type: ErrorDto })
  @ApiTooManyRequestsResponse({ type: ErrorDto })
  async login(
    @Body() body: LoginDto,
    @Req() request: AppRequest,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    const token = await this.auth.login(body.username, body.password, request.tenant);
    setSessionCookie(response, this.config, token);
  }

  @Post('logout')
  @HttpCode(204)
  @ApiOperation({ operationId: 'logout', summary: 'Akhiri sesi ini' })
  @ApiNoContentResponse()
  @ApiUnauthorizedResponse({ type: ErrorDto })
  async logout(
    @CurrentUser() user: AuthenticatedUser,
    @Req() request: AppRequest,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    await this.auth.logout(user, request.tenant);
    clearSessionCookie(response, this.config);
  }

  @Get('me')
  @ApiOperation({ operationId: 'getMe', summary: 'User yang sedang login' })
  @ApiOkResponse({ type: CurrentUserDto })
  @ApiUnauthorizedResponse({ type: ErrorDto })
  me(@CurrentUser() user: AuthenticatedUser): CurrentUserDto {
    const { userId: id, username, displayName, mustChangePassword, roles } = user;
    return {
      id,
      username,
      displayName,
      mustChangePassword,
      roles: ROLE_CODES.filter((role) => roles.includes(role)).map((code) => ({
        code,
        name: ROLES[code].name,
      })),
      permissions: permissionsOf(roles),
    };
  }

  @Post('change-password')
  @HttpCode(204)
  @ApiOperation({
    operationId: 'changePassword',
    summary: 'Ganti password dan akhiri semua sesi lain',
  })
  @ApiNoContentResponse()
  @ApiBadRequestResponse({ type: ErrorDto })
  @ApiUnauthorizedResponse({ type: ErrorDto })
  async changePassword(
    @Body() body: ChangePasswordDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() request: AppRequest,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    const token = await this.auth.changePassword(
      user,
      body.currentPassword,
      body.newPassword,
      request.tenant,
    );
    setSessionCookie(response, this.config, token);
  }
}
