import { startCompiledApiRuntime } from './compiled-api-runtime.js';

export function startAppointmentRuntime(
  artifactDirectory: string,
  database: string,
  syntheticAuth: Record<string, string>,
  trustedCertificate: string,
) {
  return startCompiledApiRuntime(
    'p09',
    artifactDirectory,
    database,
    syntheticAuth,
    trustedCertificate,
  );
}
