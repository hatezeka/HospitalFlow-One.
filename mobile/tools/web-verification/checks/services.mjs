// W53–W60 — P16.08 hospital services in the actual Chrome rendering of the web export.
// Every hospital-services call is answered by the labelled synthetic contract backend
// (src/test-utils/services-backend/) through harness-backend.ts; upstream facts are created
// by the test-only flow drivers through the REAL typed client. Synthetic data only; this is
// not a physical device, not a real hospital and not a clinical validation.
//
// Scope: Internal Transport, Equipment, Laboratory, Radiology, Pharmacy (W57) and Nutrition
// (W58). W57 / W58 were recorded NOT TESTED in the first local run (2026-12-08) because the
// Cloud implementation had not been recovered; after the final Cloud / local reconciliation
// they are real checks.
import { layoutChecks, navigateInApp, testIds, tid } from '../lib.mjs';

const SVC_PATH = /^\/api\/v1\/hospitals\/(internal-transport|equipment|laboratory|radiology|pharmacy|nutrition)(\/|$)/;
/** An error-state element (the design-system error icon `icon-error` is not one). */
const isErrorState = (id) => id.endsWith('-error') && !id.startsWith('icon-');
/** An untranslated hospital-services key rendered as text. */
const RAW_KEY = /\b(it|eq|lab|rad|ph|nu|workspace|command|operation)\.[a-z][A-Za-z]*(\.[A-Za-z0-9_]+)+\b/;

export async function runServices(s) {
  const { world, record, check, visible, click, shot, apiLog } = s;
  const mine = [];
  const open = async (actor, opts) => {
    const c = await s.open(actor, opts);
    mine.push({ label: opts.label, errors: c.errors });
    return c;
  };
  const h = world.harness;
  const fx = await h.seedServices();
  const svcCalls = (label) => apiLog(label).filter((l) => SVC_PATH.test(l.path));
  const posts = (label, re) => apiLog(label).filter((l) => l.method === 'POST' && re.test(l.path));
  const body = async (page) => (await page.locator('body').innerText()).replace(/\s+/g, ' ');
  const go = async (page, url, screen) => {
    await navigateInApp(page, url);
    await visible(page, screen, 20000);
    await page.waitForTimeout(500);
  };


  async function confirmWrite(page, label, buttonId, runnerId, operation, expected) {
    const before = svcCalls(label).filter((call) => call.method === 'POST').length;
    await click(page, buttonId);
    await visible(page, `${runnerId}-dialog`);
    if (svcCalls(label).filter((call) => call.method === 'POST').length !== before) throw new Error(`${operation} sent before confirmation`);
    const response = page.waitForResponse((r) => r.request().method() === 'POST' && SVC_PATH.test(new URL(r.url()).pathname));
    await click(page, `${runnerId}-dialog-confirm`);
    const reply = await response;
    const sent = svcCalls(label).filter((call) => call.method === 'POST').slice(before);
    if (sent.length !== 1 || sent[0].op !== operation || !reply.ok() || !/^[0-9a-f-]{36}$/i.test(sent[0].idem ?? '')) {
      throw new Error(`${operation}: expected one idempotent write; observed ${sent.map((call) => `${call.op}:${call.status}`).join(', ')}`);
    }
    if (!Number.isInteger(sent[0].body.version) || Object.entries(expected).some(([field, value]) => sent[0].body[field] !== value)) {
      throw new Error(`${operation}: unexpected command fields`);
    }
    return (await reply.json()).data;
  }

  async function showsText(page, id, value) {
    await page.waitForFunction(({ id, value }) => document.querySelector(`[data-testid="${id}"]`)?.textContent.includes(value), { id, value });
  }

  async function group(id, name, run) {
    const subs = [];
    const sub = async (letter, subName, fn) => {
      await check(`${id} ${subName}`, fn, `${id}${letter}`);
      subs.push(s.results[s.results.length - 1]);
    };
    try {
      await run(sub);
    } catch (e) {
      record(`${id} setup`, false, String(e.message ?? e).split('\n')[0], `${id}z`);
      subs.push(s.results[s.results.length - 1]);
    }
    const fails = subs.filter((r) => r.pass === false).length;
    const notTested = subs.filter((r) => r.pass === null).length;
    record(name, fails ? false : notTested ? null : true, `${subs.length} sub-checks: ${subs.length - fails - notTested} pass, ${fails} fail, ${notTested} not tested`, id);
  }

  const HOMES = [
    ['transport', 'itCoord', 'workspace-transport', '/transport', 'screen-it-home'],
    ['equipment', 'eqAdmin', 'workspace-equipment', '/equipment', 'screen-eq-home'],
    ['laboratory', 'labTech', 'workspace-laboratory', '/laboratory', 'screen-lab-home'],
    ['radiology', 'radOperator', 'workspace-radiology', '/radiology', 'screen-rad-home'],
  ];

  // ===================================================================== W53 entry and denial
  await group('W53', 'P16.08 workspace entry by perspective; denied actors and deep links start zero hospital-services requests', async (sub) => {
    await sub('a', 'transport coordinator, equipment administrator, laboratory technician and radiology operator each see and open their workspace (en, light, 390)', async () => {
      const problems = [];
      const found = [];
      for (const [area, actor, ws, , screen] of HOMES) {
        const c = await open(actor, { label: `w53-${actor}`, locale: 'en' });
        const ids = await testIds(c.page);
        found.push(`${actor}:[${ids.filter((x) => /^workspace-[a-zA-Z]+$/.test(x) && x !== 'workspace-header' && x !== 'workspace-list').join(',')}]`);
        if (!ids.includes(ws)) problems.push(`${actor} lacks ${ws}`);
        else {
          await click(c.page, ws);
          await visible(c.page, screen, 20000);
          await shot(c.page, `svc-w53a-${area}-home-en-light-390`);
        }
        await c.context.close();
      }
      return { pass: problems.length === 0, detail: (problems.length ? problems.join('; ') + ' | ' : '') + found.join(' ') };
    });
    await sub('b', 'a member without hospital-services codes sees no P16.08 workspace; each deep link shows access denied with zero hospital-services requests', async () => {
      const problems = [];
      const c = await open('svcOutsider', { label: 'w53-outsider', locale: 'en' });
      const ids = await testIds(c.page);
      for (const [, , ws] of HOMES) if (ids.includes(ws)) problems.push(`outsider sees ${ws}`);
      if (ids.includes('workspace-pharmacy')) problems.push('outsider sees workspace-pharmacy');
      for (const url of ['/transport', '/transport/inbox', '/equipment', '/equipment/assets', '/laboratory', `/laboratory/orders/${fx.labPendingAck.orderId}`, '/radiology', `/radiology/orders/${fx.radOpen.orderId}`, '/pharmacy']) {
        await navigateInApp(c.page, url);
        try {
          await visible(c.page, 'access-denied', 15000);
        } catch {
          problems.push(`${url}: no access-denied`);
        }
      }
      await shot(c.page, 'svc-w53b-outsider-denied-en');
      const calls = svcCalls('w53-outsider');
      if (calls.length) problems.push(`${calls.length} hospital-services requests: ${calls.slice(0, 3).map((l) => l.path).join(',')}`);
      await c.context.close();
      return { pass: problems.length === 0, detail: problems.join('; ') || '9 deep links denied; 0 hospital-services requests' };
    });
  });

  // ===================================================================== W54 Internal Transport
  await group('W54', 'Internal Transport: the coordinator home links to the request list, which renders authoritative rows without an error state', async (sub) => {
    await sub('a', 'coordinator home → requests (sq, light, 390)', async () => {
      const c = await open('itCoord', { label: 'w54-coord', locale: 'sq' });
      await go(c.page, '/transport', 'screen-it-home');
      await click(c.page, 'it-link-requests');
      await visible(c.page, 'screen-it-requests', 20000);
      await c.page.waitForTimeout(800);
      const ids = await testIds(c.page);
      const errors = ids.filter(isErrorState);
      const rows = ids.filter((x) => /^it-request-[0-9a-f-]{36}$/.test(x));
      const seeded = rows.includes(`it-request-${fx.transportRequested.requestId}`);
      await shot(c.page, 'svc-w54a-transport-requests-sq-light-390');
      const reads = svcCalls('w54-coord').filter((l) => l.method === 'GET');
      const failed = reads.filter((l) => l.status >= 400);
      await c.context.close();
      return { pass: errors.length === 0 && seeded && failed.length === 0, detail: `${rows.length} request rows (seeded request shown=${seeded}); ${reads.length} reads, ${failed.length} refused; error states: ${errors.join(',') || 'none'}` };
    });
  });

  // ===================================================================== W55 Equipment
  await group('W55', 'Equipment: the canonical asset registry renders (one registry shared with Transport, Laboratory and Radiology)', async (sub) => {
    await sub('a', 'administrator assets list (en, dark, 390)', async () => {
      const c = await open('eqAdmin', { label: 'w55-admin', locale: 'en', scheme: 'dark' });
      await go(c.page, '/equipment/assets', 'screen-eq-assets');
      await c.page.waitForTimeout(800);
      const ids = await testIds(c.page);
      const rows = ids.filter((x) => /^eq-asset-[0-9a-f-]{36}$/.test(x));
      const errors = ids.filter(isErrorState);
      await shot(c.page, 'svc-w55a-equipment-assets-en-dark-390');
      await c.context.close();
      return { pass: rows.length > 0 && errors.length === 0, detail: `${rows.length} asset rows; error states: ${errors.join(',') || 'none'}` };
    });
  });

  // ===================================================================== W56 Laboratory + INT-49
  await group('W56', 'Laboratory: a completion refused while a required acknowledgement is pending reads as a business-state refusal (INT-49), never as a concurrent change', async (sub) => {
    for (const [letter, locale, expected, wrong] of [
      ['a', 'en', 'Not allowed in the current state', 'Changed by someone else'],
      ['b', 'sq', 'Nuk lejohet në gjendjen aktuale', 'U ndryshua nga dikush tjetër'],
    ]) {
      await sub(letter, `technician completes the order, confirms, and sees the business-state refusal (${locale}, light, 390)`, async () => {
        const label = `w56${letter}-tech`;
        const c = await open('labTech', { label, locale });
        await go(c.page, `/laboratory/orders/${fx.labPendingAck.orderId}`, 'lab-order-header');
        await click(c.page, 'lab-cmd-complete');
        await visible(c.page, 'lab-order-actions-dialog');
        const before = posts(label, /\/completion$/).length;
        await click(c.page, 'lab-order-actions-dialog-confirm');
        await visible(c.page, 'lab-order-actions-conflict-businessState', 20000);
        await c.page.waitForTimeout(500);
        const text = await body(c.page);
        const sent = posts(label, /\/completion$/);
        await shot(c.page, `svc-w56${letter}-lab-completion-refused-${locale}`);
        await c.context.close();
        const ok = before === 0 && sent.length === 1 && sent[0].status === 409 && text.includes(expected) && !text.includes(wrong) && !RAW_KEY.test(text);
        return { pass: ok, detail: `sent before confirm=${before}; completion requests=${sent.length} status=${sent[0]?.status}; "${expected}" shown=${text.includes(expected)}; "${wrong}" shown=${text.includes(wrong)}` };
      });
    }
  });

  // The 8-combination layout matrix (sq/en × light/dark × 390/320) of one screen: the same checks as W60.
  const lum = (bg) => {
    const m = /rgba?\((\d+), (\d+), (\d+)/.exec(bg);
    return m ? (Number(m[1]) + Number(m[2]) + Number(m[3])) / 3 : -1;
  };
  async function matrix(area, actor, url, screen) {
    const problems = [];
    for (const locale of ['sq', 'en'])
      for (const scheme of ['light', 'dark'])
        for (const width of [390, 320]) {
          const tag = `${locale}-${scheme}-${width}`;
          const c = await open(actor, { label: `matrix-${area}-${tag}`, locale, scheme, width });
          await go(c.page, url, screen);
          await c.page.waitForTimeout(400);
          const l = await layoutChecks(c.page);
          const t = await body(c.page);
          const ids = await testIds(c.page);
          if (l.overflow > 0) problems.push(`${tag} overflow ${l.overflow}px`);
          if (l.offscreen > 0) problems.push(`${tag} ${l.offscreen} elements past the viewport`);
          if (l.small.length) problems.push(`${tag} small targets ${l.small.map((b) => `${b.id ?? b.label}(${b.w}x${b.h})`).join(';')}`);
          if (l.lang !== locale) problems.push(`${tag} lang=${l.lang}`);
          const L = lum(l.bg);
          if (scheme === 'dark' ? !(L >= 0 && L < 100) : !(L > 155)) problems.push(`${tag} background ${l.bg}`);
          const raw = RAW_KEY.exec(t);
          if (raw) problems.push(`${tag} raw key "${raw[0]}"`);
          const errors = ids.filter(isErrorState);
          if (errors.length) problems.push(`${tag} error states ${errors.join(',')}`);
          await shot(c.page, `svc-matrix-${area}-${tag}`);
          await c.context.close();
        }
    return { pass: problems.length === 0, detail: problems.slice(0, 6).join('; ') || '8 combinations clean' };
  }
  /** A deep-link denial run: every URL shows access denied, with zero hospital-services requests. */
  async function denied(label, urls) {
    const problems = [];
    const c = await open('svcOutsider', { label, locale: 'en' });
    for (const url of urls) {
      await navigateInApp(c.page, url);
      try {
        await visible(c.page, 'access-denied', 15000);
      } catch {
        problems.push(`${url}: no access-denied`);
      }
    }
    await shot(c.page, `svc-${label}-denied-en`);
    const calls = svcCalls(label);
    if (calls.length) problems.push(`${calls.length} hospital-services requests: ${calls.slice(0, 3).map((l) => l.path).join(',')}`);
    await c.context.close();
    return { pass: problems.length === 0, detail: problems.join('; ') || `${urls.length} deep links denied; 0 hospital-services requests` };
  }

  // ===================================================================== W57 Pharmacy
  await group('W57', 'Pharmacy: the pharmacist enters the workspace and opens an unreviewed request without an error state or a write; the outsider is denied; the home in 8 layout combinations', async (sub) => {
    await sub('a', 'pharmacist opens the workspace from the chooser, then the unreviewed request: header shown, nothing sent (en, light, 390)', async () => {
      const label = 'w57-pharm';
      const c = await open('phPharm', { label, locale: 'en' });
      const problems = [];
      if (!(await testIds(c.page)).includes('workspace-pharmacy')) problems.push('no workspace-pharmacy');
      else {
        await click(c.page, 'workspace-pharmacy');
        await visible(c.page, 'screen-ph-home', 20000);
      }
      await go(c.page, `/pharmacy/requests/${fx.phOpen.requestId}`, 'ph-request-header');
      const ids = await testIds(c.page);
      const errors = ids.filter(isErrorState);
      if (errors.length) problems.push(`error states ${errors.join(',')}`);
      const writes = apiLog(label).filter((l) => l.method !== 'GET' && SVC_PATH.test(l.path));
      if (writes.length) problems.push(`${writes.length} writes`);
      const l = await layoutChecks(c.page);
      if (l.overflow > 0) problems.push(`overflow ${l.overflow}px`);
      await shot(c.page, 'svc-w57a-ph-request-en-light-390');
      await c.context.close();
      return { pass: problems.length === 0, detail: problems.join('; ') || `request header shown; ${svcCalls(label).length} hospital-services reads, 0 writes` };
    });
    await sub('b', 'a member without pharmacy codes is denied on every Pharmacy deep link with zero requests', async () =>
      denied('w57-outsider', ['/pharmacy/create', '/pharmacy/catalog', '/pharmacy/stock', `/pharmacy/requests/${fx.phOpen.requestId}`, `/pharmacy/requests/${fx.phOpen.requestId}/history`]),
    );
    await sub('c', 'pharmacy home in 8 combinations', async () => matrix('pharmacy', 'phPharm', '/pharmacy', 'screen-ph-home'));
    // Added after W58b exposed a release-build crash (React Compiler memo dependency read through
    // a non-null assertion); the Pharmacy create screen had the same pattern and no browser check.
    await sub('d', 'a doctor opens request creation: the form renders without a page error, offers no line or request before input and sends nothing (sq, dark, 320)', async () => {
      const label = 'w57-doctor-create';
      const c = await open('phDoctor', { label, locale: 'sq', scheme: 'dark', width: 320 });
      await go(c.page, '/pharmacy/create', 'screen-ph-create');
      const ids = await testIds(c.page);
      const problems = [];
      if (!ids.includes('ph-create-incomplete')) problems.push('no incomplete hint');
      if (ids.includes('ph-cmd-create-request')) problems.push('create offered without input');
      const errors = ids.filter(isErrorState);
      if (errors.length) problems.push(`error states ${errors.join(',')}`);
      if (c.errors.length) problems.push(`page errors: ${c.errors[0].split('\n')[0]}`);
      const t = await body(c.page);
      const raw = RAW_KEY.exec(t);
      if (raw) problems.push(`raw key "${raw[0]}"`);
      const writes = apiLog(label).filter((l) => l.method !== 'GET' && SVC_PATH.test(l.path));
      if (writes.length) problems.push(`${writes.length} writes`);
      const l = await layoutChecks(c.page);
      if (l.overflow > 0) problems.push(`overflow ${l.overflow}px`);
      await shot(c.page, 'svc-w57d-ph-create-sq-dark-320');
      await c.context.close();
      return { pass: problems.length === 0, detail: problems.join('; ') || `creation waits for input; ${svcCalls(label).length} hospital-services reads, 0 writes, 0 page errors` };
    });
    await sub('e', 'independent verification, issue to the named recipient and receipt are three confirmed writes', async () => {
      const { requestId, itemId, preparationId } = fx.phPrepared;
      const path = `/pharmacy/requests/${requestId}/items/${itemId}/preparation`;
      const runner = `ph-preparation-actions-${preparationId}`;
      const verifier = await open('phVerifier', { label: 'w57-verifier', locale: 'en' });
      await go(verifier.page, path, `ph-preparation-${preparationId}`);
      await confirmWrite(verifier.page, 'w57-verifier', `ph-cmd-approve-${preparationId}`, runner, 'verifyPreparationPharmacy', { approved: true });
      await showsText(verifier.page, `ph-preparation-${preparationId}`, 'Approved');
      await shot(verifier.page, 'svc-w57e-ph-verified-en-390');
      await verifier.context.close();

      const issuer = await open('phPharm', { label: 'w57-issuer', locale: 'en' });
      await go(issuer.page, path, `ph-preparation-${preparationId}`);
      await tid(issuer.page, `ph-issue-receiver-${preparationId}`).fill(h.PH.nurseA);
      const issuance = await confirmWrite(issuer.page, 'w57-issuer', `ph-cmd-issue-${preparationId}`, runner, 'issueItemPharmacy', { receiverStaffId: h.PH.nurseA });
      await showsText(issuer.page, 'ph-handover-receipt', 'Awaiting receipt');
      await visible(issuer.page, 'ph-handover-issue');
      if ((await testIds(issuer.page)).includes('ph-confirm-form')) throw new Error('Issuer could confirm the named recipient’s receipt');
      await shot(issuer.page, 'svc-w57e-ph-issued-en-390');
      await issuer.context.close();

      const receiver = await open('phReceiver', { label: 'w57-receiver', locale: 'en' });
      await go(receiver.page, `/pharmacy/requests/${requestId}/handovers/${issuance.handoverId}`, 'ph-handover-receipt');
      await click(receiver.page, 'ph-confirm-mode-accept');
      await confirmWrite(receiver.page, 'w57-receiver', 'ph-cmd-accept-handover', 'ph-confirm-actions', 'confirmHandoverPharmacy', { accepted: true, quantity: '5.000000' });
      await showsText(receiver.page, 'ph-handover-receipt', 'Accepted');
      await visible(receiver.page, 'ph-handover-boundary');
      await shot(receiver.page, 'svc-w57e-ph-received-en-390');
      await receiver.context.close();
      return { detail: 'Independent verifier and named receiver use different sessions. Three commands each sent once with confirmation, version and idempotency.' };
    });

    await sub('f', 'request list shows loading, a localized retryable error, then an empty result outside the Care team', async () => {
      const label = 'w57-loading';
      const c = await open('phEmpty', { label, locale: 'en' });
      h.failNextSvcRead('phEmpty', 'readPharmacyRequests');
      const release = h.pauseNextSvcRead('phEmpty', 'readPharmacyRequests');
      try {
        await navigateInApp(c.page, '/pharmacy');
        await visible(c.page, 'ph-requests-list-loading');
      } finally {
        release();
      }
      await visible(c.page, 'ph-requests-list-error');
      const error = await body(c.page);
      if (error.includes('SYNTHETIC-READ-FAULT')) throw new Error('Raw API error was rendered');
      await shot(c.page, 'svc-w57f-ph-retry-en-390');
      await tid(c.page, 'ph-requests-list-error').getByRole('button', { name: 'Try again', exact: true }).click();
      await visible(c.page, 'ph-requests-list-empty');
      const statuses = svcCalls(label).filter((call) => call.op === 'readPharmacyRequests').map((call) => call.status);
      await c.context.close();
      return { pass: statuses.join(',') === '500,200', detail: `Read statuses ${statuses.join(',')}; empty screen on retry` };
    });
  });

  // ===================================================================== W58 Nutrition
  await group('W58', 'Nutrition: the cook enters the workspace and opens an unreviewed request (server eligibility shown, nothing pre-selected, nothing sent); the nurse sees creation without a send; the outsider is denied; home and request in 8 layout combinations', async (sub) => {
    await sub('a', 'cook opens the workspace from the chooser, then the unreviewed request: eligibility as returned, no review command before a decision, nothing sent (en, light, 390)', async () => {
      const label = 'w58-cook';
      const c = await open('nuCook', { label, locale: 'en' });
      const problems = [];
      if (!(await testIds(c.page)).includes('workspace-nutrition')) problems.push('no workspace-nutrition');
      else {
        await click(c.page, 'workspace-nutrition');
        await visible(c.page, 'screen-nu-home', 20000);
      }
      await go(c.page, `/nutrition/requests/${fx.nuOpen.requestId}`, 'nu-request-header');
      const ids = await testIds(c.page);
      if (!ids.includes('nu-request-eligibility-NO_KNOWN_CONFLICT')) problems.push('eligibility code not shown as returned');
      if (!ids.includes('nu-review-decision')) problems.push('no review decision');
      if (ids.includes('nu-cmd-approve') || ids.includes('nu-cmd-refuse')) problems.push('a review command is offered before a decision');
      const errors = ids.filter(isErrorState);
      if (errors.length) problems.push(`error states ${errors.join(',')}`);
      const writes = apiLog(label).filter((l) => l.method !== 'GET' && SVC_PATH.test(l.path));
      if (writes.length) problems.push(`${writes.length} writes`);
      const l = await layoutChecks(c.page);
      if (l.overflow > 0) problems.push(`overflow ${l.overflow}px`);
      await shot(c.page, 'svc-w58a-nu-request-en-light-390');
      await c.context.close();
      return { pass: problems.length === 0, detail: problems.join('; ') || `request header and eligibility shown; ${svcCalls(label).length} hospital-services reads, 0 writes` };
    });
    await sub('b', 'nurse opens request creation: the form asks for the patient reference first and sends nothing (sq, dark, 320)', async () => {
      const label = 'w58-nurse';
      const c = await open('nuNurse', { label, locale: 'sq', scheme: 'dark', width: 320 });
      await go(c.page, '/nutrition/create', 'screen-nu-create');
      const ids = await testIds(c.page);
      const problems = [];
      if (!ids.includes('nu-create-incomplete')) problems.push('no incomplete hint');
      if (ids.includes('nu-cmd-create')) problems.push('create offered without input');
      if (c.errors.length) problems.push(`page errors: ${c.errors[0].split('\n')[0]}`);
      const t = await body(c.page);
      const raw = RAW_KEY.exec(t);
      if (raw) problems.push(`raw key "${raw[0]}"`);
      const calls = svcCalls(label);
      if (calls.length) problems.push(`${calls.length} hospital-services requests before any input`);
      const l = await layoutChecks(c.page);
      if (l.overflow > 0) problems.push(`overflow ${l.overflow}px`);
      await shot(c.page, 'svc-w58b-nu-create-sq-dark-320');
      await c.context.close();
      return { pass: problems.length === 0, detail: problems.join('; ') || 'creation waits for input; 0 hospital-services requests, 0 page errors' };
    });
    await sub('c', 'a member without nutrition codes sees no Nutrition workspace and is denied on every Nutrition deep link with zero requests', async () => {
      const c = await open('svcOutsider', { label: 'w58-outsider-home', locale: 'en' });
      const sees = (await testIds(c.page)).includes('workspace-nutrition');
      await c.context.close();
      const r = await denied('w58-outsider', ['/nutrition', '/nutrition/create', '/nutrition/context', '/nutrition/catalog', `/nutrition/requests/${fx.nuOpen.requestId}`, `/nutrition/requests/${fx.nuOpen.requestId}/work`]);
      return sees ? { pass: false, detail: `outsider sees workspace-nutrition; ${r.detail}` } : r;
    });
    await sub('d', 'nutrition home in 8 combinations', async () => matrix('nutrition', 'nuCook', '/nutrition', 'screen-nu-home'));
    await sub('e', 'nutrition request in 8 combinations', async () => matrix('nutrition-request', 'nuCook', `/nutrition/requests/${fx.nuOpen.requestId}`, 'nu-request-header'));
    await sub('f', 'authorized issue, delivery and receipt stay distinct and carry the selected room and portion count', async () => {
      const path = `/nutrition/requests/${fx.nuVerified.requestId}/work`;
      const cook = await open('nuAssignedCook', { label: 'w58-cook-work', locale: 'en' });
      await go(cook.page, path, 'nu-work-header');
      await cook.page.getByRole('textbox', { name: 'Intended room at issue', exact: true }).fill(h.NU.room1);
      await confirmWrite(cook.page, 'w58-cook-work', 'nu-cmd-issue', 'nu-work-actions', 'issueMealNutrition', { roomId: h.NU.room1, portions: 1 });
      await visible(cook.page, 'nu-custody-card');
      await tid(cook.page, 'nu-delivery-room').fill(h.NU.room1);
      await confirmWrite(cook.page, 'w58-cook-work', 'nu-cmd-deliver', 'nu-work-actions', 'recordDeliveryNutrition', { roomId: h.NU.room1 });
      await visible(cook.page, 'nu-custody-card');
      await shot(cook.page, 'svc-w58f-nu-delivered-en-390');
      await cook.context.close();

      const care = await open('nuNurse', { label: 'w58-receipt', locale: 'en' });
      await go(care.page, path, 'nu-work-header');
      await click(care.page, 'nu-receipt-decision-accept');
      await tid(care.page, 'nu-receipt-portions').fill('1');
      await click(care.page, 'nu-receipt-source-CARE');
      await confirmWrite(care.page, 'w58-receipt', 'nu-cmd-receipt', 'nu-work-actions', 'confirmDeliveryNutrition', { accepted: true, reportedPortions: 1, source: 'CARE' });
      await showsText(care.page, 'nu-custody-card', 'Receipt accepted');
      await visible(care.page, 'nu-work-receipt-boundary');
      await shot(care.page, 'svc-w58f-nu-confirmed-en-390');
      await care.context.close();
      return { detail: 'Separate issue, delivery and receipt with exact authority in two sessions. The room field has an accessible name.' };
    });

    await sub('g', 'new allergy evidence after issue keeps custody visible and withholds delivery', async () => {
      await h.reportSvcAllergy();
      const label = 'w58-new-allergy';
      const c = await open('nuAssignedCook', { label, locale: 'sq', scheme: 'dark', width: 320 });
      await go(c.page, `/nutrition/requests/${fx.nuIssued.requestId}/work`, 'nu-work-header');
      await visible(c.page, 'nu-work-stale-evidence');
      await visible(c.page, 'nu-custody-card');
      const ids = await testIds(c.page);
      const layout = await layoutChecks(c.page);
      const writes = svcCalls(label).filter((call) => call.method === 'POST').length;
      await shot(c.page, 'svc-w58g-nu-stale-evidence-sq-320');
      await c.context.close();
      return { pass: !ids.includes('nu-cmd-deliver') && !ids.includes('nu-delivery-room') && writes === 0 && layout.overflow === 0, detail: `Prior custody visible; delivery withheld; ${writes} writes; ${layout.overflow}px overflow` };
    });

    await sub('h', 'switching hospitals removes access to a request from the previous hospital', async () => {
      const label = 'w58-switch';
      const c = await open('svcSwitcher', { label, locale: 'en', initialHospital: h.IT.h1 });
      const url = `/nutrition/requests/${fx.nuOpen.requestId}`;
      await go(c.page, url, 'nu-request-header');
      await go(c.page, '/account', 'screen-account');
      await click(c.page, 'switch-hospital');
      await click(c.page, `select-hospital-${h.IT.h2}`);
      await visible(c.page, 'screen-workspace-home', 20000);
      const before = svcCalls(label).length;
      const hasNutrition = (await testIds(c.page)).includes('workspace-nutrition');
      await go(c.page, url, 'access-denied');
      const after = svcCalls(label).length;
      const verified = apiLog(label).some((call) => call.op === 'getHospitalContext' && call.hospital === h.IT.h2 && call.status === 200);
      const oldData = (await testIds(c.page)).includes('nu-request-header');
      await shot(c.page, 'svc-w58h-nu-switch-denied-en-390');
      await c.context.close();
      return { pass: verified && !hasNutrition && !oldData && before === after, detail: `Second context verified=${verified}; ${after - before} service requests after switching` };
    });
  });

  // ===================================================================== W59 Radiology + INT-49
  await group('W59', 'Radiology: a closure refused while an item is unresolved reads as a business-state refusal (INT-49)', async (sub) => {
    await sub('a', 'operator closes the order, confirms, and sees the business-state refusal (en, light, 320)', async () => {
      const label = 'w59-op';
      const c = await open('radOperator', { label, locale: 'en', width: 320 });
      await go(c.page, `/radiology/orders/${fx.radOpen.orderId}`, 'rad-order-header');
      await click(c.page, 'rad-cmd-close');
      await click(c.page, 'rad-order-actions-dialog-confirm');
      await visible(c.page, 'rad-order-actions-conflict-businessState', 20000);
      await c.page.waitForTimeout(500);
      const text = await body(c.page);
      const sent = posts(label, /\/completion$/);
      const l = await layoutChecks(c.page);
      await shot(c.page, 'svc-w59a-rad-close-refused-en-320');
      await c.context.close();
      const ok = sent.length === 1 && sent[0].status === 409 && text.includes('Not allowed in the current state') && !text.includes('Changed by someone else') && l.overflow === 0;
      return { pass: ok, detail: `closure requests=${sent.length} status=${sent[0]?.status}; overflow=${l.overflow}px` };
    });
  });

  // ===================================================================== W60 layout matrix
  await group('W60', 'Transport, Equipment, Laboratory and Radiology homes at sq/en × light/dark × 390/320 px: no overflow, targets ≥ 44 px, language and theme follow the settings, no raw keys', async (sub) => {
    const lum = (bg) => {
      const m = /rgba?\((\d+), (\d+), (\d+)/.exec(bg);
      return m ? (Number(m[1]) + Number(m[2]) + Number(m[3])) / 3 : -1;
    };
    for (const [letter, [area, actor, , url, screen]] of HOMES.map((x, i) => [String.fromCharCode(97 + i), x])) {
      await sub(letter, `${area} home in 8 combinations`, async () => {
        const problems = [];
        for (const locale of ['sq', 'en'])
          for (const scheme of ['light', 'dark'])
            for (const width of [390, 320]) {
              const tag = `${locale}-${scheme}-${width}`;
              const c = await open(actor, { label: `w60-${area}-${tag}`, locale, scheme, width });
              await go(c.page, url, screen);
              await c.page.waitForTimeout(400);
              const l = await layoutChecks(c.page);
              const t = await body(c.page);
              if (l.overflow > 0) problems.push(`${tag} overflow ${l.overflow}px`);
              if (l.offscreen > 0) problems.push(`${tag} ${l.offscreen} elements past the viewport`);
              if (l.small.length) problems.push(`${tag} small targets ${l.small.map((b) => `${b.id ?? b.label}(${b.w}x${b.h})`).join(';')}`);
              if (l.lang !== locale) problems.push(`${tag} lang=${l.lang}`);
              const L = lum(l.bg);
              if (scheme === 'dark' ? !(L >= 0 && L < 100) : !(L > 155)) problems.push(`${tag} background ${l.bg}`);
              const raw = RAW_KEY.exec(t);
              if (raw) problems.push(`${tag} raw key "${raw[0]}"`);
              await shot(c.page, `svc-w60-${area}-${tag}`);
              await c.context.close();
            }
        return { pass: problems.length === 0, detail: problems.slice(0, 6).join('; ') || '8 combinations clean' };
      });
    }
  });

  // ===================================================================== W61 isolation
  await check(
    'P16.08 network isolation: hospital-services contexts reach only the synthetic API and auth; every request authenticated and hospital-scoped; no page errors',
    async () => {
      const labels = new Set(mine.map((m) => m.label));
      const violations = world.violations.filter((v) => labels.has(v.label));
      const requests = world.log.filter((l) => l.host === 'api' && labels.has(l.label));
      const noBearer = requests.filter((l) => !l.auth).length;
      const svcReq = requests.filter((l) => SVC_PATH.test(l.path));
      const wrongHospital = svcReq.filter((l) => l.hospital !== world.actors.itCoord.svc.hospitalId).length;
      const noRequestId = requests.filter((l) => !l.requestId).length;
      const writes = svcReq.filter((l) => l.method !== 'GET');
      const missingKey = writes.filter((l) => !l.idem).length;
      const unrouted = h.svcUnrouted;
      const uncaught = mine.flatMap((m) => m.errors).filter((e) => !/Failed to load resource/.test(e));
      return {
        pass: violations.length === 0 && noBearer === 0 && wrongHospital === 0 && noRequestId === 0 && missingKey === 0 && unrouted.length === 0 && uncaught.length === 0,
        detail: `${labels.size} contexts; ${svcReq.length} hospital-services requests (${writes.length} writes, without Idempotency-Key=${missingKey}); without Bearer=${noBearer}; other hospital=${wrongHospital}; without X-Request-Id=${noRequestId}; blocked external requests=${violations.length}${violations.length ? ' ' + violations.slice(0, 3).map((v) => v.url).join(',') : ''}; unrouted=${unrouted.length}${unrouted.length ? ' ' + JSON.stringify(unrouted.slice(0, 3)) : ''}; page errors=${uncaught.length}${uncaught.length ? ' e.g. ' + String(uncaught[0]).slice(0, 160) : ''}`,
      };
    },
    'W61',
  );
}
