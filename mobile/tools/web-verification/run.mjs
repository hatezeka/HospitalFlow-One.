// Browser verification of the web release export with synthetic data only.
// Usage and setup: mobile/tools/web-verification/README.md
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import process from 'node:process';

import { buildBackend } from './build-backend.mjs';
import { runCommunication } from './checks/communication.mjs';
import { runDoctor } from './checks/doctor.mjs';
import { runEmergency } from './checks/emergency.mjs';
import { runOps } from './checks/ops.mjs';
import { runServices } from './checks/services.mjs';
import { loadConfig } from './config.mjs';
import { createWorld, loadTools, startServer } from './lib.mjs';
import { createSession } from './session.mjs';

const config = loadConfig();
const shotsDir = path.join(config.out, 'screenshots');
fs.mkdirSync(shotsDir, { recursive: true });

const harnessModule = createRequire(import.meta.url)(await buildBackend(config));
const { chromium } = loadTools(config);

// Slots: tomorrow .. +6 days, 08:00 / 09:00 / 13:00 UTC (09/10/14 in Berlin in winter).
const slots = [];
const now = new Date();
for (let d = 1; d <= 6; d++) for (const h of [8, 9, 13]) slots.push(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + d, h, 0)).toISOString());

const world = createWorld(harnessModule, slots);
const { server, origin } = await startServer(config.exportDir, world);
const browser = await chromium.launch({ executablePath: config.chrome, headless: true });
const chromeVersion = browser.version();
const s = createSession({ browser, world, origin, shotsDir });

let layoutIssues = [];
const wants = (name) => config.only.length === 0 || config.only.includes(name);
try {
  if (wants('ops')) {
    ({ layoutIssues } = await runOps(s, { shotsDir, OPERATIONS: harnessModule.OPERATIONS, runDoctor: () => (wants('doctor') ? runDoctor(s) : undefined) }));
  } else if (wants('doctor')) {
    await runDoctor(s);
  }
  // P16.07 (W43–W52): Ambulance, Emergency Dispatch and Emergency Team.
  if (wants('emergency')) await runEmergency(s, { OPERATIONS: harnessModule.OPERATIONS });
  // P16.08 (W53–W61): Internal Transport, Equipment, Laboratory and Radiology; Pharmacy and Nutrition NOT TESTED here.
  if (wants('services')) await runServices(s);
  if (wants('communication')) await runCommunication(s);
} finally {
  for (const c of s.contexts) await c.context.close().catch(() => {});
  await browser.close();
  server.close();
}

const order = (id) => {
  const m = /^W(\d+)([a-z]?)$/.exec(id);
  return m ? Number(m[1]) * 100 + (m[2] ? m[2].charCodeAt(0) - 96 : 0) : 1e9;
};
const results = [...s.results].sort((a, b) => order(a.id) - order(b.id));
const top = results.filter((r) => /^W\d+$/.test(r.id));
const count = (list) => ({ pass: list.filter((r) => r.pass === true).length, fail: list.filter((r) => r.pass === false).length, notTested: list.filter((r) => r.pass === null).length, total: list.length });
const summary = { ...count(top), subChecks: count(results.filter((r) => !/^W\d+$/.test(r.id))) };
fs.writeFileSync(
  path.join(config.out, 'web-verification-results.json'),
  JSON.stringify(
    {
      generatedAt: new Date().toISOString(),
      environment: {
        browser: `Google Chrome ${chromeVersion} (installed) via playwright-core`,
        export: 'expo export --platform web, synthetic EXPO_PUBLIC_* values',
        deviceZone: 'Europe/Tirane (+ Asia/Tokyo leak check)',
        hospitalZone: 'Europe/Berlin',
        data: 'synthetic only (labelled ops-backend, nursing-backend, emergency-backend and services-backend mocks)',
      },
      summary,
      layoutIssues,
      results,
      apiCalls: world.log.length,
    },
    null,
    2,
  ),
);
console.log('SUMMARY', JSON.stringify(summary));
process.exitCode = summary.fail || summary.subChecks.fail ? 1 : 0;
