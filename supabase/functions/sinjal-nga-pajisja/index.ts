// HospitalFlow One — M21: sinjali nga nje pajisje IoT reale (dispenseri, koshi, peshqiret).
//
// Si thirret nga pajisja (ose nga porta e saj):
//   POST /functions/v1/sinjal-nga-pajisja
//   header `x-pajisja-id`: id-ja e pajisjes (nga aplikacioni, "Pajisjet" → "Bëje reale")
//   header `x-pajisja-celesi`: celesi qe administratori e pa nje here
// Trupi i kerkeses nuk perdoret: pajisja thjesht thote "me duhet kontroll". Asnje e dhene
// tjeter (as pacient, as vendndodhje) nuk pranohet.
//
// Serveri e kontrollon celesin (hash) dhe krijon sinjal me `demo = false`. Sinjali nuk e
// ndryshon statusin e dhomes: stafi e konfirmon ose e injoron, si te sinjalet DEMO.
// Nuk eshte testuar me hardware fizik.
//
// Sekretet: SUPABASE_URL dhe SUPABASE_SERVICE_ROLE_KEY vendosen automatikisht nga Supabase.
// Deploy: `supabase functions deploy sinjal-nga-pajisja --no-verify-jwt` (pajisja nuk ka llogari).

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

Deno.serve(async (kerkesa: Request) => {
  if (kerkesa.method !== 'POST') return new Response('Vetëm POST.', { status: 405 });
  const pajisja = (kerkesa.headers.get('x-pajisja-id') ?? '').toLowerCase();
  const celesi = kerkesa.headers.get('x-pajisja-celesi') ?? '';
  if (!UUID.test(pajisja) || celesi.length < 32 || celesi.length > 128) {
    return new Response('Kërkesë e pavlefshme.', { status: 400 });
  }

  const url = Deno.env.get('SUPABASE_URL');
  const sherbimi = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !sherbimi) return new Response('Mungon konfigurimi.', { status: 500 });

  const pergjigja = await fetch(`${url}/rest/v1/rpc/sinjal_nga_pajisja`, {
    method: 'POST',
    headers: { apikey: sherbimi, Authorization: `Bearer ${sherbimi}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_pajisja: pajisja, p_celesi: celesi }),
  });
  if (pergjigja.status === 401 || pergjigja.status === 403) {
    // Celes ose pajisje e gabuar: e njejta pergjigje, pa treguar cila.
    return new Response('E paautorizuar.', { status: 401 });
  }
  if (!pergjigja.ok) return new Response('Gabim në server.', { status: 502 });
  const rezultati = (await pergjigja.json()) as { id: string; ishte: boolean };
  return new Response(JSON.stringify({ ok: true, ishte: rezultati.ishte }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
});
