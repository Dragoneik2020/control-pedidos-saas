import { Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { AuthController } from './auth.controller';
import { AuthGuard } from './auth.guard';
import { AuthService } from './auth.service';
import { SessionContextInterceptor } from './session-context.interceptor';

@Module({
  controllers: [AuthController],
  providers: [
    AuthService,
    AuthGuard,
    { provide: APP_INTERCEPTOR, useClass: SessionContextInterceptor },
  ],
  exports: [AuthService, AuthGuard],
})
export class AuthModule {}
