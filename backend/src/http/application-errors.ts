import { HttpException } from '@nestjs/common';

type ErrorDefinition = readonly [
  status: number,
  message: string,
  legacyLabel?: string,
];

export const applicationErrors = {
  AUTH_CREDENTIALS_MISSING: [401, 'Bearer token mungon.', 'Unauthorized'],
  AUTH_CREDENTIALS_MALFORMED: [
    401,
    'Bearer token i keqformuar.',
    'Unauthorized',
  ],
  AUTH_TOKEN_INVALID: [401, 'Token i pavlefshem.', 'Unauthorized'],
  AUTH_TOKEN_EXPIRED: [401, 'Token i skaduar.', 'Unauthorized'],
  AUTH_TOKEN_NOT_YET_VALID: [401, 'Token ende i pavlefshem.', 'Unauthorized'],
  AUTH_TOKEN_UNTRUSTED: [
    401,
    'Token nga nje burim i pabesuar.',
    'Unauthorized',
  ],
  AUTH_CONTEXT_MISSING: [
    401,
    'Identiteti i verifikuar mungon.',
    'Unauthorized',
  ],
  AUTH_PROVIDER_UNAVAILABLE: [
    503,
    'Verifikimi i autentikimit nuk eshte i disponueshem.',
    'Service Unavailable',
  ],
  AUTH_PROVIDER_TIMEOUT: [
    503,
    'Verifikimi i autentikimit nuk eshte i disponueshem.',
    'Service Unavailable',
  ],
  AUTH_PROVIDER_INVALID_RESPONSE: [
    503,
    'Verifikimi i autentikimit nuk eshte i disponueshem.',
    'Service Unavailable',
  ],
  AUTH_VERIFICATION_FAILED: [
    503,
    'Verifikimi i autentikimit nuk eshte i disponueshem.',
    'Service Unavailable',
  ],
  APPLICATION_PROFILE_MISSING: [403, 'Profili i aplikacionit mungon.'],
  APPLICATION_PROFILE_DISABLED: [
    403,
    'Profili i aplikacionit është i çaktivizuar.',
  ],
  PROFILE_MAPPING_CONFLICT: [409, 'Lidhja e profilit nuk mund të konfirmohet.'],
  PROFILE_INFRASTRUCTURE_UNAVAILABLE: [
    503,
    'Profili nuk mund të verifikohet për momentin.',
  ],
  HOSPITAL_CONTEXT_REQUIRED: [400, 'Zgjidhni një spital për këtë kërkesë.'],
  HOSPITAL_CONTEXT_AMBIGUOUS: [
    400,
    'Dërgoni një identifikues spitali në X-Hospital-Id.',
  ],
  HOSPITAL_CONTEXT_INVALID: [
    400,
    'Dërgoni një identifikues spitali në X-Hospital-Id.',
  ],
  HOSPITAL_ACCESS_DENIED: [
    403,
    'Qasja në kontekstin e kërkuar nuk u autorizua.',
  ],
  HOSPITAL_CONTEXT_MISMATCH: [409, 'Konteksti i transaksionit nuk përputhet.'],
  HOSPITAL_CONTEXT_UNAVAILABLE: [
    503,
    'Konteksti spitalor nuk mund të verifikohet për momentin.',
  ],
  HOSPITAL_TRANSACTION_CONFLICT: [
    409,
    'Transaksioni i kontekstit nuk mund të përfundohej.',
  ],
  HOSPITAL_TRANSACTION_FAILED: [500, 'Operacioni nuk mund të përfundohej.'],
  PERMISSION_DENIED: [403, 'Qasja për këtë operacion nuk u autorizua.'],
  AUTHORIZATION_CONFIGURATION_INVALID: [
    500,
    'Operacioni nuk mund të autorizohet.',
  ],
  AUTHORIZATION_UNAVAILABLE: [
    503,
    'Autorizimi nuk mund të verifikohet për momentin.',
  ],
  RESOURCE_ID_INVALID: [
    400,
    'Dërgoni një identifikues të vlefshëm të burimit.',
  ],
  RESOURCE_VERSION_INVALID: [
    400,
    'Dërgoni një version të vlefshëm të burimit.',
  ],
  RESOURCE_NOT_FOUND: [404, 'Burimi i kërkuar nuk është i disponueshëm.'],
  REQUEST_VALIDATION_FAILED: [400, 'Fushat e kërkesës janë të pavlefshme.'],
  REQUEST_BODY_INVALID: [400, 'Trupi i kërkesës është i pavlefshëm.'],
  REQUEST_PATH_INVALID: [400, 'Adresa e kërkesës është e pavlefshme.'],
  REQUEST_BODY_TOO_LARGE: [413, 'Trupi i kërkesës tejkalon kufirin e lejuar.'],
  REQUEST_CONTENT_UNSUPPORTED: [
    415,
    'Tipi ose kodimi i përmbajtjes nuk mbështetet.',
  ],
  IDEMPOTENCY_KEY_REQUIRED: [
    400,
    'Dërgoni një Idempotency-Key për këtë operacion.',
  ],
  IDEMPOTENCY_KEY_INVALID: [
    400,
    'Idempotency-Key duhet të jetë një UUID i vetëm i vlefshëm.',
  ],
  TRANSACTION_OUTCOME_UNKNOWN: [
    503,
    'Rezultati i transaksionit nuk u konfirmua.',
  ],
  CURSOR_INVALID: [400, 'Cursor-i nuk është i vlefshëm për këtë listë.'],
  EXPECTED_VERSION_CONFLICT: [409, 'Versioni i burimit ka ndryshuar.'],
  IDEMPOTENCY_CONFLICT: [
    409,
    'Çelësi i riprovimit është lidhur me një kërkesë tjetër.',
  ],
  BUSINESS_STATE_CONFLICT: [409, 'Gjendja aktuale nuk e lejon operacionin.'],
  REALTIME_CAPACITY_REACHED: [429, 'Kufiri i lidhjeve Realtime u arrit.'],
  REALTIME_UNAVAILABLE: [503, 'Sherbimi Realtime nuk eshte i disponueshem.'],
  DATABASE_UNAVAILABLE: [
    503,
    'Databaza nuk është e disponueshme për momentin.',
  ],
  DATABASE_TRANSACTION_CONFLICT: [409, 'Transaksioni nuk mund të përfundohej.'],
  HTTP_REQUEST_REJECTED: [400, 'Kërkesa u refuzua.'],
  HTTP_SERVICE_FAILURE: [500, 'Shërbimi nuk mund ta përfundonte kërkesën.'],
  INTERNAL_ERROR: [500, 'Operacioni nuk mund të përfundohej.'],
} as const satisfies Record<string, ErrorDefinition>;

export type ApplicationErrorCode = keyof typeof applicationErrors;

export interface ValidationDetail {
  readonly path: string;
  readonly code: 'INVALID_FIELD';
}

export interface ApiErrorResponse {
  readonly error: {
    readonly code: ApplicationErrorCode;
    readonly message: string;
    readonly details?: readonly ValidationDetail[];
    readonly retryable?: true;
  };
  readonly meta: { readonly requestId: string };
}

export function isApplicationErrorCode(
  value: unknown,
): value is ApplicationErrorCode {
  return typeof value === 'string' && Object.hasOwn(applicationErrors, value);
}

export function errorBody(code: ApplicationErrorCode) {
  const [statusCode, message, legacyLabel]: ErrorDefinition =
    applicationErrors[code];
  return {
    statusCode,
    code,
    message,
    ...(legacyLabel && { error: legacyLabel }),
  };
}

export class ApplicationHttpError extends HttpException {
  constructor(
    code: ApplicationErrorCode,
    readonly publicInfo: {
      readonly details?: readonly ValidationDetail[];
      readonly retryable?: true;
    } = {},
  ) {
    super(errorBody(code), applicationErrors[code][0]);
  }
}
