# Politika e privatësisë — HospitalFlow One

**Data e hyrjes në fuqi:** 12 dhjetor 2026
**Kontakti:** [EMAIL-I I EKIPIT — plotësoje para publikimit]

HospitalFlow One është aplikacion mobil për stafin e një klinike. Me të, stafi regjistron dhe ndjek kërkesat operative: pastrimin e dhomave, ndihmën, pajisjet dhe koordinimin infermiere–mjek. Aplikacioni është zhvilluar si projekt universitar nga Hata Zeka dhe Erza Zejnullahu.

## 1. Kush e përdor aplikacionin

Aplikacioni është vetëm për **stafin e klinikës**: infermieret, mjekët dhe personelin e pastrimit. Llogaritë i krijon klinika. Nuk ka regjistrim publik dhe nuk ka llogari për pacientë.

## 2. Çka mbledhim

| Të dhëna | Pse |
|---|---|
| Email-i i llogarisë së stafit | Për hyrjen në aplikacion |
| Roli (infermiere, mjek, staf) | Që secili të shohë vetëm atë që i takon |
| Kërkesat: dhoma, shtrati, lloji, përshkrimi, prioriteti, statusi | Funksioni kryesor i aplikacionit |
| Historia e statuseve: kush e ndryshoi statusin dhe kur | Gjurmueshmëria e punës |

**Nuk mbledhim të dhëna pacientësh.** Aplikacioni nuk ka fusha për emrin, diagnozën apo të dhëna të tjera të pacientit. Stafit i kërkohet të mos i shkruajë ato në përshkrim.

**Nuk mbledhim:** vendndodhjen, kontaktet, fotot, mikrofonin, identifikues reklamash apo analitikë përdorimi.

## 3. Ku ruhen të dhënat

- Kërkesat dhe llogaritë ruhen në **Supabase**, një shërbim databaze në cloud.
- Qasja kontrollohet me **Row Level Security**: çdo përdorues lexon vetëm të dhënat që i lejon roli i tij.
- Ndryshimet e statusit bëhen vetëm përmes funksioneve të kontrolluara në server.
- Në telefon, sesioni i hyrjes ruhet **i enkriptuar** (Android Keystore / iOS Keychain).
- Në telefon ruhen edhe zgjedhja e gjuhës, temës dhe dhoma e fundit e shkruar.

## 4. Me kë i ndajmë

Të dhënat **nuk shiten** dhe **nuk ndahen** me palë të treta. I sheh vetëm stafi i autorizuar i klinikës, sipas rolit. Supabase i përpunon vetëm si ofrues i infrastrukturës.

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
- **No patient data:** the app has no fields for patient names or health data, and staff are told not to enter them.
- **What we don't collect:** location, contacts, photos, microphone, advertising IDs or analytics.
- **Storage:**
  - Data is stored in Supabase (cloud database), protected by Row Level Security. Status changes go only through server-side functions.
  - The sign-in session is stored encrypted on the device.
- **Sharing:** data is not sold or shared with third parties. Supabase processes it only as an infrastructure provider.
- **Retention:** data is kept for the project's test period and deleted when the project ends or when the clinic asks.
- **Your rights:** contact us to access, correct or delete your account and data. We reply within 30 days.
- **Children:** the app is not intended for children.
