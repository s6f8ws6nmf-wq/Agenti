# Agenti

Jedno okno pre Claude, Grok, ChatGPT a Gemini. Prepínanie je v menu **Agenti**.
macOS Big Sur (11) a novšie, Intel aj Apple Silicon. Postavené na Electrone 37.

## Stiahnutie

Vyber verziu podľa svojho Macu ( → O tomto Macu → Čip/Procesor):

- **Apple Silicon (M1, M2, M3, M4…)**: [Agenti-1.0.4-AppleSilicon.zip](https://github.com/s6f8ws6nmf-wq/Agenti/raw/main/download/Agenti-1.0.4-AppleSilicon.zip)
- **Intel**: [Agenti-1.0.4-Intel.zip](https://github.com/s6f8ws6nmf-wq/Agenti/raw/main/download/Agenti-1.0.4-Intel.zip)

1. Rozbaľ ZIP dvojklikom.
2. Dvojklik na **Otvor Agenti.command** (vyberie správnu verziu pre tvoj Mac), alebo pretiahni appku do Aplikácií.
3. Prvýkrát: pravý klik → Otvoriť → Otvoriť.
4. Ak macOS hlási, že je aplikácia poškodená:

   ```bash
   xattr -cr "/Applications/Agenti (Apple Silicon).app"
   ```

## Novinky v 1.0.4 – sťahovanie súborov

- Pri sťahovaní z chatu sa už neotvára prázdne okno.
- Nové okno **Sťahovanie**: názov súboru, ukazovateľ priebehu, veľkosť, rýchlosť a zostávajúci čas;
  tlačidlá Pozastaviť / Pokračovať / Zrušiť / Otvoriť / Zobraziť vo Finderi.
- Priebeh a počet sťahovaní aj na ikone v Docku.
- Menu **Okno → Sťahovanie…** (⌥⌘L).

## Štruktúra

| Súbor | Čo robí |
| --- | --- |
| `app/main.js` | hlavný proces – okno, menu, nastavenia, sťahovanie |
| `app/preload.js` | most medzi oknami Nastavenia/Sťahovanie a hlavným procesom |
| `app/downloads.html` | okno Sťahovanie |
| `app/settings.html` | okno Nastavenia (poradie agentov) |
| `scripts/pack.sh` | zabalí `app/` do `app.asar` a vloží ho do hotových `.app` balíkov |

## Nová verzia

1. Uprav súbory v `app/` a zvýš `version` v `app/package.json`.
2. Spusti `scripts/pack.sh "/cesta/k/Agenti"` (priečinok s oboma `.app`, napr. z posledného ZIPu).
   Skript aktualizuje aj hash `ElectronAsarIntegrity` v `Info.plist` – bez neho by sa appka nespustila.
3. Zabaľ každú `.app` zvlášť do `download/Agenti-<verzia>-<AppleSilicon|Intel>.zip` (súbory sú v Git LFS) a aktualizuj odkazy vyššie.
