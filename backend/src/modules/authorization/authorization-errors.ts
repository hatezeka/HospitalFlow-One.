import {
  ForbiddenException,
  InternalServerErrorException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { errorBody } from '../../http/application-errors.js';

export function permissionDenied() {
  return new ForbiddenException(errorBody('PERMISSION_DENIED'));
}

export function invalidAuthorizationConfiguration() {
  return new InternalServerErrorException(
    errorBody('AUTHORIZATION_CONFIGURATION_INVALID'),
  );
}

export function authorizationUnavailable() {
  return new ServiceUnavailableException(
    errorBody('AUTHORIZATION_UNAVAILABLE'),
  );
}
