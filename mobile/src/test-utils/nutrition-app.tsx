/**
 * Test-only app harness of the P16.08-F Nutrition screens: expo-router with
 * the real root navigator, the real session controller, the REAL typed
 * client and the real screens (same harness as the Pharmacy UI tests).
 *
 * MOCKS (labelled): the auth gateway and identity API
 * (src/test-utils/session-doubles.ts) and the services backend
 * (src/test-utils/services-backend/). Synthetic identifiers only.
 */
import { router } from 'expo-router';
import { act, fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';

import { AppProviders } from '@/app-shell/AppProviders';
import { ToastProvider } from '@/design-system/components/feedback/Toast';
import type { Locale } from '@/localization/locales';
import { createMemoryBackend, createPreferenceStore } from '@/preferences/preference-store';
import type { ApiResult } from '@/services/api/client/api-client';
import type { HospitalContextMetadataResponse } from '@/services/api/contracts';
import { SessionController } from '@/session/session-controller';
import { SessionProvider } from '@/session/SessionProvider';

import { IT, NU, type ServiceActor, type ServicesBackend } from './services-backend';
import { createMockAuth, createMockIdentity, okResult } from './session-doubles';

/** The route modules (loaded lazily, after the caller's jest.mock calls). */
export function nutritionRoutes() {
  /* eslint-disable @typescript-eslint/no-require-imports -- route modules are loaded after the caller's mocks */
  return {
    'sign-in': require('@/app/sign-in').default,
    session: require('@/app/session').default,
    'select-hospital': require('@/app/select-hospital').default,
    '+not-found': require('@/app/+not-found').default,
    '(app)/_layout': require('@/app/(app)/_layout').default,
    '(app)/index': require('@/app/(app)/index').default,
    '(app)/workspace/[area]': require('@/app/(app)/workspace/[area]').default,
    '(app)/nutrition/index': require('@/app/(app)/nutrition/index').default,
    '(app)/nutrition/create': require('@/app/(app)/nutrition/create').default,
    '(app)/nutrition/context': require('@/app/(app)/nutrition/context').default,
    '(app)/nutrition/catalog': require('@/app/(app)/nutrition/catalog').default,
    '(app)/nutrition/catalog-admin': require('@/app/(app)/nutrition/catalog-admin').default,
    '(app)/nutrition/menu': require('@/app/(app)/nutrition/menu').default,
    '(app)/nutrition/meals/[mealRevisionId]': require('@/app/(app)/nutrition/meals/[mealRevisionId]').default,
    '(app)/nutrition/requests/[requestId]/index': require('@/app/(app)/nutrition/requests/[requestId]/index').default,
    '(app)/nutrition/requests/[requestId]/work': require('@/app/(app)/nutrition/requests/[requestId]/work').default,
    '(app)/nutrition/requests/[requestId]/history': require('@/app/(app)/nutrition/requests/[requestId]/history').default,
  };
  /* eslint-enable @typescript-eslint/no-require-imports */
}

export async function openNutrition({ actor, url, backend, locale = 'en' }: { actor: ServiceActor; url: string; backend: ServicesBackend; locale?: Locale }) {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- loaded after the caller's mocks
  const { RootNavigator } = require('@/app/_layout') as typeof import('@/app/_layout');
  backend.setActor(actor);
  const hospitalId = NU.h1;
  const identity = createMockIdentity({
    memberships: [{ hospitalId, membershipId: IT.m1 }],
    permissions: { [hospitalId]: actor.codes[hospitalId] ?? [] },
    overrides: {
      getContextMetadata: async (id: string): Promise<ApiResult<HospitalContextMetadataResponse>> => okResult({ hospital: { hospitalId: id, name: 'Synthetic Services Hospital', timeZone: 'Europe/Berlin' } }),
    },
  });
  const controller = new SessionController({ auth: createMockAuth(), identity, api: backend.client() });
  function Root() {
    return (
      <AppProviders store={createPreferenceStore(createMemoryBackend())} initialTheme="light" initialLocale={locale}>
        <ToastProvider durationMs={60_000}>
          <SessionProvider controller={controller}>
            <RootNavigator />
          </SessionProvider>
        </ToastProvider>
      </AppProviders>
    );
  }
  const app = await renderRouter({ _layout: Root, ...nutritionRoutes() }, { initialUrl: '/' });
  await act(async () => {
    await Promise.resolve();
  });
  await waitFor(() => expect(controller.getState().status).toBe('ready'));
  backend.setActor(actor);
  backend.calls.length = 0;
  if (url !== '/')
    await act(async () => {
      router.push(url as Parameters<typeof router.push>[0]);
    });
  return { app, controller };
}

type Call = ServicesBackend['calls'][number];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const isNutrition = (c: Call) => c.path.includes('/hospitals/nutrition');
export const nuCalls = (b: ServicesBackend) => b.calls.filter(isNutrition);
export const nuPosts = (b: ServicesBackend) => b.calls.filter((c) => c.method === 'POST' && isNutrition(c));
export const postsTo = (b: ServicesBackend, suffix: string) => nuPosts(b).filter((c) => c.path.endsWith(suffix));
export const press = async (testID: string) => fireEvent.press(await screen.findByTestId(testID));
export const type = async (testID: string, text: string) => fireEvent.changeText(await screen.findByTestId(testID), text);
type Node = ReturnType<typeof screen.getByTestId>;
/** The rendered text below a node (every string child, in order). */
export const textOf = (n: Node | string): string => (typeof n === 'string' ? n : n.children.map(textOf).join(''));

/** The single POST to `suffix`: its body, and that it carried an Idempotency-Key. */
export function sentOnce(b: ServicesBackend, suffix: string) {
  const sent = postsTo(b, suffix);
  expect(sent).toHaveLength(1);
  expect(sent[0].headers['Idempotency-Key']).toMatch(UUID);
  return sent[0].body;
}
/** Presses a consequential command, checks nothing was sent before the confirmation, then confirms and waits for ONE send. */
export async function pressConfirmed(backend: ServicesBackend, testID: string, runner: string, suffix: string) {
  const before = postsTo(backend, suffix).length;
  await press(testID);
  expect(await screen.findByTestId(`${runner}-dialog`)).toBeTruthy();
  expect(postsTo(backend, suffix)).toHaveLength(before);
  await press(`${runner}-dialog-confirm`);
  await waitFor(() => expect(postsTo(backend, suffix)).toHaveLength(before + 1));
}
/** Presses a non-consequential command (no dialog) and waits for its single send. */
export async function pressSent(backend: ServicesBackend, testID: string, runner: string, suffix: string) {
  const before = postsTo(backend, suffix).length;
  await press(testID);
  await waitFor(() => expect(postsTo(backend, suffix)).toHaveLength(before + 1));
  expect(screen.queryByTestId(`${runner}-dialog`)).toBeNull();
}
