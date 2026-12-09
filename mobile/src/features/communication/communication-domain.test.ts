import { parseEffectivePermissions } from '@/access/permissions';
import type { HospitalCall } from '@/features/care/api-helpers';
import { createApiClient, type UntypedCall } from '@/services/api/client/api-client';
import { COM_ACTORS, createCommunicationBackend } from '@/test-utils/communication-backend';
import { labOrderTo, readOrder as readLabOrder } from '@/test-utils/laboratory-flow';
import { radOrderTo, readOrder as readRadOrder } from '@/test-utils/radiology-flow';
import { createServicesBackend, LAB_ACTORS, RAD_ACTORS } from '@/test-utils/services-backend';

import { createCommunicationApi } from './communication-api';

const routedDomains = [
  ['Patient', 'service_requests.created', 'WORKFLOW', true],
  ['Nursing', 'coordination.nursing.assigned', 'CLINICAL', true],
  ['Doctor', 'coordination.review.created', 'CLINICAL', true],
  ['Appointment', 'appointment.booking.created', 'OPERATIONS', false],
  ['Cleaning', 'task_assignments.created', 'WORKFLOW', true],
  ['Ambulance', 'ambulance.mission.assigned', 'EMERGENCY', false],
  ['Emergency Dispatch', 'emergency.incoming.offered', 'EMERGENCY', false],
  ['Emergency Team', 'emergency.communication.recorded', 'EMERGENCY', true],
  ['Internal Transport', 'transport.task.assigned', 'OPERATIONS', false],
  ['Equipment and Maintenance', 'task_assignments.created', 'WORKFLOW', true],
  ['Laboratory', 'laboratory.result.released', 'CLINICAL', true],
  ['Radiology', 'radiology.report.released', 'CLINICAL', true],
  ['Pharmacy', 'pharmacy.inventory.batch_restricted', 'CLINICAL', false],
  ['Nutrition', 'nutrition.request.context_changed', 'CLINICAL', true],
] as const;

function createFixtures() {
  const actor = COM_ACTORS.owner;
  const backend = createCommunicationBackend();
  const raw = createApiClient({ baseUrl: 'https://api.hf1.synthetic', getAccessToken: async () => 'synthetic-context', fetch: backend.fetchAs(actor) });
  const call: UntypedCall = (id, options) => (raw.call as unknown as UntypedCall)(id, { ...options, hospitalId: actor.hospitalId });
  const api = createCommunicationApi(call as HospitalCall, () => parseEffectivePermissions(actor.hospitalId, { permissions: [...actor.codes] }));
  return { api, backend, actor };
}

describe('P15 documented cross-domain routing boundaries', () => {
  it.each(routedDomains)('%s: exposes only the approved synthetic projection for %s', async (_domain, kind, category, routed) => {
    const { api, backend, actor } = createFixtures();
    const recipientId = backend.observeEvent(actor, kind);
    const unread = await api('countUnreadNotifications', {});
    expect(unread).toMatchObject({ ok: true, data: { data: { count: routed ? 3 : 2 } } });
    if (routed) {
      expect(recipientId).not.toBeNull();
      if (!recipientId) throw new Error('Missing contract-supported event fixture.');
      expect(await api('readPersonalNotification', { pathParams: { recipientId } })).toMatchObject({ ok: true, data: { data: { category } } });
      expect(await api('traceOwnCommunicationNotification', { pathParams: { recipientId } })).toMatchObject({ ok: true, data: { data: { kind } } });
    } else expect(recipientId).toBeNull();
  });

  it('acknowledges a Laboratory notice without changing the effective clinical order or its pending acknowledgement', async () => {
    const domain = createServicesBackend({ actor: LAB_ACTORS.doctorA });
    const flow = await labOrderTo(domain, 'RELEASED', { acknowledgementRequired: true });
    const before = await readLabOrder(domain, flow.orderId);
    expect(before.pendingRequiredAcknowledgements).toBeGreaterThan(0);
    const { api, backend, actor } = createFixtures();
    const recipientId = backend.observeEvent(actor, 'laboratory.result.released', flow.releaseId ?? undefined);
    if (!recipientId) throw new Error('Missing Laboratory release fixture.');
    expect(await api('acknowledgeNotification', { pathParams: { recipientId }, body: {} })).toMatchObject({ ok: true });
    expect(await readLabOrder(domain, flow.orderId)).toEqual(before);
  });

  it('acknowledges a Radiology notice without a clinical acknowledgement or order closure', async () => {
    const domain = createServicesBackend({ actor: RAD_ACTORS.operatorA });
    const flow = await radOrderTo(domain, 'RELEASED', { important: true });
    const before = await readRadOrder(domain, flow.orderId);
    const { api, backend, actor } = createFixtures();
    const recipientId = backend.observeEvent(actor, 'radiology.report.important_notice', flow.releaseId ?? undefined);
    if (!recipientId) throw new Error('Missing Radiology release fixture.');
    expect(await api('acknowledgeNotification', { pathParams: { recipientId }, body: {} })).toMatchObject({ ok: true });
    expect(await readRadOrder(domain, flow.orderId)).toEqual(before);
  });
});
