/**
 * P16.08 INT-49 — the shared `CommandRunner` presents the three 409 codes apart.
 *
 *  - EXPECTED_VERSION_CONFLICT: "changed by someone else", locked until a refresh;
 *  - BUSINESS_STATE_CONFLICT: "not allowed in the current state", never presented as a
 *    concurrent update; nothing changed, so it may be dismissed;
 *  - IDEMPOTENCY_CONFLICT: "already sent with other details", locked, never re-sent.
 *
 * The contract carries only the code, so the texts are local and no server text is shown.
 * The runner is exercised directly with synthetic results; the domain screens (Laboratory,
 * Radiology) are covered in their render tests.
 */
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';

import { en } from '@/localization/resources/en';
import { sq } from '@/localization/resources/sq';
import { failureFeedback } from '@/navigation/api-feedback';
import type { ApiFailure, ApiResult } from '@/services/api/client/api-client';
import { toPresentableError } from '@/services/api/errors';
import { renderWithProviders } from '@/test-utils/render';

import { CommandRunner, CONFLICT_CODES, CONFLICT_PRESENTATION, conflictKindOf, type CommandChoice, type ConflictKind } from './CommandRunner';

type Act = { readonly kind: 'complete'; readonly version: number };
const SERVER_TEXT = 'Synthetic server message that must never be shown';
const refusal = (code: string): ApiFailure => ({
  ok: false,
  kind: 'http',
  status: 409,
  outcomeUnknown: false,
  requestId: 'req-int49',
  error: toPresentableError({ error: { code, message: SERVER_TEXT }, meta: { requestId: 'req-int49' } }),
});
const CASES: readonly (readonly [string, ConflictKind])[] = [
  ['EXPECTED_VERSION_CONFLICT', 'version'],
  ['BUSINESS_STATE_CONFLICT', 'businessState'],
  ['IDEMPOTENCY_CONFLICT', 'idempotency'],
];

async function setup(results: ApiResult<string>[], options: { readonly confirm?: boolean; readonly locale?: 'en' | 'sq' } = {}) {
  const keys: string[] = [];
  const run = jest.fn(async (_a: Act, key: string): Promise<ApiResult<string>> => {
    keys.push(key);
    return results.shift() ?? { ok: true, status: 200, data: 'done', requestId: null };
  });
  const onRefresh = jest.fn();
  const onConfirmed = jest.fn();
  const choice: CommandChoice<Act> = {
    action: { kind: 'complete', version: 3 },
    labelKey: 'common.confirm',
    primary: true,
    confirm: options.confirm ? { titleKey: 'common.confirm', messageKey: 'common.confirm' } : null,
    testID: 'cmd-complete',
  };
  await renderWithProviders(
    <CommandRunner<Act, string> run={run} same={(a, b) => a.version === b.version} text="ops" choices={[choice]} onConfirmed={onConfirmed} onRefresh={onRefresh} refreshing={false} testID="cmd" />,
    { locale: options.locale ?? 'en' },
  );
  return { run, keys, onRefresh, onConfirmed };
}
/** The P16.02 buttons ignore a repeated press within their 600 ms cooldown (fake timers here): a person waits. */
async function afterPressCooldown() {
  await act(async () => {
    jest.advanceTimersByTime(650);
  });
}
const disabled = (testID: string) => screen.getByTestId(testID).props.accessibilityState?.disabled === true;

describe('INT-49 — conflict kinds', () => {
  it('each 409 code maps to its own kind, and every kind has its own title, body and badge label in both languages', () => {
    for (const [code, kind] of CASES) expect(conflictKindOf(refusal(code))).toBe(kind);
    expect([...CONFLICT_CODES].sort()).toEqual(CASES.map(([c]) => c).sort());
    for (const res of [en, sq]) {
      const titles = new Set(Object.values(CONFLICT_PRESENTATION).map((p) => res[p.titleKey]));
      const bodies = new Set(Object.values(CONFLICT_PRESENTATION).map((p) => res[p.bodyKey]));
      const labels = new Set(Object.values(CONFLICT_PRESENTATION).map((p) => res[p.labelKey]));
      expect([titles.size, bodies.size, labels.size]).toEqual([3, 3, 3]);
    }
    // A business-state refusal never reads as a concurrent update.
    expect(en[CONFLICT_PRESENTATION.businessState.titleKey]).not.toMatch(/changed|someone else/i);
    expect(en[CONFLICT_PRESENTATION.businessState.labelKey]).not.toBe(en['operation.conflict']);
  });

  it('the global feedback gives a business-state refusal its own message (toasts and failed states)', () => {
    expect(failureFeedback(refusal('BUSINESS_STATE_CONFLICT'))).toMatchObject({ tone: 'warning', messageKey: 'apiError.businessState', requestId: 'req-int49' });
    expect(failureFeedback(refusal('EXPECTED_VERSION_CONFLICT'))).toMatchObject({ messageKey: 'apiError.versionConflict' });
    expect(failureFeedback(refusal('IDEMPOTENCY_CONFLICT'))).toMatchObject({ messageKey: 'apiError.idempotencyConflict' });
    // Other conflict-category codes keep the generic conflict message.
    expect(failureFeedback(refusal('DATABASE_TRANSACTION_CONFLICT'))).toMatchObject({ messageKey: 'apiError.conflict' });
  });
});

describe('INT-49 — the runner presents each conflict apart', () => {
  // Fake timers, as in the Button tests: the 600 ms press cooldown is advanced, never slept.
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it.each(CASES)('%s: its own banner and marker, no server text, one send, refresh offered', async (code, kind) => {
    const { run, onRefresh } = await setup([refusal(code)]);
    await fireEvent.press(screen.getByTestId('cmd-complete'));
    expect(await screen.findByTestId(`cmd-conflict-${kind}`)).toBeTruthy();
    expect(screen.getByTestId('cmd-conflict')).toBeTruthy();
    for (const other of CASES.map(([, k]) => k).filter((k) => k !== kind)) expect(screen.queryByTestId(`cmd-conflict-${other}`)).toBeNull();
    expect(screen.getByText(en[CONFLICT_PRESENTATION[kind].titleKey])).toBeTruthy();
    expect(screen.getByText(en[CONFLICT_PRESENTATION[kind].bodyKey])).toBeTruthy();
    expect(screen.queryByText(SERVER_TEXT)).toBeNull();
    expect(screen.queryByText(new RegExp(SERVER_TEXT))).toBeNull();
    expect(run).toHaveBeenCalledTimes(1);
    // Nothing is re-sent by itself; the explicit refresh re-reads.
    await fireEvent.press(screen.getByTestId('cmd-refresh'));
    expect(onRefresh).toHaveBeenCalledTimes(1);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it.each(['EXPECTED_VERSION_CONFLICT', 'IDEMPOTENCY_CONFLICT'])('%s stays locked until a refresh: no dismiss, the action cannot be sent again', async (code) => {
    const { run } = await setup([refusal(code)]);
    await fireEvent.press(screen.getByTestId('cmd-complete'));
    expect(await screen.findByTestId('cmd-conflict')).toBeTruthy();
    expect(screen.queryByTestId('cmd-conflict-dismiss')).toBeNull();
    expect(disabled('cmd-complete')).toBe(true);
    await fireEvent.press(screen.getByTestId('cmd-complete'));
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('a business-state refusal changed nothing: it can be dismissed, and a new attempt is an explicit user action', async () => {
    const { run } = await setup([refusal('BUSINESS_STATE_CONFLICT')]);
    await fireEvent.press(screen.getByTestId('cmd-complete'));
    expect(await screen.findByTestId('cmd-conflict-businessState')).toBeTruthy();
    expect(disabled('cmd-complete')).toBe(true);
    await fireEvent.press(screen.getByTestId('cmd-conflict-dismiss'));
    await waitFor(() => expect(screen.queryByTestId('cmd-conflict')).toBeNull());
    expect(disabled('cmd-complete')).toBe(false);
    expect(run).toHaveBeenCalledTimes(1);
    await afterPressCooldown();
    await fireEvent.press(screen.getByTestId('cmd-complete'));
    expect(await screen.findByTestId('cmd-confirmed')).toBeTruthy();
    expect(run).toHaveBeenCalledTimes(2);
  });

  it.each(CASES)('%s inside the confirmation dialog: the badge and detail name the kind, and no confirm is offered', async (code, kind) => {
    await setup([refusal(code)], { confirm: true });
    await fireEvent.press(screen.getByTestId('cmd-complete'));
    await fireEvent.press(await screen.findByTestId('cmd-dialog-confirm'));
    expect(await screen.findByTestId('cmd-dialog-status-badge')).toHaveTextContent(en[CONFLICT_PRESENTATION[kind].labelKey]);
    expect(screen.getByTestId('cmd-dialog-status')).toHaveTextContent(new RegExp(en[CONFLICT_PRESENTATION[kind].bodyKey].slice(0, 40).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    expect(screen.queryByTestId('cmd-dialog-confirm')).toBeNull();
    expect(screen.queryByText(SERVER_TEXT)).toBeNull();
  });

  it('Albanian: the business-state refusal reads in Albanian with its own title', async () => {
    await setup([refusal('BUSINESS_STATE_CONFLICT')], { locale: 'sq' });
    await fireEvent.press(screen.getByTestId('cmd-complete'));
    expect(await screen.findByTestId('cmd-conflict-businessState')).toBeTruthy();
    expect(screen.getByText(sq['command.conflict.businessState.title'])).toBeTruthy();
    expect(screen.queryByText(sq['command.conflict.version.title'])).toBeNull();
  });

  it('after a dismissed business-state refusal the new attempt is a new submission with its own Idempotency-Key', async () => {
    const { keys } = await setup([refusal('BUSINESS_STATE_CONFLICT')]);
    await fireEvent.press(screen.getByTestId('cmd-complete'));
    expect(await screen.findByTestId('cmd-conflict-businessState')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('cmd-conflict-dismiss'));
    await afterPressCooldown();
    await fireEvent.press(screen.getByTestId('cmd-complete'));
    expect(await screen.findByTestId('cmd-confirmed')).toBeTruthy();
    expect(keys).toHaveLength(2);
    expect(keys[0]).not.toBe(keys[1]);
    expect(keys.every((k) => /^[0-9a-f-]{36}$/.test(k))).toBe(true);
  });
});
