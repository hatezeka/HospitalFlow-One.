import {
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import {
  errorBody,
  type ApplicationErrorCode,
} from '../../http/application-errors.js';

type AuthenticationFailure = Extract<
  ApplicationErrorCode,
  `AUTH_CREDENTIALS_${string}` | `AUTH_TOKEN_${string}` | 'AUTH_CONTEXT_MISSING'
>;
type ProviderFailure = Extract<
  ApplicationErrorCode,
  `AUTH_PROVIDER_${string}` | 'AUTH_VERIFICATION_FAILED'
>;

export function authenticationDenied(code: AuthenticationFailure) {
  return new UnauthorizedException(errorBody(code));
}

export function verificationUnavailable(code: ProviderFailure) {
  return new ServiceUnavailableException(errorBody(code));
}
