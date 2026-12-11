# ztlzdrf – lyžiarske podmienky pri Gnesau

**Stránka: https://sb8691.github.io/ztlzdrf/** – oplatí sa lyžovať, kedy a kde? Štyri strediská
v Nockbergoch (Korutánsko): **Bad Kleinkirchheim / St. Oswald, Falkert, Turracher Höhe a Hochrindl**.
Statická stránka na GitHub Pages: počasie dole a hore z Open-Meteo, šanca na prašan
kalibrovaná na meraniach staníc z minulých zím, lavínový stupeň zo správy LWD Kärnten, otvorené lanovky
a zjazdovky a snehová správa; webkamery sú od kroku 12c len ako odkaz.

Tento súbor je vstupný bod: čo stránka robí, ako beží, ako na nej pracovať a čo čaká v sezóne.
Definície, dáta, overenie a všetky čísla sú v [METODIKA.md](METODIKA.md).

## Čo stránka ukazuje

Strediská sú záložky: tlačidlá hore prepínajú medzi nimi a vidno vždy len jedno stredisko (krok 12a,
9. 12. 2026). Od kroku 18 (11. 12. 2026) má stránka jeden svetlý vzhľad s väčším písmom a odpoveď hneď
hore: v riadku nadpisu stojí **„Odporúčané: …“** a záložka odporúčaného strediska je otvorená sama.
Blok strediska je od kroku 14 jeden stĺpec s týmito časťami, v poradí podľa kroku 18:

| Časť | Model (cez [Open-Meteo](https://open-meteo.com/)) | Čo ukazuje |
|---|---|---|
| Odporúčané (krok 18) | poradie z hodnotenia dňa a z hlásení stredísk, bez vlastného čísla | v hlavičke vedľa nadpisu: „Odporúčané: Turracher Höhe“ na najbližší deň lanoviek („Odporúčané na zajtra: …“ po 16:00), bez vysvetlenia pod tým; meno otvára záložku strediska. Pri zhode sú menované všetky („A alebo B“), inak „žiadne, všade zlé podmienky“ alebo „žiadne, lanovky nikde nejazdia“; bez hodnotenia dňa riadok chýba. Pravidlo je v časti „Ako sa počíta“ |
| Meno | – | meno strediska; pod ním **POWDER ALERT** a poznámka „mimo sezóny“, len keď sú |
| Hlásenie strediska (nadpis „Stredisko hlási“ od kroku 18d len pre čítačky obrazovky) | intermaps, Kärnten Werbung, lavínová správa (nie model) | riadky na celú šírku hneď pod menom, názov vľavo a hodnota vpravo, oddelené tenkou linkou: **Lanovky** a **Zjazdovky** (počet z počtu), **Sneh** („na kopci 80 cm · v údolí 40 cm“ zo snehovej správy), **Naposledy snežilo** a **Lavíny** – len stupeň a slovo („1 Nízke“; hore a dole zvlášť, len keď sa líšia), bez tendencie a mena oblasti. Chýbajúce hlásenie je „bez hlásenia“, nikdy nula. Zdroje sú menované s odkazom v dialógu „Použité dáta“ |
| Graf dňa so štyrmi tabmi (krok 15; do kroku 14e sekcie „Dnes“ a „Predpoveď“) | DWD ICON-D2 2,2 km po hodinách, kým siaha; ďalšie dni ECMWF IFS 9 km v kroku, ktorý model sám dáva | **štyri taby dní** – „Dnes“ a tri ďalšie dni, po záverečnej (16:00) „Zajtra“ a tri ďalšie – a pod nimi jeden graf vybraného dňa na čas prevádzky, len horná stanica (jej meno a výška sú v riadku nad grafom: „Kaiserburgbahn II, 2043 m · 9:00 – 16:00“; do kroku 18 „hore, 2043 m · prevádzka …“). **Tab** nesie deň, piktogram oblohy a nový sneh počas prevádzky v cm – od kroku 16 až od 1 cm, pri menšom množstve a bez snehu rozsah teploty hore; na nárazy nad 60 km/h alebo dážď hore upozorní už len bublina tabu (oranžovú bodku krok 18 zrušil ako nevysvetlený znak). Vybraný deň platí pre všetky strediská a pri prepnutí strediska ostáva. **Riadky grafu:** „Teplota (°C)“ – modrá čiara, úsek nad 0 °C jantárový od presného priesečníka s nulou, pod ním veta o doline, len keď je dole počas prevádzky nad nulou („dole (1017 m) celý deň nad nulou, do 3 °C“); „Vietor (km/h)“ – od kroku 18d nárazy ako svetlozelené stĺpce, jeden na hodinu modelu, a cez ne modrá čiara „priemer“ (od kroku 16 oboje 10 m nad terénom tej istej bunky, modelu a behu, takže priemer nie je nad nárazmi); hranice 40 km/h („veterno“) a 60 km/h („lanovky môžu stáť“) sú čiarkované čiary a jediné čísla na osi popri nule, stĺpce nad nimi ostávajú zelené (do kroku 18d pás od priemeru po nárazy, nad hranicami jantárový a oranžový); pod riadkom od kroku 19 veta „Pri dolnej stanici počas najsilnejšieho vetra hore (10:00–11:00): nárazy do 40 km/h.“ – náraz dole v tej istej hodine, v ktorej je hore najsilnejší, len keď má dolná stanica v modeli vlastnú bunku; „Zrážky (mm za hodinu)“ – sneh biely stĺpec s obrysom, dážď svetlomodrý, v milimetroch vody (1 mm dá asi 0,7 cm nového snehu; čísla snehu sú v cm); „Oblačnosť“ (krok 17) – pásik jasno / polojasno / oblačno / zamračené z celkovej oblačnosti bunky modelu (hranice 20 / 60 / 90 % ako pri piktograme oblohy), percentá po ukázaní na úsek; „Viditeľnosť“ – pásik dobrá / zhoršená / zlá (pravidlo z kroku 13). Hodiny sú na osi pod grafom (krok 15b), čiara „teraz“ len v tabe „Dnes“. **Osi Y, poloha riadkov aj výška grafu sú vo všetkých štyroch taboch strediska rovnaké**, takže prepnutie dňa nič neposunie a dni sa dajú porovnať okom. **Dni z IFS:** kde končí ICON-D2, sa číta z dát (obyčajne tretí a štvrtý deň). IFS dáva hodnoty po hodinách do 90 h od behu, potom po troch hodinách; oblak vo výške stanice (tlakové hladiny 0,25°), a teda viditeľnosť, vždy po troch hodinách (do kroku 15 aj priemerný vietor; od kroku 16 má krok nárazov). Kreslí sa len to, čo model sám dáva – trojhodinové hodnoty majú na čiare bod, zrážky troch hodín sú jeden stĺpec, hodiny medzi nimi sa nedopočítavajú. Čiara začína na okraji grafu, aj keď prvá hodnota modelu padne až na 10:00: okraj ju odreže na ceste od predošlej hodnoty modelu (7:00), bez bodu. Mená modelov a časy behov na stránke od kroku 18 nie sú (sú v „Použité dáta“); pri dni z IFS stojí pod odkazmi jedna veta „Predpoveď na tento deň je menej presná.“ Slovo „výhľad“ na stránke nie je (krok 15c). Čo model nedá, je „bez údaja“ |
| Webkamery (vypnuté od kroku 12c) | foto-webcam.eu (obrázok, nie model) | **na stránke nie sú** – rozhodnutie majiteľa 9. 12. 2026, ostáva odkaz „Webkamera“ pri každom stredisku; kód ostal a zapína sa `webcams.enabled` v `src/config.ts`. Zapnuté ukazujú aktuálny obrázok dvoch kamier – jednej vysoko, jednej nízko – s výškou kamery; kliknutím sa otvorí kamera. Hochrindl má len odkaz, jeho kamery sa vkladať nesmú |
| Odkazy | – | od kroku 18d hneď pod grafom (v kroku 15 pod menom strediska ako rad tlačidiel): snehová správa, webkamera, lavínová správa a mapa lanoviek (interaktívna mapa intermaps) ako obyčajné podčiarknuté odkazy v jednom riadku, na telefóne v dvoch. Stoja na tom istom mieste v každom tabe dňa |
| Pätička (krok 15c) | – | jeden riadok **„Použité dáta“**, ktorý otvorí dialóg so zdrojmi, licenciami a s vetou, čo predpoveď nevie; zavrie sa tlačidlom, klávesom Esc alebo klikom vedľa. Od kroku 18 je v ňom aj veta, čo znamenajú body na čiarach neskorších dní. Bez JavaScriptu je ten istý text priamo v pätičke. Vysvetlivky „Ako čítať tabuľky?“ krok 15 zrušil |

Všetko počasie na stránke je predpoveď modelu, nie meranie – živá meteostanica pri strediskách nie
je. Prvý tab grafu je dnešok, kým lanovky bežia (9:00–16:00), potom zajtrajšok; ďalšie tri taby sú dni po
ňom, takže žiadny deň nie je na stránke dvakrát. Taby dní aj záložky stredísk fungujú bez JavaScriptu;
od kroku 18b je po otvorení stránky otvorená záložka odporúčaného strediska; záložka, ktorú si čitateľ
otvorí sám, drží do konca dňa, a naposledy otvorené stredisko (prehliadač si ho pamätá len u seba, v
`localStorage`) sa použije, len keď stránka nič neodporúča. Vybraný deň si nepamätá. Graf sa kreslí na šírku, ktorú mu okno dáva (krok 14); bez JavaScriptu je
nakreslený na šírku telefónu. Upozornenie na staré dáta sa ukáže až po zmene kalendárneho dňa (krok 15).
Čas prevádzky je 9:00–16:00 pre všetky štyri strediská (`liftOpenHour`, `liftCloseHour` v `src/config.ts`);
grafy ho čítajú pre každé stredisko zvlášť a stredisko môže dostať vlastné `liftHours`, dnes ich nemá žiadne. Pruhy dobré / ujde / zlé, „Bez snehu“ a 10-dňový výhľad zo stránky
odišli (rozhodnutie majiteľa 9. 12. 2026); ich výpočet beží ďalej a ukladá sa do logu sezóny, aby sa dal
v máji 2027 overiť. Predpoveď nevie, či je stredisko otvorené ani aký je sneh na zjazdovke – to hovorí
hlásenie pod menom strediska (len aktuálny stav, na ďalšie dni sa prevádzka predpovedať nedá) a odkazy pri
každom stredisku (snehová správa, webkamera).

## Ako sa počíta

**Čo je na stránke:**

- **Dve stanice na stredisko:** najnižšia a najvyššia stanica lanovky (súradnice z OpenStreetMap, výšky
  staníc, nie marketingové rozpätia; strednú stanicu krok 14 zo stránky aj zo sťahovania vyhodil).
  Open-Meteo pri `elevation=` prepočíta len teplotu; zrážky, nárazy a slnko sú hodnoty bunky modelu. O
  daždi či snehu preto rozhoduje teplota stanice (do +1 °C sneh, 7 cm snehu = 10 mm vody).
- **Počasie hore a dole:** teplota prepočítaná na výšku stanice; vietor aj nárazy sú 10 m nad terénom bunky
  modelu (krok 16; nie vietor na exponovanom vrchole); „hmla“ (stanica v oblaku) hore z tlakových hladín
  modelu – neoverený odhad; obloha jedným slovom (sneží / prší od 0,2 mm za hodinu,
  hmla, jasno až zamračené); nový sneh hore počas prevádzky (nočný sneh stránka od kroku 15 neukazuje) (METODIKA §4.9; od kroku 14d sú stĺpce grafu v milimetroch vody
  a čísla snehu v centimetroch). „Deň“ je čas
  prevádzky lanoviek, 9:00–16:00; denný súhrn (krok 14) je najnižšia a najvyššia teplota, najsilnejší priemerný
  vietor, najsilnejší náraz, súčet snehu a dažďa a hodiny slnka za tento čas.
- **Prašan** = aspoň 15 cm nového snehu pri hornej stanici od 9:00 predošlého dňa do 9:00.
  Pravdepodobnosť je z kalibrovaného rozdelenia, ktoré sa s predstihom rozširuje; od 20 % svieti pod
  menom strediska **POWDER ALERT** (prvé dva dni), **POWDER POZOR** (tretí deň) alebo **POWDER VÝHĽAD** (ďalšie dni).
  „Okolo / až“ = medián a 90. percentil, k tomu suchý / vlhší / mokrý podľa teploty počas sneženia
  (§4.1–4.4).
- **Lavíny:** stupeň 1–5 mikroregiónu EAWS, v ktorom leží horná stanica, zo správy LWD Kärnten
  ([lawinen.report](https://lawinen.report/)); od kroku 18 v riadku „Lavíny“ hlásenia strediska len stupeň a
  slovo, hore a dole zvlášť, len keď sa líšia (výšku, denný chod a tendenciu snímka nesie ďalej). Len pre deň správy a len pre voľný terén mimo zjazdoviek (§4.8).
- **Odporúčané stredisko** (krok 18, `rankResorts` v `src/ski-core.js`) nemá vlastné číslo, je to poradie
  hodnôt, ktoré stránka už má, pre najbližší deň lanoviek: (1) stredisko jazdí – hlási aspoň jednu
  otvorenú lanovku, bez hlásenia rozhoduje obvyklá sezóna; (2) hodnotenie dňa dobrý pred ujde pred zlý;
  (3) viac otvorených zjazdoviek, len keď ich hlásia všetky porovnávané strediská; (4) vyššia šanca na
  dobrý deň, potom slabší najsilnejší náraz. Prvé miesto so zlým dňom sa neodporúča („všade zlé
  podmienky“). Poradie kľúčov je voľba z kroku 18, majiteľ ho ešte nepotvrdil (časť „Otvorené“).
- **Hlásenie strediska a webkamery** sa nepočítajú, len preberajú: počty z mapy intermaps, výška snehu z
  prehľadu Kärnten Werbung, obrázky z foto-webcam.eu (§4.10, §4.11).

**Čo sa počíta ďalej, ale ide len do logu sezóny** (stránka to od kroku 11b nekreslí; v máji 2027 sa to
overí proti meraniam). Hodnotenie dňa od kroku 18 navyše určuje poradie odporúčaného strediska, jeho
pruhy ani percentá sa však neukazujú:

- **Hodnotenie dňa** z dolnej a hornej stanice. Zlý = dážď dole aspoň 1 mm alebo nárazy hore nad
  60 km/h; ujde = slabý dážď (od 0,2 mm), nárazy nad 40 km/h, mäkký sneh (dole aspoň pol dňa nad 3 °C)
  alebo menej ako hodina slnka; dobrý = nič z toho. Každé pravidlo má logistickú krivku kalibrovanú na
  staniciach GeoSphere, „dobré“ je súčin, že nenastane žiadne z nich (§4.5–4.6).
- **Predpoklad snehu:** modelová výška snehu ICON-D2 pri hornej stanici o 9:00 dáva pravdepodobnosť
  pokrývky aspoň 30 cm; ďalšie dni berú túto úroveň a pridajú k nej zmenu podľa svojho modelu (§4.7).
- **10-dňový výhľad:** podiely 51 scenárov ansámblu ECMWF, nekalibrované; kalibrácia príde z logu sezóny
  2026/27. Sťahuje ho len generátor, otvorená stránka nie.

Chýbajúce dáta sa nikdy nepočítajú ako nula: políčko bez potrebnej hodnoty ostane prázdne, deň bez dát
je „Nedostatok dát“, chýbajúce hlásenie je „bez hlásenia“ a percentá ansámblu majú vždy menovateľ 51. Prahy sú v `src/config.ts` (`SKI_CONFIG.rules`), krivky a zákony v
`src/quality-model.ts`, `src/powder-model.ts` a `src/cover-model.ts`; stránka ich vypisuje z
konfigurácie uloženej v snímke.

## Zdroje dát a licencie

„Použité dáta“ v stĺpci „Na stránke“ je dialóg, ktorý otvára riadok v pätičke (krok 15c); bez JavaScriptu je jeho text priamo v pätičke.

| Zdroj | Na čo | Licencia | Na stránke |
|---|---|---|---|
| [Open-Meteo](https://open-meteo.com/) (ICON-D2, IFS, ENS, archívy predpovedí) | predpovede, backtest | CC BY 4.0, bezplatne len nekomerčne | „Použité dáta“ |
| [GeoSphere Austria Data Hub](https://data.hub.geosphere.at/) | merania na kalibráciu | CC BY 4.0 | „Použité dáta“ |
| [eHYD](https://ehyd.gv.at/) | merania na kalibráciu (do 2023) | CC BY 4.0, „Datenquelle: ehyd.gv.at“ | „Použité dáta“ |
| LWD Kärnten cez [avalanche.report](https://avalanche.report/) | lavínový stupeň (CAAML v6) | CC BY 4.0 | „Použité dáta“ |
| LWD Kärnten, staničné súbory SMET | merania Turracherhöhe a Falkert na kalibráciu a vyhodnotenie | bez zverejnenej licencie; majiteľ požiadal o súhlas 16. 10. 2026 a 11. 12. 2026 oznámil, že ho LWD **udelil** (odpoveď má majiteľ; podmienky – znenie uvedenia zdroja a rozsah – treba ešte zapísať) | neuvádza sa: merania sa na stránke neukazujú (rozhodnutie majiteľa 11. 12. 2026) |
| [intermaps](https://www.intermaps.com/) – interaktívne mapy stredísk (`winter.intermaps.com/<stredisko>/data`) | otvorené lanovky a zjazdovky | bez zverejnenej licencie, robots.txt cestu zakazuje; rozhodnutie majiteľa 9. 12. 2026, žiadosť o súhlas pripravená | pri stredisku (odkaz na mapu) a pätička |
| [Kärnten Werbung](https://www.kaernten.at/service/wetter/schneeberichte) – prehľad snehových správ | výška snehu hore a dole, posledné sneženie | podmienky webu žiadajú písomný súhlas – **udelený e-mailom 9. 12. 2026** (Kärnten Werbung, Stabsstelle Brand-Management, odpoveď na žiadosť majiteľa; e-mail má majiteľ) | pri stredisku (odkaz na prehľad) a pätička |
| [foto-webcam.eu](https://www.foto-webcam.eu/) | aktuálne obrázky webkamier (Bad Kleinkirchheim, Falkert, Turracher Höhe) | vloženie výslovne povolené v „Webcam-Infos“ každej kamery: obrázok je odkaz na kameru, pomer 16:9 bez orezu, zdroj www.foto-webcam.eu ako odkaz | pod obrázkami a v pätičke |
| OpenStreetMap | súradnice staníc lanoviek | ODbL | – |

Oba zdroje hlásení stredísk sa dajú vypnúť jedným riadkom (`operations.lifts.enabled` /
`operations.snow.enabled` v `src/config.ts`): časť zmizne zo stránky a prestanú aj požiadavky. Ich
odpovede sa do gitu neukladajú, v snímke sú len počty a výšky.

Obrázky webkamier si prehliadač čitateľa načíta priamo z foto-webcam.eu (ten pritom vidí jeho IP adresu
a adresu našej stránky, ako pri každom vloženom obrázku); my ich nekopírujeme ani neukladáme. Vypínač:
`webcams.enabled` v `src/config.ts`.

Surové súbory LWD nie sú v gite (`~/.cache/ztlzdrf/lwd-ktn/`). Odvodené súhrny z nich (počty búrok,
skóre podľa staníc) v `data/` sú; žiadosť majiteľa sa týkala aj ich použitia (súhlas podľa majiteľa
11. 12. 2026).

## Ako to funguje

GitHub Pages servuje statické súbory, server tu nie je. `docs/index.html` nesie snímku dát aj kód,
ktorý ju vypočítal a nakreslí:

```
Open-Meteo ───────┐                              ┌─> docs/data/ski.json   (snímka, verzia 8)
avalanche.report ─┼─> src/ski.ts (CI 3× denne) ──┼─> docs/index.html      (predkreslená stránka + kód)
intermaps ────────┤                              └─> data/prospective/<sezóna>.jsonl (log na overenie)
kaernten.at ──────┘

prehliadač: tlačidlo „Obnoviť predpoveď“, alebo sám (pri otvorení, návrate na stránku a každú minútu),
keď sú dáta staršie ako 60 min, keď sa po 16:00 zmení najbližší lyžiarsky deň alebo keď skončí platnosť
lavínovej správy → ten istý výpočet znova z ICON-D2 a IFS (10-dňový ansámbel, 2,3 MB, od kroku 11e
nesťahuje – je len pre log); lanovky a zjazdovky číta z intermaps znova, snehovú správu (kaernten.at
nepovoľuje čítanie z cudzej stránky) nechá, ako ju načítal generátor; obrázky webkamier idú priamo z
foto-webcam.eu
```

- `src/ski-core.js` – **celý výpočet**, čisté ESM bez importov. Beží v Node (generátor, testy) a ten
  istý súbor sa vkladá do stránky.
- `src/ski-ui.js` – kreslenie (snímka → HTML) a v prehliadači obnova dát.
- `src/ski-page.ts` – HTML, CSS, pätička; obsah predkreslí tým istým kódom vo `vm`, takže stránka je
  čitateľná aj bez JavaScriptu.
- `src/ski.ts` – generátor: stiahne tri horizonty a lavínovú správu, uloží snímku, zapíše stránku.
  Snímku mladšiu ako 20 min použije znova (ak sa medzitým nezmenil najbližší deň); keď sťahovanie zlyhá,
  publikuje poslednú platnú.
- `src/operations.ts` – čo hlásia strediská (krok 11c): jedna požiadavka na stredisko na intermaps a
  jedna na prehľad snehových správ, každá len raz; čo zlyhá, ostane zo staršej snímky.
- `src/prospective.ts` – pri každom čerstvom stiahnutí pripíše riadok do sezónneho logu predpovedí.
- `src/config.ts` – strediská (stanice, odkazy, sezóna, lavínový región, mapa intermaps, kamery),
  horizonty, pravidlá, zdroje a ich vypínače.
  `src/*-model.ts` sú kópie `data/*/…-model.json`, z ktorých ich vyrábajú offline skripty.
- `src/fixtures/` – skutočné odpovede (lavínové správy 2025/26) pre testy; testy sú v `src/*.test.ts`
  a `scripts/lib/*.test.ts`.
- `scripts/` a `scripts/lib/` – offline skripty (nižšie); `data/<oblasť>/REPORT.md` – ich výsledky;
  `prompts/fable-presna-predpoved.md` – pôvodné zadanie modelu z 3. 10. 2026.
- `.github/workflows/ski.yml` – CI **len november až apríl** o 04:13, 10:13 a 16:13 UTC: build, testy,
  generátor, commit `docs/` a `data/prospective/`, ak sa niečo zmenilo; beh má limit 20 minút. Ručne:
  Actions → Ski Conditions → Run workflow (alebo `gh workflow run ski.yml`); mimo novembra až apríla
  taký beh obnoví stránku, ale riadok logu zapíše len do dočasného priečinka.

Pri zmene tvaru snímky treba zvýšiť `SKI_SNAPSHOT_VERSION` v `src/ski-core.js`; starú snímku generátor
odmietne a stiahne znova.

## Vývoj

Node 24 ako v CI.

```sh
npm ci
npm run build && npm test && npm run check:scripts             # musí prejsť
npm run ski                                                    # stiahne, zapíše docs/ aj riadok logu
SKI_DOCS_DIR=/tmp/ski SKI_LOG_DIR=/tmp/ski/log npm run ski     # všetko mimo repozitára
SKI_DOCS_DIR=/tmp/ski SKI_RENDER_ONLY=true npm run ski         # bez siete, z uloženej snímky
```

- `docs/` generovať ako CI: `npm run build && node dist/ski.js`. Mimo novembra až apríla ide riadok logu
  sám do dočasného priečinka systému (`logDirFor` v `src/ski.ts`), v sezóne do `data/prospective/` –
  ručné behy v sezóne preto spúšťať so `SKI_LOG_DIR` mimo repozitára.
- `SKI_RENDER_ONLY=true` berie konfiguráciu zo snímky – po zmene `src/config.ts` treba stiahnuť znova.
- V sezóne CI commituje trikrát denne: pred prácou `git pull --rebase`, `docs/` pregenerovať až potom.
- Testy stránky počítajú vnútri `<main id="sk-main">` a odstraňujú modulový skript (vložený kód má tie
  isté názvy tried). Fixtúra s rovnakou teplotou hore aj dole dáva inverziu 62 % – správne.
- Zabitý `tsx` beh môže nechať proces `node`, ktorý zožerie procesor; ďalšie behy sú potom 100× pomalšie.
- Dátumové konvencie zdrojov (eHYD, GeoSphere, LWD) sú overené proti INCA v METODIKA §3.9.

## Offline modely

Ťažké výpočty bežia offline cez `npm run` (tsx). Surové dáta sú v `~/.cache/ztlzdrf` mimo gitu
(`ZTLZDRF_CACHE` ho presmeruje); do gitu idú len malé odvodené JSON a správy `REPORT.md`.

| Príkaz | Čo robí | Výstup |
|---|---|---|
| `npm run truth:fetch`, potom `npm run truth` | história meraní (eHYD, GeoSphere, LWD), búrky, klimatológia | `data/truth/` |
| `npm run backtest:fetch`, potom `npm run backtest` | archív predpovedí s predstihom, skóre surových modelov | `data/backtest/` |
| `npm run model` | zákon prašanu podľa predstihu | `data/model/` → `src/powder-model.ts` |
| `npm run rules`, `npm run quality` | pravidlá dňa a krivky kvality proti staniciam | `data/rules/`, `data/quality/` → `src/quality-model.ts` |
| `npm run cover` (najprv `npm run backtest:fetch -- --only=snow`) | modelová výška snehu proti nameranej | `data/cover/` → `src/cover-model.ts` |
| `npm run regions` | mikroregióny EAWS staníc lanoviek proti `src/config.ts` | chyba pri nezhode |
| `npm run verify` | po sezóne: log predpovedí proti pravde | `data/prospective/REPORT-<sezóna>.md` |

Open-Meteo sa volá postupne; `scripts/lib/cache.ts` pri minútovom limite čaká a pri hodinovom skončí
(exit 2) – potom pokračovať neskôr z cache. Prepínače jednotlivých skriptov: METODIKA §8.

## Stav a denník krokov

Stav k 11. 12. 2026: kroky 0–19 sú hotové. Rozhodujúci
test modelu je sezóna 2026/27. Každý krok je samostatný commit schválený majiteľom; rozhodnutia s
dátumom sú v METODIKA §2.

| Krok | Hotovo | Čo pribudlo | METODIKA |
|---|---|---|---|
| 0 – audit dát | 3. 10. 2026 | zdroje predpovedí a meraní, archívy, licencie, CORS | §3.1–3.8 |
| 1 – pravda a klimatológia | 3. 10. 2026 | 10 ručných staníc nového snehu, automaty, dátumové konvencie; 3–5 búrok ≥ 15 cm za sezónu na stanicu | §3.9 |
| 2 – backtest | 4. 10. 2026 | pevný prah 15 cm nemá zručnosť, úhrn ale áno (AUC 0,96–0,98 do 35 h) | §5.1 |
| 3 – model prašanu | 4. 10. 2026 | dvojdielne rozdelenie podľa predstihu: BSS 0,26 pri 23 h, ICON-D2 0,34 pri 1 dni | §4.1–4.3 |
| 4 – zapojenie | 4. 10. 2026 | `powderSnow` v snímke, prvý deň z ICON-D2 (predtým AROME), ALERT od p* = 0,20 | §4.4 |
| 5 – prospektívny log | 4. 10. 2026 | riadok na každý čerstvý beh CI, `npm run verify` po sezóne | §5.2 |
| 6 – kvalita dňa | 4. 10. 2026 | kalibrované krivky dažďa, vetra, slnka a inverzie (BSS 0,3–0,6 pri 0–1 d) | §4.5, §5.3–5.4 |
| 7 – pravdepodobnosti na stránke | 5. 10. 2026 | pruh dobré / ujde / zlé namiesto áno/nie | §4.6 |
| 8 – predpoklad snehu | 16. 10. 2026 | „Bez snehu“ z modelovej pokrývky ICON-D2 (BSS 0,31, AUC 0,95) | §4.7, §5.5 |
| 9 – lavínový stupeň | 16. 10. 2026 | stupeň EAWS regiónu hornej stanice na karte najbližšieho dňa | §4.8 |
| 10 – review a opravy | 23.–24. 10. 2026 | review kódu, skriptov, dokumentácie a CI; 10a jeden README (TODO.md zlúčené), opravy METODIKA; 10b stránka a log: platná lavínová správa, obnova otvorenej stránky, časové limity, log bez straty riadku; 10c CI: akcie v7, limit 20 min, ručný beh mimo sezóny mimo logu; 10d čísla: BSS brány pokrývky 0,31 namiesto 0,46 (klimatológia z dlhých radov), backtest na úplnom archíve ICON-D2 s orezaným ΔHS, krivky bez zmeny | §2, §4.7, §4.8, §5.1, §5.2, §5.5 |

| 11 – nové rozhranie | 9. 12. 2026 | blok na stredisko namiesto kariet a tabuliek: **11a** dáta pre tri výšky (stredné stanice, päť dní z IFS, vietor a oblak z tlakových hladín, nový sneh a výška snehu po staniciach, hodinové „teraz“, lavínový stupeň podľa výšky); **11b** tabuľka „Teraz“ a predpoveď s dňami v riadkoch a prepínačom 3 / 5 dní, POWDER ALERT ostáva, pruhy, „Bez snehu“ a 10-dňový výhľad idú len do logu; **11c** „Stredisko hlási“: lanovky a zjazdovky z intermaps, výška snehu z prehľadu Kärnten Werbung; **11d** webkamery z foto-webcam.eu, Hochrindl len odkaz; **11e** upratanie: otvorená stránka nesťahuje 10-dňový ansámbel, dokumentácia podľa nového stavu; snímka v8 | §2, §4.9–4.11 |
| 12 – úpravy rozhrania | 9. 12. 2026 – | podľa spätnej väzby majiteľa: **12a** strediská ako záložky – vidno len jedno, tlačidlá hore prepínajú (bez JavaScriptu, prehliadač si pamätá posledné), blok na širokej obrazovke v dvoch stĺpcoch, „Stredisko hlási“ ako prvá časť, riadok o behoch modelov presunutý do vysvetliviek, „Teraz“ premenované na „Počasie“ a bez riadkov „Nový sneh za 24 h“ a „Sneh podľa modelu“, bez riadku so zdrojom a časom zmeny pod hlásením strediska (zdroje ostávajú v pätičke, mapa strediska medzi odkazmi); opravený skok stránky na začiatok po kliknutí na „5 dní“; **12b** sekcia „Počasie“ podľa zadania majiteľa: namiesto tabuľky dole / stred / hore riadok hodnôt „teraz“ (teplota hore a dole, dole zvýraznená nad 0 °C; vietor a nárazy hore; obloha a zrážky ako jedna hodnota; lavínový stupeň ako jeden odznak), pod ním tri grafy po hodinách na čas prevádzky (teplota, vietor, zrážky) s čiarou „teraz“, po záverečnej na zajtrajší deň, a nočný sneh hore číslom; 5-dňový hodinový priebeh má zúženú noc; snímka verzie 9 (`liftHourly`); opravené vyblednuté popisy grafov (kolízia triedy `sk-grid`); **12c** doladenie po pripomienkach majiteľa: čiary vetra pomenované priamo v grafe („nárazy“, „priemer“), legenda len hore / dole; graf zrážok len keď niečo padá (inak jedna veta), sneh v cm nového snehu a dážď v mm ako samostatné grafy; lavínová veta pod riadkom zrušená, tendencia a oblasť sú v dlaždici „Lavíny“; popis „teraz“ nad grafmi, čiara už nezasahuje do popisov osi; obrázky webkamier vypnuté (`webcams.enabled: false`), aby ľavý stĺpec nebol dlhší než pravý – odkaz na webkamery strediska ostáva | §2, §4.9, §4.11 |
| 13 – viditeľnosť | 9. 12. 2026 | dlaždica „Viditeľnosť hore“ v riadku „teraz“ (miesto určil majiteľ: medzi „Obloha a zrážky“ a lavínami): **zlá**, keď je horná stanica v oblaku (ICON-D2, tlakové hladiny), keď hore sneží aspoň 0,7 cm za hodinu alebo keď IFS 9 km dáva pod 1 km; **zhoršená** pri slabšom sneženiu alebo pod 5 km; inak **dobrá**; chýbajúci údaj dá pomlčku, nikdy „dobrá“. IFS sa pýta navyše na `visibility` (ten istý zdroj, Open-Meteo); snímka verzie 10 (`inCloud`, `visibilityM`). Hranice sú voľby zobrazenia v `weather.visibility`, proti meraniam neoverené | §2, §4.9 |
| 13b – pásik viditeľnosti | 9. 12. 2026 | predpokladaná viditeľnosť ako graf (zadanie majiteľa): pod grafmi „Počas prevádzky“ pásik „Viditeľnosť hore“ po hodinách podľa pravidla dlaždice (spoločná funkcia `visibilityOf`, takže sa nerozídu) – úrovne, nie krivka v km, lebo IFS dáva jednu hodnotu na 9 km a oblak pri stanici nevidí; kilometre sú len v bubline hodiny. Slovo v úseku, s dôvodom, keď sa zmestí; inak odtiene pomenované nad pásikom; hodina bez údaja je prázdny čiarkovaný úsek. Bez nového zdroja; snímka verzie 11 (`topInCloud`, `visibilityM` v `liftHourly`) | §2, §4.9 |
| 13c – farby a vietor v grafoch | 9. 12. 2026 | zadanie majiteľa po prezretí 13b: (0) preverený nesúlad snehu – 4 cm v grafe Bad Kleinkirchheim boli vymyslené dáta lokálnej ukážky 13b (zapísané len do čiar grafu), v skutočných dátach sa graf, nočný sneh a Predpoveď zhodujú; skutočný rozdiel dvoch modelov je len po záverečnej, kým sa stránka neobnoví (grafy zajtrajška z ICON-D2, riadok zajtrajška v Predpovedi z IFS) – pod grafmi je teraz model a vtedy aj poznámka; (1) vietor: priemer hlavná čiara, nárazy pás nad ňou, nad 40 km/h jantárový, nad 60 km/h oranžový, pri hraniciach ich význam z pravidiel hodnotenia dňa; (2) jedna farba, jeden význam: dole slivková namiesto oranžovej (overené pre poruchy farbocitu), sneh svetlejšia modrá, dážď zelenomodrá s legendou pri oboch, varovné farby ako CSS premenné spoločné pre oba grafy; (3) pásik: čiara „teraz“ pod slovom, tooltip pre každý úsek | §2, §4.9 |
| 14 – jeden stĺpec a graf s prepínačom | 9. 12. 2026 | zadanie majiteľa: blok strediska v jednom stĺpci – meno, odkazy ako rad tlačidiel, „Stredisko hlási“ vedľa „Počasie teraz“ (na telefóne pod sebou), pod nimi graf cez celú šírku; „Počas prevádzky“, „Predpoveď“ a rozbaľovací hodinový priebeh zlúčené do **jedného grafu s prepínačom Dnes / 3 dni / 5 dní** (otvára sa na 3 dňoch): dni vedľa seba len na čas prevádzky so spoločnou stupnicou v riadku, nad každým hlavička (obloha, teplota hore od–do, nový sneh, najsilnejší náraz, slnko), nočný sneh ako značka medzi dňami; dni, ktoré celé pokrýva ICON-D2 (pri dnešných dátach dnes a zajtra), po hodinách, ďalšie ako užšie **denné súhrny** z IFS s nápisom „výhľad“ – hranica sa číta z dát; stred a pokrývka modelu zo stránky zmizli (stredná stanica sa už nesťahuje); dlaždice „teraz“ podfarbené pri každej hodnote za hranicou; význam hraníc vetra v legende riadku, nie v ploche grafu; z legendy nad grafom zmizli „nový sneh“ a „dážď“; riadky snehu a dažďa nižšie; graf sa kreslí na šírku okna; snímka verzie 12 | §2, §4.9 |
| 14b – „Dnes“ a „Predpoveď“ | 9. 12. 2026 | zadanie majiteľa po prezretí kroku 14 (rozloženie podľa meteogramu ALADIN, grafika naša): tabuľka hlásenia hneď pod menom bez nadpisu „Stredisko hlási“; graf s prepínačom rozdelený na **„Dnes“** (s dátumom, po záverečnej „Zajtra“; bez prepínača, len graf jedného dňa s riadkom dňa nad ním) a **„Predpoveď“ s prepínačom 3 dni / 5 dní** na dni po dni z „Dnes“, takže dnešok ani zajtrajšok nie sú na stránke dvakrát; v predpovedi bez hlavičiek nad dňami – pod každým riadkom časová os s hodinami, dňom a dátumom, súhrnné dni majú „výhľad“ na osi; vyhodené riadky „Prevádzka 9:00 – 16:00“, „Nočný sneh …“ a „Graf a nočný sneh: Model …“ – nočný sneh je značka „v noci +X cm“ na začiatku prvého dňa a medzi dňami, modely menuje veta pod predpoveďou; odkazy ako tlačidlá na konci bloku, nad „Ako čítať tabuľky?“; hodinové čiary IFS o deň dlhšie pre piaty deň predpovede (dáta už boli v odpovedi, nič nové sa nesťahuje, log sezóny bez zmeny); riadok samých súhrnov sa v úzkom okne posúva, namiesto aby sa stĺpce zúžili pod 64 px; snímka ostáva verzie 12 | §2, §4.9 |
| 14c – graf „Zrážky“ v mm | 9. 12. 2026 | zadanie majiteľa po prezretí kroku 14b: riadky „Nový sneh hore“ a „Dážď hore“ spojené do jedného riadku **„Zrážky (mm za hodinu)“** – sneh zelený, dážď modrý stĺpec (farby overené pre poruchy farbocitu, svetlý aj tmavý režim), legenda pri nadpise; potom na pokyn majiteľa **sneh všade na stránke v milimetroch vody** na jednej stupnici s dažďom: stĺpce, súčty súhrnných dní (pri dni so snehom aj dažďom dva stĺpce vedľa seba), nočný sneh „v noci +X mm“, riadok dňa nad „Dnes“, dlaždica „Obloha a zrážky“, bubliny a „Ako čítať tabuľky?“ (prevod presný – stránka počíta 0,7 cm snehu z 1 mm); v cm ostali výška snehu zo strediska a POWDER ALERT (prah 15 cm nového snehu, na ňom je model kalibrovaný); legendy v posúvanom grafe sa zarovnávajú k jeho viditeľnej časti (legenda viditeľnosti z kroku 14b bola na telefóne pri 5 dňoch orezaná); bez nového zdroja, snímka ostáva verzie 12 | §2, §4.9 |
| 14d – úpravy grafov po prezretí | 9. 12. 2026 | zadania majiteľa po prezretí kroku 14c: **hodiny grafu „Dnes“ hore** (riadok nad grafom, „teraz“ pod ním; v „Predpovedi“ ostáva os pod každým riadkom); **čísla snehu späť v cm** – značka „v noci +X cm“, súčty súhrnných dní, dlaždica „Obloha a zrážky“, bubliny a slovný opis; spoločná stupnica riadku „Zrážky“ ostáva v mm vody a bublina hodiny píše oboje („nový sneh 0,7 cm (1 mm)“); **farby**: sneh biely stĺpec s obrysom, dážď svetlomodrý (zelený sneh z kroku 14c zrušený); **grafy na celú šírku** aj na širokej obrazovke („Dnes“ už nie je najviac 640 px, „Predpoveď“ zo samých súhrnov sa roztiahne); **riadok dňa nad „Dnes“ vyhodený** (medzitým skúšaný ako dlaždice kľúč – hodnota s prašanom v cm) – pod nadpisom je hneď legenda a graf; bez nového zdroja, snímka ostáva verzie 12 | §2, §4.9 |
| 14e – „Dnes“ len horná stanica | 9. 12. 2026 | zadania majiteľa po prezretí kroku 14d: legenda „hore / dole“ presunutá spod nadpisu sekcie k nadpisu riadku „Teplota“ (ostala len v „Predpovedi“); značka nočného snehu „v noci +X cm“ z grafu „Dnes“ zrušená (v „Predpovedi“ ostáva); **sekcia „Dnes“ / „Zajtra“ ukazuje len hornú stanicu** – výška raz v nadpise sekcie, nadpisy riadkov bez slova „hore“, jedna čiara teploty s jantárovým úsekom nad 0 °C od presného priesečníka s nulou, dolná stanica ako veta pod grafom teploty len keď je dole počas prevádzky nad nulou, slovný opis grafu a „Ako čítať tabuľky?“ podľa toho; „Počasie teraz“ a „Predpoveď“ bez zmeny; bez nového zdroja, snímka ostáva verzie 12 | §2, §4.9 |
| 15 – jeden graf so štyrmi tabmi dní | 9. 12. 2026 | zadanie majiteľa: namiesto sekcií „Dnes“ a „Predpoveď“ **jedna sekcia so štyrmi tabmi dní a jedným grafom** (tab: obloha a nový sneh v cm, inak teplota hore; bodka pri nárazoch nad 60 km/h a daždi hore); osi Y a výška grafu spoločné pre všetky taby strediska; dni za dosahom ICON-D2 z hodín IFS **v kroku modelu, bez dopočítavania** (hodinovo do 90 h od behu, potom trojhodinovo; tlakové hladiny vždy trojhodinovo; body na čiarach); „Predpoveď“, prepínač 3 / 5 dní, denné súhrny, nočný sneh a „Ako čítať tabuľky?“ zrušené; odkazy pod menom, nadpis „Stredisko hlási“ späť; upozornenie na staré dáta až po zmene dňa. **15b** hodiny späť na os pod grafom. **15c** bez slova „výhľad“ (model hovorí riadok pod grafom), „Počasie teraz“ ako ploché bunky namiesto dlaždíc, pätička ako riadok „Použité dáta“ s dialógom. **15d** čiary trojhodinových dní začínajú na okraji grafu (odrezaná spojnica od hodnoty modelu o 7:00), nie až o 10:00. Snímka verzie 13 (`steps`, `levels.stepH` v konfigurácii horizontu; `sunS` z hodinových čiar odišlo); bez nového zdroja a bez zmeny koeficientov | §2, §4.9 |
| 16 – priemerný vietor z tej istej výšky ako nárazy | 9. 12. 2026 | oprava chyby, ktorú nahlásil majiteľ: priemerný vietor vychádzal vyšší než nárazy (Turracher Höhe „56 km/h · nárazy do 49 km/h“). **Príčina:** priemer bol vietor voľnej atmosféry z tlakových hladín prepočítaný na výšku hornej stanice, nárazy 10 m nad terénom bunky modelu; pri dňoch z IFS navyše z iného produktu (0,25°, trojhodinový) než nárazy (9 km). **Oprava:** priemer je `wind_speed_10m` tej istej bunky, modelu a behu ako nárazy; nárazy sa nezmenili, takže hranice 40 a 60 km/h znamenajú to isté. Priemer klesol zhruba na tretinu až polovicu. Poistka `meanWind` oreže priemer na nárazy tam, kde ho API napriek tomu dá vyšší (naživo 1 z 2 656 údajov); kontrola `windOverGust` prejde všetky strediská, oba modely a všetky hodiny surových odpovedí a generátor jej výsledok vypíše po každom stiahnutí. Vietor na hladinách sa už nesťahuje; hladiny dávajú len oblak vo výške stanice. Čiara priemeru má pri dňoch z IFS krok nárazov, veta pod grafom hovorí už len o viditeľnosti. **Tab dňa** píše nový sneh až od 1 cm, inak rozsah teploty hore. Snímka verzie 14; bez nového zdroja a bez zmeny koeficientov | §2, §4.9 |
| 17 – pásik oblačnosti | 9. 12. 2026 | zadanie majiteľa: v grafe dňa nový pásik **„Oblačnosť“** nad „Viditeľnosťou“ – jasno / polojasno / oblačno / zamračené v jednom modrosivom odtieni, ktorý s oblačnosťou tmavne; hranice sú tie isté ako pri piktograme oblohy (do 20 / 60 / 90 %, `cloudLevel` v `src/ski-core.js`). Údaj je celková oblačnosť bunky modelu (`cloudPct`), ktorú snímka už niesla – bez novej požiadavky a bez novej verzie snímky. Úsek po ukázaní povie hodiny, slovo a percentá; oblačnosť je aj v bubline hodiny a v slovnom opise grafu. Pri dňoch z IFS má krok modelu, nič sa nedopočítava; chýbajúca hodina je prázdny úsek, nikdy „jasno“. Graf je vyšší asi o 57 jednotiek na telefóne (legenda sa zalomí pod nadpis) a o 46 na širokej obrazovke; výška je vo všetkých taboch strediska rovnaká. Bez zmeny koeficientov | §2, §4.9 |
| 18 – čitateľnosť a odporúčané stredisko | 11. 12. 2026 | päť pokynov majiteľa na čitateľnosť a štyri kolá úprav po prezretí náhľadu (18b–18e). **Odpoveď hore:** v riadku nadpisu „Odporúčané: …“ – stredisko, ktoré je na najbližší deň lanoviek prvé v poradí `rankResorts` (jazdí → hodnotenie dňa → viac otvorených zjazdoviek → vyššia šanca na dobrý deň → slabší náraz), bez vysvetlenia pod tým; jeho záložka sa otvorí sama (18b), čitateľova voľba drží do konca dňa. **Vzhľad:** písmo o osminu väčšie, jeden svetlý vzhľad s vyšším kontrastom, tmavý režim zrušený. **Preč zo stránky:** „Počasie teraz“, tlačidlo obnovy, mená modelov a časy behov, bodka na tabe, tendencia lavín a meno oblasti, slovo „hore“ (namiesto neho meno hornej stanice) a slovo „prevádzka“ nad grafom. **Hlásenie strediska (18d):** riadky názov – hodnota na celú šírku s lavínovým stupňom ako posledným riadkom („1 Nízke“), nadpis len pre čítačky. **Odkazy (18d):** obyčajné podčiarknuté linky hneď pod grafom, na tom istom mieste v každom tabe. **Vietor (18d, 18e):** nárazy ako svetlozelené stĺpce jednej farby, priemer modrá čiara cez ne, na osi len 0, 40 a 60 (nad 80 km/h pribúda číslo každých 20), stĺpec na prvej a poslednej hodine je orezaný okrajom grafu. **Poznámka neskorších dní (18e):** jedna veta, podrobnosť o kroku modelu je v „Použité dáta“, takže pod odkazmi ostáva rezerva jedného riadku. Zvýraznenie hodiny v grafe len pod myšou. Snímka ostáva vo verzii 14 (`current` nesie ďalej, stránka ho nečíta); bez nového zdroja a bez zmeny koeficientov | §2, §4.9 |
| 19 – nárazy pri dolnej stanici | 11. 12. 2026 | zadanie majiteľa: pod riadkom „Vietor“ veta **„Pri dolnej stanici počas najsilnejšieho vetra hore (10:00–11:00): nárazy do X km/h.“** – porovnanie tých istých hodín namiesto dvoch denných maxím, ktoré môžu nastať v rôznom čase. Čas je hodina (pri trojhodinovom kroku modelu tri hodiny) pred značkou najsilnejšieho nárazu hore počas prevádzky, pri zhode prvou; náraz dole je hodnota tej istej značky (`gustAtTopPeak` v `src/ski-core.js`). Veta sa ukáže, len keď má dolná stanica v modeli vlastnú bunku (`ownCell`: iný stred bunky v odpovedi Open-Meteo než horná stanica) – inak by to bol náraz hornej stanice povedaný dvakrát. Naživo 11. 12.: v ICON-D2 majú vlastnú bunku všetky štyri strediská, v IFS 9 km ležia obe stanice Hochrindlu v jednej, takže jeho neskoršie dni vetu nemajú; jej miesto ostáva, aby tab dňa nič neposunul. Na telefóne má veta tri riadky. Snímka verzie 15 (`baseGustKmh` v `liftHourly`); nárazy dole sa sťahovali už predtým, takže bez novej požiadavky, bez nového zdroja a bez zmeny koeficientov | §2, §4.9 |

## Sezóna 2026/27

- **Pred 1. 11.** – `npm run regions` (polygóny EAWS majú dátumy platnosti, skript skončí chybou, keď
  `avalancheRegion` nesedí). Po každej zmene workflow alebo generátora skúšobný beh (`gh workflow run
  ski.yml`).
- **Plánované behy CI meškajú.** GitHub ich púšťa aj o hodiny neskôr a niektoré vynechá (9. 12. 2026 do
  10:30 nebežal ani jeden z dvoch ranných). Predpoveď a lanovky si otvorená stránka obnoví sama; snehová
  správa a predkreslená stránka čakajú na beh. Keď treba, spustiť ručne: Actions → Ski Conditions → Run
  workflow.
- **1. 11. – CI štartuje.** Po prvom behu: pribudol commit s `docs/` a `data/prospective/2026-27.jsonl`;
  riadok má `stations` (6 staníc) aj `members` (51 hodnôt od D+1); ~3 riadky denne po 17–24 kB. Ak log CI
  hlási „log bude bez staníc“, pozrieť `pointsUrl` a limity Open-Meteo.
- **Koniec novembra – prvá lavínová správa** (2025/26 vyšla 28. 11.): tabuľka „Počasie“ má v riadku Lavíny stupne a pod
  ňou je veta zo správy a odkaz „Lavínová správa“. Ak nie, overiť, či existuje
  `https://static.avalanche.report/bulletins/<dátum>/<dátum>_AT-02_de_CAAMLv6.json`; pri zmene adresy
  stačí upraviť `avalanche` v `src/config.ts`.
- **Počas sezóny** sa koeficienty nemenia (METODIKA §7). Opravy kódu a UI sú možné; pri zmene tvaru
  snímky zvýšiť `SKI_SNAPSHOT_VERSION` – log nesie `v` aj `snapshotVersion`.
- **Január 2027** – priebežná kontrola: `npm run verify` beží aj na čiastočnom logu, ak je v cache pravda
  (`npm run truth:fetch`, `npm run truth`); čísla budú hrubé, ale ukážu hrubé chyby.
- **Najneskôr marec 2027** – `npm run truth:fetch -- --only=lwd`: súbory LWD držia len 12 mesiacov
  (len so súhlasom LWD).
- **Máj 2027 – vyhodnotenie:** `npm run truth:fetch` → `npm run truth` → `npm run verify`
  (→ `data/prospective/REPORT-2026-27.md`: BSS, spoľahlivosť a CRPS podľa predstihu a slotu CI, strediská
  cez náhradné stanice `RESORT_PROXY`, rozhodovacia tabuľka pre p*). Potom podľa METODIKA §7 koeficienty
  ostanú, alebo sa po opravách „na prefit“ (Otvorené) a s novou zimou v archíve (`npm run backtest:fetch`)
  prefitujú: `model` → `src/powder-model.ts`, `rules` + `quality` → `src/quality-model.ts`,
  `backtest:fetch -- --only=snow` + `cover` → `src/cover-model.ts`, a `version` sa zvýši. Z logu overiť
  aj kotvenú zmenu pokrývky (`snowCover` staníc na D+1, D+2 a vo výhľade proti nameranej výške snehu).
  Najprv správa majiteľovi, až potom zmena.
- **Pred zimou 2027/28** – GitHub po 60 dňoch bez commitu vypína plánované workflow: v októbri
  skontrolovať, že Ski Conditions je zapnutý; obnoviť `season` v `src/config.ts`; `npm run regions`.

## Otvorené

**Čaká na majiteľa:**

- **Súhlas intermaps (krok 11c)** – stránka od 9. 12. 2026 ukazuje počty lanoviek a zjazdoviek z jeho máp
  so zdrojom a odkazom, ale intermaps nemá zverejnené povolenie (METODIKA §4.10). Čaká sa na odpoveď na
  žiadosť majiteľa (office@intermaps.com); zapísať ju sem a pri odmietnutí alebo na požiadanie vypnúť zdroj
  v `src/config.ts` (`operations.lifts.enabled`). Kärnten Werbung súhlasil 9. 12. 2026 (tabuľka zdrojov).

- **LWD Kärnten** – súhlas so staničnými dátami (Turracherhöhe 2900265, Falkert 2900240 a odvodené čísla
  v `data/`) podľa majiteľa prišiel 11. 12. 2026. Ostáva zapísať sem jeho podmienky: znenie uvedenia
  zdroja, ako často smieme súbory sťahovať a či platí aj pre zobrazenie na stránke. Merania sa na stránke
  neukazujú (rozhodnutie majiteľa 11. 12. 2026: Bad Kleinkirchheim a Hochrindl meranie nemajú a štyri
  strediská majú byť podané rovnako); slúžia na vyhodnotenie. Lavínová správa je iný prípad (CC BY 4.0,
  už na stránke).
- **Pravidlo odporúčania (krok 18)** – potvrdiť alebo zmeniť poradie kľúčov. Dnes pri rovnakom hodnotení
  dňa rozhoduje počet otvorených zjazdoviek, takže väčšie stredisko vyhráva takmer vždy; druhá možnosť
  je dať pred zjazdovky šancu na dobrý deň. Potvrdiť aj texty „Odporúčané na zajtra:“, „A alebo B“ a
  „žiadne, všade zlé podmienky“. Prahy hodnotenia dňa sa počas sezóny nemenia.
- **Prah POWDER ALERT** p* = 0,20 (N = 4) je predvolená hodnota, nie meranie: potvrdiť alebo zmeniť
  `alert.minProb` v `src/powder-model.ts` podľa rozhodovacej tabuľky v `data/model/REPORT.md`
  (p* = 1/(N + 1), N = koľko zbytočných ciest stojí za jeden zmeškaný powder deň).
- **Spätná väzba na nové rozhranie (krok 11)** – slová oblohy, poradie častí, výber kamier, prahy 0,2 mm
  (sneží / prší), 0,5 mm (zrážky cez deň), 80 % (hmla) sú voľby zobrazenia (prah 5 % pre šancu na prašan pri dni zanikol s riadkom dňa v kroku 14d),
  nie merania. Záložky (krok 12a) skrátili stránku na jedno stredisko; aj tak je na telefóne dlhšia;
  obrázky webkamier sú od kroku 12c vypnuté. Od kroku 14 je predpoveď na ďalšie dni len v grafe; od kroku
  14b v nej nie sú obloha slovom, hodiny slnka, najsilnejší náraz ako číslo dňa ani šanca na prašan po dňoch
  (hlavičky nad dňami odišli; nárazy ukazujú stĺpce, prašan svieti pod menom strediska). Od kroku 14d to
  isté platí pre „Dnes“: riadok dňa majiteľ vyhodil, takže obloha slovom, hodiny slnka a súčet snehu za deň
  na stránke nie sú a šanca na prašan je len v riadku POWDER pod menom strediska (v % s centimetrami).
  Od kroku 14e graf neukazuje nočný sneh a z dolnej
  stanice len vetu, keď je tam nad nulou. Od kroku 15 je obloha späť ako piktogram na tabe dňa, spolu so súčtom
  nového snehu; denné súhrny, nočný sneh a vysvetlivky „Ako čítať tabuľky?“ odišli.
  Rozhodnutie majiteľa, či niečo z toho vrátiť. Stĺpce „Zrážky“ sú v milimetroch vody, čísla snehu v
  centimetroch; prevod (1 mm ≈ 0,7 cm) je od kroku 15 len v tejto dokumentácii, bublina hodiny píše oboje.
- **Hodiny prevádzky po strediskách (krok 12b)** – grafy „počas prevádzky“ vedia čítať vlastné hodiny
  strediska (`liftHours`), ale v konfigurácii je len spoločných 9:00–16:00; presné hodiny jednotlivých
  stredísk (napr. 8:30) treba zistiť a doplniť, ak sa líšia.
- **Vietor hore (krok 16)** – priemer aj nárazy sú 10 m nad terénom bunky modelu (ICON-D2 2,2 km, IFS 9 km),
  nie na exponovanom vrchole; skutočný vietor pri hornej stanici bude často silnejší. Proti meraniam
  neoverené, popisy na stránke to nehovoria. Dve neobjasnené pozorovania z 9. 12. 2026: priemer nad nárazmi
  v 1 z 2 656 údajov (Bad Kleinkirchheim dole, 7. 12. 18:00 UTC, 7,7 oproti 5,8 km/h – čas štartu behu
  ICON-D2, zrejme dvojica z dvoch behov; stránka ho tam orezáva) a dve stiahnutia ICON-D2 deväť minút po
  sebe dali pre tú istú hodinu rôzne hodnoty pri rovnakom označení behu (22:00: 35/61 a 43/79 km/h).

- **Oblačnosť (krok 17)** – celková oblačnosť stĺpca nad bunkou modelu: tenká vysoká oblačnosť dá 100 %, aj
  keď cez ňu svieti slnko, a údaj nehovorí, či je horná stanica pod oblakom, v ňom alebo nad inverziou (to
  čiastočne hovorí „Viditeľnosť“). Medzi hodinami skáče (Hochrindl 11. 12. 2026: polojasno, o hodinu
  zamračené, potom jasno). Proti meraniam neoverené. Slnečný svit modelu by bol bližšie k otázke „bude
  svietiť?“, ale v hodinových čiarach snímky nie je – nenavrhnuté.
- **Viditeľnosť hore (krok 13, pásik 13b)** – odhad z modelov, proti meraniam neoverený. IFS dáva jednu hodnotu na
  štvorec 9 × 9 km (Falkert a Turracher Höhe majú rovnaké čísla), preto má prednosť oblak vo výške stanice
  z ICON-D2. Kontrast (ploché svetlo pri zamračenej oblohe) nevie. Overiť by sa dalo na webkamerách alebo
  na hláseniach SYNOP z Villacher Alpe (METODIKA §3.3, §3.6) – zatiaľ nenavrhnuté.
- **Dni z dvoch modelov (krok 15)** – ICON-D2 na Open-Meteo siaha asi 48 h, takže z neho sú obyčajne prvé dva
  taby a ďalšie dva z IFS (9 km, hrubší terén; riadok pod grafom to hovorí slovami „menej presný“). Kde presne
  IFS prechádza z hodinového na trojhodinový krok, sa počíta z času behu (90 h, `steps` v `src/config.ts`) –
  overené na odpovediach Open-Meteo 9. 12. 2026, pri zmene modelu treba overiť znova; bez času behu sa IFS
  kreslí celý trojhodinovo. Súčet snehu na tabe dňa z IFS je z hodín, ktoré Open-Meteo rozdelí z trojhodinových
  súm; pri prevádzke 9:00–16:00 tak prvý stĺpec nesie len tretinu sumy 7:00–10:00.
  Hranice vetra 40 a 60 km/h sú pravidlá hodnotenia dňa tejto stránky, nie limity
  lanoviek; 60 km/h proti zastaveniam lanoviek overené nie je (METODIKA §4.5). Bubliny s hodnotami hodiny
  (`<title>`) sa na dotykovom displeji neukážu – telefón vidí čísla na tabe dňa, v osiach a v slovnom
  opise grafu.

**Na prefit po sezóne (máj 2027), teraz nemeniť:** stopové úhrny (eHYD 0,001 cm, šum ΔHS LWD) sa v
`scripts/model-fit.ts` rátajú ako „snežilo“ – jeden prah 1 cm pre všetky zdroje; sklon predstihu ICON-D2
fitovať na rovnakej vzorke staníc pri 0 h aj pri 1 dni; v `scripts/truth-fetch.ts` opraviť `yearChunks`
(na jar 2028 by poslal zlú požiadavku), v `scripts/backtest-fetch.ts` dopĺňať čiastočne stiahnuté mesiace,
v `scripts/lib/cache.ts` zapisovať atomicky.

**Nápady (neschválené – najprv plán a „Áno“):**

1. **„Kam zajtra“** – jeden riadok navrchu s najlepším strediskom na najbližší deň (cieľ zo zadania,
   stránka ho dnes nerieši).
2. **Kalibrácia 10-dňového výhľadu** z `members` v logu (dvojdielne rozdelenie na priemer a rozptyl
   členov), potom aj pravdepodobnosť prašanu D+3–D+9 (stupeň VÝHĽAD). Potrebuje aspoň jednu sezónu logu.
3. **Predstih v krivkách kvality** – dnes sú z predstihu 0; na logu overiť, či na D+1 a D+2 držia.
4. **Štvrtý a piaty deň** majú od kroku 11a stupeň VÝHĽAD so zákonom IFS orezaným na 131 h; IFS pri
   ~95 h má BSS len ~0,1, po sezóne overiť z logu, či sa tam šanca na prašan oplatí ukazovať.
5. **Zo zadania nedorobené:** hysteréza stupňa ALERT medzi behmi, značky „fresh tracks“ a „bluebird powder“.
6. **Stav povrchu snehu** (vek snehu, dážď na sneh, topenie a mrznutie za 14–30 dní) – chýba pravda
   (SNOWGRID udalosti nevidí, výška snehu a teploty LWD by mohli stačiť na jednoduchý index); najprv audit,
   potom plán.
7. **Namerané hodnoty** v snímke cez generátor („koľko napadlo naozaj“; výšku snehu zo snehovej správy
   stránka od kroku 11c má) – nový zdroj = nová licencia = najprv otázka. Podobne obrázky kamier Hochrindl
   (PanoCloud) a Kornock (feratel): len so súhlasom prevádzkovateľa.
8. **Technické:** jedna spoločná sekvencia sťahovania pre generátor aj prehliadač (dnes dve kópie, ktoré sa
   rozišli); generátor by nemusel sťahovať 10-dňový ansámbel (~2,3 MB), keď nepribudol nový beh; testy na
   dňoch zmeny času; upratať zdvojené konštanty v skriptoch.
9. **Pokrývka ďalej:** výška snehu v údolí (dolná stanica) ako druhá brána alebo poznámka; `npm run verify`
   rozšíriť o skóre pokrývky.
10. **UI drobnosti** podľa spätnej väzby: tooltipy v hodinovom grafe, náraz v powder okne (dnes skrytý, bez
    zručnosti), vrstva „pre mamu“ (majiteľ zatiaľ nechcel).

## Pravidlá práce na projekte

- **Postup:** krátky plán → „Áno“ → malé kroky, každý jeden commit → správa (výsledok, overenie, čo je
  predpoklad) → push až po schválení. Podstatný krok dostane riadok v denníku krokov tu a zápis v
  METODIKA §2.
- **Jazyk:** slovenčina s majiteľom a v dokumentoch; kód, komentáre a commity po anglicky.
- **Architektúra:** statická stránka bez servera; živý výpočet len v `src/ski-core.js` (čistý, bez
  importov a Node API); zdroj pre prehliadač musí mať CORS a rozumnú veľkosť. Ťažké veci offline v
  TypeScripte, surové dáta v cache mimo gitu, Python len po dohode.
- **Dáta:** Open-Meteo bezplatne len nekomerčne a šetrne; žiadne API kľúče, platené služby ani scraping
  bez súhlasu majiteľa; licencie dodržať; nikam neposielať osobné údaje.
- **Testy:** `npm run build && npm test` musí prejsť; nová logika má deterministické testy na fixtúrach
  zo skutočných odpovedí.
- **Zastaviť sa a opýtať:** na konci kroku, pred novým zdrojom dát, licenciou alebo veľkým sťahovaním a
  keď dáta vyvrátia predpoklad kroku. Drobnosti v schválenom kroku rozhodnúť a zapísať ako predpoklad.
- **Na začiatku relácie:** tento súbor a METODIKA §1, §2, §4 a §6–7; potom
  `npm ci && npm run build && npm test && npm run check:scripts`.

## História

Do októbra 2026 bola v repozitári aplikácia na natieranie terasy; je v histórii gitu pred commitom
„Judge ski days at four nearby resorts over three horizons“ (0eb2896).
