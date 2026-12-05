import { Module } from '@nestjs/common';
import { IdentitySyncConfig } from '../../config/identity-sync-config.js';
import { SupabaseTokenVerifier } from '../auth/supabase-token-verifier.js';
import { IdentitySyncDatabase } from './identity-sync.database.js';
import { IdentitySyncService } from './identity-sync.service.js';

@Module({
  providers: [
    IdentitySyncConfig,
    IdentitySyncDatabase,
    IdentitySyncService,
    {
      provide: SupabaseTokenVerifier,
      inject: [IdentitySyncConfig],
      useFactory: (config: IdentitySyncConfig) =>
        new SupabaseTokenVerifier({ settings: config.settings.authentication }),
    },
  ],
})
export class IdentitySyncModule {}
