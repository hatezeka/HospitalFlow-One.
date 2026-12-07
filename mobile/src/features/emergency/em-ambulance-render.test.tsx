/**
 * P16.07-E rendered flows of the Ambulance screens that the P16.07-A/B UI
 * suites left largely unrendered: workspace home, fleet (vehicle detail and
 * commands, registration, fleet types and equipment requirements), crews
 * and memberships, eligible personnel, own duties, shift activation and
 * vehicle recovery, missions (list, creation, crew commands) and the
 * prehospital screen (encounter, pickup, append-only evidence).
 *
 * End to end through expo-router with the real root navigator, the real
 * session controller, the real `useHospitalApi` wrapper, the REAL typed
 * client and the real screens.
 *
 * MOCKS (labelled): the auth gateway and identity API
 * (src/test-utils/session-doubles.ts) and the Emergency backend
 * (src/test-utils/emergency-backend.ts). Fixtures are set up through the
 * same typed client (emergency-mission-flow.ts). Synthetic identifiers only;
 * not a real backend, not a physical device.
 *
 * Detail screens are opened by in-app navigation once the session is ready
 * (they are never resumed from a launch deep link).
 */
import { router } from 'expo-router';
import { act, fireEvent, renderRouter, screen, waitFor, within } from 'expo-router/testing-library';

import { AppProviders } from '@/app-shell/AppProviders';
import { ToastProvider } from '@/design-system/components/feedback/Toast';
import { createMemoryBackend, createPreferenceStore } from '@/preferences/preference-store';
import type { ApiResult } from '@/services/api/client/api-client';
import type { HospitalContextMetadataResponse } from '@/services/api/contracts';
import { SessionController } from '@/session/session-controller';
import { SessionProvider } from '@/session/SessionProvider';
import { createEmergencyBackend, EM, EM_CODES, type EmActor, type EmergencyBackend } from '@/test-utils/emergency-backend';
import { driveMission, flowKey, MISSION_ACTORS, readyMissionShift } from '@/test-utils/emergency-mission-flow';
import { createMockAuth, createMockIdentity, okResult } from '@/test-utils/session-doubles';

import { createAmbulanceApi, type AmbulanceApi } from '../ambulance/ambulance-api';
import type { HospitalCall } from '../care/api-helpers';

jest.mock('@/session/runtime-services', () => ({ createRuntimeServices: () => ({ ok: false, issues: [] }) }));
jest.mock('@/components/animated-icon', () => ({ AnimatedSplashOverlay: () => null }));

/* eslint-disable @typescript-eslint/no-require-imports -- route modules are loaded after the mocks above */
const { RootNavigator } = require('@/app/_layout') as typeof import('@/app/_layout');
const routes = {
  'sign-in': require('@/app/sign-in').default,
  session: require('@/app/session').default,
  'select-hospital': require('@/app/select-hospital').default,
  '+not-found': require('@/app/+not-found').default,
  '(app)/_layout': require('@/app/(app)/_layout').default,
  '(app)/index': require('@/app/(app)/index').default,
  '(app)/workspace/[area]': require('@/app/(app)/workspace/[area]').default,
  '(app)/ambulance/index': require('@/app/(app)/ambulance/index').default,
  '(app)/ambulance/me': require('@/app/(app)/ambulance/me').default,
  '(app)/ambulance/fleet-types': require('@/app/(app)/ambulance/fleet-types').default,
  '(app)/ambulance/personnel': require('@/app/(app)/ambulance/personnel').default,
  '(app)/ambulance/vehicles/index': require('@/app/(app)/ambulance/vehicles/index').default,
  '(app)/ambulance/vehicles/register': require('@/app/(app)/ambulance/vehicles/register').default,
  '(app)/ambulance/vehicles/[vehicleId]': require('@/app/(app)/ambulance/vehicles/[vehicleId]').default,
  '(app)/ambulance/crews/index': require('@/app/(app)/ambulance/crews/index').default,
  '(app)/ambulance/crews/[crewId]': require('@/app/(app)/ambulance/crews/[crewId]').default,
  '(app)/ambulance/shifts/index': require('@/app/(app)/ambulance/shifts/index').default,
  '(app)/ambulance/shifts/activate': require('@/app/(app)/ambulance/shifts/activate').default,
  '(app)/ambulance/shifts/[shiftId]': require('@/app/(app)/ambulance/shifts/[shiftId]').default,
  '(app)/ambulance/missions/index': require('@/app/(app)/ambulance/missions/index').default,
  '(app)/ambulance/missions/create': require('@/app/(app)/ambulance/missions/create').default,
  '(app)/ambulance/missions/[missionId]/index': require('@/app/(app)/ambulance/missions/[missionId]/index').default,
  '(app)/ambulance/missions/[missionId]/location': require('@/app/(app)/ambulance/missions/[missionId]/location').default,
  '(app)/ambulance/missions/[missionId]/transport': require('@/app/(app)/ambulance/missions/[missionId]/transport').default,
  '(app)/ambulance/missions/[missionId]/patient': require('@/app/(app)/ambulance/missions/[missionId]/patient').default,
  '(app)/ambulance/missions/[missionId]/handover': require('@/app/(app)/ambulance/missions/[missionId]/handover').default,
};
/* eslint-enable @typescript-eslint/no-require-imports */

const FLEET: EmActor = { name: 'fleet', codes: { [EM.h1]: EM_CODES.fleetManager } };
const AVAILABILITY: EmActor = { name: 'availability', codes: { [EM.h1]: EM_CODES.availabilityManager } };
const CREWS: EmActor = { name: 'crews', codes: { [EM.h1]: EM_CODES.crewManager } };
const SHIFTS: EmActor = { name: 'shifts', codes: { [EM.h1]: EM_CODES.shiftManager } };
const CREW_LEAD: EmActor = { name: 'lead', codes: { [EM.h1]: EM_CODES.crewLead }, staffId: EM.clinician1 };
const { lead: LEAD, driver: DRIVER, dispatcher: DISPATCHER } = MISSION_ACTORS;

async function openInApp({ actor, url, backend }: { actor: EmActor; url: string; backend: EmergencyBackend }) {
  backend.setActor(actor);
  const identity = createMockIdentity({
    memberships: [{ hospitalId: EM.h1, membershipId: EM.m1 }],
    permissions: { [EM.h1]: actor.codes[EM.h1] ?? [] },
    overrides: {
      getContextMetadata: async (hospitalId: string): Promise<ApiResult<HospitalContextMetadataResponse>> =>
        okResult({ hospital: { hospitalId, name: 'Synthetic Emergency Hospital', timeZone: 'Europe/Berlin' } }),
    },
  });
  const controller = new SessionController({ auth: createMockAuth(), identity, api: backend.client() });
  function Root() {
    return (
      <AppProviders store={createPreferenceStore(createMemoryBackend())} initialTheme="light" initialLocale="en">
        <ToastProvider durationMs={60_000}>
          <SessionProvider controller={controller}>
            <RootNavigator />
          </SessionProvider>
        </ToastProvider>
      </AppProviders>
    );
  }
  const app = await renderRouter({ _layout: Root, ...routes }, { initialUrl: '/' });
  await act(async () => {
    await Promise.resolve();
  });
  await waitFor(() => expect(controller.getState().status).toBe('ready'));
  backend.calls.length = 0;
  await act(async () => {
    router.push(url as Parameters<typeof router.push>[0]);
  });
  return { app, controller };
}

function ambulanceAs(backend: EmergencyBackend, actor: EmActor): AmbulanceApi {
  const client = backend.client();
  const call = ((op: never, options: object) => {
    backend.setActor(actor);
    return client.call(op, { ...options, hospitalId: EM.h1 } as never);
  }) as unknown as HospitalCall;
  return createAmbulanceApi(call);
}
const data = <T,>(r: ApiResult<T>): T => {
  if (!r.ok) throw new Error(`fixture failed: ${r.kind}`);
  return r.data;
};

const posts = (b: EmergencyBackend, suffix: string) => b.calls.filter((c) => c.method === 'POST' && c.path.endsWith(suffix));

async function choose(selectTestID: string, value: string) {
  await fireEvent.press(await screen.findByTestId(selectTestID));
  await fireEvent.press(await screen.findByTestId(`${selectTestID}-options-${value}`));
}

async function type(testID: string, text: string) {
  await fireEvent.changeText(await screen.findByTestId(testID), text);
}

// ---------------------------------------------------------------- home

describe('workspace home offers only the screens the codes open', () => {
  it('a fleet manager gets vehicles, registration and fleet types, but no crew, own-duty or mission screens, and the links navigate', async () => {
    const backend = createEmergencyBackend({ actor: FLEET });
    await openInApp({ actor: FLEET, url: '/ambulance', backend });
    expect(await screen.findByTestId('screen-ambulance-home')).toBeTruthy();
    for (const id of ['ambulance-link-vehicles', 'ambulance-link-register', 'ambulance-link-types', 'ambulance-link-shifts']) expect(screen.getByTestId(id)).toBeTruthy();
    for (const id of ['ambulance-link-crews', 'ambulance-link-personnel', 'ambulance-link-me', 'ambulance-link-missions', 'ambulance-link-create-mission', 'ambulance-link-activate']) expect(screen.queryByTestId(id)).toBeNull();
    expect(screen.getByTestId('ambulance-perspectives')).toHaveTextContent(/fleet/i);
    await fireEvent.press(screen.getByTestId('ambulance-link-types'));
    expect(await screen.findByTestId('screen-ambulance-types')).toBeTruthy();
  });

  it('a mission crew member gets own duties and missions, and no fleet administration', async () => {
    const backend = createEmergencyBackend({ actor: LEAD });
    await openInApp({ actor: LEAD, url: '/ambulance', backend });
    expect(await screen.findByTestId('ambulance-link-me')).toBeTruthy();
    expect(screen.getByTestId('ambulance-link-missions')).toBeTruthy();
    expect(screen.queryByTestId('ambulance-link-register')).toBeNull();
    expect(screen.queryByTestId('ambulance-link-create-mission')).toBeNull();
    await fireEvent.press(screen.getByTestId('ambulance-link-missions'));
    expect(await screen.findByTestId('screen-ambulance-missions')).toBeTruthy();
  });
});

// ---------------------------------------------------------------- fleet

describe('vehicle detail and administrative commands', () => {
  it('the fleet manager confirms maintenance before anything is sent; the card shows what the server returns, and the history grows', async () => {
    const backend = createEmergencyBackend({ actor: FLEET });
    await openInApp({ actor: FLEET, url: '/ambulance/vehicles', backend });
    await fireEvent.press(await screen.findByTestId('ambulance-vehicle-AMB-01'));
    expect(await screen.findByTestId('ambulance-vehicle-card')).toHaveTextContent(/Off duty/i);
    expect(await screen.findByTestId(`ambulance-event-${backend.state.vehicles.get(EM.vehicle1)!.events[0].eventId}`)).toBeTruthy();
    // Off duty: maintenance and retirement are offered; restrictions need another code.
    expect(screen.getByTestId('ambulance-cmd-enterMaintenance')).toBeTruthy();
    expect(screen.getByTestId('ambulance-cmd-retire')).toBeTruthy();
    expect(screen.queryByTestId('ambulance-cmd-restrictUnavailable')).toBeNull();
    await fireEvent.press(screen.getByTestId('ambulance-cmd-enterMaintenance'));
    expect(await screen.findByTestId('ambulance-vehicle-actions-dialog')).toBeTruthy();
    expect(posts(backend, '/maintenance')).toEqual([]);
    await fireEvent.press(screen.getByTestId('ambulance-vehicle-actions-dialog-confirm'));
    await waitFor(() => expect(backend.state.vehicles.get(EM.vehicle1)!.availability).toBe('MAINTENANCE'));
    expect(posts(backend, '/maintenance')).toHaveLength(1);
    expect(posts(backend, '/maintenance')[0].body).toMatchObject({ state: 'MAINTENANCE', version: 1 });
    await waitFor(() => expect(screen.getByTestId('ambulance-vehicle-card')).toHaveTextContent(/Maintenance/i));
    expect(await screen.findByTestId('ambulance-cmd-leaveMaintenance')).toBeTruthy();
    expect(screen.queryByTestId('ambulance-cmd-retire')).toBeNull();
    await waitFor(() => expect(within(screen.getByTestId('ambulance-vehicle-history')).getAllByText(/./).length).toBeGreaterThan(1));
    expect(backend.state.vehicles.get(EM.vehicle1)!.events.length).toBe(2);
  });

  it('an availability manager is offered no command on an off-duty vehicle (restrictions only apply on duty)', async () => {
    const backend = createEmergencyBackend({ actor: AVAILABILITY });
    await openInApp({ actor: AVAILABILITY, url: '/ambulance/vehicles', backend });
    await fireEvent.press(await screen.findByTestId('ambulance-vehicle-AMB-02'));
    expect(await screen.findByTestId('ambulance-vehicle-no-commands')).toBeTruthy();
    expect(screen.getByTestId('ambulance-vehicle-states-note')).toBeTruthy();
  });

  it('an availability manager requires an inspection of an on-duty vehicle only after confirmation', async () => {
    const backend = createEmergencyBackend({ actor: DISPATCHER });
    await readyMissionShift(backend);
    expect(backend.state.vehicles.get(EM.vehicle1)!.availability).toBe('AVAILABLE');
    await openInApp({ actor: AVAILABILITY, url: '/ambulance/vehicles', backend });
    await fireEvent.press(await screen.findByTestId('ambulance-vehicle-AMB-01'));
    expect(await screen.findByTestId('ambulance-cmd-requireInspection')).toBeTruthy();
    expect(screen.getByTestId('ambulance-cmd-restrictUnavailable')).toBeTruthy();
    expect(screen.queryByTestId('ambulance-cmd-enterMaintenance')).toBeNull();
    await fireEvent.press(screen.getByTestId('ambulance-cmd-requireInspection'));
    expect(posts(backend, '/restriction')).toEqual([]);
    await fireEvent.press(await screen.findByTestId('ambulance-vehicle-actions-dialog-confirm'));
    await waitFor(() => expect(backend.state.vehicles.get(EM.vehicle1)!.availability).toBe('INSPECTION_REQUIRED'));
    await waitFor(() => expect(screen.getByTestId('ambulance-vehicle-card')).toHaveTextContent(/Inspection required/i));
  });

  it('shows the error state of the vehicle read with retry', async () => {
    const backend = createEmergencyBackend({ actor: FLEET });
    await openInApp({ actor: FLEET, url: '/ambulance/vehicles', backend });
    backend.fault((r) => r.method === 'GET' && r.path.endsWith(`/vehicles/${EM.vehicle1}`), () => ({ status: 500, body: { error: { code: 'INTERNAL_ERROR', message: 'synthetic', requestId: 'synthetic-2' } } }));
    await fireEvent.press(await screen.findByTestId('ambulance-vehicle-AMB-01'));
    await fireEvent.press(await screen.findByText('Try again'));
    expect(await screen.findByTestId('ambulance-vehicle-card')).toBeTruthy();
  });
});

describe('vehicle registration, fleet types and equipment requirements', () => {
  it('registers a vehicle with the type, code and label the user chose; nothing is sent before the form is valid', async () => {
    const backend = createEmergencyBackend({ actor: FLEET });
    await openInApp({ actor: FLEET, url: '/ambulance/vehicles/register', backend });
    expect(await screen.findByTestId('ambulance-register-form')).toBeTruthy();
    await choose('ambulance-register-type', EM.typeAls);
    await type('ambulance-register-code', 'amb-09');
    expect(screen.queryByTestId('ambulance-register-submit')).toBeNull();
    await type('ambulance-register-label', 'Synthetic unit nine');
    await fireEvent.press(await screen.findByTestId('ambulance-register-submit'));
    await waitFor(() => expect([...backend.state.vehicles.values()].some((v) => v.code === 'AMB-09')).toBe(true));
    const v = [...backend.state.vehicles.values()].find((x) => x.code === 'AMB-09')!;
    expect(v).toMatchObject({ typeId: EM.typeAls, label: 'Synthetic unit nine', availability: 'OFF_DUTY' });
    expect(posts(backend, '/vehicles')[0].body).toEqual({ code: 'AMB-09', label: 'Synthetic unit nine', typeId: EM.typeAls });
  });

  it('lists fleet types, creates one and adds an equipment requirement (switched to optional) to a selected type', async () => {
    const backend = createEmergencyBackend({ actor: FLEET });
    await openInApp({ actor: FLEET, url: '/ambulance/fleet-types', backend });
    expect(await screen.findByTestId('ambulance-type-ALS')).toBeTruthy();
    expect(screen.queryByTestId('ambulance-type-BLS')).toBeNull();
    expect(screen.queryByTestId('ambulance-requirement-form')).toBeNull();
    await type('ambulance-type-code', 'NEO');
    await type('ambulance-type-label', 'Synthetic neonatal type');
    await fireEvent.press(await screen.findByTestId('ambulance-type-create'));
    expect(await screen.findByTestId('ambulance-type-NEO')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('ambulance-type-ALS'));
    expect(await screen.findByTestId('ambulance-requirement-form')).toBeTruthy();
    await type('ambulance-requirement-code', 'SUCTION');
    await type('ambulance-requirement-label', 'Suction unit');
    await fireEvent.press(screen.getByTestId('ambulance-requirement-mandatory'));
    await fireEvent.press(await screen.findByTestId('ambulance-requirement-create'));
    await waitFor(() => expect([...backend.state.requirements.values()].some((r) => r.code === 'SUCTION')).toBe(true));
    expect([...backend.state.requirements.values()].find((r) => r.code === 'SUCTION')).toMatchObject({ typeId: EM.typeAls, mandatory: false });
  });

  it('shows the empty state of retired fleet types', async () => {
    const backend = createEmergencyBackend({ actor: FLEET });
    await openInApp({ actor: FLEET, url: '/ambulance/fleet-types', backend });
    expect(await screen.findByTestId('ambulance-type-ALS')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('ambulance-types-state-RETIRED'));
    expect(await screen.findByTestId('ambulance-types-empty')).toBeTruthy();
  });
});

// ---------------------------------------------------------------- crews

describe('crews and memberships', () => {
  it('registers a crew, composes it from eligible personnel and shows the server-evaluated eligibility', async () => {
    const backend = createEmergencyBackend({ actor: CREWS });
    await openInApp({ actor: CREWS, url: '/ambulance/crews', backend });
    expect(await screen.findByTestId('ambulance-crews-empty')).toBeTruthy();
    await type('ambulance-crew-code', 'CREW-R1');
    await type('ambulance-crew-label', 'Synthetic render crew');
    await fireEvent.press(await screen.findByTestId('ambulance-crew-create'));
    await fireEvent.press(await screen.findByTestId('ambulance-crew-CREW-R1'));
    expect(await screen.findByTestId('ambulance-crew-card')).toHaveTextContent(/CREW-R1/);
    expect(await screen.findByTestId('ambulance-members-empty')).toBeTruthy();

    // Clinician lead: only eligible clinicians are offered; the lead switch is explicit.
    await fireEvent.press(await screen.findByTestId('ambulance-membership-staff'));
    expect(await screen.findByTestId(`ambulance-membership-staff-options-${EM.clinician1}`)).toBeTruthy();
    expect(screen.queryByTestId(`ambulance-membership-staff-options-${EM.driver1}`)).toBeNull();
    await fireEvent.press(screen.getByTestId(`ambulance-membership-staff-options-${EM.clinician1}`));
    await fireEvent.press(screen.getByTestId('ambulance-membership-lead'));
    await fireEvent.press(await screen.findByTestId('ambulance-cmd-assign'));
    expect(await screen.findByTestId('ambulance-member-CLN-01')).toBeTruthy();
    expect(posts(backend, '/members')[0].body).toMatchObject({ action: 'ASSIGN', duty: 'CLINICIAN', staffId: EM.clinician1, lead: true });

    // Driver: never a lead, said so on screen.
    await fireEvent.press(await screen.findByTestId('ambulance-membership-duty-DRIVER'));
    expect(screen.getByTestId('ambulance-membership-driver-no-lead')).toBeTruthy();
    expect(screen.queryByTestId('ambulance-membership-lead')).toBeNull();
    await choose('ambulance-membership-staff', EM.driver1);
    await fireEvent.press(await screen.findByTestId('ambulance-cmd-assign'));
    expect(await screen.findByTestId('ambulance-member-DRV-01')).toBeTruthy();
    expect(posts(backend, '/members')[1].body).toMatchObject({ action: 'ASSIGN', duty: 'DRIVER', staffId: EM.driver1, lead: false });
    // The crew card reflects the server's eligibility evaluation (driver + clinician lead).
    await waitFor(() => expect(screen.getByTestId('ambulance-crew-card')).toHaveTextContent(/CLN-01/));
  });

  it('removing a member and retiring the crew both need a confirmation; the ended membership stays listed', async () => {
    const backend = createEmergencyBackend({ actor: CREWS });
    await openInApp({ actor: CREWS, url: '/ambulance/crews', backend });
    await type('ambulance-crew-code', 'CREW-R2');
    await type('ambulance-crew-label', 'Synthetic crew two');
    await fireEvent.press(await screen.findByTestId('ambulance-crew-create'));
    await fireEvent.press(await screen.findByTestId('ambulance-crew-CREW-R2'));
    await choose('ambulance-membership-staff', EM.clinician2);
    await fireEvent.press(await screen.findByTestId('ambulance-cmd-assign'));
    expect(await screen.findByTestId('ambulance-member-CLN-02')).toBeTruthy();

    await fireEvent.press(await screen.findByTestId('ambulance-membership-change-remove'));
    await choose('ambulance-membership-member', EM.clinician2);
    await fireEvent.press(await screen.findByTestId('ambulance-cmd-remove'));
    expect(posts(backend, '/members')).toHaveLength(1);
    await fireEvent.press(await screen.findByTestId('ambulance-membership-actions-dialog-confirm'));
    await waitFor(() => expect(posts(backend, '/members')).toHaveLength(2));
    expect(posts(backend, '/members')[1].body).toEqual({ action: 'REMOVE', staffId: EM.clinician2 });
    expect(await screen.findByTestId('ambulance-members-empty')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('ambulance-members-state-HISTORY'));
    expect(await screen.findByTestId('ambulance-member-CLN-02-ended')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('ambulance-cmd-retireCrew'));
    expect(posts(backend, '/retire')).toEqual([]);
    await fireEvent.press(await screen.findByTestId('ambulance-crew-retire-dialog-confirm'));
    await waitFor(() => expect([...backend.state.crews.values()][0].retiredAt).not.toBeNull());
    await waitFor(() => expect(screen.queryByTestId('ambulance-membership-form')).toBeNull());
    expect(screen.queryByTestId('ambulance-cmd-retireCrew')).toBeNull();
  });

  it('lists eligible personnel with their duties and filters by duty', async () => {
    const backend = createEmergencyBackend({ actor: CREWS });
    await openInApp({ actor: CREWS, url: '/ambulance/personnel', backend });
    expect(await screen.findByTestId('ambulance-personnel-DRV-01')).toBeTruthy();
    expect(screen.getByTestId('ambulance-personnel-CLN-03')).toHaveTextContent(/Driver.*Clinician|Clinician.*Driver/i);
    await choose('ambulance-personnel-duty', 'CLINICIAN');
    await waitFor(() => expect(screen.queryByTestId('ambulance-personnel-DRV-01')).toBeNull());
    expect(await screen.findByTestId('ambulance-personnel-CLN-01')).toBeTruthy();
  });
});

// ---------------------------------------------------------------- own duties and shifts

describe('own duties and shifts', () => {
  it('a crew lead sees the role derived from the server membership rows and opens the current shift', async () => {
    const backend = createEmergencyBackend({ actor: DISPATCHER });
    const { shiftId } = await readyMissionShift(backend);
    await openInApp({ actor: CREW_LEAD, url: '/ambulance/me', backend });
    expect(await screen.findByTestId('ambulance-me-card')).toHaveTextContent(/CLN-01/);
    expect(await screen.findByTestId('ambulance-me-role')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('ambulance-me-open-shift'));
    expect(await screen.findByTestId('ambulance-shift-card')).toBeTruthy();
    expect(backend.calls.some((c) => c.method === 'GET' && c.path.endsWith(`/shifts/${shiftId}`))).toBe(true);
  });

  it('a member without a personnel record sees the not-found notice, not an invented duty', async () => {
    const backend = createEmergencyBackend({ actor: CREW_LEAD });
    const actor: EmActor = { name: 'unlinked', codes: { [EM.h1]: EM_CODES.crewMember } };
    await openInApp({ actor, url: '/ambulance/me', backend });
    expect(await screen.findByTestId('ambulance-me-none')).toBeTruthy();
  });

  it('activates a shift from an eligible crew and an off-duty vehicle; an ineligible crew is counted, never offered', async () => {
    const backend = createEmergencyBackend({ actor: SHIFTS });
    const crews = ambulanceAs(backend, CREWS);
    const eligible = data(await crews.run({ kind: 'registerCrew', code: 'CREW-S1', label: 'Synthetic shift crew' }, flowKey())).id;
    data(await crews.run({ kind: 'assignDriver', crewId: eligible, staffId: EM.driver2 }, flowKey()));
    data(await crews.run({ kind: 'assignClinician', crewId: eligible, staffId: EM.clinician2, lead: true }, flowKey()));
    const empty = data(await crews.run({ kind: 'registerCrew', code: 'CREW-S2', label: 'Synthetic empty crew' }, flowKey())).id;
    await openInApp({ actor: SHIFTS, url: '/ambulance/shifts/activate', backend });
    expect(await screen.findByTestId('ambulance-activate-ineligible')).toBeTruthy();
    await fireEvent.press(await screen.findByTestId('ambulance-activate-crew'));
    expect(screen.queryByTestId(`ambulance-activate-crew-options-${empty}`)).toBeNull();
    await fireEvent.press(await screen.findByTestId(`ambulance-activate-crew-options-${eligible}`));
    expect(screen.queryByTestId('ambulance-activate-submit')).toBeNull();
    await choose('ambulance-activate-vehicle', EM.vehicle2);
    await fireEvent.press(await screen.findByTestId('ambulance-activate-submit'));
    expect(await screen.findByTestId('ambulance-shift-card')).toBeTruthy();
    const shift = [...backend.state.shifts.values()].find((s) => s.crewId === eligible)!;
    expect(shift).toMatchObject({ vehicleId: EM.vehicle2, closedAt: null });
    // Activation is not readiness: the server holds the vehicle for inspection.
    expect(await screen.findByTestId('ambulance-shift-vehicle-availability')).toHaveTextContent(/Inspection required/i);
    await act(async () => {
      router.push('/ambulance/shifts');
    });
    expect(await screen.findByTestId(`ambulance-shift-${shift.shiftId}`)).toBeTruthy();
    await fireEvent.press(screen.getByTestId('ambulance-shifts-state-CLOSED'));
    expect(await screen.findByTestId('ambulance-shifts-empty')).toBeTruthy();
  });
});

// ---------------------------------------------------------------- vehicle recovery (MOB-EM-16)

describe('vehicle recovery after mission completion', () => {
  it('the vehicle stays in recovery until the recovery inspection AND the explicit confirmation; then the server makes it available', async () => {
    const backend = createEmergencyBackend({ actor: DISPATCHER });
    const { shiftId } = await readyMissionShift(backend);
    await driveMission(backend, shiftId, 'COMPLETED');
    expect(backend.state.vehicles.get(EM.vehicle1)!.availability).toBe('RECOVERY_REQUIRED');
    await openInApp({ actor: CREW_LEAD, url: `/ambulance/shifts/${shiftId}`, backend });
    expect(await screen.findByTestId('ambulance-recovery-card')).toBeTruthy();
    expect(await screen.findByTestId('ambulance-recovery-not-ready')).toBeTruthy();
    expect(screen.queryByTestId('ambulance-cmd-confirmRecovery')).toBeNull();
    for (const code of ['DEFIB', 'OXYGEN', 'SPLINT']) await fireEvent.press(await screen.findByTestId(`ambulance-recovery-inspection-item-${code}-PASS`));
    // Attestations are explicit: nothing is pre-checked.
    expect(screen.getByTestId('ambulance-recovery-inspection-cleaned').props.accessibilityState).toMatchObject({ checked: false });
    await fireEvent.press(screen.getByTestId('ambulance-recovery-inspection-cleaned'));
    await fireEvent.press(screen.getByTestId('ambulance-recovery-inspection-restocked'));
    await fireEvent.press(await screen.findByTestId('ambulance-recovery-inspection-submit'));
    // The inspection alone changes nothing: the vehicle is still in recovery.
    const confirm = await screen.findByTestId('ambulance-cmd-confirmRecovery');
    expect(backend.state.vehicles.get(EM.vehicle1)!.availability).toBe('RECOVERY_REQUIRED');
    await fireEvent.press(confirm);
    expect(posts(backend, '/recovery/confirm')).toEqual([]);
    await fireEvent.press(await screen.findByTestId('ambulance-recovery-actions-dialog-confirm'));
    await waitFor(() => expect(backend.state.vehicles.get(EM.vehicle1)!.availability).toBe('AVAILABLE'));
  });
});

// ---------------------------------------------------------------- missions

async function missionFixture(until: Parameters<typeof driveMission>[2], reference?: string) {
  const backend = createEmergencyBackend({ actor: DISPATCHER });
  const { shiftId } = await readyMissionShift(backend);
  const missionId = await driveMission(backend, shiftId, until, { reference });
  return { backend, shiftId, missionId };
}

describe('missions list, creation and crew commands', () => {
  it('lists current missions, past ones behind the filter, and the empty state of a status without missions', async () => {
    const { backend, shiftId } = await missionFixture('COMPLETED', 'MSN-DONE');
    // Recovery, then a second (current) mission on the same shift.
    const lead = ambulanceAs(backend, CREW_LEAD);
    const version = data(await lead.recovery(shiftId)).version;
    const checks = { [EM.reqDefib]: 'PASS', [EM.reqOxygen]: 'PASS', [EM.reqSplint]: 'PASS' } as const;
    data(await lead.run({ kind: 'recordRecoveryInspection', shiftId, version, cleaned: true, restocked: true, checks }, flowKey()));
    data(await lead.run({ kind: 'confirmRecovery', shiftId, version: data(await lead.recovery(shiftId)).version }, flowKey()));
    await driveMission(backend, shiftId, 'ASSIGNED', { reference: 'MSN-NOW' });
    await openInApp({ actor: DISPATCHER, url: '/ambulance/missions', backend });
    expect(await screen.findByTestId('ambulance-mission-MSN-NOW')).toHaveTextContent(/AMB-01/);
    expect(screen.queryByTestId('ambulance-mission-MSN-DONE')).toBeNull();
    await fireEvent.press(screen.getByTestId('ambulance-missions-current-false'));
    expect(await screen.findByTestId('ambulance-mission-MSN-DONE')).toBeTruthy();
    await choose('ambulance-missions-status', 'CANCELLED');
    expect(await screen.findByTestId('ambulance-missions-empty')).toBeTruthy();
  });

  it('creation offers only shifts the server evaluated available, names the others, and asks for confirmation', async () => {
    const backend = createEmergencyBackend({ actor: DISPATCHER });
    const { shiftId } = await readyMissionShift(backend);
    // A second shift whose vehicle still waits for inspection.
    const crews = ambulanceAs(backend, CREWS);
    const crewId = data(await crews.run({ kind: 'registerCrew', code: 'CREW-NR', label: 'Synthetic crew' }, flowKey())).id;
    data(await crews.run({ kind: 'assignDriver', crewId, staffId: EM.driver2 }, flowKey()));
    data(await crews.run({ kind: 'assignClinician', crewId, staffId: EM.clinician2, lead: true }, flowKey()));
    const shifts = ambulanceAs(backend, SHIFTS);
    const other = data(await shifts.run({ kind: 'activateShift', vehicleId: EM.vehicle2, crewId, version: data(await shifts.vehicle(EM.vehicle2)).version }, flowKey())).id;

    await openInApp({ actor: DISPATCHER, url: '/ambulance', backend });
    await fireEvent.press(await screen.findByTestId('ambulance-link-create-mission'));
    expect(await screen.findByTestId('ambulance-create-mission-shift-not-ready')).toHaveTextContent(/AMB-02/);
    await fireEvent.press(screen.getByTestId('ambulance-create-mission-shift'));
    expect(screen.queryByTestId(`ambulance-create-mission-shift-options-${other}`)).toBeNull();
    await fireEvent.press(await screen.findByTestId(`ambulance-create-mission-shift-options-${shiftId}`));
    await type('ambulance-create-mission-reference', 'msn-r1');
    await fireEvent.press(await screen.findByTestId('ambulance-create-mission-submit'));
    expect(posts(backend, '/missions')).toEqual([]);
    await fireEvent.press(await screen.findByTestId('ambulance-create-mission-actions-dialog-confirm'));
    expect(await screen.findByTestId('ambulance-mission-card')).toHaveTextContent(/MSN-R1/);
    expect(posts(backend, '/missions')[0].body).toEqual({ shiftId, reference: 'MSN-R1' });
    // The dispatch owner may reassign or cancel; crew commands are not offered.
    expect(await screen.findByTestId('ambulance-mission-cmd-cancel')).toBeTruthy();
    expect(screen.queryByTestId('ambulance-mission-cmd-accept')).toBeNull();
    expect(await screen.findByTestId('ambulance-mission-timeline')).toBeTruthy();
  });

  it('the dispatch owner cancels with the reason the user picked, after confirmation; the mission closes as the server says', async () => {
    const { backend, missionId } = await missionFixture('ASSIGNED', 'MSN-CXL');
    await openInApp({ actor: DISPATCHER, url: '/ambulance/missions', backend });
    await fireEvent.press(await screen.findByTestId('ambulance-mission-MSN-CXL'));
    await fireEvent.press(await screen.findByTestId('ambulance-mission-cancel-reason-RESOURCE_UNAVAILABLE'));
    await fireEvent.press(screen.getByTestId('ambulance-mission-cmd-cancel'));
    expect(posts(backend, '/cancel')).toEqual([]);
    await fireEvent.press(await screen.findByTestId('ambulance-mission-actions-dialog-confirm'));
    await waitFor(() => expect(backend.state.missions.get(missionId)!.status).toBe('CANCELLED'));
    expect(posts(backend, '/cancel')[0].body).toMatchObject({ reason: 'RESOURCE_UNAVAILABLE' });
    await waitFor(() => expect(screen.getByTestId('ambulance-mission-card')).toHaveTextContent(/Cancelled/i));
    await waitFor(() => expect(screen.queryByTestId('ambulance-mission-cmd-cancel')).toBeNull());
    expect(screen.queryByTestId('ambulance-mission-cmd-reassign')).toBeNull();
  });

  it('only the crew lead may decline; the decline carries the chosen reason and is confirmed first', async () => {
    const { backend, missionId } = await missionFixture('ASSIGNED', 'MSN-DCL');
    await openInApp({ actor: LEAD, url: '/ambulance/missions', backend });
    await fireEvent.press(await screen.findByTestId('ambulance-mission-MSN-DCL'));
    expect(await screen.findByTestId('ambulance-mission-cmd-accept')).toBeTruthy();
    expect(screen.queryByTestId('ambulance-mission-cmd-cancel')).toBeNull();
    await fireEvent.press(screen.getByTestId('ambulance-mission-decline-reason-RESOURCE_UNAVAILABLE'));
    await fireEvent.press(screen.getByTestId('ambulance-mission-cmd-decline'));
    expect(posts(backend, '/decline')).toEqual([]);
    await fireEvent.press(await screen.findByTestId('ambulance-mission-actions-dialog-confirm'));
    await waitFor(() => expect(backend.state.missions.get(missionId)!.status).toBe('DECLINED'));
    expect(posts(backend, '/decline')[0].body).toMatchObject({ reason: 'RESOURCE_UNAVAILABLE' });
  });

  it('the driver of the crew sees the mission but no lead-only command, and is told so', async () => {
    const { backend } = await missionFixture('ASSIGNED', 'MSN-DRV');
    await openInApp({ actor: DRIVER, url: '/ambulance/missions', backend });
    await fireEvent.press(await screen.findByTestId('ambulance-mission-MSN-DRV'));
    expect(await screen.findByTestId('ambulance-mission-lead-only')).toBeTruthy();
    expect(screen.queryByTestId('ambulance-mission-cmd-accept')).toBeNull();
    expect(screen.queryByTestId('ambulance-mission-link-patient')).toBeNull();
  });
});

// ---------------------------------------------------------------- prehospital (MOB-EM-06)

describe('encounter, pickup and append-only prehospital evidence', () => {
  it('registers an authorized patient by identifier after confirmation, then pickup is crew custody only', async () => {
    const { backend, missionId } = await missionFixture('AT_SCENE', 'MSN-PAT');
    await openInApp({ actor: LEAD, url: '/ambulance/missions', backend });
    await fireEvent.press(await screen.findByTestId('ambulance-mission-MSN-PAT'));
    await fireEvent.press(await screen.findByTestId('ambulance-mission-link-patient'));
    expect(await screen.findByTestId('ambulance-encounter-none')).toBeTruthy();
    expect(screen.queryByTestId('ambulance-pickup')).toBeNull();
    await type('ambulance-encounter-patient', 'not-an-id');
    expect(screen.queryByTestId('ambulance-cmd-registerEncounter')).toBeNull();
    await type('ambulance-encounter-patient', EM.patient1);
    await fireEvent.press(await screen.findByTestId('ambulance-cmd-registerEncounter'));
    expect(posts(backend, '/patient-encounter')).toEqual([]);
    await fireEvent.press(await screen.findByTestId('ambulance-register-encounter-actions-dialog-confirm'));
    expect(await screen.findByTestId('ambulance-encounter-card')).toBeTruthy();
    expect(posts(backend, '/patient-encounter')[0].body).toMatchObject({ patientId: EM.patient1 });

    expect(await screen.findByTestId('ambulance-pickup-custody')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('ambulance-cmd-pickUp'));
    expect(posts(backend, '/pickup')).toEqual([]);
    await fireEvent.press(await screen.findByTestId('ambulance-pickup-actions-dialog-confirm'));
    await waitFor(() => expect(backend.state.missions.get(missionId)!.custody).toBe('IN_AMBULANCE_CUSTODY'));
    // Custody is not clinical responsibility: nothing was transferred.
    const m = backend.state.missions.get(missionId)!;
    expect(m.transferredAt).toBeNull();
    expect(m.handover).toBeNull();
    await waitFor(() => expect(screen.queryByTestId('ambulance-pickup')).toBeNull());
  });

  it('an explicitly unverified identity is registered without a patient identifier', async () => {
    const { backend } = await missionFixture('AT_SCENE', 'MSN-UNV');
    await openInApp({ actor: LEAD, url: '/ambulance/missions', backend });
    await fireEvent.press(await screen.findByTestId('ambulance-mission-MSN-UNV'));
    await fireEvent.press(await screen.findByTestId('ambulance-mission-link-patient'));
    await fireEvent.press(await screen.findByTestId('ambulance-encounter-mode-unverified'));
    expect(screen.getByTestId('ambulance-encounter-unverified-note')).toBeTruthy();
    expect(screen.queryByTestId('ambulance-encounter-patient')).toBeNull();
    await fireEvent.press(await screen.findByTestId('ambulance-cmd-registerEncounter'));
    await fireEvent.press(await screen.findByTestId('ambulance-register-encounter-actions-dialog-confirm'));
    await waitFor(() => expect(posts(backend, '/patient-encounter')).toHaveLength(1));
    expect(posts(backend, '/patient-encounter')[0].body).toMatchObject({ patientId: null });
  });

  it('evidence is appended: a correction adds a row that supersedes the original, which stays listed', async () => {
    const { backend, missionId } = await missionFixture('PICKED_UP', 'MSN-EVD');
    await openInApp({ actor: LEAD, url: '/ambulance/missions', backend });
    await fireEvent.press(await screen.findByTestId('ambulance-mission-MSN-EVD'));
    await fireEvent.press(await screen.findByTestId('ambulance-mission-link-patient'));
    expect(await screen.findByTestId('ambulance-evidence-empty')).toBeTruthy();
    await type('ambulance-evidence-minutes', '5');
    expect(await screen.findByTestId('ambulance-evidence-occurred')).toBeTruthy();
    await fireEvent.press(await screen.findByTestId('ambulance-evidence-submit'));
    await waitFor(() => expect(backend.state.missions.get(missionId)!.evidence).toHaveLength(1));
    const original = backend.state.missions.get(missionId)!.evidence[0];
    expect(await screen.findByTestId(`ambulance-evidence-${original.evidenceId}`)).toHaveTextContent(/Effective/i);

    await fireEvent.press(await screen.findByTestId('ambulance-evidence-mode-correct'));
    expect(screen.queryByTestId('ambulance-evidence-submit')).toBeNull();
    await choose('ambulance-evidence-target', original.evidenceId);
    await fireEvent.press(await screen.findByTestId('ambulance-evidence-submit'));
    await waitFor(() => expect(backend.state.missions.get(missionId)!.evidence).toHaveLength(2));
    const correction = backend.state.missions.get(missionId)!.evidence[1];
    expect(posts(backend, '/assessments')[1].body).toMatchObject({ supersedesId: original.evidenceId, retracted: false });
    expect(await screen.findByTestId(`ambulance-evidence-${correction.evidenceId}`)).toHaveTextContent(/Effective/i);
    await waitFor(() => expect(screen.getByTestId(`ambulance-evidence-${original.evidenceId}`)).toHaveTextContent(/Superseded/i));
  });
});
