// HospitalFlow One — N3: dergon njoftimet push nga outbox-i `njoftimet_push` te Expo Push Service.
//
// Si thirret: nga nje Database Webhook i Supabase (INSERT ne `public.njoftimet_push`), ose me
// POST manual. Permbajtja e kerkeses nuk perdoret: funksioni merr vete njoftimet ne pritje
// permes `merr_njoftimet_per_dergim` (SKIP LOCKED), keshtu qe nje thirrje e perseritur nuk
// dergon dyfish dhe nje webhook i humbur kapet nga thirrja e radhes.
//
// Sekretet (vetem ne Supabase → Edge Functions → Secrets, kurre ne aplikacionin mobil ose ne Git):
//   WEBHOOK_SECRET      — vlera qe webhook-u dergon ne header-in `x-webhook-secret`.
//   EXPO_ACCESS_TOKEN   — opsional, nese ne Expo eshte aktivizuar "Enhanced push security".
//   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY — vendosen automatikisht nga Supabase.
//
// Privatesia: titulli dhe teksti jane te pergjithshem (pa emra, kode pacientesh, dhoma ose
// te dhena klinike) sepse shfaqen ne lock screen. `te_dhenat` mbajne vetem llojin dhe id-ne.

const EXPO_URL = 'https://exp.host/--/api/v2/push/send';
const MADHESIA_E_GRUPIT = 100; // kufiri i Expo per nje kerkese

type Njoftimi = {
  id: number;
  token: string;
  titulli: string;
  teksti: string;
  te_dhenat: Record<string, unknown>;
  urgjent: boolean;
};

type BiletaExpo = { status: 'ok' | 'error'; id?: string; message?: string; details?: { error?: string } };

function barazSigurt(a: string, b: string): boolean {
  const ea = new TextEncoder().encode(a);
  const eb = new TextEncoder().encode(b);
  if (ea.length !== eb.length) return false;
  let ndryshim = 0;
  for (let i = 0; i < ea.length; i++) ndryshim |= ea[i] ^ eb[i];
  return ndryshim === 0;
}

async function rpc<T>(emri: string, parametrat: Record<string, unknown>): Promise<T> {
  const url = Deno.env.get('SUPABASE_URL');
  const celesi = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !celesi) throw new Error('Mungon konfigurimi i Supabase.');
  const pergjigja = await fetch(`${url}/rest/v1/rpc/${emri}`, {
    method: 'POST',
    headers: { apikey: celesi, Authorization: `Bearer ${celesi}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(parametrat),
  });
  if (!pergjigja.ok) throw new Error(`${emri}: HTTP ${pergjigja.status}`);
  const teksti = await pergjigja.text();
  return (teksti ? JSON.parse(teksti) : null) as T;
}

async function dergoGrupin(grupi: Njoftimi[]): Promise<{ derguar: number; gabime: number }> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json', Accept: 'application/json' };
  const tokeniExpo = Deno.env.get('EXPO_ACCESS_TOKEN');
  if (tokeniExpo) headers.Authorization = `Bearer ${tokeniExpo}`;

  const mesazhet = grupi.map((n) => ({
    to: n.token,
    title: n.titulli,
    body: n.teksti,
    data: n.te_dhenat,
    sound: 'default',
    priority: n.urgjent ? 'high' : 'default',
    channelId: n.urgjent ? 'urgjente' : 'kerkesat',
  }));

  let biletat: BiletaExpo[] = [];
  try {
    const pergjigja = await fetch(EXPO_URL, { method: 'POST', headers, body: JSON.stringify(mesazhet) });
    if (!pergjigja.ok) throw new Error(`Expo HTTP ${pergjigja.status}`);
    biletat = ((await pergjigja.json()) as { data?: BiletaExpo[] }).data ?? [];
  } catch (e) {
    const arsyeja = e instanceof Error ? e.message : 'gabim rrjeti';
    for (const n of grupi) await rpc('raporto_dergimin_push', { p_id: n.id, p_gabimi: arsyeja });
    return { derguar: 0, gabime: grupi.length };
  }

  let derguar = 0;
  let gabime = 0;
  for (let i = 0; i < grupi.length; i++) {
    const bileta = biletat[i];
    if (bileta?.status === 'ok') {
      derguar++;
      continue;
    }
    gabime++;
    const kodi = bileta?.details?.error ?? 'pa_pergjigje';
    await rpc('raporto_dergimin_push', {
      p_id: grupi[i].id,
      p_gabimi: kodi,
      p_token_i_pavlefshem: kodi === 'DeviceNotRegistered' ? grupi[i].token : null,
    });
  }
  return { derguar, gabime };
}

Deno.serve(async (kerkesa: Request) => {
  if (kerkesa.method !== 'POST') return new Response('Method Not Allowed', { status: 405 });

  const sekreti = Deno.env.get('WEBHOOK_SECRET');
  const iDerguar = kerkesa.headers.get('x-webhook-secret') ?? '';
  if (!sekreti || !barazSigurt(iDerguar, sekreti)) return new Response('Unauthorized', { status: 401 });

  try {
    const njoftimet = (await rpc<Njoftimi[]>('merr_njoftimet_per_dergim', { p_sa: 300 })) ?? [];
    let derguar = 0;
    let gabime = 0;
    for (let i = 0; i < njoftimet.length; i += MADHESIA_E_GRUPIT) {
      const r = await dergoGrupin(njoftimet.slice(i, i + MADHESIA_E_GRUPIT));
      derguar += r.derguar;
      gabime += r.gabime;
    }
    // Pa token-e, pa tekst njoftimesh: vetem numra.
    return Response.json({ derguar, gabime });
  } catch (e) {
    console.error('dergo-njoftimet', e instanceof Error ? e.message : 'gabim');
    return new Response('Internal Error', { status: 500 });
  }
});
