#!/usr/bin/env node
// HospitalFlow One — ekzekuton zinxhirin e migrimeve dhe testet e databazes.
//
// Perdorimi (vetem kunder nje databaze LOKALE dhe te perkohshme):
//   HF_TEST_DATABASE_URL=postgresql://postgres@127.0.0.1:55432/hf_test node supabase/tests/run-db-tests.mjs
//
// Hapat:
//   1. 00_shim_supabase.sql (imitimi i Supabase: rolet, auth.uid())
//   2. supabase/migrations/*.sql sipas rendit
//   3. te njejtat migrime perseri (duhet te jene te riekzekutueshme)
//   4. supabase/seed/*.sql (te dhenat demo; pa llogarite @test.hf nuk bejne asgje)
//   5. 10_rls_rpc_test.sql
//
// Refuzon cdo host qe nuk eshte localhost/127.0.0.1/::1, qe testet te mos
// ekzekutohen kurre kunder projektit Supabase ose ndonje databaze ne cloud.

import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const migrationsDir = join(here, '..', 'migrations');
const url = process.env.HF_TEST_DATABASE_URL;

if (!url) {
  console.error('Mungon HF_TEST_DATABASE_URL (databaze lokale e perkohshme).');
  process.exit(2);
}

const host = new URL(url).hostname.replace(/^\[|\]$/g, '');
if (!['localhost', '127.0.0.1', '::1'].includes(host)) {
  console.error(`Refuzohet hosti "${host}": testet ekzekutohen vetem ne databaze lokale.`);
  process.exit(2);
}

const psql = process.env.PSQL ?? 'psql';

function run(file, label) {
  const r = spawnSync(psql, ['-X', '-q', '-v', 'ON_ERROR_STOP=1', '-d', url, '-f', file], {
    encoding: 'utf8',
  });
  const out = `${r.stdout ?? ''}${r.stderr ?? ''}`.trim();
  if (r.status !== 0) {
    console.error(`FAIL ${label}\n${out}`);
    process.exit(1);
  }
  const lines = out.split(/\r?\n/).filter((l) => /^(T\d\d |TE GJITHA)/.test(l));
  console.log(`ok   ${label}${lines.length ? `\n     ${lines.join('\n     ')}` : ''}`);
}

const seedDir = join(here, '..', 'seed');
const seeds = readdirSync(seedDir).filter((f) => f.endsWith('.sql')).sort();
const migrations = readdirSync(migrationsDir)
  .filter((f) => f.endsWith('.sql'))
  .sort();

run(join(here, '00_shim_supabase.sql'), 'imitimi i Supabase');
for (const pass of [1, 2]) {
  for (const m of migrations) {
    run(join(migrationsDir, m), `migrimi ${m} (kalimi ${pass})`);
  }
}
for (const s of seeds) {
  run(join(seedDir, s), `seed ${s}`);
}
run(join(here, '10_rls_rpc_test.sql'), 'testet RLS/RPC');
