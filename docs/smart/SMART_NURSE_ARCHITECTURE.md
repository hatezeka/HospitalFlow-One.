# SMART_NURSE_ARCHITECTURE

## Navigimi
Sot: Kreu · Pacientët · Detyrat · Termin · Ndihma · Profili.
Propozim: **Kreu · Kërkesat · Pacientët · Detyrat · Profili**. "Termin" kalon te veprimet e shpejta; "Ndihma" te Profili.

## Radha e unifikuar (SMART-02)
```
radha_ime() = service_requests (të hapura, të arritshme për infermieren)
            ∪ detyrat_e_kujdesit (të caktuara te ajo ose te ekipi)
            ∪ udhëzimet e mjekut (urdhrat e terapisë → detyra)
kategoria  = f(prioriteti, statusi, afati)   -- në SQL, e testuar
```
Kategoritë: Urgjente · Prioritet i lartë · Rutinë · Te mjeku · Pret konfirmim · Në progres · Të përfunduara. Filtrat: reparti, dhoma, pacienti, lloji, statusi, afati, prioriteti. Çdo kartë: ikonë + tekst + ngjyrë.

## One Click Response (ekziston)
Pranim atomik → Fillo → Përfundo / Eskalo; mbrojtje nga klikimet e dyfishta; pa përfundim me eskalim të hapur. Nuk ndryshohet.

## Veprimet e shpejta
Prano kërkesën e parë · Skano · Kontakto mjekun · Regjistro shenjat · Kërko pastrim · Kërko transport (shoqërim) · Dorëzo ndërrimin. "Shënim zanor" pas G1; "Alarm" pas G5.

## Koordinimi (SMART-06)
Korrigjimi i shenjave vitale me histori; dorëzimi me terapitë aktive; checklists operative; njoftimi "dhoma gati"; kërko ndihmë nga kolegu.
