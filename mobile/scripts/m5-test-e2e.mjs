// HospitalFlow One — M5 Rritja 1: testet end-to-end, te sigurise dhe te konkurrences.
//
// Ekzekutohet VETEM kundrejt projektit TESTUES te Supabase, me llogari sintetike.
// Te dhenat lexohen nga mobile/.env.m5test (nuk shkon ne GitHub):
//
//   M5_URL=https://<projekti-testues>.supabase.co
//   M5_ANON_KEY=<celesi anon i projektit testues>
//   M5_NURSE_EMAIL=...      M5_NURSE_PASSWORD=...
//   M5_NURSE2_EMAIL=...     M5_NURSE2_PASSWORD=...
//   M5_DOCTOR_EMAIL=...     M5_DOCTOR_PASSWORD=...
//   M5_PATIENT_EMAIL=...    M5_PATIENT_PASSWORD=...
//
// Nisja (nga dosja mobile):  node scripts/m5-test-e2e.mjs

import { readFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';

function lexoEnv(skedari) {
  const env = {};
  for (const rreshti of readFileSync(skedari, 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(rreshti);
    if (m) env[m[1]] = m[2];
  }
  return env;
}

const env = lexoEnv(new URL('../.env.m5test', import.meta.url));
for (const k of ['M5_URL', 'M5_ANON_KEY']) {
  if (!env[k]) throw new Error(`Mungon ${k} ne .env.m5test`);
}

const klient = () =>
  createClient(env.M5_URL, env.M5_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

async function hyr(prefiksi) {
  const c = klient();
  const { data, error } = await c.auth.signInWithPassword({
    email: env[`${prefiksi}_EMAIL`],
    password: env[`${prefiksi}_PASSWORD`],
  });
  if (error) throw new Error(`Hyrja deshtoi per ${prefiksi}: ${error.message}`);
  return { c, id: data.user.id };
}

const rezultatet = [];
function testo(emri, pritet, kaluar, detaje = '') {
  rezultatet.push({ emri, pritet, rezultati: kaluar ? 'Passed' : 'Failed', detaje });
}

const rpc = (c, emri, p) => c.rpc(emri, p);
const celes = () => crypto.randomUUID();

// ---------------------------------------------------------------

const anonim = klient();
const pacienti = await hyr('M5_PATIENT');
const inf1 = await hyr('M5_NURSE');
const inf2 = await hyr('M5_NURSE2');
const mjeku = await hyr('M5_DOCTOR');

// S1 — Perdoruesi anonim nuk krijon dhe nuk lexon
{
  const { error } = await rpc(anonim, 'krijo_kerkese', {
    p_kategoria: 'asistence', p_dhoma: '1', p_pershkrimi: 'test anonim',
  });
  testo('S1 Anonimi nuk mund të krijojë kërkesë', 'Gabim', !!error, error?.message);
  const { data } = await anonim.from('service_requests').select('id');
  testo('S1 Anonimi nuk lexon kërkesa', '0 rreshta', !data || data.length === 0);
}

// AC-03 + AC-21 — Pacienti krijon kerkese; idempotenca nuk dublikon
const k1 = celes();
const krijimi = await rpc(pacienti.c, 'krijo_kerkese', {
  p_kategoria: 'levizje', p_dhoma: '204', p_shtrati: 'B',
  p_pershkrimi: 'Pacienti kërkon ndihmë për t’u ngritur (test)', p_prioriteti: 'larte',
  p_idempotence: k1,
});
const kerkesa = krijimi.data;
testo('AC-03 Pacienti krijon kërkesë', 'PENDING', kerkesa?.statusi === 'PENDING', krijimi.error?.message);

const perseritje = await rpc(pacienti.c, 'krijo_kerkese', {
  p_kategoria: 'levizje', p_dhoma: '204', p_pershkrimi: 'Dergim i dyte', p_idempotence: k1,
});
testo('AC-21 Ridërgimi me të njëjtin çelës nuk dublikon', 'I njëjti ID', perseritje.data?.id === kerkesa?.id);

{
  const { data } = await inf1.c.from('service_requests').select('id').eq('id', kerkesa.id);
  testo('AC-03 Infermieri e sheh kërkesën e re', '1 rresht', data?.length === 1);
}

// Autorizimi: mjeku nuk pranon detyre infermieri
{
  const { error } = await rpc(mjeku.c, 'prano_kerkesen', { p_kerkesa: kerkesa.id });
  testo('S2 Mjeku nuk mund të pranojë detyrë infermieri', 'Gabim', !!error, error?.message);
}

// AC-04 — Konkurrenca: dy infermiere pranojne njekohesisht
{
  const [a, b] = await Promise.all([
    rpc(inf1.c, 'prano_kerkesen', { p_kerkesa: kerkesa.id }),
    rpc(inf2.c, 'prano_kerkesen', { p_kerkesa: kerkesa.id }),
  ]);
  const sukseset = [a, b].filter((r) => !r.error).length;
  testo('AC-04 Dy pranime njëkohësisht → vetëm një sukses', '1 sukses', sukseset === 1,
    `inf1: ${a.error?.message ?? 'OK'} | inf2: ${b.error?.message ?? 'OK'}`);
}

const { data: pas } = await inf1.c.from('service_requests').select('*').eq('id', kerkesa.id).single();
const fituesi = pas.infermieri_id === inf1.id ? inf1 : inf2;
const tjetri = fituesi === inf1 ? inf2 : inf1;

// Infermieri tjeter nuk mund ta vazhdoje
{
  const { error } = await rpc(tjetri.c, 'fillo_kerkesen', { p_kerkesa: kerkesa.id });
  testo('S3 Infermieri tjetër nuk e vazhdon kërkesën', 'Gabim', !!error, error?.message);
}

// Shkrimi direkt ne tabele eshte i ndaluar
{
  const { data, error } = await fituesi.c
    .from('service_requests').update({ statusi: 'COMPLETED' }).eq('id', kerkesa.id).select();
  testo('S4 UPDATE direkt në tabelë ndalohet', 'Gabim / 0 rreshta', !!error || !data?.length, error?.message);
}

// Kapercimi i hapave ndalohet
{
  const { error } = await rpc(fituesi.c, 'perfundo_kerkesen', { p_kerkesa: kerkesa.id });
  testo('S5 Përfundimi pa u filluar ndalohet', 'Gabim', !!error, error?.message);
}

// AC-05 — Fillo
{
  const { data, error } = await rpc(fituesi.c, 'fillo_kerkesen', { p_kerkesa: kerkesa.id });
  testo('AC-05 Infermieri fillon asistencën', 'IN_PROGRESS', data?.statusi === 'IN_PROGRESS', error?.message);
}

// AC-06 — Eskalimi
const { data: mjeket } = await rpc(fituesi.c, 'mjeket_e_disponueshem', {});
const eskalimi = await rpc(fituesi.c, 'eskalo_te_mjeku', {
  p_kerkesa: kerkesa.id, p_mjeku: mjeku.id, p_arsyeja: 'Pacienti ankohet për marramendje (test)',
});
testo('AC-06 Infermieri eskalon te mjeku', 'PENDING_REVIEW',
  eskalimi.data?.statusi === 'PENDING_REVIEW' && (mjeket ?? []).some((m) => m.id === mjeku.id),
  eskalimi.error?.message);

{
  const { error } = await rpc(fituesi.c, 'eskalo_te_mjeku', {
    p_kerkesa: kerkesa.id, p_mjeku: mjeku.id, p_arsyeja: 'Eskalim i dyfishte',
  });
  testo('C1 Eskalimi i dyfishtë ndalohet', 'Gabim', !!error, error?.message);
}

// Privatesia: pacienti nuk sheh arsyen e eskalimit
{
  const { data } = await pacienti.c.from('task_escalations').select('id').eq('kerkesa_id', kerkesa.id);
  testo('S6 Pacienti nuk sheh eskalimin', '0 rreshta', !data || data.length === 0);
}

// Infermieri nuk pergjigjet si mjek
{
  const { error } = await rpc(fituesi.c, 'mjeku_pergjigjet', {
    p_eskalimi: eskalimi.data.id, p_kategoria: 'tjeter', p_pergjigjja: 'Nuk duhet te lejohet',
  });
  testo('S7 Infermieri nuk mund të përgjigjet si mjek', 'Gabim', !!error, error?.message);
}

// AC-07 — Mjeku e sheh dhe e pranon
{
  const { data } = await mjeku.c.from('task_escalations').select('id').eq('id', eskalimi.data.id);
  testo('AC-07 Mjeku e sheh eskalimin', '1 rresht', data?.length === 1);
  const { error: e1 } = await rpc(mjeku.c, 'mjeku_pergjigjet', {
    p_eskalimi: eskalimi.data.id, p_kategoria: 'tjeter', p_pergjigjja: 'Para pranimit',
  });
  testo('S8 Përgjigjja para pranimit ndalohet', 'Gabim', !!e1, e1?.message);
  const { data: pr, error } = await rpc(mjeku.c, 'mjeku_pranon_eskalimin', { p_eskalimi: eskalimi.data.id });
  testo('AC-07 Mjeku pranon rishikimin', 'ACCEPTED', pr?.statusi === 'ACCEPTED', error?.message);
}

// AC-08 — Pergjigjja ruhet dhe arrin te infermieri
const pergjigjja = await rpc(mjeku.c, 'mjeku_pergjigjet', {
  p_eskalimi: eskalimi.data.id, p_kategoria: 'vazhdim_infermieror',
  p_pergjigjja: 'Mat tensionin dhe më njofto nëse ndryshon (test)',
});
{
  const { data } = await fituesi.c.from('doctor_responses').select('*').eq('id', pergjigjja.data?.id ?? '');
  testo('AC-08 Përgjigjja ruhet dhe e sheh infermieri', '1 rresht', data?.length === 1, pergjigjja.error?.message);
}

// AC-09 — Konfirmimi nuk e perfundon kerkesen
{
  const { data, error } = await rpc(fituesi.c, 'infermieri_konfirmon', { p_pergjigjja: pergjigjja.data.id });
  testo('AC-09 Konfirmimi → FOLLOW_UP (jo COMPLETED)', 'FOLLOW_UP', data?.statusi === 'FOLLOW_UP', error?.message);
  const { error: e2 } = await rpc(fituesi.c, 'perfundo_kerkesen', { p_kerkesa: kerkesa.id });
  testo('AC-09 Nuk përfundohet pa vazhduar punën', 'Gabim', !!e2, e2?.message);
  await rpc(fituesi.c, 'fillo_kerkesen', { p_kerkesa: kerkesa.id });
  const { data: fund, error: e3 } = await rpc(fituesi.c, 'perfundo_kerkesen', { p_kerkesa: kerkesa.id });
  testo('AC-05 Infermieri përfundon kërkesën', 'COMPLETED', fund?.statusi === 'COMPLETED', e3?.message);
}

// AC-10 — Gjurmueshmeria
{
  const { data } = await fituesi.c
    .from('task_status_history').select('statusi_ri').eq('kerkesa_id', kerkesa.id)
    .order('ndodhur_me');
  const rruga = (data ?? []).map((h) => h.statusi_ri).join(' → ');
  testo('AC-10 Historia e plotë dhe e lidhur', '≥ 8 hapa', (data ?? []).length >= 8, rruga);
  const { data: pac } = await pacienti.c.from('service_requests').select('statusi').eq('id', kerkesa.id).single();
  testo('Workflow A Pacienti sheh statusin final', 'COMPLETED', pac?.statusi === 'COMPLETED');
}

// ---------------------------------------------------------------

console.table(rezultatet);
const deshtuar = rezultatet.filter((r) => r.rezultati === 'Failed').length;
console.log(`\n${rezultatet.length - deshtuar}/${rezultatet.length} Passed`);
process.exit(deshtuar === 0 ? 0 : 1);
