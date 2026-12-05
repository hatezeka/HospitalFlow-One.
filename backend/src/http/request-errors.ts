import {
  ApplicationHttpError,
  type ValidationDetail,
} from './application-errors.js';

type RequestErrorCode =
  | 'REQUEST_VALIDATION_FAILED'
  | 'REQUEST_BODY_INVALID'
  | 'REQUEST_PATH_INVALID'
  | 'REQUEST_BODY_TOO_LARGE'
  | 'REQUEST_CONTENT_UNSUPPORTED';

export function requestError(
  code: RequestErrorCode,
  details?: readonly ValidationDetail[],
): ApplicationHttpError {
  return new ApplicationHttpError(code, { details });
}
