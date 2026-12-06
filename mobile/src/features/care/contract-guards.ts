/**
 * Shared runtime guards for contract projections (nurse and doctor
 * workspaces, P16.05). Each guard accepts exactly the published shape;
 * anything else is rejected and the projection fails as a whole.
 */
import { isInstant, type Instant } from '@/design-system/components/forms/date-time-values';
import { isBackendUuid } from '@/services/api/contracts';

export const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
/** Enumerated values travel as bounded upper-case tokens; unknown tokens are presented as "unknown". */
export const isToken = (v: unknown): v is string => typeof v === 'string' && /^[A-Z][A-Z_]{0,39}$/.test(v);
export const isNullableInstant = (v: unknown): v is Instant | null => v === null || isInstant(v);
export const isNullableUuid = (v: unknown): v is string | null => v === null || isBackendUuid(v);
/** Published task / resource version: integer 0..2147483647. */
export const VERSION_MAX = 2147483647;
export const isVersion = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 && v <= VERSION_MAX;
export const isOrdinal = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v);
/** Published record / encounter code pattern. */
export const isRecordCode = (v: unknown): v is string => typeof v === 'string' && /^[A-Z0-9][A-Z0-9_-]{0,31}$/.test(v);
export const isBoundedText = (v: unknown, max: number): v is string => typeof v === 'string' && v.length >= 1 && v.length <= max && /^[^\p{Cc}\p{Cs}]+$/u.test(v);
/** `{ <field>: uuid }` command results. */
export const idOf =
  (field: string) =>
  (v: unknown): string | null =>
    isObject(v) && isBackendUuid(v[field]) ? (v[field] as string) : null;

export { isBackendUuid, isInstant };
