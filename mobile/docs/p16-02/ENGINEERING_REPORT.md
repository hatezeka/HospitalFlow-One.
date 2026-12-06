# P16.02 — Raporti inxhinierik (Komponentë UI të ripërdorshëm)

**Statusi:** i implementuar dhe i validuar në mjedisin lokal; **nuk është bërë commit/push** (pret autorizim të veçantë).
Pika e nisjes: `ef04b8c` (P16.01.01, i publikuar; lokal = remote). Të gjitha ndryshimet janë brenda `mobile/`.
P16.03 nuk ka filluar.

## 1. Çfarë u bë

* U zgjerua i njëjti design system i P16.01 (tokenat, temat, sq/en, modeli i operacioneve). Nuk u krijua sistem i dytë dhe nuk u shtua asnjë varësi.
* Komponentët e rinj janë: formularë, shfaqje informacioni, lista me faqosje me kursor, veprime dhe njoftime, si dhe modele spitalore. Katalogu: [COMPONENT_CATALOG.md](COMPONENT_CATALOG.md).
* Mesazhi shqip i hardkoduar i konfigurimit fail-closed u zhvendos te burimet `auth.configUnavailable.*`. Sjellja e sigurisë mbetet e njëjtë: pa login, pa klient Supabase, pa fallback.
* Showcase-i dev u zgjerua me 6 seksione të reja; `ChoiceGroup` u zëvendësua nga `RadioGroup layout="chips"`.
* Gjatë kontrollit vizual u gjetën dhe u rregulluan dy defekte:
  * `StatusBadge` merrte formë elipse që priste etiketat e gjata;
  * në web, fusha e fokusuar shfaqte kontur të dyfishtë.

## 2. Validimi

Komandat me kodet e daljes janë te [TEST_EVIDENCE.md](TEST_EVIDENCE.md). Të gjitha dolën me kodin 0:
* `npm ci`, `expo install --check`, `expo config`, `npm ls`;
* `tsc`, `lint:full`, `expo lint`, `contracts:check`;
* testet me coverage;
* `npm audit` (i plotë dhe `--omit=dev`): 0 cenueshmëri;
* eksportet android, ios dhe web.

Testet: nga 201 në **303**, të gjitha kalojnë. Asnjë test i vjetër nuk u hoq.

Coverage:

| | Deklaratat | Degët | Funksionet | Rreshtat |
|---|---|---|---|---|
| Para | 94.32 | 90.39 | 92.68 | 95.00 |
| Pas | 94.46 | 89.68 | 91.34 | 96.10 |

## 3. Matrica MOB-COMP

| ID | Statusi | Implementimi | Evidenca | Kufizime |
|---|---|---|---|---|
| MOB-COMP-01 Ruajtja dhe zgjerimi | PASS | Zgjerime pa ndryshim API-je; 201 testet bazë kalojnë | inventari i testeve, `components.test.tsx` | `StatusBadge` ndryshoi rrezen e këndit (vizuale) |
| MOB-COMP-02 Arkitektura e formularëve | PASS | `FormField` + të gjitha kontrollet | `forms.test.tsx` | — |
| MOB-COMP-03 Fusha të aksesueshme dhe validimi | PASS | Emra me "e detyrueshme/opsionale", gabim me ikonë dhe live region | `forms.test.tsx`, `variants.test.tsx` | Pa testim me lexues ekrani në pajisje |
| MOB-COMP-04 Zgjedhja dhe data/ora | PASS | `LocalDate`/`LocalTime`/`Instant` të ndara; DateField/TimeField | `forms.test.tsx` | Burimi i zonës kohore të spitalit nuk është i publikuar |
| MOB-COMP-05 Informacion dhe përmbledhje | PASS | InfoCard, SummaryMetric, DetailList, ProfileSummary | `display.test.tsx`, `variants.test.tsx` | — |
| MOB-COMP-06 Statuse operacionale | PASS | `OperationFeedback`, `lifecycle-values`, badge me ikonë dhe tekst | `feedback.test.tsx`, `lifecycle-values.test.ts` | — |
| MOB-COMP-07 Timeline, progres, checklist | PASS | Gjendjet e shprehura me fjalë | `display.test.tsx` | — |
| MOB-COMP-08 Lista | PASS | `CollectionList`, `ListRow`, `FilterChips`, `SortControl` | `collections.test.tsx` | — |
| MOB-COMP-09 Faqosje e sigurt | PASS (klienti) | Kursor opak, kufiri i `limit`, pa dublikata, pa përgjigje të vjetruara, abort | `cursor-pagination.test.ts` | Pa endpoint real; vetëm fetch sintetik |
| MOB-COMP-10 Konfirmim dhe veprime | PASS | `ConfirmDialog`, `DestructiveConfirmDialog`, `ActionGroup` | `feedback.test.tsx`, testet e showcase-it | — |
| MOB-COMP-11 Gjendjet ngarkim/bosh/gabim/offline | PASS | `CollectionList`, banner-a, overlay | `collections.test.tsx`, `feedback.test.tsx` | — |
| MOB-COMP-12 Parandalimi i ndërveprimeve të përsëritura | PASS | Kyçja gjatë dërgimit, mbrojtja e load-more, pa retry automatik | `feedback.test.tsx`, `cursor-pagination.test.ts` | — |
| MOB-COMP-13 Modelet spitalore | PASS (paraqitje) | 11 komponentë; vlerat e panjohura shfaqen si "Vlerë e panjohur" | `HospitalPatterns.test.tsx`, `variants.test.tsx` | Dhomat, takimet dhe ambulancat nuk kanë kontratë të publikuar |
| MOB-COMP-14 Tema e çelët dhe e errët | PASS | Vetëm tokena semantikë | `display.test.tsx`, screenshots 01–13 | — |
| MOB-COMP-15 Shqip dhe anglisht | PASS | 98 + 78 çelësa në të dyja gjuhët | `localization.test.tsx` (barazia), testet sq/en | Kërkohet rishikim nga folës vendas |
| MOB-COMP-16 Aksesueshmëri dhe responsivitet | PASS (automatik) | Role, gjendje, objektiva 48 px, mbështjellje teksti, 320 px | [ACCESSIBILITY.md](ACCESSIBILITY.md), screenshots 14–15 | **Pa validim në pajisje ose me teknologji ndihmëse**; pa test automatik për tastierën në web |
| MOB-COMP-17 Showcase funksional | PASS | 6 seksione, vetëm të dhëna sintetike | `ComponentShowcaseSections.test.tsx`, 15 screenshots | Vetëm web |
| MOB-COMP-18 Ruajtja e sigurisë | PASS | Fail-closed i pandryshuar; lejet dhe fixture-t të izoluara | testet `security/*`, `home-screen-unconfigured` (sq/en) | — |
| MOB-COMP-19 Regresioni dhe eksportet | PASS | Shih seksionin 2 | [TEST_EVIDENCE.md](TEST_EVIDENCE.md) | Pa build në pajisje |
| MOB-COMP-20 Izolimi, dokumentimi, handoff | PASS | Vetëm `mobile/`; dokumentet; [P16_03_HANDOFF.md](P16_03_HANDOFF.md) | `git status`, `git diff --check` | Publikimi kërkon autorizim |

## 4. Kufizimet

* Nuk ka integrim me backend-in real dhe asnjë thirrje API. Të gjitha të dhënat janë sintetike.
* Nuk ka validim në pajisje fizike, simulator, TalkBack ose VoiceOver.
* Dhomat/shtretërit, takimet dhe ambulancat nuk kanë kontratë të publikuar, prandaj statuset i jep thirrësi.
* Vargjet `showcase.*` përfshihen në burimet e lokalizimit të release-it, si në P16.01. Kodi dhe fixture-t nuk përfshihen.
* Coverage-i i degëve dhe i funksioneve ra pak, kryesisht nga showcase-i.
* Nuk u bë asnjë pretendim klinik, gatishmëri prodhimi apo rakordim me `master`.
