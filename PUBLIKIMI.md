# HospitalFlow One — publikimi: web, APK dhe Google Play

Vendim i ekipit, 16.12.2026: fillimisht rrugët **falas** (web dhe APK). Google Play mbetet gati për kur të hapet llogaria (25 USD, verifikim identiteti).

| Rruga | Kush e përdor | Kostoja | Statusi |
|---|---|---|---|
| **Web**: https://hospitalflow-one.expo.app | Çdo telefon (Android, iPhone) dhe kompjuter, në shfletues | Falas (EAS Hosting, plani Free) | Publikuar 16.12.2026 |
| **APK** (profili `preview`) | Telefonat Android, instalim direkt nga link-u | Falas (EAS Build, plani Free) | Shih faqen e build-it në expo.dev |
| **Google Play**, testim i brendshëm (profili `production`) | Deri në 100 testues me email | 25 USD një herë + verifikim | AAB gati; pret llogarinë |
| **App Store (iOS)** | iPhone si aplikacion | 99 USD në vit | Jo tani; iPhone përdor web-in |

## Web (falas)

```powershell
cd mobile
npx.cmd expo export -p web
npx.cmd eas-cli deploy --prod
```

- Vlerat e Supabase merren nga `mobile/.env.local` gjatë eksportit (vetëm çelësi publik `anon`).
- Çdo deploy i ri shfaqet menjëherë te i njëjti link.

## APK për Android (falas)

1. Hapni faqen e build-it `preview` në expo.dev dhe ndani link-un ose QR-në.
2. Në telefon: shkarkoni APK-në dhe lejoni një herë **Instalo aplikacione të panjohura** për shfletuesin.
3. Ndryshimet në ekrane dhe tekste arrijnë pa riinstalim:

```powershell
cd mobile
npx.cmd eas-cli update --channel preview --message Përshkrimi
```

APK-ja nuk kalon nëpër kontrollin e Google Play; ndajeni vetëm me ekipin dhe profesorin.

---

# Google Play (kur të hapet llogaria)

## Çfarë është gati

| Pjesa | Vlera |
|---|---|
| Projekti EAS | `@hatazeka/hospitalflow-one` |
| Paketa Android | `com.hatezeka.hospitalflowone` (nuk ndryshon më pas ngarkimit të parë) |
| Backend-i | Projekti prove Supabase `hospitalflow-one-prove`, vetëm me çelësin publik `anon` (variablat EAS `preview` dhe `production`) |
| Çelësi i nënshkrimit | Ruhet nga EAS (Expo). Çdo version i ri duhet nënshkruar me të njëjtin çelës |
| Numri i versionit | `versionCode` rritet vetë në EAS (`appVersionSource: remote`) |
| Përditësimet | EAS Update, kanali `production` |
| Lejet Android | Internet, dridhje, kamera, biometria. Mikrofoni dhe ruajtja e jashtme janë të bllokuara |

## 1. Llogaria e Google Play (bëhet nga ju)

1. Hapni play.google.com/console me llogarinë Google që do ta zotërojë aplikacionin.
2. Regjistrimi kushton **25 USD një herë**. Google kërkon verifikimin e identitetit; mund të zgjasë disa ditë.

## 2. Krijimi i aplikacionit

1. **Create app**: emri `HospitalFlow One`, gjuha Shqip, **App**, **Free**.
2. Pranoni deklaratat e Google (i bëni ju).

## 3. Ngarkimi i parë (vetëm me dorë)

Google nuk e lejon ngarkimin e parë automatik.

1. Shkarkoni AAB-në nga faqja e build-it në expo.dev (**Download**).
2. **Testing → Internal testing → Testers**: krijoni një listë me emailet e testuesve (ekipi, profesori).
3. **Create new release** → ngarkoni AAB-në → emri `1.0.0` → **Save** → **Review release** → **Start rollout to Internal testing**.
4. Testuesit hapin link-un **Copy link** nga faqja e testuesve dhe e instalojnë nga Play Store.

## 4. Përmbajtja e aplikacionit (App content)

- **Privacy policy:** link-u publik i `PRIVATESIA.md` në GitHub.
- **Data safety:** aplikacioni ruan në Supabase llogarinë e stafit, kërkesat, shënimet dhe fotot e dhomës (vetëm stafi). Nuk ka reklama, analitikë apo shitje të dhënash. Gjurma ose fytyra nuk largohen nga telefoni.
- **Health apps:** aplikacion për operacionet e spitalit (pastrimi, kërkesat e kujdesit). **Nuk është pajisje mjekësore dhe nuk merr vendime klinike.** Dokumentimi nga mjeku është demo, pa validim klinik.
- **Ads:** jo. **Target audience:** 18+.

## 5. Ngarkimet e ardhshme me një komandë (opsionale)

1. Google Cloud → **Service account** → çelës **JSON**.
2. Ruajeni te `mobile/sekretet/google-play-service-account.json`. Dosja nuk shkon në Git. **Mos e dërgoni në bisedë.**
3. Play Console → **Users and permissions** → ftoni emailin e service account me të drejta release.
4. Pastaj:

```powershell
cd mobile
npx.cmd eas-cli build --platform android --profile production --auto-submit
```

## 6. Si ta ndryshoni projektin pas publikimit në Play

| Ndryshimi | Si arrin në telefon |
|---|---|
| Ekrane, tekste, logjikë në TypeScript | `npx.cmd eas-cli update --channel production --message "Përshkrimi"`. Arrin pa Play Store, herën tjetër që hapet aplikacioni |
| Librari e re native, leje, ikonë, `app.json` | Build i ri dhe ngarkim i ri në Play Store |
| Migrim databaze | `supabase db push` në projektin prove, me aprovim |

Përditësimi EAS Update arrin vetëm te telefonat me të njëjtin version të aplikacionit (`1.0.0`). Kur ndryshon versioni, duhet build i ri.

## Kufizime

- Vetëm testim i brendshëm (deri në 100 testues). Publikimi për të gjithë kërkon aprovim të veçantë. Llogaritë e reja personale kërkojnë më parë 14 ditë testim të mbyllur me 12 testues.
- Vetëm të dhëna sintetike. Vlerat DEMO dhe dokumentimi nga mjeku nuk janë për përdorim real.
- iOS si aplikacion kërkon Apple Developer Program (99 USD në vit); deri atëherë iPhone përdor web-in.
