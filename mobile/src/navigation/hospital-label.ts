import type { HospitalMembership } from '@/access/access-snapshot';
import type { Translator } from '@/localization/translator';

/**
 * The published contract returns hospital and membership ids only: there is
 * no hospital name in any HTTP operation (P16.03 gap, see
 * docs/p16-03/HOSPITAL_CONTEXT_LIFECYCLE.md). The UI therefore shows a
 * neutral label with a short, non-secret id fragment; the selection list also
 * shows the full id, because a fragment alone does not guarantee that several
 * memberships can be told apart. No name is invented and none is read from legacy tables.
 */
export function hospitalLabel(t: Translator['t'], membership: Pick<HospitalMembership, 'hospitalId' | 'displayName'>): string {
  if (membership.displayName) return membership.displayName;
  return t('hospital.unnamed', { ref: membership.hospitalId.slice(0, 8).toUpperCase() });
}
