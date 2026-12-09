import { layoutChecks, navigateInApp, testIds, tid } from '../lib.mjs';

const PREFIX = '/api/v1/hospitals/communication/';

export async function runCommunication(session) {
  const { open, visible, maybeConfirm, shot, check, apiLog, world } = session;
  const click = (page, id) => page.locator('[data-testid="' + id + '"]:visible').first().click({ timeout: 15000 });
  const { COM, communication } = world.harness;
  const calls = (label) => apiLog(label).filter((entry) => entry.path.startsWith(PREFIX));
  const text = async (page, id) => (await tid(page, id).textContent()) ?? '';
  const expectText = async (page, id, value) =>
    page.locator('[data-testid="' + id + '"]:visible').filter({ hasText: value }).waitFor({ timeout: 20000 }).catch((error) => { throw new Error('Expected ' + id + ' to show ' + value, { cause: error }); });
  const owner = (label, options = {}) => open('commOwner', { label, initialHospital: COM.hospital, locale: 'en', ...options });
  const hub = async (page) => {
    await click(page, 'workspace-notifications');
    await visible(page, 'screen-communication');
  };
  const panel = async (page, id) => click(page, 'comm-panel-' + id);
  const goNotice = async (page, id) => {
    await click(page, 'comm-notification-' + id);
    await visible(page, 'comm-notice-title');
  };
  const assert = (ok, message) => { if (!ok) throw new Error(message); };

  await check('Communication workspace entry and denied deep links respect generated permissions', async () => {
    const accepted = await owner('w62-owner');
    await hub(accepted.page);
    await visible(accepted.page, 'comm-notification-' + COM.notice);
    const outsider = await open('commOutsider', { label: 'w62-denied', locale: 'en' });
    assert(!(await testIds(outsider.page)).includes('workspace-notifications'), 'Unpermitted workspace discovered');
    await navigateInApp(outsider.page, '/communication/notifications/' + COM.notice);
    await visible(outsider.page, 'access-denied');
    assert(calls('w62-denied').length === 0, 'Denied route sent a Communication request');
    await outsider.context.close();
    await accepted.context.close();
    return { detail: 'Workspace offered under published permissions; protected requests from denied deep link=0.' };
  }, 'W62');

  await check('Inbox counts, detail, read, acknowledgement and history remain distinct', async () => {
    const c = await owner('w63-inbox');
    await hub(c.page);
    await expectText(c.page, 'comm-unread-count', '2');
    await goNotice(c.page, COM.note2);
    assert(calls('w63-inbox').every((r) => r.method === 'GET'), 'Opening a notice submitted a command');
    await click(c.page, 'comm-trace-open');
    await visible(c.page, 'comm-trace');
    assert(calls('w63-inbox').some((entry) => entry.op === 'traceOwnCommunicationNotification' && entry.status === 200), 'Trace was not read through the authorized client');
    await click(c.page, 'comm-notice-read');
    await visible(c.page, 'comm-notice-ack');
    await click(c.page, 'comm-notice-ack');
    await maybeConfirm(c.page, 'comm-notice-command');
    await visible(c.page, 'comm-notice-archive');
    await click(c.page, 'comm-notice-archive');
    await maybeConfirm(c.page, 'comm-notice-command');
    await c.page.getByText('Archived', { exact: true }).first().waitFor({ timeout: 15000 });
    await click(c.page, 'comm-notification-back');
    await panel(c.page, 'history');
    await visible(c.page, 'comm-notification-' + COM.note2);
    const actions = calls('w63-inbox').filter((r) => r.method === 'POST').map((r) => r.op);
    assert(actions.join(',') === 'markNotificationRead,acknowledgeNotification,archiveNotification', 'Read, acknowledgement and archive were not distinct');
    await shot(c.page, 'comm-w63-history');
    await c.context.close();
    return { detail: 'Opening sent no write. Read, notification acknowledgement and archive were three explicit commands.' };
  }, 'W63');

  await check('Preferences are versioned and endpoints expose only their own registration lifecycle', async () => {
    const c = await owner('w64-settings');
    await hub(c.page);
    await panel(c.page, 'preferences');
    await click(c.page, 'comm-preference-toggle');
    await expectText(c.page, 'comm-preference-value', 'Disabled');
    await panel(c.page, 'endpoints');
    await tid(c.page, 'comm-endpoint-reference').fill(COM.endpointRef);
    await click(c.page, 'comm-endpoint-register');
    await expectText(c.page, 'comm-endpoint-detail', 'Pending verification');
    await click(c.page, 'comm-endpoint-revoke');
    await maybeConfirm(c.page, 'comm-revoke-command');
    await expectText(c.page, 'comm-endpoint-detail', 'Revoked');
    const changes = calls('w64-settings').filter((entry) => entry.method === 'POST');
    assert(changes.length === 3 && changes.every((entry) => !!entry.idem), 'A keyed settings command was missing or duplicated');
    assert(changes[0].body.expectedVersion === 0, 'Preference did not use its authoritative version');
    await shot(c.page, 'comm-w64-endpoint');
    await c.context.close();
    return { detail: 'Three commands with idempotency keys; endpoint remained pending until revocation.' };
  }, 'W64');

  await check('Contextual thread membership, message submission, personal receipt and removal', async () => {
    const c = await owner('w65-owner');
    await hub(c.page);
    await goNotice(c.page, COM.notice);
    await click(c.page, 'comm-thread-create');
    await visible(c.page, 'screen-comm-thread');
    const threadId = (await textAfter(c.page, 'comm-thread-reference')).split(' ').at(-1);
    await tid(c.page, 'comm-participant-membership').fill(COM.nurse);
    await click(c.page, 'comm-participant-add');
    await maybeConfirm(c.page, 'comm-participant-command');
    const participant = (await textAfter(c.page, 'comm-participant-result')).split(' ').at(-1);
    await tid(c.page, 'comm-message-draft').fill('Synthetic shared care message');
    await click(c.page, 'comm-message-send');
    await c.page.getByText('Synthetic shared care message', { exact: true }).first().waitFor({ timeout: 15000 });

    const nurse = await open('commNurse', { label: 'w65-nurse', locale: 'en' });
    await hub(nurse.page);
    await goNotice(nurse.page, COM.nurseNotice);
    await tid(nurse.page, 'comm-existing-thread-reference').fill(threadId);
    await click(nurse.page, 'comm-existing-thread-open');
    await click(nurse.page, 'comm-message-receipt');
    await nurse.page.getByText('Receipt confirmed', { exact: true }).first().waitFor({ timeout: 15000 });

    await tid(c.page, 'comm-participant-reference').fill(participant);
    await click(c.page, 'comm-participant-remove');
    await maybeConfirm(c.page, 'comm-participant-command');
    await visible(c.page, 'comm-participant-command-confirmed');
    await click(nurse.page, 'comm-messages-refresh');
    await visible(nurse.page, 'comm-page-error');
    const receipt = calls('w65-nurse').filter((entry) => entry.op === 'confirmContextualMessageReceipt');
    assert(receipt.length === 1 && receipt[0].status === 200, 'Receipt was not confirmed by the recipient');
    assert(calls('w65-owner').filter((entry) => entry.op === 'sendContextualCommunicationMessage').length === 1, 'Duplicate message submission');
    await shot(c.page, 'comm-w65-thread');
    await nurse.context.close();
    await c.context.close();
    return { detail: 'Author sent one message, participant confirmed its receipt, and removed participant lost access.' };
  }, 'W65');

  await check('Delegated audit and instance metrics show authorized projections', async () => {
    const c = await owner('w66-audit');
    await hub(c.page);
    await panel(c.page, 'oversight');
    await visible(c.page, 'comm-active-connections');
    await tid(c.page, 'comm-audit-request').fill(COM.request);
    await click(c.page, 'comm-audit-read');
    await visible(c.page, 'comm-audit-event');
    assert((await text(c.page, 'comm-audit-event')).includes('service_requests.created'), 'Unexpected audit projection');
    await c.context.close();
    return { detail: 'One delegated audit record and an aggregate connection count were rendered.' };
  }, 'W66');

  await check('Authenticated realtime resumes opaque progress and discards it on hospital switch', async () => {
    const c = await owner('w67-sse');
    await hub(c.page);
    await expectText(c.page, 'comm-unread-count', 'Unread notifications:');
    const before = Number((await text(c.page, 'comm-unread-count')).split(':').at(-1));
    const added = communication.publishNotice(world.harness.COM_ACTORS.owner, 'Synthetic invalidation added in Chrome');
    await expectText(c.page, 'comm-unread-count', 'Unread notifications: ' + (before + 1));
    await visible(c.page, 'comm-notification-' + added);
    const first = calls('w67-sse').filter((entry) => entry.op === 'streamNotificationInvalidations');
    assert(first.some((entry) => entry.resumePresent && entry.hospital === COM.hospital && entry.auth), 'Reconnect did not resume the verified context');
    await click(c.page, 'open-account');
    await click(c.page, 'switch-hospital');
    await click(c.page, 'select-hospital-' + COM.alternative);
    await hub(c.page);
    await visible(c.page, 'comm-notification-' + COM.secondNotice);
    assert(!(await testIds(c.page)).includes('comm-notification-' + added), 'Old hospital notice remained visible');
    const second = calls('w67-sse').find((entry) => entry.op === 'streamNotificationInvalidations' && entry.hospital === COM.alternative);
    assert(second && !second.resumePresent && second.auth, 'A previous hospital cursor was reused');
    await shot(c.page, 'comm-w67-hospital');
    await c.context.close();
    return { detail: 'Badge reconciled on reconnect; second hospital opened with no previous cursor or rows.' };
  }, 'W67');

  await check('Communication layout matrix covers sq/en, light/dark and 320/390 px', async () => {
    let combinations = 0;
    for (const locale of ['sq', 'en']) {
      for (const scheme of ['light', 'dark']) {
        for (const width of [320, 390]) {
          const label = 'w68-' + locale + '-' + scheme + '-' + width;
          const c = await owner(label, { locale, scheme, width });
          await hub(c.page);
          await visible(c.page, 'comm-inbox-refresh');
          const layout = await layoutChecks(c.page);
          assert(layout.overflow <= 1 && layout.small.length === 0 && layout.lang.startsWith(locale), 'Layout or accessible targets failed in ' + label);
          await shot(c.page, 'comm-' + label);
          await c.context.close();
          combinations += 1;
        }
      }
    }
    return { detail: combinations + ' responsive browser combinations passed.' };
  }, 'W68');

  await check('Communication browser network stays synthetic, authenticated and hospital-scoped', async () => {
    const operations = [...new Set(world.log.filter((entry) => entry.label.startsWith('w6') && entry.path.startsWith(PREFIX)).map((entry) => entry.op))];
    const entries = world.log.filter((entry) => entry.label.startsWith('w6') && entry.path.startsWith(PREFIX));
    const violations = world.violations.filter((entry) => entry.label.startsWith('w6'));
    assert(entries.length > 0 && entries.every((entry) => entry.auth && [COM.hospital, COM.alternative].includes(entry.hospital) && entry.op),
      'Unrouted, unauthenticated or unscoped request in the Communication harness');
    assert(operations.length === 25, 'Expected all 25 Communication operations in Chrome');
    assert(violations.length === 0, 'External browser request was blocked');
    return { detail: operations.length + ' unique operations observed in Chrome; external requests=0.' };
  }, 'W69');

  await check('Loopback HTTP streaming applies bytes before EOF and resumes the last reconciled cursor', async () => {
    const c = await owner('w70-http-sse', { streamOverHttp: true });
    try {
      await hub(c.page);
      await expectText(c.page, 'comm-realtime-status', 'Connected');
      const stream = world.httpStreams.at(-1);
      assert(stream?.authenticated && stream.accept === 'text/event-stream' && stream.hospital === COM.hospital &&
        stream.requestId && !stream.query && !stream.cursor && !stream.closed, 'Invalid initial SSE HTTP request');
      const before = Number((await text(c.page, 'comm-unread-count')).split(':').at(-1));
      const notice = communication.publishNotice(world.harness.COM_ACTORS.owner, 'Synthetic HTTP stream update');
      stream.publish();
      await expectText(c.page, 'comm-unread-count', 'Unread notifications: ' + (before + 1));
      await visible(c.page, 'comm-notification-' + notice);
      assert(!stream.closed && world.httpStreams.length === 1, 'Update required EOF or parallel streams');
      const resume = stream.lastEventId;
      stream.end();
      await expectText(c.page, 'comm-realtime-status', 'Connection interrupted');
      await expectText(c.page, 'comm-realtime-status', 'Connected');
      const second = world.httpStreams.at(-1);
      assert(second !== stream && second.cursor === resume && second.hospital === COM.hospital, 'Cursor did not resume exactly');
      await click(c.page, 'open-account');
      await click(c.page, 'switch-hospital');
      await click(c.page, 'select-hospital-' + COM.alternative);
      await hub(c.page);
      await expectText(c.page, 'comm-realtime-status', 'Connected');
      const third = world.httpStreams.at(-1);
      assert(second.closed && third.hospital === COM.alternative && !third.cursor, 'Old HTTP stream or cursor survived hospital switch');
      await click(c.page, 'open-account');
      await click(c.page, 'sign-out');
      await visible(c.page, 'sign-in-submit');
      assert(third.closed, 'HTTP stream survived sign-out');
      return { detail: 'Chromium read split UTF-8 from a live loopback HTTP response; application reconciled before EOF, resumed exactly, and canceled on hospital switch.' };
    } finally {
      await c.context.close();
    }
  }, 'W70');

  await check('Communication pauses hidden streams, then reconciles the inbox after foreground revalidation', async () => {
    const c = await owner('w71-foreground', { streamOverHttp: true });
    const visibility = (state) => c.page.evaluate((value) => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => value });
      document.dispatchEvent(new Event('visibilitychange'));
    }, state);
    try {
      await hub(c.page);
      await expectText(c.page, 'comm-realtime-status', 'Connected');
      const connection = world.httpStreams.at(-1);
      await visibility('hidden');
      await expectText(c.page, 'comm-realtime-status', 'Connection paused in background');
      assert(connection.closed, 'Background left an HTTP stream open');
      const opened = world.httpStreams.length;
      const notice = communication.publishNotice(world.harness.COM_ACTORS.owner, 'Synthetic notice while paused');
      assert(!(await testIds(c.page)).includes('comm-notification-' + notice), 'Background unexpectedly updated inbox');
      assert(world.httpStreams.length === opened, 'Background reopened an HTTP connection');
      await visibility('visible');
      await expectText(c.page, 'comm-realtime-status', 'Connected');
      await visible(c.page, 'comm-notification-' + notice);
      assert(world.httpStreams.length === opened + 1 && !world.httpStreams.at(-1).cursor, 'Resume did not start one fresh HTTP stream');
      const statusRegion = tid(c.page, 'comm-realtime-summary');
      assert(await statusRegion.getAttribute('aria-live') === 'polite', 'Connection state is missing its live-region semantics');
      return { detail: 'Native-style visibility events closed real HTTP SSE, resumed one authorized stream, and refreshed unread state. Web live region is polite.' };
    } finally {
      await c.context.close();
    }
  }, 'W71');

  await check('A keyboard can reach and activate the inbox refresh at 320 px', async () => {
    const c = await owner('w72-keyboard', { width: 320, scheme: 'dark' });
    try {
      await hub(c.page);
      await visible(c.page, 'comm-inbox-refresh');
      let focused = '';
      for (let i = 0; i < 24 && focused !== 'comm-inbox-refresh'; i += 1) {
        await c.page.keyboard.press('Tab');
        focused = await c.page.evaluate(() => document.activeElement?.getAttribute('data-testid'));
      }
      assert(focused === 'comm-inbox-refresh', 'Refresh was unreachable with Tab');
      const request = c.page.waitForRequest((entry) =>
        new URL(entry.url()).pathname === '/api/v1/hospitals/communication/notifications/inbox');
      await c.page.keyboard.press('Enter');
      await request;
      const layout = await layoutChecks(c.page);
      assert(layout.overflow <= 1 && layout.small.length === 0, 'Keyboard activation altered narrow layout or touch targets');
      return { detail: 'Tab reached refresh; Enter issued an authorized inbox read at 320 px in dark mode.' };
    } finally {
      await c.context.close();
    }
  }, 'W72');

  await check('HTTP binding refuses redirects and presents a recoverable error', async () => {
    const c = await owner('w73-redirect');
    const source = '**/api/v1/hospitals/communication/notifications/preferences';
    const target = '**/p1610-unexpected-target';
    let redirects = 0;
    let followed = 0;
    try {
      await hub(c.page);
      await c.page.route(target, (route) => { followed += 1; return route.abort(); });
      await c.page.route(source, (route) => {
        if (route.request().method() !== 'GET') return route.fallback();
        redirects += 1;
        return route.fulfill({
          status: 302,
          headers: { location: '/p1610-unexpected-target', 'access-control-allow-origin': new URL(c.page.url()).origin },
        });
      });
      await panel(c.page, 'preferences');
      await visible(c.page, 'comm-preferences-error');
      assert(redirects === 1 && followed === 0, 'Unexpected redirect or automatic retry');
      await c.page.unroute(source);
      await panel(c.page, 'inbox');
      await panel(c.page, 'preferences');
      await visible(c.page, 'comm-preferences');
      return { detail: 'Released Fetch reported redirect as an error, sent zero requests to the redirect target, and recovered on explicit re-entry.' };
    } finally {
      await c.context.close();
    }
  }, 'W73');

  async function textAfter(page, id) {
    await visible(page, id);
    return text(page, id);
  }
}
