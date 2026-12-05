import { createHmac, randomUUID } from 'node:crypto';

export function signedProfileEvent(
  key: Buffer,
  issuer: string,
  subject: string,
  attributes: Record<string, unknown> = {},
  accessToken?: string,
) {
  const payload = Buffer.from(
    JSON.stringify({
      version: 1,
      source: 'hospitalflow.identity.admin',
      issuer,
      eventId: randomUUID(),
      subject,
      issuedAt: Math.floor(Date.now() / 1000),
      action: 'disable',
      ...attributes,
    }),
  ).toString('base64url');
  const signature = createHmac('sha256', key)
    .update('hospitalflow.profile-lifecycle.v1\n')
    .update(payload)
    .digest('base64url');
  return { payload, signature, accessToken };
}
