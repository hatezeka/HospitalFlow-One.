// Shared state and helpers for check modules (checks/*.mjs).
import path from 'node:path';

import { newContext, signIn, testIds, tid } from './lib.mjs';

/**
 * `record` gives sequential identifiers (W01, W02, …) unless an explicit `id`
 * is passed (sub-checks such as W21a). `pass`: true, false, or null for NOT TESTED.
 */
export function createSession({ browser, world, origin, shotsDir }) {
  const results = [];
  const contexts = [];
  let n = 0;

  function record(name, pass, detail = '', id = undefined) {
    // An explicit top-level id (e.g. W21) also advances the counter, so later ids stay stable.
    const top = id && /^W(\d+)$/.exec(id);
    if (top) n = Number(top[1]);
    const entry = { id: id ?? `W${String(++n).padStart(2, '0')}`, name, pass, detail };
    results.push(entry);
    const label = pass === true ? 'PASS' : pass === false ? 'FAIL' : 'NOT TESTED';
    console.log(`${label.padEnd(10)} ${entry.id} ${name}${detail ? ' — ' + String(detail).slice(0, 300) : ''}`);
    return entry;
  }
  /** Runs one check; a thrown error is a FAIL with its first line as detail. */
  async function check(name, fn, id = undefined) {
    try {
      const r = await fn();
      record(name, r && 'pass' in r ? r.pass : true, r?.detail ?? '', id);
      return true;
    } catch (e) {
      record(name, false, String(e.message ?? e).split('\n')[0], id);
      return false;
    }
  }

  const visible = (page, id, timeout = 15000) => tid(page, id).waitFor({ state: 'visible', timeout });
  async function click(page, id, timeout = 15000) {
    await visible(page, id, timeout);
    await tid(page, id).click();
  }
  async function pick(page, id, value) {
    await click(page, id);
    await click(page, `${id}-options-${value}`);
  }
  async function maybeConfirm(page, runner, timeout = 3000) {
    try {
      await visible(page, `${runner}-dialog-confirm`, timeout);
      await tid(page, `${runner}-dialog-confirm`).click();
    } catch {
      /* this command has no confirmation step */
    }
  }
  const idsHaving = async (page, s) => (await testIds(page)).filter((x) => x.includes(s));
  async function goHome(page) {
    await page.goto(origin + '/');
    await visible(page, 'workspace-header', 30000);
  }
  async function shot(page, name) {
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(shotsDir, `${name}.png`), fullPage: false });
    return name;
  }
  const apiLog = (label) => world.log.filter((l) => l.host === 'api' && (!label || l.label === label));

  /** New browser context signed in as `actorName`, waiting for the authorized home. */
  async function open(actorName, opts = {}) {
    const c = await newContext(browser, world, { label: opts.label ?? actorName, ...opts });
    contexts.push(c);
    await signIn(c.page, origin, world.actors[actorName]);
    if (opts.initialHospital) await click(c.page, `select-hospital-${opts.initialHospital}`);
    await tid(c.page, 'screen-workspace-home').or(tid(c.page, 'workspace-header')).first().waitFor({ timeout: 30000 });
    return c;
  }

  return { browser, world, origin, results, contexts, record, check, visible, click, pick, maybeConfirm, idsHaving, goHome, shot, apiLog, open };
}
