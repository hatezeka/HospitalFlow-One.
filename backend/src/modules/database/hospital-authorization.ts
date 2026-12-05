import type { Prisma } from '../../generated/prisma/client.js';

export async function hasHospitalPermission(
  tx: Prisma.TransactionClient,
  hospitalId: string,
  permission: string,
): Promise<boolean> {
  if (
    !/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(hospitalId) ||
    !/^[a-z][a-z0-9]*(\.[a-z][a-z0-9]*)+$/.test(permission)
  ) {
    return false;
  }

  const [result] = await tx.$queryRaw<{ allowed: boolean }[]>`
    SELECT hospitalflow_iam.has_hospital_permission(${hospitalId}::uuid, ${permission}) AS allowed
  `;
  return result?.allowed === true;
}
