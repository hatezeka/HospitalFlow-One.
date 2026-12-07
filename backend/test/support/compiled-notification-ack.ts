import { startCompiledApiRuntime } from './compiled-api-runtime.js';
import { startTlsSyntheticAuthProvider } from './synthetic-auth-tls.js';

export async function acknowledgeCompiledNotification(
  artifact: string,
  databaseUrl: string,
  hospitalId: string,
  subject: string,
  recipientId: string,
) {
  const auth = await startTlsSyntheticAuthProvider();
  try {
    const api = await startCompiledApiRuntime(
      'p15',
      artifact,
      databaseUrl,
      auth.config,
      auth.certificate,
    );
    try {
      const response = await fetch(
        api.origin +
          '/api/v1/hospitals/communication/notifications/inbox/' +
          recipientId +
          '/acknowledge',
        {
          method: 'POST',
          headers: {
            Authorization: 'Bearer ' + auth.token(subject),
            'X-Hospital-Id': hospitalId,
            'Content-Type': 'application/json',
          },
          body: '{}',
          signal: AbortSignal.timeout(10_000),
        },
      );
      return {
        status: response.status,
        body: (await response.json()) as unknown,
      };
    } finally {
      await api.stop();
    }
  } finally {
    await auth.close();
  }
}
