import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { SessionGuard } from './session.guard.js';
import { SessionService } from './session.service.js';

@Module({
  controllers: [AuthController],
  exports: [SessionService],
  providers: [AuthService, SessionService, { provide: APP_GUARD, useClass: SessionGuard }],
})
export class AuthModule {}
