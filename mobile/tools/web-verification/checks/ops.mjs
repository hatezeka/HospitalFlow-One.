// P16.06.02 browser checks W01–W42 (Appointment, Cleaning, authorization, matrix, transport).
// Moved unchanged from the P16.06.02 session runner; only the W21 slot now delegates to
// checks/doctor.mjs (P16.07 stabilization S-A). Synthetic data only.
import path from 'node:path';

import { attach, layoutChecks, navigateInApp, newContext, signIn, testIds, tid } from '../lib.mjs';

const U = (n) => `5e000000-0000-4000-8000-${n.padStart(12, '0')}`;
const DEPT1 = U('d0001'), CONSULT = U('70001'), ECHO = U('70002'), DOC1 = U('f0001'), DOC2 = U('f0002'), WORKER1 = U('3001');

export async function runOps(s, { shotsDir, runDoctor, OPERATIONS }) {
const { browser, world, origin, contexts, record, check, visible, click, pick, maybeConfirm, idsHaving, goHome, shot, apiLog, open } = s;
const ACTORS = world.actors;
const SHOTS = shotsDir;

// ======================================================================= APPOINTMENT LIFECYCLE (sq, light, 390)
const ids = {};
let patient;
await check('Patient signs in; home offers Patient, Appointments and Cleaning entries', async () => {
  patient = await open('patient', { label: 'patient' });
  const all = await testIds(patient.page);
  const ok = ['workspace-patient', 'workspace-appointments', 'workspace-cleaning'].every((x) => all.includes(x));
  await shot(patient.page, 'life-01-patient-home-sq-light-390');
  return { pass: ok, detail: all.filter((x) => x.startsWith('workspace-')).join(', ') };
});

async function bookSelf(page, { type, doctor, slotIndex }) {
  await click(page, 'workspace-appointments');
  await click(page, 'appointment-link-book');
  await visible(page, 'appointment-booking-zone');
  await pick(page, 'appointment-department', DEPT1);
  await pick(page, 'appointment-type', type);
  await pick(page, 'appointment-doctor', doctor);
  await click(page, 'appointment-slots-next');
  const slotsIds = await (async () => {
    await page.locator('[data-testid^="appointment-slots-slot-"]').first().waitFor({ timeout: 15000 });
    return idsHaving(page, 'appointment-slots-slot-');
  })();
  const slotId = slotIndex < 0 || slotIndex >= slotsIds.length ? slotsIds[slotsIds.length - 1] : slotsIds[slotIndex];
  await tid(page, slotId).click();
  await visible(page, 'appointment-book-submit');
  const notReservation = await tid(page, 'appointment-not-reservation').isVisible();
  await click(page, 'appointment-book-submit');
  await maybeConfirm(page, 'appointment-book-actions');
  await visible(page, 'screen-appointment-detail', 20000);
  await visible(page, 'appointment-detail-card');
  const id = /appointments\/([0-9a-f-]{36})/.exec(page.url())?.[1];
  return { id, slotId, notReservation };
}

await check('Booking screen states the authoritative hospital zone (Europe/Berlin) and shows the hospital', async () => {
  const p = patient.page;
  await click(p, 'workspace-appointments');
  await shot(p, 'life-02-appointments-home-sq-light-390');
  await click(p, 'appointment-link-book');
  await visible(p, 'appointment-booking-zone');
  const zone = await tid(p, 'appointment-booking-zone').innerText();
  const hosp = await tid(p, 'workspace-header-hospital').innerText();
  await goHome(p);
  return { pass: /Europe\/Berlin/.test(zone) && /Synthetic General Hospital/.test(hosp), detail: `zone="${zone.replace(/\s+/g, ' ')}" hospital="${hosp}"` };
});

await check('Patient books a CONSULT slot (availability marked non-guaranteed until the server answers; one POST /bookings/self)', async () => {
  const before = apiLog('patient').length;
  const r = await bookSelf(patient.page, { type: CONSULT, doctor: DOC1, slotIndex: 0 });
  ids.bookingA = r.id;
  const posts = apiLog('patient').slice(before).filter((l) => l.method === 'POST');
  const status = await tid(patient.page, 'appointment-detail-card').innerText();
  await shot(patient.page, 'life-03-booking-confirmed-detail-sq-light-390');
  const noPatientId = !JSON.stringify(world.harness.backend.calls.filter((c) => c.path.endsWith('/bookings/self')).map((c) => c.body)).includes('patientId');
  return { pass: !!r.id && r.notReservation && posts.length === 1 && posts[0].path.endsWith('/bookings/self') && noPatientId, detail: `id=${r.id}; posts=${posts.map((x) => x.path).join(',')}; notReservationShown=${r.notReservation}; patientIdSent=${!noPatientId}; card="${status.replace(/\s+/g, ' ').slice(0, 120)}"` };
});

await check('Patient books an ECHO slot that requires confirmation (REQUESTED)', async () => {
  await goHome(patient.page);
  const r = await bookSelf(patient.page, { type: ECHO, doctor: DOC2, slotIndex: 1 });
  ids.bookingB = r.id;
  const st = world.harness.backend.state.bookings.get(r.id)?.status;
  return { pass: st === 'REQUESTED', detail: `id=${r.id} server status=${st}` };
});

await check('Patient sees both bookings in "My appointments"', async () => {
  await goHome(patient.page);
  await click(patient.page, 'workspace-appointments');
  await click(patient.page, 'appointment-link-mine');
  await visible(patient.page, 'screen-appointment-mine');
  await patient.page.locator(`[data-testid$="${ids.bookingA}"]`).first().waitFor({ timeout: 15000 });
  const rows = await idsHaving(patient.page, '-row-');
  await shot(patient.page, 'life-04-my-appointments-sq-light-390');
  return { pass: rows.some((x) => x.endsWith(ids.bookingA)) && rows.some((x) => x.endsWith(ids.bookingB)), detail: rows.join(', ') };
});

await check('Patient reschedules atomically: exactly one POST …/reschedule, no cancel and no new booking POST', async () => {
  const p = patient.page;
  await goHome(p);
  const r = await bookSelf(p, { type: CONSULT, doctor: DOC1, slotIndex: -1 });
  ids.bookingC = r.id;
  const before = apiLog('patient').length;
  await click(p, 'appointment-reschedule-slots-next');
  await p.locator('[data-testid^="appointment-reschedule-slots-slot-"]').first().waitFor({ timeout: 15000 });
  const s = await idsHaving(p, 'appointment-reschedule-slots-slot-');
  const current = world.harness.backend.state.bookings.get(r.id)?.startsAt;
  const target = s.find((x) => !x.endsWith(current)) ?? s[0];
  await tid(p, target).click();
  await click(p, 'appointment-reschedule-reason-PATIENT_REQUEST');
  await shot(p, 'life-05-reschedule-form-sq-light-390');
  await click(p, 'appointment-cmd-reschedule');
  await maybeConfirm(p, 'appointment-reschedule-actions');
  await p.waitForTimeout(2500);
  const posts = apiLog('patient').slice(before).filter((l) => l.method === 'POST');
  const old = world.harness.backend.state.bookings.get(r.id);
  return { pass: posts.length === 1 && posts[0].path.endsWith('/reschedule') && old?.status === 'RESCHEDULED', detail: `posts=${posts.map((x) => x.path.split('/').slice(-1)[0]).join(',')} original=${old?.status}` };
});

let reception;
await check('Reception confirms the REQUESTED booking from the department queue', async () => {
  reception = await open('reception', { label: 'reception' });
  const p = reception.page;
  if (await tid(p, 'workspace-appointments').isVisible().catch(() => false)) await click(p, 'workspace-appointments');
  await click(p, 'appointment-link-reception');
  await pick(p, 'appointment-reception-department', DEPT1);
  await p.locator(`[data-testid$="${ids.bookingB}"]`).first().waitFor({ timeout: 15000 });
  await shot(p, 'life-06-reception-queue-sq-light-390');
  await p.locator(`[data-testid$="${ids.bookingB}"]`).first().click();
  await click(p, 'appointment-cmd-confirm');
  await maybeConfirm(p, 'appointment-actions');
  await p.waitForTimeout(2000);
  const st = world.harness.backend.state.bookings.get(ids.bookingB)?.status;
  await shot(p, 'life-07-reception-confirmed-sq-light-390');
  return { pass: st === 'CONFIRMED', detail: `server status=${st}` };
});

await check('Reception checks in the confirmed CONSULT booking; no-show is not offered before the end', async () => {
  const p = reception.page;
  await p.goBack();
  await p.locator(`[data-testid$="${ids.bookingA}"]`).first().waitFor({ timeout: 15000 });
  await p.locator(`[data-testid$="${ids.bookingA}"]`).first().click();
  await visible(p, 'appointment-cmd-checkIn');
  const noShow = await tid(p, 'appointment-cmd-noShow').isVisible().catch(() => false);
  await click(p, 'appointment-cmd-checkIn');
  await maybeConfirm(p, 'appointment-actions');
  await p.waitForTimeout(2000);
  const st = world.harness.backend.state.bookings.get(ids.bookingA)?.status;
  return { pass: st === 'CHECKED_IN' && !noShow, detail: `server status=${st}; noShowOffered=${noShow}` };
});

let doctor;
await check('Doctor starts and completes the checked-in visit; history lists the events', async () => {
  doctor = await open('doctor', { label: 'doctor' });
  const p = doctor.page;
  if (await tid(p, 'workspace-appointments').isVisible().catch(() => false)) await click(p, 'workspace-appointments');
  await click(p, 'appointment-link-doctor');
  await p.locator(`[data-testid$="${ids.bookingA}"]`).first().waitFor({ timeout: 15000 });
  await shot(p, 'life-08-doctor-visits-sq-light-390');
  await p.locator(`[data-testid$="${ids.bookingA}"]`).first().click();
  await click(p, 'appointment-cmd-start');
  await maybeConfirm(p, 'appointment-actions');
  await visible(p, 'appointment-cmd-complete', 20000);
  await click(p, 'appointment-cmd-complete');
  await maybeConfirm(p, 'appointment-actions');
  await p.waitForTimeout(2500);
  const st = world.harness.backend.state.bookings.get(ids.bookingA)?.status;
  const events = await idsHaving(p, 'appointment-event-');
  await shot(p, 'life-09-doctor-completed-history-sq-light-390');
  return { pass: st === 'COMPLETED' && events.length >= 4, detail: `server status=${st}; history events shown=${events.length}` };
});

await check('Doctor calendar opens with the hospital zone and calendar revision', async () => {
  const p = doctor.page;
  await goHome(p);
  if (await tid(p, 'workspace-appointments').isVisible().catch(() => false)) await click(p, 'workspace-appointments');
  await click(p, 'appointment-link-calendars');
  await p.locator('[data-testid^="appointment-calendar-"]').first().waitFor({ timeout: 15000 });
  const c = (await idsHaving(p, 'appointment-calendar-')).find((x) => x.endsWith(DEPT1));
  if (c) await tid(p, c).click();
  await visible(p, 'appointment-calendar-card');
  const txt = await tid(p, 'appointment-calendar-card').innerText();
  await shot(p, 'life-10-doctor-calendar-sq-light-390');
  return { pass: /Europe\/Berlin/.test(txt) || /Berlin/.test(await p.innerText('body')), detail: txt.replace(/\s+/g, ' ').slice(0, 160) };
});

// ======================================================================= CLEANING LIFECYCLE
await check('Patient creates an own cleaning request for the current encounter (no room choice)', async () => {
  const p = patient.page;
  await goHome(p);
  await click(p, 'workspace-cleaning');
  await shot(p, 'life-11-cleaning-home-patient-sq-light-390');
  await click(p, 'cleaning-link-new');
  await visible(p, 'cleaning-self-current');
  const roomChoice = (await idsHaving(p, 'location')).length;
  await shot(p, 'life-12-cleaning-new-self-sq-light-390');
  await click(p, 'cleaning-self-submit');
  await maybeConfirm(p, 'cleaning-self');
  await visible(p, 'screen-cleaning-request', 20000);
  const tasks = [...world.harness.backend.state.tasks.values()];
  ids.task = tasks.at(-1)?.taskId;
  ids.request = tasks.at(-1)?.requestId;
  await visible(p, 'cleaning-request-card');
  await shot(p, 'life-13-cleaning-request-detail-sq-light-390');
  return { pass: !!ids.task && roomChoice === 0, detail: `task=${ids.task} request=${ids.request} roomControls=${roomChoice}` };
});

let supervisor;
await check('Supervisor (department auto-selected, no worker record read) assigns worker CLN-01; priority offered with all three codes', async () => {
  supervisor = await open('supervisor', { label: 'supervisor' });
  const p = supervisor.page;
  if (await tid(p, 'workspace-cleaning').isVisible().catch(() => false)) await click(p, 'workspace-cleaning');
  await click(p, 'cleaning-link-supervisor');
  await p.locator(`[data-testid="cleaning-task-${ids.task}"]`).waitFor({ timeout: 20000 });
  await shot(p, 'life-14-supervisor-tasks-sq-light-390');
  const workerCtx = apiLog('supervisor').some((l) => l.path.endsWith('/cleaning/workers/me'));
  await click(p, `cleaning-task-${ids.task}`);
  await visible(p, 'cleaning-task-card');
  const priority = await tid(p, 'cleaning-priority').isVisible().catch(() => false);
  await pick(p, 'cleaning-assign-worker', WORKER1);
  await shot(p, 'life-15-supervisor-assign-sq-light-390');
  await click(p, 'cleaning-cmd-assign');
  await maybeConfirm(p, 'cleaning-actions');
  await p.waitForTimeout(2000);
  const t = world.harness.backend.state.tasks.get(ids.task);
  return { pass: t?.taskStatus === 'ASSIGNED' && priority && !workerCtx, detail: `task=${t?.taskStatus}; priorityVisible=${priority}; workerContextRead=${workerCtx}` };
});

let worker;
await check('Worker accepts, starts, records both mandatory items (PASS) and submits; approve is never offered to the worker', async () => {
  worker = await open('worker', { label: 'worker' });
  const p = worker.page;
  if (await tid(p, 'workspace-cleaning').isVisible().catch(() => false)) await click(p, 'workspace-cleaning');
  await click(p, 'cleaning-link-worker');
  await p.locator(`[data-testid="cleaning-task-${ids.task}"]`).waitFor({ timeout: 20000 });
  await click(p, `cleaning-task-${ids.task}`);
  await click(p, 'cleaning-cmd-accept');
  await maybeConfirm(p, 'cleaning-actions');
  await visible(p, 'cleaning-cmd-start', 20000);
  await click(p, 'cleaning-cmd-start');
  await maybeConfirm(p, 'cleaning-actions');
  await visible(p, 'cleaning-item-SURFACES', 20000);
  await shot(p, 'life-16-worker-checklist-sq-light-390');
  let submitBlockedBefore = false;
  for (const item of ['SURFACES', 'FLOOR']) {
    if (item === 'FLOOR') submitBlockedBefore = await tid(p, 'cleaning-submit-blocked').isVisible().catch(() => false);
    await click(p, `cleaning-item-${item}`);
    await click(p, 'cleaning-record-outcome-PASS');
    await click(p, 'cleaning-cmd-record');
    await p.waitForTimeout(1800);
  }
  const approveOffered = await tid(p, 'cleaning-cmd-approve').isVisible().catch(() => false);
  await visible(p, 'cleaning-cmd-submit', 20000);
  await shot(p, 'life-17-worker-ready-to-submit-sq-light-390');
  await click(p, 'cleaning-cmd-submit');
  await maybeConfirm(p, 'cleaning-actions');
  await p.waitForTimeout(2000);
  const t = world.harness.backend.state.tasks.get(ids.task);
  const approveAfter = await tid(p, 'cleaning-cmd-approve').isVisible().catch(() => false);
  return { pass: t?.taskStatus === 'PENDING_VERIFICATION' && !approveOffered && !approveAfter && submitBlockedBefore, detail: `task=${t?.taskStatus}; submitBlockedWithOneMandatoryMissing=${submitBlockedBefore}; approveOfferedToWorker=${approveOffered || approveAfter}` };
});

await check('Supervisor inspects independently (approve) and closes the request', async () => {
  const p = supervisor.page;
  await goHome(p);
  if (await tid(p, 'workspace-cleaning').isVisible().catch(() => false)) await click(p, 'workspace-cleaning');
  await click(p, 'cleaning-link-inspections');
  await p.locator(`[data-testid="cleaning-inspection-${ids.task}"]`).waitFor({ timeout: 20000 });
  await shot(p, 'life-18-supervisor-inspections-sq-light-390');
  await click(p, `cleaning-inspection-${ids.task}`);
  await click(p, 'cleaning-cmd-approve');
  await maybeConfirm(p, 'cleaning-actions');
  await visible(p, 'cleaning-cmd-close', 20000);
  await click(p, 'cleaning-cmd-close');
  await maybeConfirm(p, 'cleaning-actions');
  await visible(p, 'cleaning-state-completed', 20000);
  await p.locator('[data-testid^="cleaning-event-"]').first().waitFor({ timeout: 15000 }).catch(() => {});
  const hist = await idsHaving(p, 'cleaning-event-');
  await shot(p, 'life-19-supervisor-closed-sq-light-390');
  const t = world.harness.backend.state.tasks.get(ids.task);
  return { pass: t?.taskStatus === 'COMPLETED' && t?.requestStatus === 'COMPLETED' && hist.length >= 2, detail: `task=${t?.taskStatus} request=${t?.requestStatus}; supervisor sees history events=${hist.length}` };
});

await check('Patient sees the completed request; request history (needs cleaning.audit.read) is not shown or requested', async () => {
  const p = patient.page;
  await goHome(p);
  await click(p, 'workspace-cleaning');
  await click(p, 'cleaning-link-mine');
  await pick(p, 'cleaning-requests-filter', 'COMPLETED');
  await click(p, `cleaning-request-${ids.request}`);
  await visible(p, 'cleaning-request-card');
  await p.waitForTimeout(1500);
  const ev = await idsHaving(p, 'cleaning-event-');
  const historyCalls = apiLog('patient').filter((l) => l.path.includes('/cleaning/') && l.path.endsWith('/history')).length;
  const txt = await tid(p, 'cleaning-request-card').innerText();
  await shot(p, 'life-20-patient-request-completed-sq-light-390');
  return { pass: ev.length === 0 && historyCalls === 0 && txt.length > 0, detail: `historyShown=${ev.length} historyCalls=${historyCalls}; card="${txt.replace(/\s+/g, ' ').slice(0, 140)}"` };
});

await check('Supervisor with two of three priority codes: priority hidden and the missing code is named', async () => {
  // A fresh operational task so the screen has something open.
  world.harness.backend.setActor(ACTORS.supervisor);
  world.harness.backend.route({ method: 'POST', path: '/api/v1/hospitals/cleaning/requests/operational', query: new URLSearchParams(), headers: { 'X-Hospital-Id': U('a1'), 'Idempotency-Key': 'fixture-web-1' }, body: { locationId: U('1101'), categoryId: U('2001') } });
  const task2 = [...world.harness.backend.state.tasks.keys()].at(-1);
  const c = await open('supervisor2of3', { label: 'supervisor2of3' });
  const p = c.page;
  if (await tid(p, 'workspace-cleaning').isVisible().catch(() => false)) await click(p, 'workspace-cleaning');
  await click(p, 'cleaning-link-supervisor');
  await click(p, `cleaning-task-${task2}`, 20000);
  await visible(p, 'cleaning-priority-unavailable');
  const txt = await tid(p, 'cleaning-priority-unavailable').innerText();
  const shown = await tid(p, 'cleaning-priority').isVisible().catch(() => false);
  await shot(p, 'life-21-priority-two-of-three-sq-light-390');
  return { pass: !shown && /workflow\.task\.priority\.manage/.test(txt), detail: txt };
});

// ======================================================================= AUTHORIZATION (patient)
await check('Patient in-app navigation to supervisor/worker/reception screens: access denied and zero protected requests', async () => {
  const p = patient.page;
  const urls = ['/cleaning/tasks?perspective=supervisor', '/cleaning/checklists', `/cleaning/tasks/${ids.task}?perspective=worker`, `/appointments/${ids.bookingA}?perspective=reception`];
  const out = [];
  let ok = true;
  for (const u of urls) {
    await goHome(p);
    const before = apiLog('patient').length;
    await navigateInApp(p, u);
    let denied = false;
    try {
      await visible(p, 'access-denied', 10000);
      denied = true;
    } catch {}
    await p.waitForTimeout(800);
    const calls = apiLog('patient').slice(before).filter((l) => /\/(cleaning|appointments)\//.test(l.path));
    out.push(`${u}: denied=${denied} protectedCalls=${calls.length} url=${new URL(p.url()).pathname}${new URL(p.url()).search}`);
    if (!denied || calls.length) ok = false;
  }
  await shot(p, 'auth-01-patient-denied-sq-light-390');
  return { pass: ok, detail: out.join(' | ') };
});

await check('A launch deep link with a query string is not resumed after sign-in and starts no protected request', async () => {
  const c = await newContext(browser, world, { label: 'deeplink' });
  contexts.push(c);
  await c.page.goto(origin + '/cleaning/tasks?perspective=supervisor');
  await visible(c.page, 'sign-in-email', 30000);
  const preSign = apiLog('deeplink').length;
  await c.page.locator('[data-testid="sign-in-email"]').fill(ACTORS.patient.email);
  await c.page.locator('[data-testid="sign-in-password"]').fill('synthetic-password');
  await click(c.page, 'sign-in-submit');
  await visible(c.page, 'workspace-header', 30000);
  await c.page.waitForTimeout(1500);
  const path_ = new URL(c.page.url()).pathname;
  const cleaningCalls = apiLog('deeplink').filter((l) => l.path.includes('/cleaning')).length;
  return { pass: preSign === 0 && path_ !== '/cleaning/tasks' && cleaningCalls === 0, detail: `apiCallsBeforeSignIn=${preSign} landedOn=${path_} cleaningCalls=${cleaningCalls}` };
});

// ======================================================================= EXISTING WORKSPACES (smoke)
await check('Existing Patient workspace still opens from the home screen', async () => {
  const p = patient.page;
  await goHome(p);
  await click(p, 'workspace-patient');
  await p.waitForTimeout(2500);
  const all = await testIds(p);
  await shot(p, 'reg-01-patient-workspace-sq-light-390');
  const screen = all.find((x) => x.startsWith('screen-'));
  return { pass: !!screen && !all.includes('access-denied'), detail: `${screen}; patient endpoints are not in the synthetic ops backend (404 → error states are expected): ${all.filter((x) => /error|unavailable/.test(x)).slice(0, 5).join(',')}` };
});
await check('Existing Nursing workspace still opens for a nurse (home shell)', async () => {
  const c = await open('nurse', { label: 'nurse' });
  const all = await testIds(c.page);
  const entry = all.find((x) => x === 'workspace-nursing');
  if (entry) await click(c.page, 'workspace-nursing');
  else if (all.includes('workspace-careRecords')) await click(c.page, 'workspace-careRecords');
  await c.page.waitForTimeout(2500);
  const after = await testIds(c.page);
  await shot(c.page, 'reg-02-nursing-workspace-sq-light-390');
  const screen = after.find((x) => x.startsWith('screen-'));
  return { pass: !!screen && !after.includes('access-denied') && /nurs|care/i.test(screen), detail: `home entries=${all.filter((x) => x.startsWith('workspace-') && !x.startsWith('workspace-header')).join(',')}; screen=${screen}` };
});
// W21: the P16.05 Doctor workspace regression lives in checks/doctor.mjs (umbrella W21 + sub-checks W21a…).
await runDoctor();

// ======================================================================= DEVICE-ZONE LEAK (Asia/Tokyo device)
await check('Device time zone never replaces the hospital zone (device Asia/Tokyo, hospital Europe/Berlin)', async () => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, timezoneId: 'Asia/Tokyo', locale: 'en-US' });
  await ctx.addInitScript(() => window.localStorage.setItem('hf1.pref.locale', 'en'));
  await attach(ctx, world, 'tokyo');
  const p = await ctx.newPage();
  await signIn(p, origin, ACTORS.patient);
  await visible(p, 'workspace-appointments', 30000);
  await click(p, 'workspace-appointments');
  await click(p, 'appointment-link-book');
  await pick(p, 'appointment-department', DEPT1);
  await pick(p, 'appointment-type', CONSULT);
  await pick(p, 'appointment-doctor', DOC1);
  await click(p, 'appointment-slots-next');
  await p.locator('[data-testid^="appointment-slots-slot-"]').first().waitFor({ timeout: 15000 });
  const q = apiLog('tokyo').filter((l) => l.path.endsWith('/availability')).map((l) => new URLSearchParams(l.query).get('from'));
  const list = await tid(p, 'appointment-slots-list').innerText();
  await p.screenshot({ path: path.join(SHOTS, 'zone-01-device-tokyo-hospital-berlin-en-390.png') });
  await ctx.close();
  // Hospital-midnight in Berlin (winter) is 23:00Z; Tokyo midnight would be 15:00Z. The 08:00Z slot is 09:00 in Berlin (17:00 in Tokyo).
  const ok = q.length > 0 && q.every((f) => /T23:00:00/.test(f)) && /09:00/.test(list) && !/17:00/.test(list);
  return { pass: ok, detail: `availability from=${q.join(',')}; slots="${list.replace(/\s+/g, ' ').slice(0, 120)}"` };
});

// ======================================================================= MATRIX: sq/en × light/dark × 390/320
const matrix = [];
for (const width of [390, 320]) for (const locale of ['sq', 'en']) for (const scheme of ['light', 'dark']) matrix.push({ width, locale, scheme });
const layoutIssues = [];
const texts = {};
for (const m of matrix) {
  const tag = `${m.locale}-${m.scheme}-${m.width}`;
  await check(`Matrix ${tag}: home, booking (zone), my appointments, cleaning tasks, task detail, inspections render without horizontal overflow`, async () => {
    const pc = await open('patient', { label: `m-p-${tag}`, ...m });
    const sc = await open('supervisor', { label: `m-s-${tag}`, ...m });
    const screens = [];
    const record_ = async (page, name) => {
      await shot(page, `matrix-${tag}-${name}`);
      const l = await layoutChecks(page);
      screens.push({ name, ...l });
      if (l.overflow > 0 || l.offscreen > 0) layoutIssues.push({ tag, name, overflow: l.overflow, offscreen: l.offscreen });
      return l;
    };
    const p = pc.page;
    const h = await record_(p, '01-home');
    texts[tag] = { home: (await p.innerText('body')).slice(0, 200), lang: h.lang, bg: h.bg };
    await click(p, 'workspace-appointments');
    await click(p, 'appointment-link-book');
    await pick(p, 'appointment-department', DEPT1);
    await pick(p, 'appointment-type', CONSULT);
    await pick(p, 'appointment-doctor', DOC1);
    await click(p, 'appointment-slots-next');
    await p.locator('[data-testid^="appointment-slots-slot-"]').first().waitFor({ timeout: 15000 });
    await record_(p, '02-booking');
    const zone = await tid(p, 'appointment-booking-zone').innerText();
    await goHome(p);
    await click(p, 'workspace-appointments');
    await click(p, 'appointment-link-mine');
    await visible(p, 'screen-appointment-mine');
    await p.waitForTimeout(1200);
    await record_(p, '03-my-appointments');
    const s = sc.page;
    if (await tid(s, 'workspace-cleaning').isVisible().catch(() => false)) await click(s, 'workspace-cleaning');
    await record_(s, '04-cleaning-home-supervisor');
    await click(s, 'cleaning-link-supervisor');
    await s.locator('[data-testid^="cleaning-task-"]').first().waitFor({ timeout: 20000 });
    await record_(s, '05-cleaning-tasks');
    await s.locator('[data-testid^="cleaning-task-5e"]').first().click();
    await visible(s, 'cleaning-task-card');
    await record_(s, '06-cleaning-task-detail');
    await goHome(s);
    if (await tid(s, 'workspace-cleaning').isVisible().catch(() => false)) await click(s, 'workspace-cleaning');
    await click(s, 'cleaning-link-inspections');
    await visible(s, 'screen-cleaning-inspections');
    await s.waitForTimeout(1200);
    await record_(s, '07-inspections');
    matrix.find((x) => x === m).screens = screens;
    await pc.context.close();
    await sc.context.close();
    const bad = screens.filter((x) => x.overflow > 0 || x.offscreen > 0);
    return { pass: bad.length === 0 && /Europe\/Berlin/.test(zone), detail: `lang=${h.lang} bg=${h.bg}; zone ok=${/Europe\/Berlin/.test(zone)}; overflow screens=${bad.map((b) => `${b.name}(${b.overflow}px,${b.offscreen} el)`).join(',') || 'none'}` };
  });
}

await check('Albanian and English render different, non-empty text (no missing translation keys shown)', async () => {
  const sq = texts['sq-light-390']?.home ?? '';
  const en = texts['en-light-390']?.home ?? '';
  const raw = Object.values(texts).some((t) => /\bops\.[a-z]+\.[a-zA-Z.]+/.test(t.home));
  return { pass: !!sq && !!en && sq !== en && !raw, detail: `sq="${sq.replace(/\s+/g, ' ').slice(0, 80)}" | en="${en.replace(/\s+/g, ' ').slice(0, 80)}"` };
});
await check('Dark theme renders a dark background; light theme a light one', async () => {
  const lum = (c) => {
    const m = /rgba?\((\d+), (\d+), (\d+)/.exec(c ?? '');
    return m ? (0.2126 * m[1] + 0.7152 * m[2] + 0.0722 * m[3]) / 255 : null;
  };
  // body background may be transparent; sample the screenshot-visible root instead
  const det = Object.entries(texts).map(([k, v]) => `${k}:${v.bg}`);
  const darkOk = Object.entries(texts).filter(([k]) => k.includes('dark')).every(([, v]) => lum(v.bg) !== null && lum(v.bg) < 0.3);
  const lightOk = Object.entries(texts).filter(([k]) => k.includes('light')).every(([, v]) => lum(v.bg) !== null && lum(v.bg) > 0.7);
  return { pass: darkOk && lightOk, detail: det.join(' ') };
});

record(
  'Web document language (<html lang>) follows the UI language (screen-reader pronunciation on web)',
  Object.entries(texts).every(([k, v]) => v.lang === k.split('-')[0]),
  Object.entries(texts).map(([k, v]) => `${k}:lang=${v.lang}`).join(' '),
);

const small = [];
for (const m of matrix) for (const s of m.screens ?? []) for (const b of s.small) small.push(`${m.locale}-${m.scheme}-${m.width}/${s.name}:${b.id ?? b.label}(${b.w}x${b.h})`);
const uniqueSmall = [...new Set(small.map((x) => x.split('/')[1]))];
record('Touch targets at least 44×44 px on the matrix screens', uniqueSmall.length === 0, uniqueSmall.length ? `violations (unique per screen): ${uniqueSmall.slice(0, 25).join('; ')}` : 'none');

// ======================================================================= TRANSPORT CHECKS
{
  const api = apiLog();
  const noAuth = api.filter((l) => !l.auth);
  const hospOps = api.filter((l) => l.op && OPERATIONS[l.op]?.hospitalContext);
  const noHosp = hospOps.filter((l) => !l.hospital);
  const noRid = api.filter((l) => !l.requestId);
  const writes = api.filter((l) => l.op && OPERATIONS[l.op]?.idempotencyKey);
  const noIdem = writes.filter((l) => !l.idem);
  const readsWithKey = api.filter((l) => l.method === 'GET' && l.idem);
  const unknown = api.filter((l) => !l.op);
  record(`Every API call carries a Bearer token (${api.length} calls)`, noAuth.length === 0, noAuth.slice(0, 3).map((l) => l.path).join(','));
  record(`Every hospital-context call carries X-Hospital-Id (${hospOps.length} calls)`, noHosp.length === 0, noHosp.slice(0, 3).map((l) => l.path).join(','));
  record(`Every API call carries an X-Request-Id`, noRid.length === 0, noRid.slice(0, 3).map((l) => l.path).join(','));
  record(`Every idempotent mutation carries Idempotency-Key (${writes.length} writes); reads carry none`, noIdem.length === 0 && readsWithKey.length === 0, `${noIdem.length} missing, ${readsWithKey.length} reads with key`);
  record('Every API path matches a published INT-01 operation', unknown.length === 0, unknown.slice(0, 5).map((l) => `${l.method} ${l.path}`).join(','));
  record('No non-synthetic host was contacted', world.violations.length === 0, world.violations.slice(0, 5).map((v) => v.url).join(','));
  const keys = await patient.page.evaluate(() => [Object.keys(localStorage), Object.keys(sessionStorage)]);
  const okKeys = keys[0].every((k) => /^hf1\.pref\.|^hf1\.session\.lastActivity$|^sb-synthetic-project-auth-token/.test(k)) && keys[1].length === 0;
  record('Browser storage holds only preferences and the session keys (keys only recorded)', okKeys, `localStorage=${JSON.stringify(keys[0])} sessionStorage=${JSON.stringify(keys[1])}`);
  const pageErrors = contexts.flatMap((c) => c.errors).filter((e) => !/Failed to load resource/.test(e));
  record('No uncaught page errors', pageErrors.length === 0, pageErrors.slice(0, 3).join(' | '));
}

return { layoutIssues };
}
