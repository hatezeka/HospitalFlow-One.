import { Module } from '@nestjs/common';
import { DiscoveryModule } from '@nestjs/core';
import { HospitalContextModule } from '../hospital-context/hospital-context.module.js';
import { AuthorizationService } from './authorization.service.js';
import { HospitalPermissionsController } from './hospital-permissions.controller.js';
import { PermissionGuard } from './permission.guard.js';
import {
  ROUTE_AUTHORIZATION_CONTRACTS,
  routeAuthorizationContracts,
} from './route-authorization.js';

@Module({
  imports: [HospitalContextModule, DiscoveryModule],
  controllers: [HospitalPermissionsController],
  providers: [
    AuthorizationService,
    PermissionGuard,
    {
      provide: ROUTE_AUTHORIZATION_CONTRACTS,
      useValue: routeAuthorizationContracts,
    },
  ],
  exports: [AuthorizationService, PermissionGuard],
})
export class AuthorizationModule {}
