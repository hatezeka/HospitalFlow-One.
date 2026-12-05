import { randomBytes, randomUUID } from 'node:crypto';
import { ServiceUnavailableException } from '@nestjs/common';
import { signedProfileEvent } from '../../../test/support/signed-profile-event.js';
import {
  validateIdentitySyncConfig,
  type IdentitySyncConfig,
} from '../../config/identity-sync-config.js';
import type { SupabaseTokenVerifier } from '../auth/supabase-token-verifier.js';
import type { IdentitySyncDatabase } from './identity-sync.database.js';
import { IdentitySyncService } from './identity-sync.service.js';

const eventKey = randomBytes(32);
const revocationKey = randomBytes(32);
const settings = validateIdentitySyncConfig({
  NODE_ENV: 'test',
  SUPABASE_URL: 'http://127.0.0.1:54321',
  SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_fixture',
  TEST_IDENTITY_SYNC_DATABASE_URL:
    'postgresql://hospitalflow_identity_sync:placeholder@127.0.0.1/profile_test',
  IDENTITY_SYNC_EVENT_KEY: eventKey.toString('base64url'),
  IDENTITY_SYNC_REVOCATION_EVENT_KEY: revocationKey.toString('base64url'),
});
const issuer = 'http://127.0.0.1:54321/auth/v1';

describe('trusted identity lifecycle commands', () => {
  const subject = randomUUID();
  const eventId = randomUUID();
  const verify = vi.fn();
  const apply = vi.fn();
  const service = new IdentitySyncService(
    { settings } satisfies IdentitySyncConfig,
    { verify } as unknown as SupabaseTokenVerifier,
    { apply } as unknown as IdentitySyncDatabase,
  );

  beforeEach(() => {
    verify.mockReset();
    apply.mockReset();
  });

  it('requires one valid provider identity for explicit initial provisioning', async () => {
    const profileId = randomUUID();
    verify.mockResolvedValue({
      id: subject,
      issuer,
      email: 'ignored@example.test',
      role: 'ignored',
    });
    apply.mockResolvedValue({ eventId, outcome: 'PROFILE_PRESENT', profileId });
    const result = await service.process(
      signedProfileEvent(
        eventKey,
        issuer,
        subject,
        {
          eventId,
          action: 'provision',
          displayName: 'Authorized synthetic name',
          role: 'ignored',
        },
        'unit-provider-fixture',
      ),
    );
    expect(result).toEqual({ eventId, outcome: 'PROFILE_PRESENT', profileId });
    expect(verify).toHaveBeenCalledExactlyOnceWith('unit-provider-fixture');
    expect(apply).toHaveBeenCalledExactlyOnceWith({
      source: 'hospitalflow.identity.admin',
      eventId,
      action: 'provision',
      subject,
      displayName: 'Authorized synthetic name',
    });
  });

  it('uses the signed local administrative decision for deactivation', async () => {
    apply.mockResolvedValue({ eventId, outcome: 'PROFILE_DISABLED' });
    await expect(
      service.process(
        signedProfileEvent(eventKey, issuer, subject, { eventId }),
      ),
    ).resolves.toEqual({
      eventId,
      outcome: 'PROFILE_DISABLED',
    });
    expect(verify).not.toHaveBeenCalled();
    expect(apply).toHaveBeenCalledExactlyOnceWith({
      source: 'hospitalflow.identity.admin',
      eventId,
      action: 'disable',
      subject,
    });
  });

  it('rejects a control message with a wrong signer without contacting either system', async () => {
    await expect(
      service.process(signedProfileEvent(randomBytes(32), issuer, subject)),
    ).rejects.toMatchObject({
      code: 'SYNC_SOURCE_UNAUTHORIZED',
    });
    expect(verify).not.toHaveBeenCalled();
    expect(apply).not.toHaveBeenCalled();
  });

  it.each([
    [{ source: 'provider-webhook' }, 'SYNC_SOURCE_UNAUTHORIZED'],
    [{ issuer: 'https://other.invalid/auth/v1' }, 'SYNC_SOURCE_UNAUTHORIZED'],
    [{ action: 'restore' }, 'SYNC_EVENT_UNSUPPORTED'],
    [{ action: 'update' }, 'SYNC_EVENT_INVALID'],
    [{ version: 2 }, 'SYNC_EVENT_UNSUPPORTED'],
    [{ subject: '00000000-0000-0000-0000-000000000000' }, 'SYNC_EVENT_INVALID'],
    [{ issuedAt: 1 }, 'SYNC_EVENT_STALE'],
    [{ issuedAt: 9_999_999_999 }, 'SYNC_EVENT_INVALID'],
    [{ displayName: 'Ignored on deactivation' }, 'SYNC_EVENT_INVALID'],
  ])(
    'fails closed for unsupported or invalid signed event %#',
    async (attributes, code) => {
      await expect(
        service.process(
          signedProfileEvent(eventKey, issuer, subject, attributes),
        ),
      ).rejects.toMatchObject({
        code,
      });
      expect(verify).not.toHaveBeenCalled();
      expect(apply).not.toHaveBeenCalled();
    },
  );

  it('requires the token subject to match the signed onboarding subject', async () => {
    verify.mockResolvedValue({ id: randomUUID(), issuer });
    await expect(
      service.process(
        signedProfileEvent(
          eventKey,
          issuer,
          subject,
          { action: 'provision', displayName: 'Synthetic' },
          'subject-fixture',
        ),
      ),
    ).rejects.toMatchObject({ code: 'SYNC_SUBJECT_UNVERIFIED' });
    expect(apply).not.toHaveBeenCalled();
  });

  it('rejects provisioning without a provider token even when the event was signed', async () => {
    await expect(
      service.process(
        signedProfileEvent(eventKey, issuer, subject, {
          action: 'provision',
          displayName: 'Synthetic',
        }),
      ),
    ).rejects.toMatchObject({ code: 'SYNC_SUBJECT_UNVERIFIED' });
    expect(verify).not.toHaveBeenCalled();
    expect(apply).not.toHaveBeenCalled();
  });

  it('forwards only the permitted name and ordering evidence from an authenticated update', async () => {
    const profileId = randomUUID();
    verify.mockResolvedValue({ id: subject, issuer, role: 'ignored' });
    apply.mockResolvedValue({ eventId, outcome: 'PROFILE_UPDATED', profileId });
    await expect(
      service.process(
        signedProfileEvent(
          eventKey,
          issuer,
          subject,
          {
            eventId,
            action: 'update',
            sourceRevision: 2,
            occurredAt: 1,
            displayName: 'Synthetic name',
          },
          'provider-fixture',
        ),
      ),
    ).resolves.toEqual({ eventId, outcome: 'PROFILE_UPDATED', profileId });
    expect(apply).toHaveBeenCalledExactlyOnceWith({
      source: 'hospitalflow.identity.admin',
      subject,
      eventId,
      action: 'update',
      sourceRevision: 2,
      occurredAt: 1,
      displayName: 'Synthetic name',
    });
  });

  it.each([
    'role',
    'hospitalId',
    'profileId',
    'auth_user_id',
    'status',
    'patientId',
  ])('rejects unauthorized update field %s', async (field) => {
    await expect(
      service.process(
        signedProfileEvent(
          eventKey,
          issuer,
          subject,
          {
            action: 'update',
            sourceRevision: 2,
            displayName: 'Synthetic',
            [field]: randomUUID(),
          },
          'provider-fixture',
        ),
      ),
    ).rejects.toMatchObject({ code: 'SYNC_EVENT_INVALID' });
    expect(verify).not.toHaveBeenCalled();
    expect(apply).not.toHaveBeenCalled();
  });

  it('binds the distinct revocation signer to its source and disable action', async () => {
    const source = 'hospitalflow.identity.revocation';
    apply.mockResolvedValue({ eventId, outcome: 'PROFILE_DISABLED' });
    await expect(
      service.process(
        signedProfileEvent(revocationKey, issuer, subject, {
          source,
          eventId,
          sourceRevision: 1,
        }),
      ),
    ).resolves.toEqual({ eventId, outcome: 'PROFILE_DISABLED' });
    expect(apply).toHaveBeenCalledExactlyOnceWith({
      source,
      eventId,
      subject,
      action: 'disable',
      sourceRevision: 1,
    });
    await expect(
      service.process(
        signedProfileEvent(eventKey, issuer, subject, { source, eventId }),
      ),
    ).rejects.toMatchObject({ code: 'SYNC_SOURCE_UNAUTHORIZED' });
    await expect(
      service.process(
        signedProfileEvent(
          revocationKey,
          issuer,
          subject,
          { source, action: 'provision', displayName: 'Synthetic' },
          'provider-fixture',
        ),
      ),
    ).rejects.toMatchObject({ code: 'SYNC_SOURCE_UNAUTHORIZED' });
    expect(verify).not.toHaveBeenCalled();
    expect(apply).toHaveBeenCalledTimes(1);
  });

  it('fails safely when the authentication provider is unavailable', async () => {
    verify.mockRejectedValue(
      new ServiceUnavailableException('sensitive upstream detail'),
    );
    await expect(
      service.process(
        signedProfileEvent(
          eventKey,
          issuer,
          subject,
          { action: 'provision', displayName: 'Synthetic' },
          'provider-fixture',
        ),
      ),
    ).rejects.toMatchObject({
      code: 'SYNC_PROVIDER_UNAVAILABLE',
      message: 'SYNC_PROVIDER_UNAVAILABLE',
    });
    expect(apply).not.toHaveBeenCalled();
  });
});
