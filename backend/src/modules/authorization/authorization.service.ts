import { Inject, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { Prisma } from '../../generated/prisma/client.js';
import {
  HospitalContextService,
  useHospitalTransaction,
  type HospitalTransaction,
} from '../hospital-context/hospital-context.service.js';
import {
  authorizationUnavailable,
  permissionDenied,
} from './authorization-errors.js';
import {
  permissionCodes,
  type PermissionCode,
} from './permission-codes.generated.js';
import {
  validatePermissionRequirements,
  type PermissionRequirement,
} from './permission-requirements.js';

interface PermissionResult {
  code: PermissionCode;
  granted: boolean;
}

@Injectable()
export class AuthorizationService {
  constructor(
    @Inject(HospitalContextService)
    private readonly contexts: HospitalContextService,
  ) {}

  async check(
    scope: HospitalTransaction,
    requirements: readonly PermissionRequirement[],
  ): Promise<boolean> {
    const validated = validatePermissionRequirements(requirements);
    const codes = [
      ...new Set(validated.flatMap((requirement) => requirement.codes)),
    ];
    const effective = new Set(await this.effective(scope, codes));
    return validated.every(({ mode, codes }) =>
      mode === 'ALL'
        ? codes.every((code) => effective.has(code))
        : codes.some((code) => effective.has(code)),
    );
  }

  async require(
    scope: HospitalTransaction,
    requirements: readonly PermissionRequirement[],
  ): Promise<void> {
    if (!(await this.check(scope, requirements))) throw permissionDenied();
  }

  async authorizeRoute(
    request: Request,
    requirements: readonly PermissionRequirement[],
  ): Promise<void> {
    const policy = validatePermissionRequirements(requirements);
    this.contexts.bindOperationAuthorization(request, (scope) =>
      this.require(scope, policy),
    );
    await this.contexts.execute(request, () => Promise.resolve());
  }

  ownCapabilities(request: Request): Promise<PermissionCode[]> {
    return this.contexts.execute(request, (scope) =>
      this.effective(scope, permissionCodes),
    );
  }

  private effective(
    scope: HospitalTransaction,
    codes: readonly PermissionCode[],
  ): Promise<PermissionCode[]> {
    return useHospitalTransaction(
      scope,
      scope.context.hospitalId,
      async (tx, hospitalId) => {
        const rows = await tx.$queryRaw<PermissionResult[]>(Prisma.sql`
        SELECT requested.code,
          hospitalflow_iam.has_hospital_permission(${hospitalId}::uuid, requested.code) AS granted
        FROM pg_catalog.unnest(ARRAY[${Prisma.join(codes)}]::text[])
          WITH ORDINALITY AS requested(code, ordinal)
        ORDER BY requested.ordinal
      `);
        if (
          rows.length !== codes.length ||
          rows.some(
            (row, index) =>
              row.code !== codes[index] || typeof row.granted !== 'boolean',
          )
        ) {
          throw authorizationUnavailable();
        }
        return rows.filter((row) => row.granted).map((row) => row.code);
      },
    );
  }
}
