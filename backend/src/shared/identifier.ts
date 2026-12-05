export const UUID_LENGTH = 36;
export const nonNilUuidPattern =
  /^(?!00000000-0000-0000-0000-000000000000$)[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$/;

export function isNonNilUuid(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length === UUID_LENGTH &&
    nonNilUuidPattern.test(value)
  );
}
