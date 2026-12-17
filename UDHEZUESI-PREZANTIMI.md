# Udhëzuesi i prezantimit — HospitalFlow One

## A. Si hyhet në secilin rol

Ekrani i parë kërkon **zgjedhjen e rolit**. Pas zgjedhjes shfaqen email-i dhe fjalëkalimi.

Aplikacioni është **vetëm për stafin**: nuk ka rol Pacient, nuk ka regjistrim publik dhe nuk ruan të dhëna pacienti. Llogaritë i krijon klinika.

| Roli | Çka zgjedh | Email-i | Çka sheh pas hyrjes |
|---|---|---|---|
| Infermiere | **Infermiere** | `infermier1@test.hf` (ose `infermier2@test.hf`) | Kërkesat e reja, të miat, përgjigjet e mjekut, butoni **＋ Kërkesë e re** |
| Mjek | **Mjek** | `mjek1@test.hf` | Vetëm kërkesat e dërguara atij |

- Fjalëkalimet janë te `mobile/.env.m5test`. Shkruaji vetë dhe mos i trego në ekran.
- **Nëse zgjedh rol që nuk përputhet me llogarinë** (p.sh. "Mjek" me email infermiereje), aplikacioni të nxjerr jashtë dhe të thotë gabimin. Kjo është e qëllimshme, sepse roli i vërtetë lexohet nga databaza (`user_roles`). Mund ta tregosh si veçori sigurie.
- **Për me ndërru rolin:** ⚙️ Rregullimet → **Dil**, pastaj zgjedh rolin tjetër.

## B. Rrjedha e demonstrimit

1. **Infermierja krijon kërkesën:** zgjedh *Infermiere* → hyn me `infermier1@test.hf` → **＋ Kërkesë e re** → zgjedh llojin (p.sh. Pajisje) → dhoma `106` → përshkrimi p.sh. "Duhet ndërruar çarçafi" → **Dërgo**.
   - Thuaj: "Vëreni që nuk ka fushë për pacientin. Ruajmë vetëm dhomën, kërkesën dhe statusin, sipas kërkesës suaj."
2. **Infermierja e merr përsipër:** kërkesa del te **Të reja** → **Prano** → **Fillo**.
   - Opsionale: krijoje me `infermier2` dhe pranoje me `infermier1`, për të treguar që një kërkesë e merr vetëm një infermiere.
3. **Infermierja e eskalon:** **Dërgo te mjeku** (zgjedh mjekun, shkruan arsyen).
4. **Dil → Mjek** (`mjek1@test.hf`): e sheh eskalimin → **Prano** → **Përgjigju** (shkruan përgjigjen).
5. **Dil → Infermiere:** banner-i i gjelbër "Mjeku u përgjigj" → **Konfirmo** → **Përfundo**.
6. **Detajet e kërkesës:** trego historinë: kush e krijoi, pranoi, eskaloi, u përgjigj dhe e përfundoi, me orë.
7. ⚙️ **Rregullimet:** gjuha English, tema e errët.
8. **Mbyll aplikacionin krejt dhe hape prapë:** sesioni dhe të dhënat mbeten.

## C. Skedar për skedar — çka me thënë

Hapi VS Code dhe tregoji në këtë rradhë. Për secilin skedar mjafton një fjali.

### 1. Konfigurimi dhe lidhja me Supabase
- **`mobile/package.json`**: "Këtu janë varësitë: Expo, React Native, TypeScript, Supabase. Kemi edhe skriptat `typecheck` dhe `test`."
- **`mobile/lib/supabase.ts`**: "Klienti i Supabase. Para lidhjes kontrollon konfigurimin. Në telefon sesionin e ruan të enkriptuar në keystore."
- **`mobile/src/config/supabase-config.ts`**: "Validimi i konfigurimit. Refuzon çelësat sekretë (`service_role`) dhe adresat jo të sigurta (http). Në aplikacion lejohet vetëm çelësi publik."
- **`mobile/src/session/secure-session-storage.ts`**: "Ruajtja e sesionit me `expo-secure-store`. Ndahet në copa, sepse keystore ka kufi madhësie."

### 2. Navigimi dhe sesioni
- **`mobile/src/app/_layout.tsx`**: "Rruga kryesore me Expo Router. Me `Stack.Protected`, kush nuk ka sesion e sheh vetëm ekranin e hyrjes. Krejt aplikacioni është i mbështjellë me Error Boundary, që të mos shfaqet ekran i bardhë nëse diçka prishet."
- **`mobile/src/providers/sesioni.tsx`**: "Mban sesionin e përdoruesit dhe e dëgjon kur ndryshon (hyrje/dalje)."
- **`mobile/src/app/index.tsx`**: "Kryefaqja. Lexon rolin nga databaza dhe hap panelin e duhur. Kontrollon që roli i zgjedhur të përputhet me llogarinë."

### 3. Hyrja
- **`mobile/src/components/auth/LoginScreen.tsx`**: "Ekrani i hyrjes: zgjedhja e rolit, email, fjalëkalim, validim. Nuk ka regjistrim publik; llogaritë e stafit i krijon klinika."
- **`mobile/src/components/auth/rolet.ts`**: "Lista e roleve dhe kontrolli i përputhjes."
- **`mobile/src/components/auth/gabimet.ts`**: "I përkthen gabimet e Supabase në mesazhe të kuptueshme. Nuk e tregojmë nëse ekziston një email, për siguri."

### 4. Moduli Infermier–Mjek (pjesa kryesore)
- **`features/kujdesi/KujdesiApp.tsx`**: "Zgjedh panelin sipas rolit: infermiere ose mjek. Rolin e lexon nga databaza."
- **`features/kujdesi/api.ts`**: "Krejt komunikimi me databazën. Leximet bëhen direkt, por **çdo ndryshim statusi** bëhet përmes funksioneve RPC në server."
- **`features/kujdesi/InfermieriHome.tsx`**: "Paneli i infermieres: kërkesat e reja, të miat dhe përgjigjet e mjekut."
- **`features/kujdesi/MjekuHome.tsx`**: "Paneli i mjekut: vetëm eskalimet e dërguara atij."
- **`features/kujdesi/DetajetEKerkeses.tsx`**: "Detajet dhe historia e plotë: kush e bëri çka dhe kur."
- **`features/kujdesi/KerkeseERe.tsx`**: "Formulari i kërkesës së re, me validim. Ka vetëm dhomën, shtratin, llojin, përshkrimin dhe prioritetin, pa asnjë fushë për pacientin, me paralajmërimin 'Mos shkruaj emra apo të dhëna pacientësh'."
- **`features/kujdesi/ui.tsx`**: "Komponentët e përbashkët: butonat (me mbrojtje nga klikimi i dyfishtë), gjendjet Loading/Empty/Error me Retry, Rregullimet."

### 5. Databaza
- **`supabase/migrations/20261125000000_m5_motori_kerkesave.sql`**: "Motori i kërkesave."
  - Tabelat: `service_requests`, `task_status_history`, `task_escalations`, `doctor_responses`, `user_roles`.
  - Funksionet: `prano_kerkesen`, `fillo_kerkesen`, `eskalo_te_mjeku`, `mjeku_pergjigjet`, `infermieri_konfirmon`, `perfundo_kerkesen`.
  - Secili funksion kontrollon rolin dhe statusin, pastaj shkruan në histori.
  - Politikat RLS përcaktojnë kush çka sheh.
- **`supabase/migrations/20261104000100_kerkesat_pastrimit.sql`** dhe **`20261111000000_j6_hyrja_rls.sql`**: "Tabela e parë e kërkesave të pastrimit (M1–M3) me RLS."

### 6. Gjuha dhe tema
- **`mobile/src/i18n/`**: "Përkthimet. Moduli M5 është shqip/anglisht."
- **`mobile/src/tema/tema.tsx`**: "Tema e çelët, e errët ose sipas telefonit."

### 7. Testet
- **`*.test.ts`**: "Kemi 39 teste me Jest për konfigurimin, ruajtjen e sesionit, mesazhet e gabimit, mbrojtjen e butonave, temën dhe Error Boundary."
  - Tregoji live:
    ```powershell
    cd mobile
    npx.cmd jest
    npx.cmd tsc --noEmit
    ```

### 8. Gatishmëria për Play Store
- **`mobile/app.json`**: "Emri 'HospitalFlow One' dhe paketa Android `com.hatezeka.hospitalflowone`."
- **`mobile/eas.json`**: "Profilet e build-it: APK për telefon (`preview`) dhe AAB për Play Store (`production`)."
- **`PRIVATESIA.md`**: "Politika e privatësisë: çka mbledhim, ku ruhet dhe çka nuk mbledhim."
- **`BISEDAT-KLINIKA.md`**: "Pyetjet dhe shënimet nga bisedat e vërteta me klinikën."

### 9. Dokumentacioni
- **`AGENTS.md`, `EKIPI.md`, `BISEDAT.md`, `HARTA.md`**: rregullat, ekipi, skenarët dhe harta e funksionaliteteve.
- **`BISEDAT.md`**: thuaj që janë skenarë të simuluar, jo intervista reale.

## D. Fjalia përmbyllëse

"Rrjedha kryesore Infermiere → Mjek → Infermiere → Përfunduar funksionon me të dhëna nga Supabase. Është e mbrojtur me RLS dhe RPC, dhe nuk ruan asnjë të dhënë pacienti. Hapat e ardhshëm: klinika private për testim, build-i Android për closed test dhe faqja e privatësisë online."
