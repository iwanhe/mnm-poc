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
import type { AppRequest } from '../http/request-context.js';
import { AllowedBeforePasswordChange, CurrentUser, Public } from './auth.decorators.js';
import { ChangePasswordDto, CurrentUserDto, ErrorDto, LoginDto } from './auth.dto.js';
import { AuthService, type RequestOrigin } from './auth.service.js';
import type { AuthenticatedUser } from './auth.types.js';
import { clearSessionCookie, setSessionCookie } from './session-cookie.js';

@ApiTags('auth')
@Controller('auth')
@AllowedBeforePasswordChange()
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
    const token = await this.auth.login(body.username, body.password, originOf(request));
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
    await this.auth.logout(user, originOf(request));
    clearSessionCookie(response, this.config);
  }

  @Get('me')
  @ApiOperation({ operationId: 'getMe', summary: 'User yang sedang login' })
  @ApiOkResponse({ type: CurrentUserDto })
  @ApiUnauthorizedResponse({ type: ErrorDto })
  me(@CurrentUser() user: AuthenticatedUser): CurrentUserDto {
    const { userId: id, username, displayName, mustChangePassword } = user;
    return { id, username, displayName, mustChangePassword };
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
      originOf(request),
    );
    setSessionCookie(response, this.config, token);
  }
}

function originOf(request: AppRequest): RequestOrigin {
  return { ip: request.ip, correlationId: request.correlationId };
}
