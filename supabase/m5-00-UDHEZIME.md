# M5 — Udhëzimet për projektin Supabase

Këto hapa bëhen një herë nga ekipi.

## 1–2. Migrimi (u krye më 26.11.2026)

Migrimi `migrations/20261125000000_m5_motori_kerkesave.sql` (më parë `m5-01-motori-kerkesave.sql`) u ekzekutua në projektin e ekipit `fwyhswsastpisixfxvbi` dhe u verifikua:

- 5 tabelat e reja ekzistojnë dhe kanë RLS aktiv.
- 11 funksionet RPC dhe 2 funksionet ndihmëse ekzistojnë.
- `app_role` përmban tani edhe `HEAD_NURSE`.
- `kerkesat_pastrimit` mbeti e paprekur (17 kërkesa, politikat j6 të pandryshuara).

Në këtë projekt çdo llogari e re merr automatikisht rolin `PATIENT` (trigger `assign_default_role`).

## 3. Krijo llogaritë sintetike

**Authentication → Users → Add user → Create new user**, me email dhe fjalëkalim testues dhe **Auto Confirm User** të aktivizuar:

| Llogaria | Roli |
|---|---|
| infermier1@test.hf | NURSE |
| infermier2@test.hf | NURSE |
| mjek1@test.hf | DOCTOR |
| pacient1@test.hf | PATIENT |

Pastaj në **SQL Editor**:

```sql
UPDATE public.user_roles r
SET role = CASE
  WHEN u.email LIKE 'infermier%' THEN 'NURSE'::app_role
  WHEN u.email LIKE 'mjek%'      THEN 'DOCTOR'::app_role
  ELSE 'PATIENT'::app_role
END
FROM auth.users u
WHERE u.id = r.user_id AND u.email LIKE '%@test.hf';
```

## 4. Aplikacioni

`mobile/.env` tregon tashmë projektin e ekipit, kështu që nuk duhet ndryshuar. Rinise Expo:

```powershell
npx.cmd expo start -c
```

## 5. Testet automatike

Krijo `mobile/.env.m5test` (nuk shkon në GitHub):

```
M5_URL=https://fwyhswsastpisixfxvbi.supabase.co
M5_ANON_KEY=<i njejti anon key si te mobile/.env>
M5_NURSE_EMAIL=infermier1@test.hf
M5_NURSE_PASSWORD=...
M5_NURSE2_EMAIL=infermier2@test.hf
M5_NURSE2_PASSWORD=...
M5_DOCTOR_EMAIL=mjek1@test.hf
M5_DOCTOR_PASSWORD=...
M5_PATIENT_EMAIL=pacient1@test.hf
M5_PATIENT_PASSWORD=...
```

Nga dosja `mobile`:

```powershell
node scripts/m5-test-e2e.mjs
```

Skripti teston rrjedhën e plotë, autorizimin, privatësinë, idempotencën dhe pranimin e njëkohshëm nga dy infermierë, dhe shfaq **Passed/Failed** për secilin test.
