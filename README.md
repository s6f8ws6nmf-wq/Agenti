# Agenti a Agenti Lite

<img src="assets/icon/icon-1024.png" width="128" align="right" alt="Ikona Agenti">

Dve samostatné aplikácie pre macOS Big Sur (11) a novšie, Intel aj Apple Silicon (Electron 37).
**Môžu byť nainštalované naraz** – každá má vlastné údaje, ikonu a aktualizácie.

| | **Agenti** | **Agenti Lite** |
|---|---|---|
| Predtým | Agenti 2.0 | Agenti (1.x) |
| Čo to je | každý agent cez web alebo cez API, súhrnná odpoveď od všetkých, obľúbené, sťahovanie, ďalší agenti | webové stránky Claude, Grok, ChatGPT a Gemini v jednom okne – jednoducho |
| Prihlásenie | web: tvoj účet · API: kľúč, platí sa podľa spotreby | tvoj bežný účet (predplatné Pro / Plus …) |
| Apple Silicon | [Agenti pre Apple Silicon](https://github.com/s6f8ws6nmf-wq/Agenti/raw/main/download/Agenti-2.16.0-AppleSilicon.zip) | [Agenti Lite pre Apple Silicon](https://github.com/s6f8ws6nmf-wq/Agenti/raw/main/download/Agenti-Lite-1.6.0-AppleSilicon.zip) |
| Intel | [Agenti pre Intel](https://github.com/s6f8ws6nmf-wq/Agenti/raw/main/download/Agenti-2.16.0-Intel.zip) | [Agenti Lite pre Intel](https://github.com/s6f8ws6nmf-wq/Agenti/raw/main/download/Agenti-Lite-1.6.0-Intel.zip) |

Ktorý Mac máš: → O tomto Macu → Čip (Apple M…) alebo Procesor (Intel).

### Agenti pre iPhone a iPad (iOS 16 a novší)

[**Stiahnuť Agenti.ipa**](https://github.com/s6f8ws6nmf-wq/Agenti/releases/download/ios/Agenti.ipa) – inštalácia cez **Sideloadly** (z Macu) alebo **SideStore / AltStore** v telefóne.
Zdroj pre SideStore (aktualizácie jedným ťuknutím): `https://github.com/s6f8ws6nmf-wq/Agenti/releases/download/ios/sidestore.json`

- Agenti cez web: Claude, ChatGPT, Grok, Gemini + na pridanie Arena, Perplexity, Le Chat, DeepSeek, Copilot, Meta AI, Qwen, Kimi, Hugging Face či vlastný web. Prihlásenie aj otvorené stránky ostávajú.
- Rozhovory cez API (Claude, ChatGPT, Grok, Gemini, Groq, vlastní) – jednému agentovi alebo všetkým naraz, odpovede vedľa seba. Kľúče sú v Kľúčenke.
- Počítadlo tokenov, Obľúbené prompty (vložia sa do stránky agenta aj do rozhovoru), posledné rozhovory z webu.
- Zdrojový kód je v `ios/` (SwiftUI); .ipa zostavuje GitHub (`.github/workflows/ios.yml`).


1. Rozbaľ ZIP dvojklikom.
2. Pretiahni appku do priečinka **Aplikácie** (inak sa nebude vedieť sama aktualizovať).
3. Prvýkrát: pravý klik → Otvoriť → Otvoriť.
4. Ak macOS hlási, že je aplikácia poškodená (názov podľa appky):

   ```bash
   xattr -cr "/Applications/Agenti (Apple Silicon).app"
   ```

   ```bash
   xattr -cr "/Applications/Agenti Lite (Apple Silicon).app"
   ```

### Premenovanie (december 2026)

**Agenti 2.0** sa teraz volá **Agenti** a pôvodná **Agenti** (1.x) sa volá **Agenti Lite**.
Nainštalované appky sa aktualizujú samy ako doteraz – nové meno uvidíš v okne, ponukách aj v dialógoch.
Názov súboru v Aplikáciách a v hornej lište macOS sa zmení až s novou verziou zhora:
stiahni ju, starú appku vymaž a novú pretiahni do Aplikácií. **Rozhovory, nastavenia, prihlásenia aj API kľúče
ostávajú** – interné údaje aplikácií sa nemenia. Starú appku môžeš aj len premenovať vo Finderi.

**Mal si nainštalovanú Agenti 2.0.x alebo 2.1.x pod názvom „Agenti“?** Tá sa už neaktualizuje.
Vymaž ju a stiahni si aplikácie zhora. Agenti pri prvom spustení prevezmú rozhovory
a prehľad útraty; API kľúče treba z bezpečnostných dôvodov vložiť znova.

## Agenti Lite 1.6.0

Predtým **Agenti** (1.x) – webové stránky agentov, prepínanie v menu aplikácie (⌘1–⌘4).

- **Nové meno: Agenti Lite** a pôvodná biela ikona (štyri sklenené dlaždice so symbolmi agentov).
- **Gemini – prihlásenie do Google funguje.** Na stránkach Google sa Agenti Lite predstaví svojou skutočnou
  identitou (Electron, vrátane pravých Client Hints). Google odmieta prehliadače, ktoré predstierajú
  iný prehliadač (Chrome, Firefox), skutočnú identitu Electronu akceptuje.
- **Nastavenia majú krížik** vpravo hore; zatvoríš ich aj klávesom Esc alebo ⌘W.

## Agenti 2.20.0 (predtým Agenti 2.0)

### Ako začať

Pri prvom spustení sa otvoria **Nastavenia → Modely**. Ku každému modelu, ktorý chceš používať,
vlož API kľúč. Agenti ho overia a uloží zašifrovaný v Kľúčenke macOS:

| Model | Kde získať API kľúč |
|---|---|
| Claude | [platform.claude.com → API keys](https://platform.claude.com/settings/keys) |
| ChatGPT | [platform.openai.com → API keys](https://platform.openai.com/api-keys) |
| Grok | [console.x.ai](https://console.x.ai/) |
| Gemini | [aistudio.google.com → Get API key](https://aistudio.google.com/apikey) |

> API sa platí podľa spotreby u každého poskytovateľa – **oddelene** od predplatného
> Claude Pro, ChatGPT Plus, SuperGrok či Gemini Advanced. Gemini má aj bezplatnú úroveň.

### Novinky v 2.20.0

- **Pálená oranžová (burnt orange)** namiesto výraznejšej oranžovej: akcentová farba aplikácie a nová ikona.

### Novinky v 2.19.0

- **Arena** (arena.ai, predtým LMArena) medzi agentmi na pridanie: **Nastavenia → Pridať agenta → Arena**.
  Bezplatný web na porovnávanie modelov – na otázku odpovedia dva anonymné modely a ty vyberieš lepšiu
  odpoveď, alebo si v režime Direct zvolíš konkrétny model. Funguje cez web (API na rozhovory nemá);
  rozhovory z Areny sa ukladajú do sekcie Na webe ako pri ostatných agentoch.

### Novinky v 2.18.0

- Prehľad **Tokeny** ukazuje aj **limit u poskytovateľa**: koľko tokenov ešte smieš poslať
  za minútu a kedy sa limit obnoví (Claude, ChatGPT, Grok, Groq – číta sa z poslednej odpovede API;
  Gemini ho neoznamuje).
- Ak je prompt väčší než zostávajúci limit, riadok sa zafarbí na červeno s upozornením,
  že API by odpovedalo chybou 429 – stačí chvíľu počkať.

### Novinky v 2.17.1

- **Opravené zmenšovanie a zväčšovanie bočného panela.** Ťahanie okraja sa už nezasekne, keď
  kurzor prejde nad webovú stránku agenta (počas ťahania sa na chvíľu ukáže jej snímka).
- Spodné tlačidlá (Sťahovanie, Tokeny, Nastavenia) ostávajú vždy dole; zvyšok panela vyplní
  posledná otvorená sekcia (Rozhovory, Na webe alebo Obľúbené) a výšku Obľúbených možno
  ťahaním meniť aj vtedy, keď nie sú žiadne rozhovory cez API.

### Novinky v 2.17.0

- **Počítadlo tokenov** v bočnom paneli namiesto „Útrata tento mesiac“: ukazuje, koľko tokenov
  zaberie aktuálny prompt (systémový prompt + doterajší rozhovor + rozpísaný text + prílohy)
  a koľko z kontextového okna modelu ešte zostáva. Prúžok sa zafarbí na oranžovo od 75 % a na červeno od 95 %.
- Kliknutím na **Tokeny** sa otvorí prehľad pre všetkých agentov s API kľúčom (prompt, spolu,
  zostáva); pod ním ostáva Útrata. Claude a Gemini počítajú presne cez svoje bezplatné API,
  pri ChatGPT, Groku, Groq a vlastných agentoch je to odhad (≈).
- Zo zoznamu rozhovorov zmizli nadpisy podľa dátumu („Dnes“, „Včera“…) a prázdny zoznam sa skryje,
  takže sekcia Na webe začína hneď pod vyhľadávaním.

### Novinky v 2.16.0

- **Nové meno: Agenti** (predtým Agenti 2.0). Rozhovory, nastavenia aj API kľúče ostávajú.
- Nová verzia na stiahnutie (2.16.0) – už sa nemusí po inštalácii aktualizovať z 2.3.1.

### Novinky v 2.15.0

- **Rýchle prepínanie rozhovorov z webu** – aplikácia si drží v pamäti 4 naposledy otvorené rozhovory (z Obľúbených a z časti Na webe). Keď sa k nim vrátiš, zobrazia sa okamžite, bez nového načítania – napr. dva projekty v Claude naraz. Obľúbené rozhovory vypadnú z pamäte až posledné. Skryté stránky prehliadač pribrzdí, aby nezaťažovali Mac.
- Tlačidlo agenta v rýchlej voľbe ukáže naposledy zobrazený rozhovor; Nový rozhovor ho nechá v pamäti.

### Novinky v 2.14.2

- Roboti na ikone sú farební – modrý, oranžový a zelený.

### Novinky v 2.14.0

- **Bočný panel s nastaviteľnou veľkosťou** – ťahaním za pravý okraj zmeníš šírku (zvlášť pre zoznam rozhovorov a zvlášť pre Sťahovanie / Útratu / Nastavenia). Ťahadlami medzi sekciami zmeníš výšku sekcií **Obľúbené** a **Na webe**; Rozhovory zaberú zvyšok. Dvojklik na ťahadlo vráti pôvodnú veľkosť, veľkosti sa pamätajú.
- **Nová oranžová ikona** v štýle TC Logger – biela karta s tímom troch AI agentov a dva riadky odpovedí.

### Novinky v 2.13.0

- **Sťahovanie** dole v bočnom paneli ukazuje, koľko súborov sa práve sťahuje (pri 0 nič), a pod ním tenký pásik priebehu.
- **Sťahovanie, Útrata a Nastavenia** sa otvárajú rovnako – cez celý bočný panel, s rovnakou hlavičkou a krížikom. Tlačidlá dole ostávajú, takže medzi nimi prepneš jedným klikom; Esc vráti rozhovory.
- Útrata je samostatná stránka (už nie karta v Nastaveniach).

### Novinky v 2.12.2

- Roboti na ikone sú presne v strede.

### Novinky v 2.12.0

- **Nová farebná ikona** – tím troch AI agentov pod iskrou na prechode tyrkysová → indigo → fialová.

### Novinky v 2.11.0

- **Obľúbené v bočnom paneli** – hviezdičkou pripneš prompt (v poli na písanie alebo pri vlastnej správe), rozhovor alebo rozhovor z webu. Kliknutím na pripnutý prompt sa vloží do poľa na písanie, a ak máš otvorenú webovú stránku agenta, rovno do nej. Dvojklik premenuje, ťahaním zmeníš poradie, × odopne.
- Hugging Face: jasnejšie vysvetlenie, keď sa minie bezplatný mesačný kredit.

### Novinky v 2.10.1

- **Vlastná ikona pre každého agenta** – Groq, Perplexity, Le Chat, DeepSeek, Copilot, NolanAI, Meta AI, Qwen, Kimi, Hugging Face, OpenRouter aj Ollama majú svoj symbol namiesto písmenka (v rýchlej voľbe, nastaveniach aj odpovediach).
- Vlastný agent na známej službe (napr. chat.deepseek.com) dostane automaticky jej ikonu; ostatní vlastní agenti majú farebné písmeno.

### Novinky v 2.10.0

- **Posledné rozhovory z webu v bočnom paneli** – časť „Na webe“: rozhovory z Claude, ChatGPT, Grok, Gemini aj pridaných agentov a úlohy **Claude Code** (claude.ai/code). Aplikácia si pamätá otvorené rozhovory a prevezme aj zoznam zo stránky agenta. Filter podľa agenta alebo len Code, hľadanie.
- **Claude: prepínanie Chat / Code** – odkazy, ktoré stránka otvára „v novej karte“, sa otvoria priamo v paneli (predtým v malom okne). Prihlásenie cez GitHub ostáva v aplikácii.

### Novinky v 2.9.0

- **Poradie agentov v rýchlej voľbe** – Nastavenia → Modely → „Poradie v rýchlej voľbe“: potiahni agenta myšou alebo použi šípky ↑ ↓. Podľa poradia sa menia aj skratky ⌘1–⌘9 a poradie v Nastaveniach. Tlačidlo API ostáva vždy posledné.

### Novinky v 2.8.2

- **NolanAI** (scenáre a filmová tvorba) medzi agentmi na pridanie jedným klikom – cez web, verejné API nemá.

### Oprava v 2.8.1

- Kontrola aktualizácií číta manifest cez API GitHubu, takže novú verziu nájde hneď po vydaní (predtým mohla až 5 minút hlásiť „Agenti je aktuálny“).

### Novinky v 2.8.0

- **Groq je vstavaný agent** (vedľa Claude, ChatGPT, Grok a Gemini) – len cez API, predvolený model openai/gpt-oss-120b, návod na kľúč priamo v aplikácii. Na začiatku je vypnutý; zapneš ho v Nastavenia → Modely a vložíš kľúč z console.groq.com.
- Groq pridaný skôr cez „Pridať agenta“ sa automaticky prenesie aj s kľúčom a modelom.

### Novinky v 2.7.5

- **Hugging Face** medzi agentmi na pridanie jedným klikom (web HuggingChat aj API cez router.huggingface.co, predvolený model openai/gpt-oss-120b). Pri vkladaní kľúča je návod, ako ho vytvoriť.
- Pri agentoch z ponuky je všetko vyplnené – stačí Pridať a vložiť kľúč.

### Novinky v 2.7.4

- Rýchly prepínač: najprv webové aplikácie, tlačidlo API (agenti cez API kľúč) je posledné.
- Kliknutie na rýchly prepínač skryje bočný panel (aj s Nastaveniami). Znova ho otvoríš tlačidlom vľavo hore alebo ⌘⇧S.

### Oprava v 2.7.3

- × v Nastaveniach zavrie celý bočný panel (Esc sa vráti na zoznam rozhovorov).
- Prepínač bočného panela (⌘⇧S) funguje aj pri otvorených Nastaveniach – panel zavrie.

### Novinky v 2.7.2

- Keď platne odpovie len jeden agent, jeho odpoveď sa zobrazí ako hlavná; agenti s chybou (kredit, limit…) sú len v krátkom riadku pod ňou s tlačidlom **Skúsiť znova**. To isté pod súhrnnou odpoveďou.
- Po novej odpovedi (Skúsiť znova) sa súhrn urobí znova.
- Ukončený model (napr. Gemini 2.5 Flash „no longer available“) sa automaticky nahradí aktuálnym – odporúčaným v hláške alebo najlepším zo zoznamu – a nastaví sa natrvalo.

### Novinky v 2.7.1

- Otázka cez API: namiesto stĺpcov s odpoveďami, ktoré sa píšu naraz, sa zobrazuje len stav (kto premýšľa, kto je hotový) a potom **jedna súhrnná odpoveď**. Odpovede jednotlivých agentov sú vždy zbalené pod ňou.
- Súhrn začína priamou odpoveďou, potom prehľadné podrobnosti a nakoniec „Zhoda a rozdiely".
- Staršie rozhovory bez súhrnu majú tlačidlo **Zhrnúť do jednej odpovede**.

### Novinky v 2.7.0

- **Súhrnná odpoveď** – keď odpovedá viac agentov cez API, jeden z nich (predvolene Claude) odpovede vyhodnotí a spojí do jednej prehľadnej odpovede s krátkym „Zhoda a rozdiely". Odpovede jednotlivých agentov sú zbalené pod ňou. Ďalšie otázky nadväzujú na súhrn. Kto súhrn robí, alebo jeho vypnutie: Nastavenia → Odpovede.
- **Nastavenia v ľavom bočnom paneli** – rozšíria panel namiesto okna v strede; stránka agenta ostáva vedľa viditeľná.
- **Sťahovanie v ľavom bočnom paneli** – tlačidlo Sťahovanie dole v paneli (s priebehom) rozbalí zoznam; samostatné tlačidlo hore vpravo je preč.
- **Okno si pamätá veľkosť a polohu** (aj maximalizované) pri ďalšom spustení.

### Novinky v 2.6.0

- **Ďalší agenti** – Nastavenia → Modely (alebo úvodná obrazovka) → **+ Pridať agenta**: Perplexity, Le Chat (Mistral), DeepSeek, Copilot, Meta AI, Qwen, Kimi, OpenRouter a Ollama jedným klikom.
- **Vlastní agenti** – ľubovoľný názov, webová adresa (režim Web) a/alebo API adresa kompatibilná s OpenAI (režim API, aj lokálne modely cez `http://localhost`). Pridaný agent sa správa ako vstavaný: vlastné tlačidlo v prepínači cez web, odpovede vedľa ostatných cez API, API kľúč zašifrovaný v Kľúčenke.
- Pridaného agenta upravíš alebo odstrániš priamo v jeho karte v Nastaveniach.

### Novinky v 2.5.0

- **Úvodná obrazovka** pri prvom spustení: vyberieš agentov, ktorých chceš používať, a pri
  každom spôsob pripojenia – *Web* alebo *API* (s overením API kľúča). Znova ju spustíš
  v Nastavenia → Údaje → Úvodné nastavenie.
- **Predvolene sú všetci agenti cez web.**
- **Nový prepínač hore v okne:**
  - **API** – jedno tlačidlo pre všetkých agentov pripojených cez API; otázka ide naraz všetkým
    a odpovede vidíš vedľa seba (⌘⇧A). Každý nadväzuje na svoju odpoveď, tlačidlom
    *Použiť túto odpoveď* nadviažu všetci na jednu.
  - každý agent **cez web** má vlastné tlačidlo (⌘1–⌘4),
  - ak sú všetci agenti cez API, prepínač sa nezobrazí.
- Agenta vypneš v Nastavenia → Modely – zmizne z prepínača aj z odpovedí.

### Novinky v 2.4.1

- **Sťahovanie je bočný panel** vpravo v okne, ktorý sa dá skryť (tlačidlo so šípkou hore
  vpravo, ⌥⌘L alebo ikona v hlavičke panelu). Pri sťahovaní sa otvorí sám a stránka agenta sa
  vedľa neho zúži; po dokončení sa o 10 sekúnd skryje, ak si naň neklikol.

### Novinky v 2.4.0

- **Okno Sťahovanie** (⌥⌘L alebo tlačidlo so šípkou hore vpravo) – súbory stiahnuté zo stránok
  agentov s priebehom, rýchlosťou a zostávajúcim časom; dajú sa pozastaviť, zrušiť, skúsiť znova,
  otvoriť alebo zobraziť vo Finderi. Pri sťahovaní sa okno otvorí samo, v Docku je počet
  sťahovaných súborov a priebeh.

### Oprava v 2.3.1

- Agenti 2.0 vo verziách 2.2.0 a 2.3.0 hneď po spustení spadla – pomocné procesy aplikácie
  mali iný názov, než aký Electron hľadá. Stiahni si verziu 2.3.1.

### Novinky v 2.3.0

- **Web alebo API** – v Nastavenia → Modely si pri každom agentovi vyberieš:
  - *Web* – jeho stránka (claude.ai, chatgpt.com, grok.com, gemini.google.com) priamo v okne,
    prihlásenie tvojím účtom a predplatným. Hore sú šípky späť/dopredu a obnovenie (⌘[ ⌘] ⌘R),
    stiahnuté súbory idú do priečinka Stiahnuté súbory. Prihlásenie ostáva aj po reštarte.
  - *API* – vlastné rozhranie s API kľúčom (porovnanie odpovedí, prílohy, útrata).
  Agent bez API kľúča sa predvolene používa cez web.
- **Prepínač agentov** hore v okne pre všetkých zapnutých agentov (⌘1–⌘4).
- **Po spustení aplikácie otvoriť** – naposledy použitého agenta alebo vybraného.
- **Prílohy** (API) – pretiahni súbory do okna, vlož ⌘V alebo klikni na spinku: obrázky
  (veľké sa zmenšia), PDF a textové súbory. Grok PDF nečíta.
- **Pomocník** (⌘? alebo **?** v bočnom paneli) a okno **O aplikácii**.

### Novinky v 2.2.0

- Agenti 2.0 je samostatná aplikácia s vlastným názvom, údajmi a aktualizáciami
  (`update/agenti2/`), pôvodná Agenti ostáva vedľa nej.

### Novinky v 2.1.0

- **Prehľad útraty** – v bočnom paneli vidíš útratu za tento mesiac, kliknutím sa otvorí
  **Nastavenia → Útrata**: celková suma, graf po dňoch, rozpis podľa modelov (tokeny aj cena)
  a výber staršieho mesiaca. Pri každej odpovedi je malým písmom jej cena.
- **Mesačný limit** – Agenti upozorní pri 80 % a 100 % zadanej sumy.
- **Lacnejšie dlhé rozhovory s Claude** – história rozhovoru sa ukladá do vyrovnávacej pamäte
  Anthropic; opakovane posielaná história potom pri Opus 5.5 stojí 0,20 $ namiesto 4 $ za milión tokenov.
  Prehľad ukazuje, koľko sa takto ušetrilo.
- Ceny Claude sú zabudované. Pri ChatGPT, Grok a Gemini sa zobrazujú tokeny; cenu modelu
  si doplníš jedným klikom (**Zadať cenu**, s odkazom na cenník) a prehľad sa prepočíta aj spätne.

### Novinky v 2.0.0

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
<summary>Staršie verzie Agenti 1.x</summary>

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

| Cesta | Čo obsahuje |
| --- | --- |
| `classic/app/` | Agenti Lite (predtým Agenti 1.x, webové stránky) – `main.js`, `security.js` (identita pre Google), `settings.html`, `updater.js` |
| `app/` | Agenti (predtým Agenti 2.0) – `main.js`, `providers.js` (API), `usage.js` (útrata), `index.html`, `app.js`, `updater.js` |
| `extras/classic/`, `extras/agenti2/` | súbory pribalené do ZIPu (návod, spúšťač) |
| `assets/icon/` | ikona Agenti (`AppIcon.icns`); `assets/icon/lite/` – ikona Agenti Lite |
| `scripts/release.js` | vydanie novej verzie jednej z aplikácií |
| `update/latest.json` | aktualizácie Agenti Lite |
| `update/agenti2/latest.json` | aktualizácie Agenti |
| `download/` | ZIPy na stiahnutie (Git LFS) |

## Vydanie novej verzie

1. Uprav súbory v `classic/app/` alebo `app/` a zvýš `version` v jej `package.json`.
2. Len automatická aktualizácia (šetrí úložisko Git LFS):

   ```bash
   node scripts/release.js classic --patch-only --notes "Čo je nové"
   ```

   Nové ZIPy (z priečinka s oboma pôvodnými `.app`, Electron 37.10.3):

   ```bash
   node scripts/release.js agenti2 --base "/cesta/k/Agenti" --notes "Čo je nové"
   ```

3. Commit a push – nainštalované aplikácie si novú verziu nájdu samy.

**Big Sur:** obe aplikácie bežia na Electrone 37 (Chromium 138), poslednej verzii s podporou
macOS 11. Electron nezvyšuj nad 37.
