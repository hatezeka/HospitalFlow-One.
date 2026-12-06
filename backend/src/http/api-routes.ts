import { Controller, RequestMethod } from '@nestjs/common';

export const API_PREFIX = 'api';
export const API_VERSION = '1';
export const HOSPITAL_NAMESPACE = 'hospitals';
export const VERSIONED_API_PATH = `/${API_PREFIX}/v${API_VERSION}`;

export const legacyGetPaths = [
  '/',
  '/auth/me',
  '/health',
  '/health/ready',
  '/hospitals/context',
  '/hospitals/context/metadata',
  '/hospitals/permissions',
  '/identity/hospitals',
  '/identity/profile',
] as const;

export const legacyPrefixExclusions = legacyGetPaths.map((path) => ({
  path,
  method: RequestMethod.GET,
}));

export function HospitalApiController(domain: string): ClassDecorator {
  return Controller({
    path: `${HOSPITAL_NAMESPACE}/${domain}`,
    version: API_VERSION,
  });
}

export function isVersionedApiPath(path: string): boolean {
  const normalized = path.toLowerCase();
  return (
    normalized === VERSIONED_API_PATH ||
    normalized.startsWith(VERSIONED_API_PATH + '/')
  );
}

export function usesHospitalContext(path: string): boolean {
  const localPath = isVersionedApiPath(path)
    ? path.slice(VERSIONED_API_PATH.length)
    : path;
  const normalized = localPath.toLowerCase();
  return (
    normalized === '/' + HOSPITAL_NAMESPACE ||
    normalized.startsWith('/' + HOSPITAL_NAMESPACE + '/')
  );
}
