import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ConfigModule } from '../../config/config.module.js';
import { AuthorizationModule } from '../authorization/authorization.module.js';
import { PermissionGuard } from '../authorization/permission.guard.js';
import { HospitalContextGuard } from '../hospital-context/hospital-context.guard.js';
import { HospitalContextModule } from '../hospital-context/hospital-context.module.js';
import { AuthController } from './auth.controller.js';
import { SupabaseAuthGuard } from './supabase-auth.guard.js';
import { SupabaseTokenVerifier } from './supabase-token-verifier.js';

@Module({
  imports: [ConfigModule, HospitalContextModule, AuthorizationModule],
  controllers: [AuthController],
  exports: [SupabaseTokenVerifier],
  providers: [
    SupabaseTokenVerifier,
    { provide: APP_GUARD, useClass: SupabaseAuthGuard },
    { provide: APP_GUARD, useClass: HospitalContextGuard },
    { provide: APP_GUARD, useExisting: PermissionGuard },
  ],
})
export class AuthModule {}
