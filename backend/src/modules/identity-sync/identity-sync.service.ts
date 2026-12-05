import {
  Inject,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { IdentitySyncConfig } from '../../config/identity-sync-config.js';
import { SupabaseTokenVerifier } from '../auth/supabase-token-verifier.js';
import {
  IdentitySyncDatabase,
  type ProfileSyncOutcome,
} from './identity-sync.database.js';
import { IdentitySyncError } from './identity-sync-error.js';
import { verifyProfileLifecycleEvent } from './profile-lifecycle-event.js';

@Injectable()
export class IdentitySyncService {
  private readonly issuer: string;

  constructor(
    @Inject(IdentitySyncConfig) private readonly config: IdentitySyncConfig,
    @Inject(SupabaseTokenVerifier)
    private readonly verifier: SupabaseTokenVerifier,
    @Inject(IdentitySyncDatabase)
    private readonly database: IdentitySyncDatabase,
  ) {
    this.issuer = new URL(
      '/auth/v1',
      config.settings.authentication.supabaseUrl,
    ).href;
  }

  async process(input: unknown): Promise<ProfileSyncOutcome> {
    const { event, accessToken } = verifyProfileLifecycleEvent(
      input,
      this.config.settings.eventKey,
      this.issuer,
      this.config.settings.revocationKey,
    );
    if (event.action !== 'disable') {
      if (!accessToken) throw new IdentitySyncError('SYNC_SUBJECT_UNVERIFIED');
      const identity = await this.verifier
        .verify(accessToken)
        .catch((error: unknown) => {
          throw new IdentitySyncError(
            error instanceof ServiceUnavailableException
              ? 'SYNC_PROVIDER_UNAVAILABLE'
              : 'SYNC_SUBJECT_UNVERIFIED',
          );
        });
      if (identity.id !== event.subject || identity.issuer !== this.issuer) {
        throw new IdentitySyncError('SYNC_SUBJECT_UNVERIFIED');
      }
    }
    return this.database.apply(event);
  }
}
