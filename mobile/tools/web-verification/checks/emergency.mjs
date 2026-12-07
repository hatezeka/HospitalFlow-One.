// W43–W52 — P16.07 Ambulance, Emergency Dispatch and Emergency Team in the actual Chrome
// rendering of the web export. Every emergency call is answered by the labelled synthetic
// contract backend (src/test-utils/emergency-backend.ts) through harness-backend.ts; the
// upstream facts are created by the test-only flow drivers through the REAL typed client.
// Synthetic data only; this is not a physical device and not a real emergency service.
import { layoutChecks, navigateInApp, testIds, tid } from '../lib.mjs';

const EM_PATH = /^\/api\/v1\/hospitals\/(ambulances|emergency-dispatch|emergency-team)(\/|$)/;
/** An untranslated `em.*` / `ops.*` key rendered as text. */
const RAW_KEY = /\b(em|ops)\.[a-z][A-Za-z]*(\.[A-Za-z0-9_]+)+\b/;

/** Wall-clock HH:MM of an instant in a zone (Node full ICU; used only to compute the expectation). */
const hhmm = (iso, timeZone) => new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso));

export async function runEmergency(s, { OPERATIONS }) {
  const { world, record, check, visible, click, pick, shot, apiLog } = s;
  /** Contexts opened by this module, with their page errors (session.contexts carries no label). */
  const mine = [];
  const open = async (actor, opts) => {
    const c = await s.open(actor, opts);
    mine.push({ label: opts.label, errors: c.errors });
    return c;
  };
  const h = world.harness;
  const EM = h.EM;
  const fx = await h.seedEmergency();
  const state = h.em.state;

  const emCalls = (label) => apiLog(label).filter((l) => EM_PATH.test(l.path));
  const posts = (label, re) => apiLog(label).filter((l) => l.method === 'POST' && re.test(l.path));
  const text = async (page, id) => (await tid(page, id).innerText()).replace(/\s+/g, ' ').trim();
  const body = async (page) => (await page.locator('body').innerText()).replace(/\s+/g, ' ');
  const checked = async (page, id) => (await tid(page, id).getAttribute('aria-checked')) === 'true';
  const go = async (page, url, screen) => {
    await navigateInApp(page, url);
    await visible(page, screen, 20000);
    await page.waitForTimeout(500);
  };
  /** No map, routing or external location rendering: no canvas, iframe, map image or map link. */
  const noMap = (page) =>
    page.evaluate(() => {
      const imgs = [...document.querySelectorAll('img')].filter((i) => /map|tile|osm|google/i.test(i.src));
      const links = [...document.querySelectorAll('a[href]')].filter((a) => /maps\.|openstreetmap|geo:/i.test(a.getAttribute('href') ?? ''));
      return { canvas: document.querySelectorAll('canvas').length, iframe: document.querySelectorAll('iframe').length, mapImages: imgs.length, mapLinks: links.length };
    });
  const mapFree = (m) => m.canvas === 0 && m.iframe === 0 && m.mapImages === 0 && m.mapLinks === 0;

  /** Runs lettered sub-checks under one top-level id and records the umbrella result. */
  async function group(id, name, body) {
    const subs = [];
    const sub = async (letter, subName, fn) => {
      await check(`${id} ${subName}`, fn, `${id}${letter}`);
      subs.push(s.results[s.results.length - 1]);
    };
    try {
      await body(sub);
    } catch (e) {
      record(`${id} setup`, false, String(e.message ?? e).split('\n')[0], `${id}z`);
      subs.push(s.results[s.results.length - 1]);
    }
    const fails = subs.filter((r) => r.pass === false).length;
    const notTested = subs.filter((r) => r.pass === null).length;
    record(name, fails ? false : notTested ? null : true, `${subs.length} sub-checks: ${subs.length - fails - notTested} pass, ${fails} fail, ${notTested} not tested`, id);
  }

  // ===================================================================== W43 entry and denial
  await group('W43', 'P16.07 workspace entry by perspective; denied actors and deep links start zero emergency requests', async (sub) => {
    await sub('a', 'fleet manager, crew lead, dispatcher and receiving doctor each see and open their workspace (en, light, 390)', async () => {
      const found = [];
      const problems = [];
      for (const [actor, ws, screen] of [
        ['emFleet', 'workspace-ambulances', 'screen-ambulance-home'],
        ['emLead', 'workspace-ambulances', 'screen-ambulance-home'],
        ['emDispatcher', 'workspace-dispatch', 'screen-dispatch-home'],
        ['rDoctor', 'workspace-emergencyTeam', 'screen-team-home'],
      ]) {
        const c = await open(actor, { label: `w43-${actor}`, locale: 'en' });
        const ids = await testIds(c.page);
        const entries = ids.filter((x) => x.startsWith('workspace-') && !['workspace-header', 'workspace-list'].includes(x) && !x.startsWith('workspace-header-'));
        found.push(`${actor}:[${entries.join(',')}]`);
        if (!ids.includes(ws)) problems.push(`${actor} lacks ${ws}`);
        else {
          await click(c.page, ws);
          await visible(c.page, screen, 20000);
          await shot(c.page, `em-w43a-${actor}-home-en-light-390`);
        }
        await c.context.close();
      }
      return { pass: problems.length === 0, detail: (problems.length ? problems.join('; ') + ' | ' : '') + found.join(' ') };
    });

    await sub('b', 'a member without emergency codes sees no emergency workspace; /ambulance, /dispatch and /emergency-team deep links are denied with zero emergency requests', async () => {
      const label = 'w43-outsider';
      const c = await open('emOutsider', { label, locale: 'en' });
      const ids = await testIds(c.page);
      const offered = ['workspace-ambulances', 'workspace-dispatch', 'workspace-emergencyTeam'].filter((x) => ids.includes(x));
      const denied = [];
      for (const url of ['/ambulance/vehicles', '/ambulance/missions', '/dispatch/cases', `/dispatch/cases/${fx.case1}`, '/emergency-team/cases', `/emergency-team/cases/${fx.incoming1}/handover`]) {
        await navigateInApp(c.page, url);
        await visible(c.page, 'access-denied', 20000);
        denied.push(url.split('/').slice(0, 3).join('/'));
      }
      await shot(c.page, 'em-w43b-outsider-denied-en-light-390');
      const calls = emCalls(label);
      await c.context.close();
      return { pass: offered.length === 0 && calls.length === 0, detail: `offered=${offered.join(',') || 'none'}; denied ${denied.length}/6; emergency requests=${calls.length}` };
    });

    await sub('c', 'a nurse is denied the Team configuration and a crew lead a malformed mission id, with zero new emergency requests', async () => {
      const nurse = await open('rNurse', { label: 'w43-nurse', locale: 'en' });
      const before = emCalls('w43-nurse').length;
      await navigateInApp(nurse.page, '/emergency-team/configuration');
      await visible(nurse.page, 'access-denied', 20000);
      await nurse.page.waitForTimeout(800);
      const nurseNew = emCalls('w43-nurse').length - before;
      await nurse.context.close();
      const lead = await open('emLead', { label: 'w43-lead', locale: 'en' });
      const before2 = emCalls('w43-lead').length;
      await navigateInApp(lead.page, '/ambulance/missions/not-a-uuid/transport');
      await visible(lead.page, 'access-denied', 20000);
      await lead.page.waitForTimeout(800);
      const leadNew = emCalls('w43-lead').length - before2;
      await shot(lead.page, 'em-w43c-malformed-mission-denied-en-light-390');
      await lead.context.close();
      return { pass: nurseNew === 0 && leadNew === 0, detail: `nurse configuration requests=${nurseNew}; malformed mission requests=${leadNew}` };
    });
  });

  // ===================================================================== W44 fleet, crew and shifts
  await group('W44', 'Ambulance fleet, crew and shift screens show the server-evaluated state (list, empty, error + retry)', async (sub) => {
    let fleet;
    await sub('a', 'fleet manager: vehicles of the hospital only, availability as text', async () => {
      fleet = await open('emFleet', { label: 'w44-fleet', locale: 'en' });
      await click(fleet.page, 'workspace-ambulances');
      await click(fleet.page, 'ambulance-link-vehicles');
      await visible(fleet.page, 'ambulance-vehicle-AMB-01', 20000);
      const ids = await testIds(fleet.page);
      const r1 = await text(fleet.page, 'ambulance-vehicle-AMB-01');
      const r2 = await text(fleet.page, 'ambulance-vehicle-AMB-02');
      await shot(fleet.page, 'em-w44a-vehicles-en-light-390');
      const other = ids.includes('ambulance-vehicle-EAST-01');
      return { pass: !other && r1.length > 0 && r2.length > 0, detail: `AMB-01="${r1.slice(0, 90)}"; AMB-02="${r2.slice(0, 90)}"; other hospital listed=${other}` };
    });
    await sub('b', 'vehicle detail opens with its card and history', async () => {
      await click(fleet.page, 'ambulance-vehicle-AMB-02');
      await visible(fleet.page, 'ambulance-vehicle-card', 20000);
      const card = await text(fleet.page, 'ambulance-vehicle-card');
      await shot(fleet.page, 'em-w44b-vehicle-detail-en-light-390');
      return { pass: /AMB-02/.test(card), detail: card.slice(0, 160) };
    });
    await sub('c', 'a filter without vehicles shows the empty state', async () => {
      await fleet.page.goBack();
      await visible(fleet.page, 'ambulance-vehicle-AMB-01', 20000);
      await click(fleet.page, 'ambulance-vehicles-state-RETIRED');
      await visible(fleet.page, 'ambulance-vehicles-empty', 20000);
      return { pass: true, detail: 'ambulance-vehicles-empty' };
    });
    await sub('d', 'a server error shows the error state; "Try again" re-reads and recovers (no automatic retry)', async () => {
      await fleet.context.close();
      // A fresh session (no cached list); the next vehicles read of this fleet manager fails once.
      const label = 'w44-error';
      const c = await open('emFleet', { label, locale: 'en' });
      const listRead = (l) => l.method === 'GET' && l.path.endsWith('/ambulances/vehicles') && l.query.includes('state=ACTIVE');
      let injected = 0;
      await click(c.page, 'workspace-ambulances');
      await visible(c.page, 'screen-ambulance-home', 20000);
      h.emFaultOnce(
        (r) => {
          const hit = r.method === 'GET' && r.path.endsWith('/ambulances/vehicles') && r.query.get('state') === 'ACTIVE';
          if (hit) injected++;
          return hit;
        },
        { status: 500, body: { error: { code: 'INTERNAL_ERROR', message: 'synthetic' } } },
      );
      await click(c.page, 'ambulance-link-vehicles');
      await visible(c.page, 'ambulance-vehicles-error', 20000);
      await c.page.waitForTimeout(2000);
      const afterError = apiLog(label).filter(listRead).length;
      await shot(c.page, 'em-w44d-vehicles-error-en-light-390');
      await c.page.getByText('Try again').first().click();
      await visible(c.page, 'ambulance-vehicle-AMB-01', 20000);
      const afterRetry = apiLog(label).filter(listRead).length;
      await c.context.close();
      return { pass: injected === 1 && afterError === 1 && afterRetry - afterError === 1, detail: `injected=${injected}; list reads until the error settled=${afterError} (no automatic retry); after "Try again"=${afterRetry - afterError}` };
    });
    await sub('e', 'shift manager: current shifts and crews with their members (driver, clinician lead)', async () => {
      const c = await open('emShifts', { label: 'w44-shifts', locale: 'en' });
      await click(c.page, 'workspace-ambulances');
      await click(c.page, 'ambulance-link-shifts');
      await visible(c.page, `ambulance-shift-${fx.shift1}`, 20000);
      const shift2 = await tid(c.page, `ambulance-shift-${fx.shift2}`).isVisible();
      await shot(c.page, 'em-w44e-shifts-en-light-390');
      await c.page.goBack();
      await click(c.page, 'ambulance-link-crews');
      await click(c.page, 'ambulance-crew-CREW-WEB1');
      await visible(c.page, 'ambulance-crew-card', 20000);
      await c.page.locator('[data-testid^="ambulance-member-DRV-01"]').first().waitFor({ timeout: 20000 });
      const members = (await testIds(c.page)).filter((x) => x.startsWith('ambulance-member-'));
      await shot(c.page, 'em-w44e-crew-en-light-390');
      await c.context.close();
      return { pass: shift2 && members.some((m) => m.startsWith('ambulance-member-CLN-01')), detail: `shift2 listed=${shift2}; members=${members.join(',')}` };
    });
  });

  // ===================================================================== W45 mission acceptance
  await group('W45', 'Mission assignment and execution: the crew lead accepts only after confirmation; the driver is not offered it', async (sub) => {
    let lead2;
    await sub('a', 'crew lead of CREW-WEB2 sees EMS-WEB-2 (Assigned) and its separate responsibilities', async () => {
      lead2 = await open('emLead2', { label: 'w45-lead2', locale: 'en' });
      await click(lead2.page, 'workspace-ambulances');
      await click(lead2.page, 'ambulance-link-missions');
      await visible(lead2.page, `ambulance-mission-${fx.mission2Ref}`, 20000);
      const row = await text(lead2.page, `ambulance-mission-${fx.mission2Ref}`);
      const other = await tid(lead2.page, `ambulance-mission-${fx.mission1Ref}`).isVisible().catch(() => false);
      await click(lead2.page, `ambulance-mission-${fx.mission2Ref}`);
      await visible(lead2.page, 'ambulance-mission-card', 20000);
      await visible(lead2.page, 'mission-responsibilities-boundaries', 20000);
      const boundaries = await text(lead2.page, 'mission-responsibilities-boundaries');
      await shot(lead2.page, 'em-w45a-mission-assigned-en-light-390');
      return { pass: /Assigned/.test(row) && !other && /never confirms arrival/.test(boundaries), detail: `row="${row.slice(0, 80)}"; other crew's mission listed=${other}; boundaries="${boundaries.slice(0, 120)}"` };
    });
    await sub('b', 'acceptance: no request before the confirmation; then exactly one POST with the read version and an Idempotency-Key', async () => {
      const v0 = state.missions.get(fx.mission2).version;
      await click(lead2.page, 'ambulance-mission-cmd-accept');
      await visible(lead2.page, 'ambulance-mission-actions-dialog-confirm', 10000);
      const early = posts('w45-lead2', /\/accept$/).length;
      await shot(lead2.page, 'em-w45b-accept-confirmation-en-light-390');
      await click(lead2.page, 'ambulance-mission-actions-dialog-confirm');
      for (let i = 0; i < 40 && state.missions.get(fx.mission2).status !== 'ACCEPTED'; i++) await lead2.page.waitForTimeout(250);
      await lead2.page.waitForTimeout(800);
      const sent = posts('w45-lead2', /\/accept$/);
      await shot(lead2.page, 'em-w45b-accepted-en-light-390');
      await lead2.context.close();
      const ok = early === 0 && sent.length === 1 && sent[0].body?.version === v0 && !!sent[0].idem && state.missions.get(fx.mission2).status === 'ACCEPTED';
      return { pass: ok, detail: `before confirm=${early}; posts=${sent.length}; body=${JSON.stringify(sent[0]?.body)}; key=${sent[0]?.idem ? 'present' : 'missing'}; status=${state.missions.get(fx.mission2).status}` };
    });
    await sub('c', 'the driver of CREW-WEB1 sees MSN-WEB-1 without the lead-only commands', async () => {
      const d = await open('emDriver', { label: 'w45-driver', locale: 'en' });
      await click(d.page, 'workspace-ambulances');
      await click(d.page, 'ambulance-link-missions');
      await click(d.page, `ambulance-mission-${fx.mission1Ref}`);
      await visible(d.page, 'ambulance-mission-card', 20000);
      await d.page.waitForTimeout(800);
      const ids = await testIds(d.page);
      const leadCmds = ids.filter((x) => /^ambulance-mission-cmd-(accept|complete|cancel)/.test(x));
      const postsMade = apiLog('w45-driver').filter((l) => l.method === 'POST').length;
      await shot(d.page, 'em-w45c-driver-mission-en-light-390');
      await d.context.close();
      return { pass: leadCmds.length === 0 && postsMade === 0, detail: `lead-only commands shown=${leadCmds.join(',') || 'none'}; posts=${postsMade}` };
    });
  });

  // ===================================================================== W46 location, ETA, hospital time
  await group('W46', 'GPS, trajectory and ETA are attributed text with source, accuracy and uncertainty; times follow the hospital zone', async (sub) => {
    let lead;
    await sub('a', 'location: the crew-device position with measurement time, accuracy and source; no map; a position never confirms arrival', async () => {
      lead = await open('emLead', { label: 'w46-lead', locale: 'en' });
      await go(lead.page, `/ambulance/missions/${fx.mission1}/location`, 'screen-ambulance-mission-location');
      await visible(lead.page, 'ambulance-position-card-current', 20000);
      const card = await text(lead.page, 'ambulance-position-card-current');
      const noArrival = await text(lead.page, 'ambulance-location-no-arrival');
      const trajectory = await tid(lead.page, 'ambulance-trajectory').isVisible().catch(() => false);
      const m = await noMap(lead.page);
      await shot(lead.page, 'em-w46a-location-en-light-390');
      const ok = /10\.50000, 20\.25000/.test(card) && /± 12 m/.test(card) && /Crew device/.test(card) && /never confirm arrival/.test(noArrival) && mapFree(m);
      return { pass: ok, detail: `card="${card.slice(0, 200)}"; trajectory section=${trajectory}; map elements=${JSON.stringify(m)}` };
    });
    await sub('b', 'transport: the estimate shows its source, ± uncertainty and "never a guarantee"; arrival only by the explicit operation', async () => {
      await go(lead.page, `/ambulance/missions/${fx.mission1}/transport`, 'screen-ambulance-mission-transport');
      await visible(lead.page, 'ambulance-eta-current', 20000);
      const eta = await text(lead.page, 'ambulance-eta-current');
      const not = await text(lead.page, 'ambulance-eta-not-guarantee');
      const rule = await tid(lead.page, 'ambulance-destination-arrival-rule').isVisible();
      await shot(lead.page, 'em-w46b-transport-eta-en-light-390');
      await lead.context.close();
      return { pass: /Crew estimate/.test(eta) && /± 5 min/.test(eta) && /never a guarantee/.test(not) && rule, detail: `eta="${eta.slice(0, 160)}"; not-guarantee="${not}"; arrival rule=${rule}` };
    });
    await sub('c', 'with the device in Asia/Tokyo, mission, case and incoming times render in the hospital zone (Europe/Berlin)', async () => {
      const results = [];
      const probes = [
        ['emLead', `/ambulance/missions/${fx.mission1}`, 'ambulance-mission-card', state.missions.get(fx.mission1).createdAt],
        ['emDispatcher', `/dispatch/cases/${fx.case1}`, 'dispatch-case-card', state.cases.get(fx.case1).createdAt],
        ['rDoctor', `/emergency-team/cases/${fx.incoming1}`, 'team-case-header', state.incoming.get(fx.incoming1).createdAt],
      ];
      for (const [actor, url, card, instant] of probes) {
        const c = await open(actor, { label: `w46-tokyo-${actor}`, locale: 'en', timezoneId: 'Asia/Tokyo' });
        await navigateInApp(c.page, url);
        await visible(c.page, card, 20000);
        await c.page.waitForTimeout(800);
        const t = await body(c.page);
        const berlin = hhmm(instant, 'Europe/Berlin');
        const tokyo = hhmm(instant, 'Asia/Tokyo');
        results.push({ actor, berlin, tokyo, hasBerlin: t.includes(berlin), hasTokyo: t.includes(tokyo) });
        await shot(c.page, `em-w46c-tokyo-device-${actor}-en-light-390`);
        await c.context.close();
      }
      return { pass: results.every((r) => r.hasBerlin && !r.hasTokyo), detail: results.map((r) => `${r.actor}: Berlin ${r.berlin} shown=${r.hasBerlin}, Tokyo ${r.tokyo} shown=${r.hasTokyo}`).join('; ') };
    });
  });

  // ===================================================================== W47 layout matrix
  await group('W47', 'Ambulance, Dispatch and Team screens at sq/en × light/dark × 390/320 px: no overflow, targets ≥ 44 px, language and theme follow the settings, no raw keys', async (sub) => {
    const areas = [
      ['ambulance', 'emLead', [['home', '/ambulance', 'screen-ambulance-home'], ['mission', `/ambulance/missions/${fx.mission1}`, 'ambulance-mission-card'], ['transport', `/ambulance/missions/${fx.mission1}/transport`, 'ambulance-eta-current']]],
      ['dispatch', 'emDispatcher', [['home', '/dispatch', 'screen-dispatch-home'], ['case', `/dispatch/cases/${fx.case1}`, 'dispatch-case-card'], ['monitoring', `/dispatch/cases/${fx.case1}/missions/${fx.mission1}`, 'dispatch-eta-current']]],
      ['team', 'rDoctor', [['home', '/emergency-team', 'screen-team-home'], ['cases', '/emergency-team/cases', `team-case-${fx.incoming1}`], ['case', `/emergency-team/cases/${fx.incoming1}`, 'team-case-header'], ['tracking', `/emergency-team/cases/${fx.incoming1}/tracking`, 'team-eta-reported']]],
    ];
    const lum = (bg) => {
      const m = /rgba?\((\d+), (\d+), (\d+)/.exec(bg);
      return m ? (Number(m[1]) + Number(m[2]) + Number(m[3])) / 3 : -1;
    };
    for (const [letter, [area, actor, screens]] of areas.map((a, i) => [String.fromCharCode(97 + i), a])) {
      await sub(letter, `${area}: ${screens.map((x) => x[0]).join(', ')} in 8 combinations`, async () => {
        const problems = [];
        let probes = 0;
        for (const locale of ['sq', 'en'])
          for (const scheme of ['light', 'dark'])
            for (const width of [390, 320]) {
              const tag = `${locale}-${scheme}-${width}`;
              const c = await open(actor, { label: `w47-${area}-${tag}`, locale, scheme, width });
              for (const [name, url, ready] of screens) {
                await navigateInApp(c.page, url);
                await visible(c.page, ready, 20000);
                await c.page.waitForTimeout(600);
                const l = await layoutChecks(c.page);
                const t = await body(c.page);
                probes++;
                if (l.overflow > 0) problems.push(`${tag}/${name} overflow ${l.overflow}px`);
                if (l.offscreen > 0) problems.push(`${tag}/${name} ${l.offscreen} elements past the viewport`);
                if (l.small.length) problems.push(`${tag}/${name} small targets ${l.small.map((b) => `${b.id ?? b.label}(${b.w}x${b.h})`).join(';')}`);
                if (l.lang !== locale) problems.push(`${tag}/${name} lang=${l.lang}`);
                const L = lum(l.bg);
                if (scheme === 'dark' ? !(L >= 0 && L < 100) : !(L > 155)) problems.push(`${tag}/${name} background ${l.bg}`);
                const raw = RAW_KEY.exec(t);
                if (raw) problems.push(`${tag}/${name} raw key "${raw[0]}"`);
                await shot(c.page, `em-w47-${area}-${tag}-${name}`);
              }
              await c.context.close();
            }
        return { pass: problems.length === 0, detail: problems.length ? problems.slice(0, 10).join(' | ') : `${probes} screen renders clean` };
      });
    }
  });

  // ===================================================================== W48 dispatch
  await group('W48', 'Emergency Dispatch: case queue, registration, operational priority, human classification, monitoring and sharing', async (sub) => {
    let d;
    await sub('a', 'the queue lists the open cases with status and operational priority as text', async () => {
      d = await open('emDispatcher', { label: 'w48-dispatcher', locale: 'en' });
      await click(d.page, 'workspace-dispatch');
      await click(d.page, 'dispatch-link-cases');
      await visible(d.page, `dispatch-case-${fx.case2Ref}`, 20000);
      const row = await text(d.page, `dispatch-case-${fx.case2Ref}`);
      const one = await tid(d.page, `dispatch-case-${fx.case1Ref}`).isVisible();
      await shot(d.page, 'em-w48a-case-queue-en-light-390');
      return { pass: one && /Operational priority: High/.test(row) && /Coordinating/.test(row), detail: `CASE-WEB-2="${row.slice(0, 120)}"; CASE-WEB-1 listed=${one}` };
    });
    await sub('b', 'registration: identity unknown, no priority pre-selected; one POST with the contract body; lands on the case', async () => {
      await click(d.page, 'dispatch-cases-register');
      await visible(d.page, 'dispatch-register-identity', 20000);
      const pre = [];
      for (const p of ['LOW', 'NORMAL', 'HIGH', 'URGENT']) if (await checked(d.page, `dispatch-register-priority-${p}`)) pre.push(p);
      await d.page.locator('[data-testid="dispatch-register-reference"]').fill('case-web-3');
      await click(d.page, 'dispatch-register-submit');
      await visible(d.page, 'dispatch-case-card', 20000);
      const card = await text(d.page, 'dispatch-case-card');
      const sent = posts('w48-dispatcher', /\/emergency-dispatch\/cases$/);
      await shot(d.page, 'em-w48b-registered-case-en-light-390');
      return { pass: pre.length === 0 && sent.length === 1 && JSON.stringify(sent[0].body) === JSON.stringify({ reference: 'CASE-WEB-3', patientIdentity: 'UNKNOWN' }) && /CASE-WEB-3/.test(card) && /Reported/.test(card), detail: `pre-selected=${pre.join(',') || 'none'}; body=${JSON.stringify(sent[0]?.body)}; card="${card.slice(0, 100)}"` };
    });
    await sub('c', 'operational priority is a dispatcher setting chosen explicitly; no clinical value is suggested', async () => {
      await visible(d.page, 'dispatch-coord-form', 20000);
      const pre = [];
      for (const p of ['LOW', 'NORMAL', 'HIGH', 'URGENT']) if (await checked(d.page, `dispatch-coord-priority-${p}`).catch(() => false)) pre.push(p);
      await click(d.page, 'dispatch-coord-priority-URGENT');
      await click(d.page, 'dispatch-coord-submit');
      const caseId = /cases\/([0-9a-f-]{36})/.exec(d.page.url())?.[1];
      for (let i = 0; i < 40 && state.cases.get(caseId)?.priority !== 'URGENT'; i++) await d.page.waitForTimeout(250);
      await d.page.waitForTimeout(800);
      const card = await text(d.page, 'dispatch-case-card');
      const noSuggestion = await tid(d.page, 'dispatch-classification-no-suggestion').isVisible().catch(() => false);
      const suggestion = noSuggestion ? await text(d.page, 'dispatch-classification-no-suggestion') : '';
      await shot(d.page, 'em-w48c-priority-urgent-en-light-390');
      return { pass: state.cases.get(caseId)?.priority === 'URGENT' && /Urgent/.test(card) && (!noSuggestion || /no triage, no severity, no treatment/.test(suggestion)), detail: `pre-selected priority=${pre.join(',') || 'none'} (current value shown); server priority=${state.cases.get(caseId)?.priority}; no-suggestion statement=${noSuggestion}` };
    });
    await sub('d', 'mission monitoring: crew ETA with source, ± uncertainty, "never a guarantee"; the position as reported; reads only', async () => {
      const before = apiLog('w48-dispatcher').filter((l) => l.method !== 'GET').length;
      await go(d.page, `/dispatch/cases/${fx.case1}/missions/${fx.mission1}`, 'screen-dispatch-mission');
      await visible(d.page, 'dispatch-eta-current', 20000);
      const eta = await text(d.page, 'dispatch-eta-current');
      const not = await text(d.page, 'dispatch-eta-not-guarantee');
      await visible(d.page, 'dispatch-position-card-current', 20000);
      const pos = await text(d.page, 'dispatch-position-card-current');
      const custody = await text(d.page, 'dispatch-mission-responsibilities-custody').catch(() => '');
      const m = await noMap(d.page);
      const writes = apiLog('w48-dispatcher').filter((l) => l.method !== 'GET').length - before;
      await shot(d.page, 'em-w48d-monitoring-en-light-390');
      const ok = /Crew estimate/.test(eta) && /± 5 min/.test(eta) && /never a guarantee/.test(not) && /10\.50000, 20\.25000/.test(pos) && /In ambulance custody/.test(custody) && writes === 0 && mapFree(m);
      return { pass: ok, detail: `eta="${eta.slice(0, 100)}"; position="${pos.slice(0, 80)}"; custody="${custody.slice(0, 60)}"; writes=${writes}; map=${JSON.stringify(m)}` };
    });
    await sub('e', 'destination sharing: the grant scope and state are shown; diversion is an explicit revoke of the exact grant', async () => {
      await go(d.page, `/dispatch/cases/${fx.case1}/missions/${fx.mission1}/sharing`, 'screen-dispatch-sharing');
      await visible(d.page, 'dispatch-grant-card', 20000);
      const card = await text(d.page, 'dispatch-grant-card');
      const diversion = await text(d.page, 'dispatch-sharing-diversion');
      await shot(d.page, 'em-w48e-sharing-en-light-390');
      await d.context.close();
      return { pass: /EMERGENCY_COORDINATION_V1/.test(card) && /Acknowledged|Offered/.test(card) && /Revoke the exact grant/.test(diversion), detail: `grant="${card.slice(0, 140)}"; diversion="${diversion.slice(0, 100)}"` };
    });
    await sub('f', 'classification: the designated emergency doctor chooses explicitly (nothing pre-selected), confirms; the attestation is shown', async () => {
      const doc = await open('emClassifier', { label: 'w48-classifier', locale: 'en' });
      await go(doc.page, `/dispatch/cases/${fx.case2}`, 'screen-dispatch-case');
      await visible(doc.page, 'dispatch-classification-no-suggestion', 20000);
      const pre = [];
      for (const a of ['UNKNOWN', 'HUMAN_ASSESSMENT_RECORDED']) if (await checked(doc.page, `dispatch-attestation-${a}`)) pre.push(a);
      const submitBefore = await tid(doc.page, 'dispatch-attestation-submit').isVisible().catch(() => false);
      await click(doc.page, 'dispatch-attestation-HUMAN_ASSESSMENT_RECORDED');
      await click(doc.page, 'dispatch-attestation-submit');
      await visible(doc.page, 'dispatch-attestation-actions-dialog-confirm', 10000);
      const early = posts('w48-classifier', /\/classifications$/).length;
      await click(doc.page, 'dispatch-attestation-actions-dialog-confirm');
      await visible(doc.page, 'dispatch-classification-card', 20000);
      await doc.page.waitForTimeout(800);
      const card = await text(doc.page, 'dispatch-classification-card');
      const sent = posts('w48-classifier', /\/classifications$/);
      await shot(doc.page, 'em-w48f-classification-en-light-390');
      await doc.context.close();
      return { pass: pre.length === 0 && !submitBefore && early === 0 && sent.length === 1 && /Human assessment recorded/.test(card), detail: `pre-selected=${pre.join(',') || 'none'}; submit before choice=${submitBefore}; before confirm=${early}; posts=${sent.length}; card="${card.slice(0, 100)}"` };
    });
  });

  // ===================================================================== W49 team readiness
  await group('W49', 'Emergency Team readiness: team, explicit room reservation (not occupancy), system-evaluated readiness', async (sub) => {
    let co;
    await sub('a', 'the coordinator opens the incoming case from the queue; the assigned team is shown', async () => {
      co = await open('rCoord', { label: 'w49-coord', locale: 'en' });
      await click(co.page, 'workspace-emergencyTeam');
      await click(co.page, 'team-link-cases');
      await click(co.page, `team-case-${fx.incoming1}`);
      await visible(co.page, 'team-case-header', 20000);
      const header = await text(co.page, 'team-case-header');
      // The contract publishes the assignment (shown by reference), not the roster code.
      const assignmentId = state.incoming.get(fx.incoming1).assignments.find((a) => !a.releasedAt).assignmentId;
      await click(co.page, 'team-case-link-team');
      await visible(co.page, 'screen-team-assignment', 20000);
      await visible(co.page, `team-assignment-${assignmentId}`, 20000);
      const row = await text(co.page, `team-assignment-${assignmentId}`);
      await shot(co.page, 'em-w49a-team-assignment-en-light-390');
      return { pass: /Not ready/.test(header) && /Current team/.test(header) && row.length > 0, detail: `readiness shown "Not ready"=${/Not ready/.test(header)}; current assignment row="${row.slice(0, 100)}"` };
    });
    await sub('b', 'room reservation: a free room is chosen explicitly, confirmed, sent once with an Idempotency-Key; occupancy is not inferred', async () => {
      await co.page.goBack();
      await click(co.page, 'team-case-link-room');
      await visible(co.page, 'team-room-not-occupancy', 20000);
      await pick(co.page, 'team-room-room', EM.room1);
      await click(co.page, 'team-room-cmd');
      await visible(co.page, 'team-room-actions-dialog-confirm', 10000);
      const early = apiLog('w49-coord').filter((l) => l.method === 'POST' && l.op === 'reserveEmergencyReceivingRoom').length;
      await click(co.page, 'team-room-actions-dialog-confirm');
      await co.page.locator('[data-testid^="team-reservation-"]').first().waitFor({ timeout: 20000 });
      const sent = apiLog('w49-coord').filter((l) => l.method === 'POST' && l.op === 'reserveEmergencyReceivingRoom');
      const reservations = state.incoming.get(fx.incoming1).reservations.filter((r) => !r.releasedAt);
      await shot(co.page, 'em-w49b-room-reserved-en-light-390');
      return { pass: early === 0 && sent.length === 1 && !!sent[0].idem && reservations.length === 1 && reservations[0].roomId === EM.room1, detail: `before confirm=${early}; posts=${sent.length} (${sent[0]?.op}); key=${sent[0]?.idem ? 'present' : 'missing'}; active reservations=${reservations.length}` };
    });
    await sub('c', 'after the preparations are recorded, the coordinator asks the system to confirm readiness; the result is what the system returns', async () => {
      await h.emPreparations(fx.incoming1);
      // A reload would be a launch deep link (never resumed by design); re-open the case in the app instead.
      await go(co.page, '/emergency-team', 'screen-team-home');
      await go(co.page, `/emergency-team/cases/${fx.incoming1}`, 'team-case-header');
      await visible(co.page, 'team-case-cmd-readiness', 30000);
      await click(co.page, 'team-case-cmd-readiness');
      await visible(co.page, 'team-case-actions-dialog-confirm', 10000);
      await click(co.page, 'team-case-actions-dialog-confirm');
      for (let i = 0; i < 40 && !state.incoming.get(fx.incoming1).ready; i++) await co.page.waitForTimeout(250);
      await co.page.waitForTimeout(1000);
      const header = await text(co.page, 'team-case-header');
      await shot(co.page, 'em-w49c-ready-en-light-390');
      await co.context.close();
      return { pass: state.incoming.get(fx.incoming1).ready === true && /Ready/.test(header.replace(/Not ready/g, '')), detail: `server ready=${state.incoming.get(fx.incoming1).ready}; header="${header.slice(0, 140)}"` };
    });
  });

  // ===================================================================== W50 arrival, handover, acceptance
  await group('W50', 'Arrival is not handover; the versioned handover is reviewed and accepted on the exact current version; responsibility moves only by the system', async (sub) => {
    await h.emArriveAndPrepare(fx.mission1, fx.destination1);
    await sub('a', 'the crew lead submits the prepared handover after confirmation; submission does not transfer responsibility', async () => {
      const lead = await open('emLead', { label: 'w50-lead', locale: 'en' });
      await go(lead.page, `/ambulance/missions/${fx.mission1}/handover`, 'screen-ambulance-mission-handover');
      await visible(lead.page, 'ambulance-handover-submit', 20000);
      const boundary = await text(lead.page, 'ambulance-handover-boundary');
      await click(lead.page, 'ambulance-handover-submit');
      await visible(lead.page, 'ambulance-handover-actions-dialog-confirm', 10000);
      const early = apiLog('w50-lead').filter((l) => l.method === 'POST' && l.op === 'submitAmbulanceTransportHandover').length;
      await click(lead.page, 'ambulance-handover-actions-dialog-confirm');
      for (let i = 0; i < 40 && !state.missions.get(fx.mission1).handover?.submittedAt; i++) await lead.page.waitForTimeout(250);
      await lead.page.waitForTimeout(800);
      const sent = apiLog('w50-lead').filter((l) => l.method === 'POST' && l.op === 'submitAmbulanceTransportHandover');
      const card = await text(lead.page, 'ambulance-handover-card');
      await shot(lead.page, 'em-w50a-handover-submitted-en-light-390');
      await lead.context.close();
      const m = state.missions.get(fx.mission1);
      return { pass: early === 0 && sent.length === 1 && !!sent[0].idem && !!m.handover.submittedAt && m.custody === 'IN_AMBULANCE_CUSTODY' && /does not transfer clinical responsibility/.test(boundary), detail: `before confirm=${early}; posts=${sent.length}; card="${card.slice(0, 100)}"; custody=${m.custody}` };
    });
    await sub('b', 'the nurse observes the arrival explicitly (nothing pre-selected), confirms; custody stays with the crew and nothing is accepted', async () => {
      const n = await open('rNurse', { label: 'w50-nurse', locale: 'en' });
      await go(n.page, `/emergency-team/cases/${fx.incoming1}/tracking`, 'screen-team-tracking');
      await visible(n.page, 'team-arrival-not-acceptance', 20000);
      const noArrival = await text(n.page, 'team-tracking-no-arrival');
      const pre = [];
      for (const o of ['OBSERVED', 'DISCREPANCY']) if (await checked(n.page, `team-arrival-choice-${o}`)) pre.push(o);
      const cmdBefore = await tid(n.page, 'team-arrival-cmd').isVisible().catch(() => false);
      await click(n.page, 'team-arrival-choice-OBSERVED');
      await click(n.page, 'team-arrival-cmd');
      await visible(n.page, 'team-arrival-actions-dialog-confirm', 10000);
      const early = posts('w50-nurse', /\/arrivals$/).length;
      await click(n.page, 'team-arrival-actions-dialog-confirm');
      for (let i = 0; i < 40 && state.incoming.get(fx.incoming1).arrivals.length === 0; i++) await n.page.waitForTimeout(250);
      await n.page.waitForTimeout(1000);
      const latest = await text(n.page, 'team-arrival-latest');
      const sent = posts('w50-nurse', /\/arrivals$/);
      const acceptance = apiLog().filter((l) => l.method === 'POST' && /\/handover\/acceptance$/.test(l.path)).length;
      await shot(n.page, 'em-w50b-arrival-observed-en-light-390');
      await n.context.close();
      const custody = state.missions.get(fx.mission1).custody;
      return {
        pass: pre.length === 0 && !cmdBefore && early === 0 && sent.length === 1 && sent[0].body?.observation === 'OBSERVED' && /observed/i.test(latest) && acceptance === 0 && custody === 'IN_AMBULANCE_CUSTODY' && /never confirms the arrival/.test(noArrival),
        detail: `pre-selected=${pre.join(',') || 'none'}; command before choice=${cmdBefore}; before confirm=${early}; posts=${sent.length}; latest="${latest.slice(0, 80)}"; acceptance posts=${acceptance}; custody=${custody}`,
      };
    });
    let doc;
    await sub('c', 'the doctor reviews explicitly (no decision pre-selected); acceptance is blocked until the version is reviewed; a review is not acceptance', async () => {
      doc = await open('rDoctor', { label: 'w50-doctor', locale: 'en' });
      await go(doc.page, `/emergency-team/cases/${fx.incoming1}/handover`, 'screen-team-handover');
      await visible(doc.page, 'team-review-form', 20000);
      const blocker = await tid(doc.page, 'team-accept-blocker-notReviewed').isVisible().catch(() => false);
      const acceptBefore = await tid(doc.page, 'team-handover-cmd-accept').isVisible().catch(() => false);
      const pre = [];
      for (const a of ['REVIEWED', 'CLARIFICATION_REQUIRED', 'DEFERRED']) if (await checked(doc.page, `team-review-action-${a}`)) pre.push(a);
      await shot(doc.page, 'em-w50c-handover-review-en-light-390');
      await click(doc.page, 'team-review-action-REVIEWED');
      await click(doc.page, 'team-handover-cmd-review');
      await visible(doc.page, 'team-handover-actions-dialog-confirm', 10000);
      await click(doc.page, 'team-handover-actions-dialog-confirm');
      for (let i = 0; i < 40 && state.incoming.get(fx.incoming1).reviews.length === 0; i++) await doc.page.waitForTimeout(250);
      await doc.page.waitForTimeout(1000);
      const sent = posts('w50-doctor', /\/handover\/reviews$/);
      const acceptance = posts('w50-doctor', /\/handover\/acceptance$/).length;
      return { pass: blocker && !acceptBefore && pre.length === 0 && sent.length === 1 && sent[0].body?.action === 'REVIEWED' && sent[0].body?.handoverVersion === 1 && acceptance === 0, detail: `not-reviewed blocker=${blocker}; accept offered before review=${acceptBefore}; pre-selected=${pre.join(',') || 'none'}; review body=${JSON.stringify(sent[0]?.body)}; acceptance posts=${acceptance}` };
    });
    await sub('d', 'acceptance names the exact version, needs confirmation, is sent once; the transfer is then shown from the system', async () => {
      await visible(doc.page, 'team-accept-exact-version', 20000);
      const exact = await text(doc.page, 'team-accept-exact-version');
      await click(doc.page, 'team-handover-cmd-accept');
      await visible(doc.page, 'team-handover-actions-dialog-confirm', 10000);
      const early = posts('w50-doctor', /\/handover\/acceptance$/).length;
      await shot(doc.page, 'em-w50d-accept-confirmation-en-light-390');
      await click(doc.page, 'team-handover-actions-dialog-confirm');
      await visible(doc.page, 'team-transfer-card', 30000);
      await doc.page.waitForTimeout(800);
      const sent = posts('w50-doctor', /\/handover\/acceptance$/);
      const transfer = await text(doc.page, 'team-transfer-card');
      await shot(doc.page, 'em-w50d-transferred-en-light-390');
      await doc.context.close();
      const custody = state.missions.get(fx.mission1).custody;
      return {
        pass: /Version 1 will be accepted/.test(exact) && early === 0 && sent.length === 1 && sent[0].body?.handoverVersion === 1 && !!sent[0].idem && custody === 'TRANSFERRED' && /Transferred/.test(transfer),
        detail: `exact="${exact.slice(0, 80)}"; before confirm=${early}; posts=${sent.length}; body=${JSON.stringify(sent[0]?.body)}; custody=${custody}; transfer="${transfer.slice(0, 100)}"`,
      };
    });
  });

  // ===================================================================== W51 completion, recovery, closure
  await group('W51', 'Mission completion, vehicle recovery and case closure are separate acts by separate authorities', async (sub) => {
    let lead;
    await sub('a', 'the crew lead completes the transferred mission after confirmation', async () => {
      lead = await open('emLead', { label: 'w51-lead', locale: 'en' });
      await go(lead.page, `/ambulance/missions/${fx.mission1}`, 'ambulance-mission-card');
      await visible(lead.page, 'ambulance-mission-cmd-complete', 20000);
      await click(lead.page, 'ambulance-mission-cmd-complete');
      await visible(lead.page, 'ambulance-mission-actions-dialog-confirm', 10000);
      const early = apiLog('w51-lead').filter((l) => l.method === 'POST' && l.op === 'completeAmbulanceTransport').length;
      await click(lead.page, 'ambulance-mission-actions-dialog-confirm');
      for (let i = 0; i < 40 && state.missions.get(fx.mission1).status !== 'COMPLETED'; i++) await lead.page.waitForTimeout(250);
      await lead.page.waitForTimeout(800);
      const card = await text(lead.page, 'ambulance-mission-card');
      await shot(lead.page, 'em-w51a-mission-completed-en-light-390');
      const vehicle = state.vehicles.get(EM.vehicle1).availability;
      return { pass: early === 0 && state.missions.get(fx.mission1).status === 'COMPLETED' && /Completed/.test(card) && vehicle !== 'AVAILABLE', detail: `before confirm=${early}; status=${state.missions.get(fx.mission1).status}; vehicle after completion=${vehicle} (not yet available)` };
    });
    await sub('b', 'recovery: inspection evidence, then the explicit confirmation; only then the server makes the vehicle available', async () => {
      await go(lead.page, `/ambulance/shifts/${fx.shift1}`, 'screen-ambulance-shift');
      await visible(lead.page, 'ambulance-recovery-card', 20000);
      await visible(lead.page, 'ambulance-recovery-inspection-item-DEFIB', 20000);
      for (const code of ['DEFIB', 'OXYGEN', 'SPLINT']) await click(lead.page, `ambulance-recovery-inspection-item-${code}-PASS`);
      await click(lead.page, 'ambulance-recovery-inspection-cleaned');
      await click(lead.page, 'ambulance-recovery-inspection-restocked');
      await click(lead.page, 'ambulance-recovery-inspection-submit');
      await visible(lead.page, 'ambulance-cmd-confirmRecovery', 20000);
      const afterInspection = state.vehicles.get(EM.vehicle1).availability;
      await click(lead.page, 'ambulance-cmd-confirmRecovery');
      await visible(lead.page, 'ambulance-recovery-actions-dialog-confirm', 10000);
      await click(lead.page, 'ambulance-recovery-actions-dialog-confirm');
      for (let i = 0; i < 40 && state.vehicles.get(EM.vehicle1).availability !== 'AVAILABLE'; i++) await lead.page.waitForTimeout(250);
      await lead.page.waitForTimeout(800);
      await shot(lead.page, 'em-w51b-recovery-confirmed-en-light-390');
      await lead.context.close();
      const f = await open('emFleet', { label: 'w51-fleet', locale: 'en' });
      await click(f.page, 'workspace-ambulances');
      await click(f.page, 'ambulance-link-vehicles');
      await visible(f.page, 'ambulance-vehicle-AMB-01', 20000);
      const row = await text(f.page, 'ambulance-vehicle-AMB-01');
      await shot(f.page, 'em-w51b-fleet-after-recovery-en-light-390');
      await f.context.close();
      return { pass: afterInspection !== 'AVAILABLE' && state.vehicles.get(EM.vehicle1).availability === 'AVAILABLE' && /Available/.test(row), detail: `after inspection=${afterInspection}; after confirmation=${state.vehicles.get(EM.vehicle1).availability}; fleet row="${row.slice(0, 80)}"` };
    });
    await sub('c', 'the separate closing authority sees what the system returns: closure offered only without obligations, an outcome chosen explicitly', async () => {
      const sup = await open('emSupervisor', { label: 'w51-supervisor', locale: 'en' });
      await go(sup.page, `/dispatch/cases/${fx.case1}`, 'dispatch-case-card');
      await sup.page.waitForTimeout(1500);
      const separate = await text(sup.page, 'dispatch-closure-separate').catch(() => '');
      const offered = await tid(sup.page, 'dispatch-close-outcome').isVisible().catch(() => false);
      if (!offered) {
        const obligations = (await testIds(sup.page)).filter((x) => x.startsWith('dispatch-closure-obligation-'));
        await shot(sup.page, 'em-w51c-closure-obligations-en-light-390');
        await sup.context.close();
        return { pass: obligations.length > 0, detail: `closure not offered; obligations listed=${obligations.join(',') || 'none'}; separate="${separate.slice(0, 80)}"` };
      }
      const pre = [];
      for (const o of ['COORDINATION_FINISHED', 'REFERRED_EXTERNALLY', 'REPORT_WITHDRAWN']) if (await checked(sup.page, `dispatch-close-outcome-${o}`)) pre.push(o);
      await click(sup.page, 'dispatch-close-outcome-COORDINATION_FINISHED');
      await click(sup.page, 'dispatch-close-submit');
      await visible(sup.page, 'dispatch-close-actions-dialog-confirm', 10000);
      await click(sup.page, 'dispatch-close-actions-dialog-confirm');
      for (let i = 0; i < 40 && state.cases.get(fx.case1).status !== 'CLOSED'; i++) await sup.page.waitForTimeout(250);
      await sup.page.waitForTimeout(800);
      const card = await text(sup.page, 'dispatch-case-card');
      await shot(sup.page, 'em-w51c-case-closed-en-light-390');
      await sup.context.close();
      return { pass: pre.length === 0 && state.cases.get(fx.case1).status === 'CLOSED' && /Closed/.test(card) && /Transport completion is not case closure/.test(separate), detail: `pre-selected=${pre.join(',') || 'none'}; status=${state.cases.get(fx.case1).status}; card="${card.slice(0, 100)}"` };
    });
  });

  // ===================================================================== W52 isolation
  await check(
    'P16.07 browser contexts reach only the synthetic backends: no blocked external host, no emergency-actor request outside the emergency and identity operations, no uncaught page or console error (resource errors are listed with the API answers that caused them)',
    async () => {
      const labels = new Set(world.log.filter((l) => /^w(4[3-9]|5[01])-/.test(l.label)).map((l) => l.label));
      const violations = world.violations.filter((v) => /^w(4[3-9]|5[01])-/.test(v.label));
      const pageErrors = mine.flatMap((c) => c.errors);
      const unrouted = h.emUnrouted;
      const emLog = world.log.filter((l) => l.host === 'api' && /^w(4[3-9]|5[01])-/.test(l.label));
      const emRequests = emLog.filter((l) => EM_PATH.test(l.path)).length;
      // Every non-2xx answer the emergency contexts received, by operation and status (each one explains a browser console "Failed to load resource" line).
      const refused = {};
      for (const l of emLog.filter((x) => x.status >= 400)) refused[`${l.op ?? l.path} ${l.status}`] = (refused[`${l.op ?? l.path} ${l.status}`] ?? 0) + 1;
      const uncaught = pageErrors.filter((e) => !/Failed to load resource/.test(String(e)));
      // The W35–W38 header rules, applied to the emergency requests (W35–W38 run before this module).
      const em = emLog.filter((l) => EM_PATH.test(l.path));
      const noBearer = em.filter((l) => !l.auth).length;
      const wrongHospital = em.filter((l) => !world.actors[l.actor]?.em || l.hospital !== world.actors[l.actor].em.hospitalId).length;
      const noRequestId = em.filter((l) => !l.requestId).length;
      const keyMismatch = em.filter((l) => l.op && !!OPERATIONS[l.op]?.idempotencyKey !== !!l.idem).length;
      const writes = em.filter((l) => l.method !== 'GET').length;
      const headersOk = noBearer === 0 && wrongHospital === 0 && noRequestId === 0 && keyMismatch === 0;
      return {
        pass: violations.length === 0 && unrouted.length === 0 && uncaught.length === 0 && headersOk,
        detail: `${labels.size} emergency contexts; ${emRequests} emergency API requests (${writes} writes); without Bearer=${noBearer}; X-Hospital-Id not the actor's hospital=${wrongHospital}; without X-Request-Id=${noRequestId}; Idempotency-Key present where the operation does not require it or missing where it does=${keyMismatch}; blocked external requests=${violations.length}${violations.length ? ' ' + violations.slice(0, 3).map((v) => v.url).join(',') : ''}; unrouted=${unrouted.length}${unrouted.length ? ' ' + JSON.stringify(unrouted.slice(0, 3)) : ''}; non-2xx answers=${JSON.stringify(refused)}; console resource errors=${pageErrors.length - uncaught.length}; other page/console errors=${uncaught.length}${uncaught.length ? ' e.g. ' + String(uncaught[0]).slice(0, 160) : ''}`,
      };
    },
    'W52',
  );
}
