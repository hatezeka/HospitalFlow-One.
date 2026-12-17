# Politika e privatësisë — HospitalFlow One

**Data e hyrjes në fuqi:** 12 dhjetor 2026
**Kontakti:** [EMAIL-I I EKIPIT — plotësoje para publikimit]

HospitalFlow One është aplikacion mobil për stafin e një klinike. Me të, stafi regjistron dhe ndjek kërkesat operative: pastrimin e dhomave, ndihmën, pajisjet dhe koordinimin infermiere–mjek. Aplikacioni është zhvilluar si projekt universitar nga Hata Zeka dhe Erza Zejnullahu.

## 1. Kush e përdor aplikacionin

Aplikacioni është vetëm për **stafin e klinikës**: infermieret, mjekët dhe personelin e pastrimit. Llogaritë e stafit i krijon klinika. Nuk ka regjistrim publik.

**Pacienti i shtruar (M10)** mund ta përdorë aplikacionin pa email dhe pa fjalëkalim:
- Hyn me një llogari anonime (pa emër, pa email).
- Infermierja i jep një kod 8-shifror që vlen 10 minuta dhe përdoret vetëm një herë. Kodi e lidh telefonin me shtratin. Në server ruhet vetëm hash-i i kodit.
- Pacienti sheh vetëm dhomën dhe shtratin e vet, emrin e shkurtër të infermieres dhe të mjekut, dhe statusin e kërkesave të veta (Regjistruar, Pranuar, Në proces, Përfunduar), sipas veprimeve të konfirmuara të stafit. Nuk sheh eskalimet, përgjigjet e mjekut apo shënimet e stafit.
- Kur pacienti shkarkohet, lidhja mbyllet dhe telefoni nuk ka më qasje.
- Aplikacioni nuk e zëvendëson butonin e thirrjes pranë shtratit.

## 2. Çka mbledhim

| Të dhëna | Pse |
|---|---|
| Email-i i llogarisë së stafit | Për hyrjen në aplikacion |
| Roli (infermiere, mjek, staf) | Që secili të shohë vetëm atë që i takon |
| Kërkesat: dhoma, shtrati, lloji, përshkrimi, prioriteti, statusi | Funksioni kryesor i aplikacionit |
| Pacienti (M10): vetëm një kod regjistri (p.sh. `PAC-014`), dhoma, shtrati, data e pranimit dhe e shkarkimit, ekipi i kujdesit | Lidhja e kërkesave të pacientit me shtratin dhe me stafin përgjegjës |
| Kartela (M11): detyrat e kujdesit, mesazhet mjek–infermier, shenjat vitale të regjistruara nga infermierja, dorëzimi i ndërrimit dhe statusi i disponueshmërisë së stafit | Koordinimi i kujdesit për pacientin konkret. Vetëm stafi i autorizuar i sheh; pacienti jo. Në zhvillim vetëm të dhëna sintetike |
| Shënimet infermierore dhe kontrollet e përsëritura (M12) | Dokumentimi i vëzhgimeve të infermieres (fakte, jo diagnoza). Nuk ndryshohen dhe nuk fshihen; korrigjimi bëhet me shënim të ri. Vetëm stafi i autorizuar i sheh; pacienti jo |
| Lokacionet dhe ftesat (M13) | Struktura e spitalit (ndërtesa, kate, reparte, dhoma) dhe ftesa për të shkuar në një vend të zgjedhur me dorë, me qëllimin, orën, statusin dhe historikun. Pacienti identifikohet me kod dhe dhomë, kurrë me emër. **Nuk ruhen koordinata dhe nuk ndiqet askush**; "Arrita" është shënim me dorë. Link-u mbart vetëm një id opake |
| Skanimi i QR-së së vendit (M14) | Kamera lexon vetëm tekstin e kodit QR në derë (një kod i rastësishëm si `LK-3F2B8C1E`, pa emër apo dhomë). Asnjë foto nuk ruhet ose dërgohet; serveri merr vetëm kodin. Kodet e panjohura regjistrohen vetëm me përdoruesin dhe kohën, për të kufizuar provimin e kodeve |
| Raporti mjekësor dhe urdhri i terapisë (M15) | Tekst i shkruar **vetëm nga mjeku** i ekipit (anamneza, ekzaminimi, diagnoza, plani; preparati, doza, rruga). Aplikacioni nuk sugjeron dhe nuk kontrollon asgjë. Raporti i konfirmuar nuk ndryshon. E sheh stafi i autorizuar; pacienti vetëm atë që mjeku i ndan. **Demo, pa validim klinik; vetëm të dhëna sintetike** |
| Statusi i dhomës (M16) | Për pastrim / në pastrim / e zënë / e gatshme, nga veprimet e stafit. Shfaq vetëm numrin e pacientëve në dhomë, kurrë emrat ose kodet e tyre |
| Stafi, repartet dhe ricaktimi (M17) | Reparti ku punon personi dhe statusi që e vendos vetë (përfshirë "Jashtë shërbimit"). Arsyeja kur mjeku nuk e merr një eskalim, pa emra realë. Nuk është vendndodhje dhe nuk ndiqet askush |
| Inspektimi pas pastrimit dhe skema e katit (M18) | Kush e inspektoi dhomën, kur dhe shënimi (pa emra pacientësh). Skema tregon vetëm dhomat dhe statusin e tyre, jo njerëz. Vlerat DEMO shënohen qartë dhe nuk janë të dhëna reale |
| Pajisjet dhe sinjalet IoT DEMO (M19) | Lloji i pajisjes së higjienës në dhomë (sapuni, koshi, peshqirët), kur u dërgua sinjali, kush e trajtoi dhe arsyeja. Pa të dhëna pacientësh dhe pa sensorë prezence. Të gjitha janë DEMO dhe shënohen qartë |
| Fotot e dhomës pas pastrimit (M20) | Foto e dhomës, e bërë me dorë nga pastruesi pas pastrimit (maks. 3). EXIF hiqet, pra pa vendndodhje GPS. Ruhet në bucket privat dhe e sheh vetëm stafi. Udhëzimi në ekran: **mos fotografo pacientë**. Afati i ruajtjes nuk është vendosur ende |
| Kyçja me biometri (M20) | Opsionale. Verifikimi bëhet nga sistemi i telefonit; aplikacioni merr vetëm "po/jo". Gjurma ose fytyra nuk ruhen dhe nuk dërgohen. Zgjedhja ruhet vetëm në telefon |
| Gjendja e lidhjes (M20) | Telefoni tregon vetëm nëse ka internet, për bannerin "Pa lidhje". Nuk ruhet dhe nuk dërgohet |
| Pasqyra e reparteve dhe pajisjet reale (M21) | Pasqyra ka vetëm numra për repart. Pajisja reale dërgon vetëm "më duhet kontroll", me id-në e vet dhe çelësin; serveri ruan vetëm hash-in e çelësit |
| Token-i i njoftimeve push (M15) | Një identifikues i pajisjes nga Expo, i lidhur me llogarinë. Hiqet kur përdoruesi del. Njoftimet kanë tekst të përgjithshëm (p.sh. "Kërkesë e re"), pa emra, kode pacientësh, dhoma apo të dhëna klinike |
| Preferencat e pacientit në pajisje (M12) | Mënyra e aksesueshme dhe koha e shikimit të fundit të njoftimeve ruhen vetëm në telefon, pa të dhëna personale |
| Historia e statuseve: kush e ndryshoi statusin dhe kur | Gjurmueshmëria e punës |

**Nuk mbledhim të dhëna identifikuese të pacientëve.** Aplikacioni nuk ka fusha për emrin ose numrin personal. Diagnoza dhe terapia shkruhen vetëm nga mjeku në raportin e M15 (demo, me të dhëna sintetike). Kodi i pacientit pranon vetëm shkronja, shifra, `-` dhe `_` (pa hapësira), që të mos shkruhet emri. Stafit dhe pacientit u kërkohet të mos shkruajnë të dhëna personale në shënime. Në zhvillim dhe testim përdoren vetëm të dhëna sintetike.

**Nuk mbledhim:** vendndodhjen, kontaktet, fotot e pacientëve, mikrofonin, identifikues reklamash apo analitikë përdorimi.

**Kamera (që nga M14):** kërkohet vetëm kur përdoruesi shtyp "Skano QR-në e vendit" dhe përdoret vetëm për të lexuar kodin. Që nga M20 kamera përdoret edhe për foton e dhomës pas pastrimit, vetëm kur pastruesi e shtyp butonin. Leja e mikrofonit është çaktivizuar në konfigurim. Nëse kamera refuzohet, kodi i shtypur nën QR punon njësoj.

## 3. Ku ruhen të dhënat

- Kërkesat dhe llogaritë ruhen në **Supabase**, një shërbim databaze në cloud.
- Qasja kontrollohet me **Row Level Security**: çdo përdorues lexon vetëm të dhënat që i lejon roli i tij.
- Ndryshimet e statusit bëhen vetëm përmes funksioneve të kontrolluara në server.
- Në telefon, sesioni i hyrjes ruhet **i enkriptuar** (Android Keystore / iOS Keychain).
- Në telefon ruhen edhe zgjedhja e gjuhës, temës dhe dhoma e fundit e shkruar.

## 4. Me kë i ndajmë

Të dhënat **nuk shiten** dhe **nuk ndahen** me palë të treta. I sheh vetëm stafi i autorizuar i klinikës, sipas rolit. Supabase i përpunon vetëm si ofrues i infrastrukturës.

Kur njoftimet push aktivizohen (M15), **Expo Push Service** dhe shërbimet e Apple/Google marrin token-in e pajisjes dhe tekstin e përgjithshëm të njoftimit, vetëm për ta dorëzuar atë. Nuk u dërgohet asnjë e dhënë e pacientit.

## 5. Sa kohë i mbajmë

Kërkesat mbahen gjatë periudhës së testimit të projektit. Kur mbaron projekti ose kur e kërkon klinika, të dhënat fshihen.

## 6. Të drejtat tuaja

Mund të kërkoni të shihni, korrigjoni ose fshini llogarinë dhe të dhënat tuaja. Shkruani te kontakti më lart. Përgjigjemi brenda 30 ditëve.

## 7. Fëmijët

Aplikacioni nuk është për fëmijë dhe nuk mbledh të dhëna nga fëmijët.

## 8. Ndryshimet

Nëse kjo politikë ndryshon, data më lart përditësohet dhe ndryshimet njoftohen në aplikacion ose përmes klinikës.

---

# Privacy Policy — HospitalFlow One (English)

**Effective date:** 12 December 2026 · **Contact:** [TEAM EMAIL — fill in before publishing]

HospitalFlow One is a mobile app for clinic staff to record and track operational requests (room cleaning, assistance, equipment, nurse–doctor coordination). It is a university project by Hata Zeka and Erza Zejnullahu.

- **Who uses it:** clinic staff only. Accounts are created by the clinic. There is no public sign-up and there are no patient accounts.
- **What we collect:**
  - the staff account email and role;
  - requests (room, bed, type, description, priority, status);
  - the status history (who changed what and when).
- **Patients (since M10):** a patient is identified only by a registry code and bed, never by name.
- **Doctor's documentation (M15):** the doctor alone may write a report (history, examination, diagnosis, plan) and therapy orders as free text. The app suggests nothing and checks nothing. Patients see only what the doctor shares. Demo, not clinically validated; synthetic data only.
- **Push notifications (M15):** a device token is stored and removed on sign-out. Notification text is generic: no names, patient codes, rooms or clinical data. Expo Push Service and Apple/Google receive only the token and that generic text, to deliver it.
- **What we don't collect:** location, contacts, photos, microphone, advertising IDs or analytics.
- **Storage:**
  - Data is stored in Supabase (cloud database), protected by Row Level Security. Status changes go only through server-side functions.
  - The sign-in session is stored encrypted on the device.
- **Sharing:** data is not sold or shared with third parties. Supabase processes it only as an infrastructure provider.
- **Retention:** data is kept for the project's test period and deleted when the project ends or when the clinic asks.
- **Your rights:** contact us to access, correct or delete your account and data. We reply within 30 days.
- **Children:** the app is not intended for children.
