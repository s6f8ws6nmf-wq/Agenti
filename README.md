# Agenti 2.0

<img src="assets/icon/icon-1024.png" width="128" align="right" alt="Ikona Agenti">

**Claude, ChatGPT, Grok a Gemini v jednom rýchlom okne – priamo cez ich API.**
Žiadne webové stránky, žiadne prihlasovanie cez prehliadač, žiadne čakanie na načítanie.
macOS Big Sur (11) a novšie, Intel aj Apple Silicon. Postavené na Electrone 37.

## Stiahnutie

- **[Agenti 2.0.0 pre Apple Silicon (M1–M4)](https://github.com/s6f8ws6nmf-wq/Agenti/raw/main/download/Agenti-2.0.0-AppleSilicon.zip)**
- **[Agenti 2.0.0 pre Intel](https://github.com/s6f8ws6nmf-wq/Agenti/raw/main/download/Agenti-2.0.0-Intel.zip)**

Ktorý Mac máš: → O tomto Macu → Čip (Apple M…) alebo Procesor (Intel).

1. Rozbaľ ZIP dvojklikom.
2. Pretiahni appku do priečinka **Aplikácie** (inak sa nebude vedieť sama aktualizovať).
3. Prvýkrát: pravý klik → Otvoriť → Otvoriť.
4. Ak macOS hlási, že je aplikácia poškodená:

   ```bash
   xattr -cr "/Applications/Agenti (Apple Silicon).app"
   ```

Ak už máš Agenti 1.1 alebo novší, najnovšia verzia príde sama ako automatická aktualizácia
(aj stiahnutá 2.0.0 sa po spustení sama aktualizuje).

## Ako začať

Pri prvom spustení sa otvoria **Nastavenia → Modely**. Ku každému modelu, ktorý chceš používať,
vlož API kľúč. Agenti ho overí a uloží zašifrovaný v Kľúčenke macOS:

| Model | Kde získať API kľúč |
|---|---|
| Claude | [platform.claude.com → API keys](https://platform.claude.com/settings/keys) |
| ChatGPT | [platform.openai.com → API keys](https://platform.openai.com/api-keys) |
| Grok | [console.x.ai](https://console.x.ai/) |
| Gemini | [aistudio.google.com → Get API key](https://aistudio.google.com/apikey) |

> API sa platí podľa spotreby u každého poskytovateľa – **oddelene** od predplatného
> Claude Pro, ChatGPT Plus, SuperGrok či Gemini Advanced. Gemini má aj bezplatnú úroveň.

## Novinky v 2.1.0

- **Prehľad útraty** – v bočnom paneli vidíš útratu za tento mesiac, kliknutím sa otvorí
  **Nastavenia → Útrata**: celková suma, graf po dňoch, rozpis podľa modelov (tokeny aj cena)
  a výber staršieho mesiaca. Pri každej odpovedi je malým písmom jej cena.
- **Mesačný limit** – Agenti upozorní pri 80 % a 100 % zadanej sumy.
- **Lacnejšie dlhé rozhovory s Claude** – história rozhovoru sa ukladá do vyrovnávacej pamäte
  Anthropic; opakovane posielaná história potom pri Opus 5.5 stojí 0,20 $ namiesto 4 $ za milión tokenov.
  Prehľad ukazuje, koľko sa takto ušetrilo.
- Ceny Claude sú zabudované. Pri ChatGPT, Grok a Gemini sa zobrazujú tokeny; cenu modelu
  si doplníš jedným klikom (**Zadať cenu**, s odkazom na cenník) a prehľad sa prepočíta aj spätne.

## Novinky v 2.0.0

Úplne nová aplikácia s vlastným rozhraním – namiesto webových stránok sa rozpráva priamo s modelmi.

- **Rýchla** – okno sa otvorí hneď, nič sa nenačítava zbytočne. Zoznamy modelov sa stiahnu len
  pri otvorení Nastavení (najviac raz denne), rozhovory sa načítajú až keď ich otvoríš.
- **Opýtať sa všetkých** (⌘⇧A) – jedna otázka sa pošle naraz všetkým modelom s kľúčom, odpovede
  vidíš vedľa seba a tlačidlom **Pokračovať s týmto** si vyberieš, s kým rozhovor pokračuje.
- **Grok a Gemini fungujú** – bez webu odpadli problémy s ochranou proti robotom aj s prihlásením Google.
- **Rozhovory** v bočnom paneli s vyhľadávaním (⌘F), premenovanie dvojklikom, export do JSON.
- **Prepínač modelu** hore v okne (⌘1–⌘4), odpovede sa zobrazujú postupne, dajú sa zastaviť (⌘.).
- **Kompaktné Nastavenia** v štyroch záložkách:
  - *Modely* – API kľúče, zapnutie/vypnutie, výber konkrétneho modelu,
  - *Odpovede* – vlastné pokyny pre všetky modely, úsilie Claude, odosielanie Enter alebo ⌘Enter,
  - *Vzhľad* – systémový / svetlý / tmavý (predvolený), veľkosť písma,
  - *Údaje* – export, priečinok s údajmi, vymazanie rozhovorov, aktualizácie.
- Bez tlačidla Sťahovanie a bez prehliadača – rozhovory aj kľúče zostávajú len na tvojom Macu.

<details>
<summary>Staršie verzie (1.x – webové stránky agentov)</summary>

### Novinky v 1.4.2

- **Rýchlosť**: úprava hlavičiek sa robí len pre samotné stránky, nie pre každý obrázok a skript – aplikácia už nie je spomalená.
- **Grok** sa znova načíta (odstránená nezhoda identity prehliadača, ktorú blokovala ochrana proti robotom).
- **Prihlásenie do Google** – namiesto predstierania Firefoxu poctivá identita Electronu.
- Z panela nástrojov zmizlo tlačidlo nastavení (vyzeralo ako prepínač režimu); Nastavenia sú v bočnom paneli a cez ⌘,.

### Novinky v 1.4.1

- Stránka agenta vyplní celé okno – bez zaoblených rohov a okrajov.

### Novinky v 1.4.0

- **Tmavý režim je predvolený.** Vzhľad si vyberieš v Nastaveniach alebo v menu
  **Agenti → Vzhľad**: Systémový, Svetlý alebo Tmavý. Platí pre celú aplikáciu aj pre stránky agentov.

### Novinky v 1.3.0

- **Celá aplikácia v sklenenom dizajne** – natívne sklo macOS pod celým oknom, bez klasického
  titulkového pruhu. Podporuje svetlý aj tmavý režim.
- **Panel nástrojov hore**: späť / dopredu / znova načítať, prepínač agentov so symbolmi z ikony,
  a vpravo tlačidlá **Sťahovanie** (s krúžkom priebehu), **Nastavenia** a **Bočný panel**.
- Pásik načítavania stránky vo farbách agentov.

### Novinky v 1.2.1

- **Jednotný dizajn** – bočný panel, okno aj ikona v jednom svetlom sklenenom štýle
  (bledé pozadie, farby agentov, biele sklenené karty, systémové písmo macOS).

### Novinky v 1.2.0

- **Sťahovanie a Nastavenia sú bočný stĺpec** v okne Agenti, nie samostatné okná.
  - Pri sťahovaní sa panel otvorí sám, po dokončení zostane 10 sekúnd a skryje sa
    (ak naň klikneš, zostane otvorený).
  - Skryť ho môžeš kedykoľvek: ×, Esc alebo ⌘⇧S. Nastavenia ⌘, a Sťahovanie ⌥⌘L ho otvoria/zavrú.

### Novinky v 1.1.3

- Ikona je bledá – svetlé pozadie a svetlé sklenené dlaždice.

### Novinky v 1.1.2

- **Nová ikona** – symboly Claude, Gemini, ChatGPT a Grok na štyroch sklenených dlaždiciach
  (vlastné zjednodušené kresby, nie oficiálne logá). Príde automatickou aktualizáciou.

### Novinky v 1.1.1

- Okno **Nastavenia** sa dá zavrieť – tlačidlo **Hotovo**, Esc alebo ⌘W.
  (Príde automatickou aktualizáciou; DMG zostáva vo verzii 1.1.0.)

### Novinky v 1.1.0

- **Prihlásenie do Google** – na prihlasovacích stránkach Google sa Agenti predstaví svojou skutočnou
  identitou (Electron), ktorú Google akceptuje; podvrhnutú identitu iného prehliadača Google odmieta.
- **Automatické aktualizácie** – pri štarte a každých 6 hodín; ručne v menu
  **Agenti → Skontrolovať aktualizácie…**. Stiahnu sa len zmenené súbory (desiatky kB),
  overí sa ich SHA-256 a aplikácia sa reštartuje.
- **Bezpečnejší prehliadač** – len zabezpečené (https) stránky, mikrofón/kamera len po potvrdení,
  poloha, USB a podobné povolenia sú zakázané, odkazy mimo agentov sa otvárajú v systémovom prehliadači.
  Odhlásenie zo všetkého: **Agenti → Vymazať údaje prehliadača…**
- **Nová ikona** v štýle macOS Big Sur so skleneným efektom.

### 1.0.4

- Pri sťahovaní z chatu sa už neotvára prázdne okno; nové okno **Sťahovanie** s priebehom (⌥⌘L).

## Štruktúra

| Súbor | Čo robí |
| --- | --- |
| `app/main.js` | hlavný proces – okno, menu, nastavenia, sťahovanie |
| `app/security.js` | zabezpečenie prehliadača, povolenia, identita pre prihlásenie Google |
| `app/site-preload.js` | úprava stránky prihlásenia Google |
| `app/updater.js` | automatické aktualizácie |
| `app/toolbar.html` | sklenený panel nástrojov (navigácia, prepínač agentov, tlačidlá panela) |
| `app/panel.html` | bočný panel so záložkami Sťahovanie a Nastavenia |
| `app/ui.css`, `app/glyphs.js` | spoločný dizajn (farby, sklo, tmavý režim) a symboly agentov |
| `assets/icon/` | ikona (`icon.html` je zdroj, `AppIcon.icns` hotová ikona) |
| `scripts/release.js` | vydanie novej verzie |
| `update/latest.json` | manifest, podľa ktorého sa aplikácie aktualizujú |
| `download/` | DMG na stiahnutie (Git LFS) |
| `.github/workflows/dmg.yml` | z nahraných ZIPov vytvorí DMG na macOS serveri |

## Vydanie novej verzie

1. Uprav súbory v `app/` a zvýš `version` v `app/package.json`.
2. Rozbaľ ZIP poslednej verzie (priečinok `Agenti` s oboma `.app`) a spusti:

   ```bash
   node scripts/release.js "/cesta/k/Agenti" --notes "Čo je nové"
   ```

3. Commit a push. GitHub Actions zo ZIPov vytvorí `download/Agenti-<verzia>.dmg` (pár minút)
   a nainštalované aplikácie si novú verziu nájdu samy.

**Big Sur:** Agenti beží na Electrone 37 (Chromium 138), čo je posledná verzia, ktorá ešte podporuje
macOS 11 Big Sur. Electron preto nezvyšuj nad 37, inak by aplikácia na Big Sur prestala fungovať.

Aktualizácia bez sťahovania celej appky funguje, kým sa nemení verzia Electronu.
Keby sa menila, zvýš v skripte `minElectron` – staršie aplikácie potom ponúknu stiahnutie celého ZIPu.

</details>
