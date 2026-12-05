import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { Request } from 'express';
import type { Prisma } from '../../generated/prisma/client.js';
import { errorBody } from '../../http/application-errors.js';
import { isIdentityUuid } from '../auth/access-token.js';
import { requireVerifiedIdentity } from '../auth/supabase-auth.guard.js';
import { DatabaseService } from '../database/database.service.js';

export interface ApplicationProfile {
  readonly id: string;
  readonly displayName: string;
  readonly status: 'ACTIVE';
}

interface ProfileStatusRow {
  id: string | null;
  displayName: string | null;
  status: string;
}

export function readOwnProfile(
  tx: Prisma.TransactionClient,
): Promise<ProfileStatusRow[]> {
  return tx.$queryRaw<ProfileStatusRow[]>`
    SELECT status, profile_id AS id, display_name AS "displayName"
    FROM hospitalflow_iam.own_profile_status()
  `;
}

export function requireActiveProfile(
  rows: ProfileStatusRow[],
): ApplicationProfile {
  const [row] = rows;
  if (rows.length === 1 && row.status === 'MISSING') {
    throw new ForbiddenException(errorBody('APPLICATION_PROFILE_MISSING'));
  }
  if (rows.length === 1 && row.status === 'DISABLED') {
    throw new ForbiddenException(errorBody('APPLICATION_PROFILE_DISABLED'));
  }
  if (
    rows.length !== 1 ||
    row.status !== 'ACTIVE' ||
    !isIdentityUuid(row.id) ||
    typeof row.displayName !== 'string'
  ) {
    throw new ConflictException(errorBody('PROFILE_MAPPING_CONFLICT'));
  }
  return { id: row.id, displayName: row.displayName, status: row.status };
}

@Injectable()
export class ApplicationProfileService {
  constructor(
    @Inject(DatabaseService) private readonly database: DatabaseService,
  ) {}

  async resolveOwn(request: Request): Promise<ApplicationProfile> {
    const identity = requireVerifiedIdentity(request);
    const rows = await this.database
      .runtimeTransactionAs(identity, readOwnProfile)
      .catch(() => {
        throw new ServiceUnavailableException(
          errorBody('PROFILE_INFRASTRUCTURE_UNAVAILABLE'),
        );
      });
    return requireActiveProfile(rows);
  }
}
