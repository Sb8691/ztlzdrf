# METODIKA – presná predpoveď lyžovačky a POWDER ALERT

Živý dokument k logickému modelu stránky **ztlzdrf** (štyri strediská v Nockbergoch): definície, dáta,
overenie a všetky čísla. Vstupný bod projektu – čo stránka robí, stav, kalendár sezóny, otvorené body a
pravidlá práce – je [README.md](README.md); prečítať na začiatku každej relácie spolu s ním. Kód a commity
sú po anglicky, tento dokument po slovensky. Dátumy sú absolútne.

## 1. Definície

- **D0** = najbližší lyžiarsky deň (po 16:00 zajtrajšok, `firstSkiDate`). Horizont D0 až D+9. Lanovky
  09:00–16:00, Europe/Vienna.
- **Deň merania D** = 24 h končiacich ranným termínom dňa D (06 UTC = 07:00 SEČ). Tak čítame ručný nový
  sneh eHYD a GeoSphere aj rozdiel výšky snehu LWD. V produkte je okno D−1 09:00 → D 09:00 na hornej
  stanici; z bodov merania sa prenášajú len korekcie nezávislé od miesta.
- **POWDER_SNEH** = aspoň **15 cm nového snehu za 24 h** v bode merania (overiteľné jadro).
- **POWDER ALERT** = POWDER_SNEH, ktorý je suchý, nezničený vetrom a lanovky pôjdu (prahy z literatúry,
  nefitujú sa). Značky „fresh tracks“ a „bluebird powder“. Stupne ALERT (D0–D+1), POZOR (D+2–D+3),
  VÝHĽAD (D+4–D+9). **Na stránke dnes** (§4.4, §4.6) svieti značka, keď P(POWDER_SNEH) ≥ p* = 0,20;
  suchosť ukazuje len pásmo teploty počas sneženia, vietor počas sneženia sa predpovedať nedá (§4.5) a
  nárazy pre lanovky sú v pravdepodobnosti dňa, nie v podmienke značky. VÝHĽAD (ansámbel nemá
  pravdepodobnosť), „fresh tracks“ a „bluebird powder“ zatiaľ nie sú.
- **Super lyžovačka** = bez dažďa na zjazdovkách počas lanoviek, nárazy hore pod prahom (40 / 60 km/h),
  horná stanica väčšinu dňa mimo oblaku, dobrý povrch. Kalibrujú sa len zložky s pravdou.
- **Sezóna** = zima pomenovaná podľa začiatku (2024/25 = august 2024 až júl 2025).
- **Sezóna prevádzky** (predpoklad) = 1. 12. – 15. 4.
- **Deň so snehovou pokrývkou** (predpoklad) = výška snehu v bode merania po sneženi ≥ 30 cm
  (citlivosť sa uvádza pre 20 a 50 cm).
- **Nezávislá búrka** = súvislé dni merania s ≥ 15 cm zlúčené do jednej udalosti. **Regionálna búrka** =
  to isté cez zjednotenie ručných staníc.
- **Predstih** = hodiny od zverejnenia behu (nie od inicializácie) do konca okna udalosti.

## 2. Rozhodnutia a predpoklady (denník)

| Dátum | Rozhodnutie / predpoklad | Kto |
|---|---|---|
| 11. 12. 2026 | Krok 19 (nárazy pri dolnej stanici pod grafom vetra; zadanie a znenie vety majiteľa: „Pri dolnej stanici počas najsilnejšieho vetra hore (10:00–11:00): nárazy do X km/h.“, čas je premenlivý). **Údaj:** `wind_gusts_10m` bunky dolnej stanice – odpoveď Open-Meteo ho niesla už predtým (čítajú ho pravidlá dňa a kontrola `windOverGust`), nové je len jeho uloženie do snímky ako `baseGustKmh` v `liftHourly` (verzia 15). **Vlastná bunka:** nárazy sú hodnota bunky modelu, nie stanice (§4.9), takže dve stanice v jednej bunke majú ten istý rad; `ownCell` porovná stredy buniek, ktoré Open-Meteo vracia v odpovedi (`grids`), a kde sú rovnaké alebo neznáme, je `baseGustKmh` prázdne a veta sa nepíše. Stav 11. 12. 2026: ICON-D2 – osem rôznych buniek; IFS 9 km – Hochrindl hore aj dole 46,854° N 13,981° E, ostatné tri strediská rôzne (Falkert dole leží v bunke hornej stanice Bad Kleinkirchheimu, čo neprekáža). **Čas:** `gustAtTopPeak` vyberie značku najsilnejšieho nárazu hore spomedzi značiek, na ktorých stoja stĺpce (počas prevádzky, v kroku modelu), pri zhode prvú; náraz Open-Meteo je najsilnejší náraz od predošlej značky modelu, preto veta menuje hodinu (pri trojhodinovom kroku tri hodiny) pred ňou a náraz dole z tej istej značky je to isté obdobie. Značka 9:00 tak dá „8:00–9:00“, hodinu pred otvorením – povedané majiteľovi, neorezáva sa. **Kreslenie:** riadok pod „Vietor“ ako veta o doline pod „Teplota“ (`baseGustNote`, `wrapWords`, trieda `sk-rownote`), miesto najdlhšej vety dní strediska drží každý tab; veta je aj v slovnom opise grafu. Prahy ani krivky sa nemenia a veta do hodnotenia dňa nevstupuje. Overené: 113 testov, náhľad so živými dátami na šírke 360 a 1100 px (Turracher Höhe: najsilnejší náraz hore na značke 11:00, dole v tej hodine 40 km/h) | majiteľ |
| 11. 12. 2026 | Krok 18 (čitateľnosť a odporúčané stredisko; päť pokynov majiteľa a úpravy po prezretí náhľadu, 18b–18e). **Odporúčanie:** `rankResorts` v `src/ski-core.js` zoradí strediská pre najbližší deň lanoviek (`firstSkiDate`) podľa hodnôt, ktoré snímka už nesie, bez vlastného čísla: (1) stredisko jazdí – hlásenie `liftsOpen` > 0, bez hlásenia obvyklá sezóna (`inSeason`); (2) hodnotenie dňa z pravidiel dňa (dobrý / ujde / zlý, §4.5), stredisko bez hodnotenia sa neradí; (3) viac otvorených zjazdoviek, len keď ich hlásia všetky radené strediská – neznámy počet nie je nula; (4) vyššie `goodPct`, potom nižší `maxGustKmh`. Výsledok: jedno stredisko, zhoda (menované všetky, otvorí sa prvé), „všade zlé podmienky“ (prvé miesto má zlý deň), „lanovky nikde nejazdia“ alebo nič (žiadne hodnotenie). Hodnotenie dňa tým prvýkrát od kroku 11b ovplyvňuje stránku, hoci sa samo nekreslí; jeho prahy a krivky sa nezmenili. **Slabiny pravidla (povedané majiteľovi 11. 12., poradie ešte nepotvrdil):** hodnotenie má tri stupne, takže často rozhodne počet zjazdoviek a väčšie stredisko vyhráva; prahy sú ostré (60 / 61 km/h); jeden dôvod váži ako tri; počet zjazdoviek je dnešný stav aj pri odporúčaní na zajtra. **Záložka:** otvorená je tá, ktorú čitateľ otvoril pri tejto návšteve (drží do zmeny miestneho dňa), inak odporúčané stredisko, inak naposledy otvorené (`localStorage`), inak prvé. **Vzhľad:** `html { font-size: 112.5% }`, jedna svetlá paleta s vyšším kontrastom, `color-scheme: light`, blok `prefers-color-scheme` zrušený. **Odstránené:** „Počasie teraz“ (`current` ostáva v snímke verzie 14, stránka ho nečíta), tlačidlo obnovy, riadok s modelom a behom pod grafom, bodka na tabe, tendencia a oblasť lavín, „hore“ (meno hornej stanice) a „prevádzka“ nad grafom. **Hlásenie:** `dl.sk-rep` ako riadky názov – hodnota, lavínový stupeň ako posledný riadok (stupeň a slovo). **Odkazy** pod grafom ako obyčajné linky; poznámky dní ležia pod nimi v druhej mriežke jedna na druhej, takže tab dňa nič neposunie. **Vietor:** nárazy stĺpce jednej farby (`gustBars`, šírka pol hodiny osi, na prvej a poslednej hodine orezané okrajom grafu), priemer čiara cez ne; os má len 0 a obe hranice, nad vyššou hranicou číslo každých 20 km/h, kam stupnica siaha (`windGrid`), a stupnica končí kúsok nad najvyšším nárazom dní strediska, nie na okrúhlom čísle. **Poznámka dňa z IFS** je jedna veta; že časť hodnôt IFS je trojhodinová, majú body na čiarach a nič sa nedopočítava, hovorí „Použité dáta“ (údaj, od ktorej hodiny je konkrétny deň v hrubšom kroku, zo stránky odišiel). Zvýraznenie hodiny len pri `@media (hover: hover)`. Overené: 112 testov, náhľad zo zverejnenej snímky na šírke 360 a 1100 px, prvý aj štvrtý deň | majiteľ (zadania), Claude (pravidlo poradia a texty odporúčania – na potvrdenie) |
| 11. 12. 2026 | LWD Kärnten: majiteľ oznámil, že LWD súhlasil s použitím staničných dát (Turracherhöhe 2900265, Falkert 2900240; žiadosť zo 16. 10. 2026). Podmienky (uvedenie zdroja, frekvencia sťahovania, zobrazenie na stránke) majiteľ ešte nenapísal – do tej chvíle „LWD Kärnten“ s odkazom a sťahovanie len pri behu generátora. Merania sa na stránke neukážu: Bad Kleinkirchheim a Hochrindl meranie nemajú a štyri strediská majú byť podané rovnako; dáta slúžia na vyhodnotenie. Overené 11. 12.: stanica Turracherhöhe je chránená (ročné maximum nárazu 74 km/h, p90 23 km/h), hovorí o vetre v sedle, nie na hrebeni | majiteľ |
| 9. 12. 2026 | Krok 17 (pásik oblačnosti; otázka majiteľa, čo by stálo pridať „Oblačnosť“, podobu schválil na náhľade zo živých dát). **Údaj:** celková oblačnosť bunky modelu `cloud_cover` – v snímke ako `cloudPct` v hodinových čiarach od verzie 12, takže bez novej požiadavky, bez nového zdroja a bez novej verzie snímky. **Stupne:** jasno / polojasno / oblačno / zamračené podľa `cfg.weather.sky` (do 20 / 60 / 90 %) – tie isté hranice ako slovo oblohy; `cloudLevel` v `src/ski-core.js`, `skyOf` ju volá. Na rozdiel od slova oblohy pásik nehovorí o zrážkach ani o hmle, len o oblačnosti. **Kreslenie:** pásik „Oblačnosť“ nad pásikom „Viditeľnosť“ (`levelStrip` v `src/ski-ui.js` kreslí oba; `CLOUD_STRIP`, `SIGHT_STRIP`), jeden modrosivý odtieň tmavnúci s oblačnosťou (`--cloud-1` až `--cloud-4`, vlastné kroky pre tmavý režim), slovo v úseku, kde sa zmestí, legenda so štyrmi stupňami v každom tabe; úsek po ukázaní povie hodiny, slovo a rozsah percent („Oblačnosť 12:00–14:00: zamračené (93 až 95 %)“). Oblačnosť je aj v bubline hodiny a v slovnom opise grafu. Hodnoty sú v kroku modelu (`stepS`), pri IFS po 90 h trojhodinové; chýbajúca hodina je prázdny úsek „bez údaja“, nikdy „jasno“. Výška grafu a poloha pásikov sú vo všetkých taboch strediska rovnaké (`shared.cloudEmpty` drží legendu). Graf je vyšší o 57 jednotiek pri šírke telefónu (legenda sa zalomí pod nadpis) a o 46 na širokej obrazovke. Zvažovaná a odložená alternatíva: slnečný svit modelu (bližšie k otázke „bude svietiť?“), ktorý v hodinových čiarach nie je. *Overenie:* `npm run build && npm test` 109/109 (nový test pásika: hranice, úseky, slová, legenda, popisy, chýbajúca hodina; šesť starších testov má očakávania s novým riadkom), `npm run check:scripts`. Stránka zo živých odpovedí Open-Meteo z 9. 12. 2026 v Chrome: 4 strediská × 4 taby × 320, 390 a 1280 px × svetlý a tmavý režim × večer 9. 12. a dopoludnia 10. 12. – pásik v každom tabe, úseky bez dier, texty sa neprekrývajú a neopúšťajú graf, slovo neprečnieva úsek, výška a poloha pásikov v taboch rovnaké, stránka nepreteká; bez nálezu. Neoverené: oblačnosť modelu proti meraniam alebo webkamerám; je to oblačnosť celého stĺpca nad bunkou (tenká vysoká oblačnosť dá 100 %) a nehovorí, či je stanica nad inverziou. | §4.9 |
| 9. 12. 2026 | Krok 16 (priemerný vietor z tej istej výšky ako nárazy; chybu nahlásil majiteľ: dlaždica Turracher Höhe „56 km/h · nárazy do 49 km/h“, v grafe čiara priemeru nad nárazmi, pás bez výplne). **Príčina:** priemer bol `atHeight` z tlakových hladín – okamžitý vietor voľnej atmosféry lineárne medzi hladinou pod stanicou a nad ňou –, nárazy `wind_gusts_10m`, 10 m nad terénom bunky modelu, bez prepočtu na výšku. Surové hodnoty ICON-D2, horná stanica Turracher Höhe (2 197 m), 9. 12. 2026 21:00: 800 hPa (1 932 m) 44,5 km/h, 700 hPa (2 978 m) 89,6 km/h → vo výške stanice 55,9 km/h; `wind_gusts_10m` 48,6 km/h; `wind_speed_10m` 22,4 km/h (900 a 850 hPa ležia pod terénom modelu a rovnajú sa 10 m vetru). Jednotky boli rovnaké (km/h) a hodina tiež; pri dňoch z IFS sa navyše miešali dva produkty – nárazy z `ecmwf_ifs` 9 km, vietor hladín z `ecmwf_ifs025`, trojhodinový. **Oprava:** priemer je `wind_speed_10m` tej istej bunky, modelu a behu ako nárazy; na výšku stanice sa neprepočítava ani jedno. Nárazy ostali, lebo z nich čítajú pravidlá dňa (40 / 60 km/h) aj kalibrované krivky kvality a s nimi boli overené; prepočet nárazov nahor by zmenil ich význam uprostred sezóny a nie je ho čím overiť. Hranice 40 a 60 km/h sa naďalej vyhodnocujú z nárazov a znamenajú to isté. Časová definícia modelu ostáva: vietor je hodnota v čase údaja, náraz maximum hodiny, ktorá ním končí. **Poistka** (`meanWind` v `src/ski-core.js`): kde je 10 m vietor v odpovedi nad nárazom, priemer sa oreže na náraz; náraz sa nikdy nezvyšuje. **Kontrola** (`windOverGust`, v generátore `windCheckLine`): obe stanice každého strediska, oba deterministické modely a všetky hodiny surových odpovedí pred poistkou; výsledok je v logu každého stiahnutia. **Dôsledky:** požiadavka už nežiada `wind_speed_…hPa`, hladiny dávajú len oblak vo výške stanice; `windFrom` zaniklo; čiara priemeru má krok nárazov (`stepS`), trojhodinový krok hladín platí už len pre viditeľnosť (`sightStep`, veta pod grafom); snímka verzie 14. **Tab dňa:** nový sneh sa píše od `TAB_SNOW_MIN_CM` = 1 cm (zaokrúhlené na desatinu), pri menšom množstve rozsah teploty hore; graf a slovný opis malé množstvo ukazujú ďalej. Bez zmeny modelu prašanu a koeficientov, bez nového zdroja. *Overenie:* `npm run build && npm test` 108/108 (nový test zdroja priemeru, poistky a kontroly; vzorové dáta siedmich starších testov mali priemer nad nárazmi a sú prepísané), `npm run check:scripts`. Živé odpovede Open-Meteo z 9. 12. 2026 20:51 UTC: priemer nad nárazmi v 1 z 2 656 údajov (Bad Kleinkirchheim dole, 7. 12. 18:00 UTC, 7,7 oproti 5,8 km/h – čas štartu behu ICON-D2, zrejme dvojica z dvoch behov; neoverené). Tie isté surové odpovede starým a novým kódom, 840 hodín grafov štyroch stredísk: priemer nad nárazmi v 302 hodinách pred opravou, v žiadnej po nej; nárazy bez zmeny. Turracher Höhe: dlaždica 61 → 35 km/h pri nárazoch 61, priemer za čas prevádzky 10. 12. 40 → 11 km/h, 11. 12. 54 → 24 km/h, deň z IFS 13. 12. 37 → 7 km/h. Stránka zo živých dát v Chrome, 390 a 1280 px, večer 9. 12. a dopoludnia 10. 12.: každé stredisko a každý tab – čiara nárazov nad priemerom v každom bode, výplň pásu nakreslená, popisy „nárazy“ nad „priemer“, dlaždica s nárazom nad priemerom; tri hodiny Turracher Höhe proti surovej odpovedi (43,3 / 78,8 → 43 / 79; 20,6 / 44,3 → 21 / 44; IFS 8,2 / 26,3 → 8 / 26). Neoverené: 10 m vietor bunky proti meraniam pri staniciach; prečo dve stiahnutia deväť minút po sebe dali pre tú istú hodinu rôzne hodnoty pri rovnakom označení behu. | §4.9 |
| 9. 12. 2026 | Krok 15 (jeden graf so štyrmi tabmi dní; zadanie majiteľa, upravované po prezretí simulovanej ukážky ako 15b–15d). **Sekcia:** namiesto „Dnes“ a „Predpoveď“ jedna sekcia na stredisko – štyri taby dní (deň prevádzky a tri ďalšie; po záverečnej „Zajtra“ a tri ďalšie) a jeden graf vybraného dňa, len horná stanica. Taby sú prepínače `sk-day` spoločné pre celú stránku (hodnota je dátum), takže vybraný deň ostáva pri prepnutí strediska a funguje bez JavaScriptu; grafy všetkých dní ležia v jednej bunke mriežky a skryté sú cez `visibility`, preto má sekcia v každom tabe rovnakú výšku. **Tab:** deň, piktogram oblohy (`daySky` z hodín prevádzky) a nový sneh počas prevádzky v cm, bez snehu rozsah teploty hore; bodka pri nárazoch nad 60 km/h alebo daždi hore – všetko z tých istých hodnôt, ktoré kreslí graf. **Spoločné osi:** stupnice riadkov „Teplota“, „Vietor“ a „Zrážky“ sa počítajú zo všetkých štyroch dní strediska (`shared`); riadok slova „teraz“, veta o doline, riadok „Zrážky“ (keď aspoň jeden deň niečo padá; suchý deň má v ňom vetu) a legenda viditeľnosti držia miesto v každom tabe, takže prepnutie dňa nič neposunie. **Dva modely, nič dopočítané:** deň sa kreslí z ICON-D2, kým ten pokrýva každú jeho hodinu a z neho boli aj všetky dni pred ním; inak z hodín IFS 9 km. IFS je hodinový do 90 h od behu a potom trojhodinový, tlakové hladiny 0,25° (vietor a oblak vo výške stanice) trojhodinové od začiatku – overené v dátach 9. 12. 2026 (`steps`, `levels.stepH` v `src/config.ts`; `modelStepH`, `onStep`). Open-Meteo hodiny medzi krokmi vypĺňa; stránka ich nekreslí: hodnota je len na hodine, ktorú model sám dáva (bod na čiare), zrážky troch hodín sú jeden stĺpec v priemernej hodinovej intenzite, viditeľnosť jeden úsek na krok. Bez času behu sa IFS berie celý ako trojhodinový. Čo model nedá, je „bez údaja“. IFS dáva všetky štyri veličiny grafu; chýbajú mu len hodiny medzi krokmi. **Zrušené:** „Predpoveď“ s prepínačom 3 / 5 dní a dennými súhrnmi, nočný sneh (`nightSnow`, `snowBetween`), hodiny slnka v hodinových čiarach (`sunS`) a vysvetlivky „Ako čítať tabuľky?“. **Ostatné:** odkazy strediska späť pod menom, nadpis „Stredisko hlási“ späť; upozornenie na staré dáta až po zmene kalendárneho dňa. Snímka verzie 13 (staršia by vyplnené hodiny kreslila ako vlastné hodnoty modelu, preto sa odmieta). **15b:** hodiny späť na os pod grafom (v kroku 14d boli nad ním). **15c:** slovo „výhľad“ z tabov aj z grafu preč – deň z IFS označuje riadok pod grafom („Model ECMWF IFS 9 km, beh … – menej presný.“ a jeho krok), body na čiarach a slovný opis grafu; „Počasie teraz“ ako ploché bunky oddelené linkami, aby ako tlačidlo vyzerali len taby a odkazy; pätička je riadok „Použité dáta“, ktorý otvorí dialóg (`<dialog>`) so zdrojmi a licenciami, bez JavaScriptu je text v pätičke (`<noscript>`) – uvedenie zdrojov podľa CC BY tak ostáva na stránke na jeden klik. **15d:** trojhodinový deň má prvú hodnotu o 10:00, takže čiary teploty a vetra začínali až tam a prvá hodina vyzerala ako chýbajúce dáta. Čiara teraz vchádza do grafu od jeho okraja: je to spojnica predošlej hodnoty modelu (7:00) s hodnotou o 10:00, odrezaná okrajom grafu (`lead`, `trail` v `daySeries`, `asDrawn`) – rovnaká priamka ako medzi dvoma bodmi vnútri grafu, nie hodnota pre 9:00: bod nemá a do súhrnu na tabe, vety o doline ani slovného opisu sa nepočíta; stupnica ju pojme. Keď hodnota o 7:00 chýba, čiara začne pri prvom bode. To isté na pravom okraji a pri stredisku s prevádzkou od pol hodiny. Bez zmeny modelu prašanu, koeficientov a zdrojov. *Overenie:* `npm run build && npm test` 107/107, `npm run check:scripts`; simulovaná stránka („SIMULOVANÉ DÁTA“, surové odpovede oboch modelov, beh IFS 07:00) v Chrome: cez deň a po záverečnej × svetlý a tmavý režim × 320, 390 a 1280 px = 12 kombinácií, každé stredisko a každý tab – rovnaké osi a výška v taboch, súhrn tabu proti slovnému opisu grafu, body len v dňoch z IFS, každá čiara od ľavého po pravý okraj grafu, dialóg „Použité dáta“ (otvorenie, Esc, klik vedľa, tlačidlo), bez nálezu. Neoverené: živá stránka (čaká na plánovaný beh `ski.yml`); prípad „od 14:00 trojhodinovo“ len v testoch. | §4.9 |
| 9. 12. 2026 | Krok 14e („Dnes“ len horná stanica; zadania majiteľa po prezretí kroku 14d). **Legenda staníc** „hore / dole“ už nie je riadok pod nadpisom sekcie, ale legenda v riadku nadpisu „Teplota (°C)“ (`stationKey`) – po ďalšom zadaní len v „Predpovedi“. **Nočný sneh** v grafe „Dnes“ zrušený (značka „v noci +X cm“ aj veta v slovnom opise); „Predpoveď“ ho má naďalej. **Len horná stanica v „Dnes“ / „Zajtra“:** výška hornej stanice raz v nadpise sekcie („· hore, 2043 m“; je to predpoveď modelu pre tú výšku, nie meranie); nadpisy riadkov „Teplota (°C)“, „Vietor (km/h)“, „Zrážky (mm za hodinu)“, „Viditeľnosť“; čiara teploty dole a legenda odstránené, os Y podľa hornej stanice s vždy viditeľnou hladinou 0 °C; úsek čiary nad 0 °C vo varovnej farbe `--warn-2`, rozdelený presne v bode, kde úsečka medzi dvoma hodinami pretne nulu (`panel`, `above`); pod grafom teploty veta o doline (`valleyNote`) vo farbe `--warn-text`, len keď je dolná stanica počas prevádzky nad 0 °C – „celý deň nad nulou“ alebo hodiny, kedy, a najvyššia teplota; bublina hodiny a slovný opis grafu bez rozsahu teploty dole, opis má vetu o doline a hodiny, keď je hore nad nulou. „Počasie teraz“ a „Predpoveď“ bez zmeny. Bez zmeny modelu, koeficientov, zdrojov a snímky (verzia 12). *Overenie:* `npm run build && npm test` 104/104 (nový test: jantárový úsek od priesečníka, viac prechodov cez nulu, medzera v dátach, tri prípady vety o doline, „Zajtra“), `npm run check:scripts`; simulovaná stránka („SIMULOVANÉ DÁTA“: Bad Kleinkirchheim hore cez nulu 12:30 a 14:40 a dole stále 3 °C, Falkert hore viackrát cez nulu a dole nad nulou 11–15 h, Turracher Höhe hore aj dole pod nulou, Hochrindl skutočná predpoveď) v Chrome: 4 strediská × „Dnes“ o 11:40 a „Zajtra“ po záverečnej × svetlý a tmavý režim × 320, 390 a 1280 px = 48 prípadov, kontroly tejto zmeny bez nálezu; kontrola prekryvu textov hlási v 16 prípadoch na 320 a 390 px dotyk rámčekov popisov „priemer“ a „nárazy“ na konci čiar vetra (písmená sa neprekrývajú, kód vetra sa nemenil). |
| 9. 12. 2026 | Krok 14d (úpravy grafov; zadania majiteľa po prezretí kroku 14c, postupne v jednom dni). **Hodiny hore:** graf „Dnes“ má hodiny v riadku nad grafom (`HOURS_ROW_H`), slovo „teraz“ pod nimi nad svojou čiarou, spodná os zrušená; „Predpoveď“ má os naďalej pod každým riadkom. **Sneh v cm:** majiteľ: „lyžiar si pod mm nič nepredstaví“ – čísla snehu (nočný sneh, súčty súhrnných dní, dlaždica „Obloha a zrážky“, slovný opis grafu, vysvetlivky) sú späť v centimetroch nového snehu, spoločná stupnica riadku „Zrážky“ ostáva v mm vody; bublina hodiny píše oboje. **Farby:** sneh biely stĺpec s obrysom (`--snow`, `--snow-edge`), dážď svetlomodrý – voľba majiteľa namiesto zeleného snehu z kroku 14c (medzitým skúšaný svetlomodrý sneh a zelenomodrý dážď). **Šírka:** „Dnes“ už nie je obmedzené na 640 px (`DAY_MAX_PX` zrušené) a „Predpoveď“ zo samých súhrnných dní si delí celú šírku (predtým najviac 120 jednotiek na deň). **Riadok dňa nad „Dnes“ zrušený:** najprv prerobený na dlaždice kľúč – hodnota pod nadpisom s prašanom do rána v cm („okolo“ medián, „až“ 90. percentil), po prezretí ho majiteľ vyhodil celý (`dayHead`, `powderNote` odstránené); šanca na prašan ostáva v riadku POWDER pod menom strediska. Bez zmeny modelu, koeficientov, zdrojov a snímky (verzia 12). *Overenie:* `npm run build && npm test` 103/103, `npm run check:scripts`; simulovaná stránka (surové hodiny oboch modelov zmenené, nápis „SIMULOVANÉ DÁTA“) v Chrome pri 320, 390 a 1280 px, svetlý aj tmavý režim, cez deň aj po záverečnej – hodiny sa neprekrývajú s „teraz“ ani s nadpisom riadku; farby snehu a dažďa validátorom (OKLab ΔE pri poruche farbocitu 27 svetlý, 25 tmavý režim; biela výplň má na bielom pozadí kontrast 1 : 1, preto obrys a legenda). |
| 9. 12. 2026 | Krok 14c (graf „Zrážky“ v mm; zadanie majiteľa po prezretí kroku 14b, v dvoch krokoch). **Najprv** riadky „Nový sneh hore (cm za hodinu)“ a „Dážď hore (mm za hodinu)“ spojené do jedného riadku „Zrážky“: sneh zelený, dážď modrý (majiteľ si zvolil farby; vymenené za doterajšie svetlomodrý sneh a zelenomodrý dážď, overené validátorom farieb pre poruchy farbocitu vo svetlom aj tmavom režime), legenda pri nadpise len pre to, čo padá. **Potom** majiteľ chcel sneh a zrážky na jednej stupnici v mm a zmenu na všetkých miestach: stĺpce snehu sú milimetre zrážok snehových hodín, súčty súhrnných dní, nočná značka („v noci +X mm“, v bubline „X mm zrážok“), riadok dňa nad „Dnes“ („sneh X mm“), dlaždica „Obloha a zrážky“ („X mm za hodinu“), bubliny hodín a dní, text pre čítačky a „Ako čítať tabuľky?“ (s prevodom 1 mm ≈ 0,7 cm a prahom hustého sneženia prepočítaným na mm). V cm ostala výška snehu zo strediska a POWDER ALERT (model je kalibrovaný na 15 cm nového snehu); koeficienty ani snímka (v12) sa nemenili, nič nové sa nesťahuje. **Drobnosti:** legendy riadkov v posúvanom grafe sa zarovnávajú k jeho viditeľnej časti (na telefóne pri 5 dňoch bola legenda viditeľnosti z kroku 14b orezaná); odhad šírky legendy počíta „m“, „w“ a koncové „ď“, „ť“, „ľ“ širšie (legenda „dážď“ prečnievala cez okraj). **Overenie:** 103/103 testov (prepísané na mm: stĺpce a ich farby, legenda, súčty súhrnov, nočné značky, riadok dňa, dlaždica, bubliny, text pre čítačky); prehliadač na simulovaných vstupoch s nápisom „SIMULOVANÉ DÁTA“ (deň so snehom a potom dažďom, súhrnný deň s oboma, sneh v noci) cez deň aj po záverečnej, 320, 390 a 1280 px, svetlý aj tmavý režim – 72 kontrol bez chyby: riadok dňa, súhrny a nočné značky v mm sedia so samostatne počítaným súčtom zrážok snehových hodín, bez prekrytých a orezaných textov. | §4.9 |
| 9. 12. 2026 | Krok 14b („Dnes“ a „Predpoveď“; zadanie majiteľa po prezretí kroku 14, plán schválil). **Poradie bloku:** meno; POWDER ALERT a poznámka „mimo sezóny“, keď sú; tabuľka hlásenia strediska bez nadpisu „Stredisko hlási“ vedľa „Počasie teraz“ (na úzkom displeji pod sebou); „Dnes“; „Predpoveď“; odkazy ako tlačidlá na konci bloku, teda tesne nad „Ako čítať tabuľky?“. **„Dnes“:** nadpis s dátumom, po záverečnej „Zajtra“ (deň podľa `liftDayAt`, ako doteraz); nie je to prepínač, len graf jedného dňa a nad ním riadok dňa (obloha, teplota hore od–do, nový sneh, najsilnejší náraz, slnko; dážď a šanca na prašan, keď sú) – bez mena dňa, ktoré je v nadpise. Riadky „Prevádzka 9:00 – 16:00“, „Nočný sneh hore …“ a „Graf a nočný sneh: Model …“ odišli: sneh noci pred dňom, kým noc neskončila, je značka „v noci +X cm“ na ľavom okraji riadku snehu (pri nule žiadna, pri chýbajúcej hodine „v noci –“); model dňa je v „Ako čítať tabuľky?“. **„Predpoveď“:** prepínač 3 dni / 5 dní (predvolené 3) na dni po dni z „Dnes“ – dnešok nie a po záverečnej ani zajtrajšok, takže žiadny deň nie je na stránke dvakrát a rozdiel dvoch modelov pre ten istý deň (krok 13c) nenastane. Rozloženie podľa meteogramu ALADIN, ktorý majiteľ poslal ako vzor (len rozloženie, grafika ostáva naša): hlavičky nad dňami nie sú, pod každým riadkom je časová os – hodiny a pod nimi deň a dátum („Zajtra 10. 12.“, „Pi 11. 12.“ alebo len „11. 12.“, čo sa zmestí); súhrnný deň má na osi namiesto hodín „výhľad“. V predpovedi tým zmizli obloha slovom, hodiny slnka, najsilnejší náraz ako číslo dňa a šanca na prašan po dňoch (POWDER ALERT pod menom ostáva); majiteľ o tom vie z plánu. Nočný sneh ako značka medzi dňami a na začiatku prvého dňa; značky sa kladú zľava doprava a skrátia sa („v noci +X cm“ → „noc +X cm“ → „+X cm“), aby sa neprekryli. Pod predpoveďou veta, ktoré dni sú z ktorého modelu. **Dáta:** hodinové čiary (`liftHourly`) siahajú v oboch horizontoch po koniec dňa po poslednom dni, aby mal piaty deň predpovede hodiny IFS – tie už v odpovedi boli, nič nové sa nesťahuje, log sezóny sa nemení; snímka ostáva verzie 12 (ešte nevyšla). Pri dnešných dátach (stiahnuté 9. 12. 2026 14:57): cez deň „Dnes“ 9. 12., predpoveď 3 dni = 10. 12. po hodinách, 11.–12. 12. súhrny, 5 dní = navyše 13.–14. 12.; po záverečnej „Zajtra“ 10. 12. a predpoveď 11.–13. 12. (5 dní len 11.–14. 12., kým sa stránka neobnoví) samé súhrny. **Šírka:** riadok samých súhrnov sa v úzkom okne posúva vnútri grafu, namiesto aby stĺpce klesli pod 64 jednotiek (na 320 px sa inak prekrývali nočné značky). **Overenie:** 103/103 testov (poradie bloku, dni predpovede cez deň a po záverečnej, os pod každým riadkom s menom dňa a „výhľad“, žiadne hlavičky v predpovedi, riadok dňa pri „Dnes“ proti `liftDay`, nočné značky vrátane „v noci –“, úzky graf 266 px, ktorý so starým rozložením značiek padá); prehliadač: skutočné dáta počas prevádzky (čas posunutý o 400 minút späť) aj po záverečnej a simulované vstupy s nápisom „SIMULOVANÉ DÁTA“, všetky štyri strediská × „Dnes“ / 3 / 5 × 320, 390 a 1280 px, svetlý aj tmavý režim – 144 kontrol bez chyby: riadok dňa sedí s nezávislým výpočtom z hodinových čiar, dni predpovede s nezávislým pravidlom, čísla súhrnov a nočné značky so súčtom hodín, bez prekrytých textov a bez pretečenia stránky. | §4.9 |
| 9. 12. 2026 | Krok 14 (jeden stĺpec a graf s prepínačom; zadanie majiteľa). **Rozloženie:** blok strediska je jeden stĺpec – meno, rad tlačidiel (snehová správa, webkamera, lavínová správa, mapa lanoviek), „Stredisko hlási“ a „Počasie teraz“ vedľa seba na širokej obrazovke a pod sebou na úzkej, pod nimi graf cez celú šírku. Sekcie „Počas prevádzky“, „Predpoveď“ a rozbaľovací hodinový priebeh na 5 dní sú zlúčené do **jedného grafu s prepínačom Dnes / 3 dni / 5 dní** (predvolené 3, bez JavaScriptu prepínačmi radio). Dni stoja vedľa seba len na čas prevádzky (noc sa nekreslí), riadky majú spoločnú stupnicu cez všetky dni; nad každým dňom hlavička (deň a dátum, obloha, teplota hore od–do, nový sneh počas prevádzky, najsilnejší náraz, hodiny slnka; dážď a šanca na prašan, keď sú). **Hodinové a súhrnné dni:** po hodinách len deň, ktorý celý pokrývajú hodinové čiary ICON-D2 (`liftDay(...).complete` – teplota hore a dole, náraz a zrážky v každej značke od otvorenia po záverečnú) a pred ktorým boli po hodinách aj všetky predošlé; ďalšie dni sú **denné súhrny** z hodinových čiar IFS (`liftHourly` v horizonte `short`) s tým istým výpočtom `liftDay` – hranica sa teda číta z dát, nie z pevného počtu dní. ICON-D2 siaha na Open-Meteo asi 48 h, preto sú pri dnešných dátach (9. 12. 2026, 14:57) hodinové dnes 9. 12. a zajtra 10. 12., súhrny 11.–13. 12.; zadanie počítalo so súhrnmi „typicky pre 4. a 5. deň“ – tretí deň po hodinách z IFS by miešal dva modely v jednom riadku, necháva sa na rozhodnutie majiteľa. Súhrn je užší a tlmený, s nápisom „výhľad“: teplota ako zvislý pásik od–do s číslami (hore aj dole), vietor ako stĺpec po najsilnejší priemerný vietor a svetlejšie predĺženie po najsilnejší náraz v tých istých pásmach 40 / 60 km/h, sneh a dážď stĺpec so súčtom, bez viditeľnosti. Pod grafom veta, ktoré dni sú z ktorého modelu a že súhrny sú menej presný výhľad. **Nočný sneh:** pri „Dnes“ riadok „Nočný sneh hore“ ako doteraz, pri viacerých dňoch značka „v noci +X cm“ medzi dňami (súčet hodín od záverečnej po otvorenie, `nightSnow`, z modelu nasledujúceho dňa, kým má celú noc), pri nule žiadna. **Preč:** stred (stredná stanica sa už nesťahuje, `mid` zmizol z konfigurácie), pokrývka modelu, tabuľka troch výšok (`levels` dní, `hourly` stredísk, `snow24Cm` a `depthCm` v „teraz“), „nový sneh“ a „dážď“ v legende nad grafom; obloha a slnko sú v hlavičke dňa. **Drobnosti:** čísla hraníc vetra na osi, ich význam v legende riadku (okraj pásu nárazov ich už nepreškrtne); dlaždice „teraz“ s jantárovým pozadím nad hranicou (Hore aj Dole nad 0 °C, nárazy nad 40 km/h, dážď hore, zlá viditeľnosť); riadky snehu a dažďa asi o tretinu nižšie. **Šírka:** graf sa kreslí na šírku, ktorú mu dáva okno (`view.width`, prekreslí sa pri zmene veľkosti; bez JavaScriptu 360 px): na úzkom displeji sa 3 dni zmestia, os má len otvorenie a záverečnú a úzke úseky pásika viditeľnosti sú bez slov (slovo ostáva v `<title>` a `aria-label`); 5 dní sa posúva vnútri grafu; „Dnes“ má na širokej obrazovke najviac 640 px. Snímka v12. **Overenie:** 103/103 testov (hranica hodinových a súhrnných dní aj s dierou v dátach, hlavičky proti `liftDay`, nočná značka proti súčtu hodín, súhrny s tými istými pásmami vetra, po záverečnej, úzka a široká šírka, `aria-label`); prehliadač: všetky štyri strediská × Dnes / 3 / 5 × 320, 390 a 1280 px, svetlý aj tmavý režim, skutočné dáta (aj posunuté za záverečnú) a simulované vstupy s nápisom „SIMULOVANÉ DÁTA“ – bez pretečenia a prekrytých textov; čísla v hlavičkách a nočné značky sedia s nezávislým súčtom hodinových čiar; 5 dní sa posúva len v grafe. | §4.9 |
| 9. 12. 2026 | Krok 13c (farby a vietor v grafoch; zadanie majiteľa po prezretí lokálnej ukážky 13b). **Sneh (bod 0):** nesúlad „4 cm v grafe Bad Kleinkirchheim 9–13 h, v Predpovedi 0 cm“ spôsobila lokálna ukážka kroku 13b – vymyslené zrážky som zapísal len do hodinových čiar grafu, nie do Predpovede ani do vstupov modelu; v skutočných dátach z 9. 12. 2026 (14:12) sedí pre všetky štyri strediská graf (súčet hodín prevádzky), „cez deň“ v dnešnom riadku Predpovede (ten istý model ICON-D2, to isté pravidlo 1 °C a 0,7 cm na mm) a nočný sneh (`nightSnow` sčíta tie isté `liftHourly.snowCm` ako stĺpce grafu). Skutočný rozdiel zdrojov: po záverečnej grafy a nočný sneh ukazujú zajtrajšok z ICON-D2, kým riadok zajtrajška v Predpovedi je z IFS (napr. Turracher Höhe nočný sneh 2,7 cm, IFS „nový sneh“ 4,3 cm, navyše iné okno 9:00–9:00) – trvá to len do obnovy stránky, potom je zajtrajšok prvým dňom a oboje z ICON-D2. Rozhodnutie: modely nezjednocujeme (Predpoveď sa nemení), pod grafmi je model a v tom prípade veta, že deň v Predpovedi je z iného modelu. Lokálne ukážky odteraz menia vstupy modelu a prepočítajú celú snímku, a nesú nápis „simulované dáta“. **Vietor:** priemerný vietor vo výške stanice je hlavná čiara (2 px), nárazy svetlomodrý polopriehľadný pás od nej nahor s tenkým okrajom; časť pásu nad `gustFairKmh` jantárová, nad `gustBadKmh` oranžová (`bandZones`, presné rohy v priesečníkoch); kde je náraz pod priemerom (náraz je z 10 m bunky), pás je prázdny. Význam hraníc je z pravidiel hodnotenia dňa v `config.ts` (nad 40 km/h „veterno“, nad 60 km/h „lanovky môžu stáť“) – v texte „Ako čítať“ predtým nebol, doplnený s poznámkou, že nejde o predpis strediska. **Farby:** „dole“ slivková #934a85 / tmavý režim #a95f9b namiesto oranžovej – od modrej hore ΔE (OKLab ×100) 13,2 / 12,4 pri simulovaných poruchách farbocitu a 19,4 / 18,7 pri bežnom videní (validátor palety; čistá fialová #6a4ce2 mala pri deuteranopii 4,4, preto nie); nový sneh #6aabf1 (o stupeň svetlejší než čiary), dážď ostáva zelenomodrý, pri snehu aj daždi v jeden deň legenda. Jantárová a oranžová len na varovanie (nárazy, zhoršená a zlá viditeľnosť, dlaždica „Dole“ nad nulou); všetky ako CSS premenné na jednom mieste, päťdňový priebeh ich používa tiež (sneh, „dole“, výplň nad hranicami vetra). **Pásik:** čiara „teraz“ ide pod slovom (podložka vo farbe úseku), každý úsek má `<title>` s hodinami, úrovňou a dôvodom; prúžky hodín končia nad pásikom, aby ukázanie na úsek dalo jeho tooltip. „Bez údaja“ o 16:00 v ukážke bola zámerne vynechaná hodina ukážky; v skutočných dátach má 16:00 hodnotu. Overenie: 103/103 testov (rohy pásiem nad 40 a 60 km/h ručne prepočítané, prázdny pás pod priemerom, medzera, legenda, poznámka o modeli, tooltipy úsekov, poradie čiary a slova); prehliadač: skutočné dáta teraz a po záverečnej (Falkert zajtra náraz 67 km/h o 9:00 → oranžová), simulácia Bad Kleinkirchheim (nárazy do 66 km/h, sneh hore, dážď hore aj dole) na 390, 320 a 1280 px, svetlý aj tmavý režim, bez pretečenia a bez prekrytých textov; ukázanie na každý úsek pásika dá jeho tooltip. | §4.9 |
| 9. 12. 2026 | Krok 13b (pásik viditeľnosti; majiteľ chcel predpokladanú viditeľnosť ako graf a schválil plán s tým, že ho najprv uvidí lokálne): pod grafmi „Počas prevádzky“ pásik „Viditeľnosť hore“ po hodinách – to isté pravidlo ako dlaždica: `visibilityOf` (jedna hodina), z ktorej číta aj `visibilityAt`, takže sa pásik a dlaždica nemôžu rozísť. Žiadny nový zdroj: `liftHourly` nesie navyše `topInCloud` (z `levelHour`) a `visibilityM` (IFS z bunky hornej stanice pri tých istých značkách, `addVisibility`); snímka verzie 11. Forma: úrovne, nie krivka v km – IFS dáva jednu hodnotu na 9 km a nevidí oblak pri stanici, krivka by tvrdila presnosť, ktorú nemáme; kilometre sú len v bubline hodiny. Hodiny jednej úrovne tvoria úsek so slovom (s dôvodom, keď ho majú všetky jeho hodiny a zmestí sa); keď sa slovo do niektorého úseku nezmestí, sú odtiene pomenované v riadku nadpisu (aj prázdny úsek); hodina bez úrovne je prázdny čiarkovaný úsek, nikdy „dobrá“. Políčko hodiny siaha od pol do pol (ako bublina hodiny a „najbližšia hodina“ dlaždice); stĺpce snehu patria hodine, ktorá značkou končí, preto sú voči pásiku posunuté o pol hodiny. Odtiene: dobrá neutrálna, zhoršená a zlá jeden jantárový tón tmavnúci so stupňom; text na nich má kontrast aspoň 5,8 vo svetlom aj tmavom režime. Overenie: testy (pravidlo, zhoda pásika s dlaždicou v každej hodine „teraz“ s oblakom aj bez neho, polohy a šírky úsekov, slová a legenda, bublina, staršia snímka bez nových polí → prázdny úsek, vypnutá konfigurácia → bez pásika), 101/101; náhľad so živými dátami 9. 12. 2026 (Bad Kleinkirchheim „zhoršená · v okolí opar“ 9–12 h, potom dobrá; Falkert a Turracher Höhe polhodina zhoršenej o 9:00 bez slova → legenda) a so syntetickými dátami (sneženie, hodina v oblaku, chýbajúca hodina) na 390 px, 320 px, 1280 px a v tmavom režime, bez pretečenia do strany. | §4.9 |
| 9. 12. 2026 | Krok 13 (viditeľnosť, plán schválil majiteľ, dlaždicu umiestnil medzi „Obloha a zrážky“ a lavínový stupeň): dlaždica „Viditeľnosť hore“ v riadku „teraz“, slovami dobrá / zhoršená / zlá s dôvodom, nie metre. Dáta: ICON-D2 na Open-Meteo viditeľnosť nemá (null, overené 9. 12. 2026), ECMWF IFS 9 km áno – požiadavka IFS (horizont „short“) sa pýta navyše na `visibility` (m); ten istý zdroj a licencia. IFS dáva jednu hodnotu pre bunku 9 km bez ohľadu na výšku stanice (overené: horné stanice Falkertu a Turracher Höhe majú rovnaké hodnoty), preto má prednosť oblak vo výške stanice z tlakových hladín ICON-D2 (`inCloud`, to isté `inCloudPct` 80 % ako pri „hmle“, ale aj v hodine so zrážkami). Pravidlo `visibilityAt`: zlá v oblaku, pri snežení aspoň 0,7 cm za hodinu (1 mm vody) alebo pri IFS pod 1 km; zhoršená pri slabšom snežení (mokrá hodina podľa `precipMinMm`) alebo pri IFS pod 5 km; dobrá len keď sú známe všetky vstupy. 1 a 5 km sú meteorologické hranice hmly a dymna; prahy sú voľby zobrazenia (`weather.visibility`), proti meraniam neoverené. Dážď hodnotu neznižuje (to nesie číslo IFS). Snímka verzie 10. Overenie: 52 hodín `visibilityM` v snímke = priama požiadavka na Open-Meteo pri výške horných staníc, 0 rozdielov. | §4.9 |
| 9. 12. 2026 | Krok 12c (rozhranie, doladenie sekcie „Počasie“ po pripomienkach majiteľa k 12b): (1) dve čiary vetra mali rovnakú modrú a legenda „priemerný vietor (plná čiara: nárazy)“ sa čítala ťažko – čiary sú pomenované na pravom konci („nárazy“, „priemer“; grafy na to majú vpravo okraj 42 jednotiek), legenda ostala len pre hore / dole; (2) prázdny graf zrážok zaberal miesto kvôli nápisu „bez zrážok“ – graf sa kreslí, len keď za čas prevádzky padne aspoň 0,05 (to, čo sa zaokrúhli na 0,1), inak je pod grafmi veta „Zrážky hore počas prevádzky: žiadne“ (pri chýbajúcej hodine „bez údaja“); (3) jednotky: sneh sa kreslí v cm nového snehu (`liftHourly.snowCm`, pravidlo 0,7 cm na mm), dážď v mm – dve veličiny, preto dva grafy, nikdy dve jednotky na jednej osi; aj riadok „teraz“ píše sneženie v cm snehu za hodinu; (4) lavínový stupeň bol na stránke dvakrát (dlaždica a veta pod riadkom) – veta zanikla, tendencia, oblasť a poznámka „správa na …, platí do …“ sú v dlaždici; tým zo stránky odišlo slovné rozpísanie stupňov po výškových hraniciach („nad 1800 m“), ostáva „hore N · dole M“ a odkaz na správu; (5) popis „teraz“ je nad prvým grafom, čiara končí na osi grafu a nezasahuje do popisov hodín; (6) obrázky webkamier vypnuté v konfigurácii (`webcams.enabled: false`) – majiteľ ich zo stránky vyradil, ľavý stĺpec bol s nimi výrazne dlhší než pravý; kód, testy a súhlas poskytovateľa (§4.11) ostávajú, odkaz „Webkamera“ pri stredisku tiež. Formát snímky sa nemenil (verzia 9). | §4.9, §4.11 |
| 9. 12. 2026 | Krok 12b (rozhranie, sekcia „Počasie“): majiteľ zadal prerobiť sekciu tak, aby lyžiar na jeden pohľad videl počasie počas prevádzky – tabuľka dole / stred / hore × 6 veličín bola príliš podrobná a bunky sa opakovali. Namiesto nej riadok hodnôt „teraz“ (teplota hore a dole, dole zvýraznená nad 0 °C; vietor a nárazy hore; obloha a zrážky ako jedna hodnota z hornej stanice s poznámkou „dole dážď“; lavínový stupeň ako jeden odznak, po výškach len keď sa líšia) a tri grafy po hodinách na čas prevádzky (teplota, vietor s hranicami 40 a 60 km/h, zrážky ako sneh / dážď) s čiarou „teraz“. Čas prevádzky sa berie pre každé stredisko funkciou `liftHoursOf` (vlastné `liftHours` strediska → spoločné hodiny z konfigurácie → 8:00–17:00); samostatné hodiny stredísk v dátach nie sú, všetky štyri majú 9:00–16:00. Po záverečnej grafy ukazujú zajtrajšok. Sneženie mimo prevádzky dopĺňa „nočný sneh“ (súčet hore od záverečnej po otvorenie). Nové hodinové čiary `liftHourly` v snímke (verzia 9), z ICON-D2. V 5-dňovom hodinovom priebehu je noc na osi zúžená (hodina prevádzky 4× širšia). Zistené pri overení: priemerný vietor vo výške stanice (tlakové hladiny) býva vyšší než nárazy (10 m nad terénom bunky) – graf ukazuje obe tak, ako sú, vysvetlivka to hovorí. Opravená chyba z kroku 11b: trieda `sk-grid` patrila obalu stredísk aj čiaram mriežky grafu, takže texty grafov dedili obrys a vyzerali vyblednuto. Viditeľnosť (dobrá / zhoršená / zlá) je dohodnutá ako ďalší krok, README „Otvorené“. | §4.9 |
| 9. 12. 2026 | Krok 12a (rozhranie, záložky): majiteľ chcel, aby tlačidlá stredísk fungovali ako záložky a bolo vidno len jedno stredisko; riešené prepínačmi (radio) pred blokmi a pravidlami štýlu pre každé stredisko, takže to funguje aj bez JavaScriptu a šípkami na klávesnici; otvorená záložka prežije obnovu dát a prehliadač si ju pamätá v `localStorage` (nikam sa neposiela); na širokej obrazovke má blok dva stĺpce (prítomnosť / predpoveď), lebo jeden blok na celú šírku bol riedky; riadok so zdrojmi modelov a veta „predpoveď modelu, nie meranie“ nad strediskami na pokyn majiteľa odišli – behy modelov a čas lavínovej správy sú v „Ako čítať tabuľky?“ pri modeloch, že ide o model, hovorí nadpis „Teraz“ a vysvetlivky, a chýbajúca lavínová správa sa hlási vetou pri každom stredisku. „Stredisko hlási“ je na pokyn majiteľa prvá časť bloku, pred „Teraz“ – je to jediná časť, ktorá nie je predpoveď. Tabuľka „Teraz“ sa volá „Počasie“ a prišla o riadky „Nový sneh za 24 h“ a „Sneh podľa modelu“: 9–23 cm prírodného snehu z modelu vedľa 80 / 40 cm zo snehovej správy strediska pôsobilo ako protirečenie (model nepozná technický sneh ani úpravu zjazdoviek); snímka obe hodnoty nesie ďalej, „pokrývka“ v predpovedi ostala. Riadok „Zdroj: … naposledy zmenené …“ pod hlásením strediska majiteľ vyhodil – zdroje sú s odkazom v pätičke a vo vysvetlivkách, odkaz na mapu strediska (intermaps) je medzi odkazmi strediska. Čas poslednej zmeny hlásenia tým zo stránky zmizol, hoci ho žiadosti o súhlas (intermaps, Kärnten Werbung) opisovali; staré hlásenie strediska, ktoré ešte neotvorilo, sa už od čerstvého nedá rozoznať – majiteľ o tom vie. Pri skúške v prehliadači sa našla chyba z 11b: klik na „5 dní“ posunul stránku na začiatok (prehliadač skroloval k skrytému prepínaču) – prepínače sú teraz pripnuté k rohu okna. Na výpočet, snímku ani log to nemá vplyv | Fable (zadanie majiteľa 9. 12.) |
| 9. 12. 2026 | Krok 11 (nové rozhranie): pri každom stredisku počasie dole / v strede / hore (teplota, obloha, zrážky, výška snehu, vietor, lavínový stupeň) teraz a na 3 a 5 dní, k tomu predpokladaný nový sneh, otvorené lanovky a zjazdovky, snehová správa a webkamera. Rozhodnutia: z doterajšieho obsahu ostáva na stránke len POWDER ALERT (pruhy dobré / ujde / zlé a 10-dňový výhľad zo stránky preč, výpočet a log bežia ďalej); predpoveď ako tabuľka s dňami v riadkoch; webkamery ako obrázky, kde to prevádzkovateľ povoľuje (foto-webcam.eu), inak odkaz; zdroj prevádzky stredísk zatiaľ nerozhodnutý (Bergfex sa automaticky čítať nedá, §4.9) | majiteľ |
| 9. 12. 2026 | Kärnten Werbung (Stabsstelle Brand-Management) e-mailom súhlasil s použitím výšky snehu a dátumu posledného sneženia z prehľadu snehových správ tak, ako ich žiadosť opísala (tri strediská, zdroj s odkazom, generátor trikrát denne). Ponúkol aj voľne použiteľné widgety (kaernten.at/b2b/service-mehr/apps-widgets/): panorámy 360°, teploty jazier, hodiny slnka, ÖBB, KI-Concierge – snehovú správu medzi nimi nie je, stránka ich nepoužije. Odpoveď intermaps ešte neprišla | majiteľ |
| 9. 12. 2026 | Krok 11e (upratanie): otvorená stránka pri obnove nesťahuje 10-dňový ansámbel (2,3 MB), ktorý sa od 11b nekreslí – horizont `long` má `logOnly` a snímka z prehliadača ho nemá; generátor ho sťahuje ďalej, lebo log sezóny z neho berie podiely aj členov; hodinový graf ostáva (rozhodnutie majiteľa); verdikty dňa, podiely a brána pokrývky ostávajú v snímke kvôli logu, hoci ich stránka nekreslí; §4.6–4.8 dostali poznámku, čo z nich už neplatí pre zobrazenie | majiteľ (graf), Fable |
| 9. 12. 2026 | Krok 11d (webkamery): obrázky tam, kde to prevádzkovateľ povoľuje (rozhodnutie majiteľa z 9. 12.) – dve kamery foto-webcam.eu na stredisko, jedna vysoko a jedna nízko: Bad Kleinkirchheim `kaiserburg` a `kaiserburg-tal`, Falkert `falkert-nord` a `falkert`, Turracher Höhe `turrach-ost` a `turrach-west`; Hochrindl (PanoCloud) a Kornock (feratel) vloženie nepovoľujú, ostáva odkaz na webkamery strediska; na úzkej obrazovke sú obrázky pod sebou v plnej šírke, na širšej vedľa seba; výber kamier a popisy sú voľba zobrazenia | majiteľ (obrázky áno), Fable (výber kamier) |
| 9. 12. 2026 | Krok 11c (hlásenia stredísk): majiteľ vybral intermaps (lanovky a zjazdovky) a prehľad snehových správ Kärnten Werbung (výška snehu) so zdrojom uvedeným na stránke; žiadosti o súhlas obom pošle majiteľ. Bergfex sa nepoužije (ochrana proti robotom sa neobchádza). Rátajú sa všetky položky mapy (aj vleky, pásy a lyžiarske trasy), stav „neznámy“ nie je „zatvorené“; hlásenie sa ukazuje vždy s časom poslednej zmeny a neskrýva sa podľa veku, lebo čas je čas zmeny, nie potvrdenia; prehliadač číta len intermaps (CORS), snehovú správu len generátor; kilometre zjazdoviek sa neukazujú (dĺžky v mape chýbajú); značka „v prevádzke / mimo prevádzky“ z prehľadu sa nepreberá (význam neoverený) | majiteľ (zdroj), Fable (zobrazenie) |
| 9. 12. 2026 | Krok 11b (rozhranie): blok na stredisko – „Teraz“ (riadky veličiny, stĺpce dole / stred / hore) a predpoveď s dňami v riadkoch, prepínač 3 / 5 dní bez JavaScriptu; prvý deň z ICON-D2, ďalšie z IFS; POWDER ALERT ostáva (značka pri dni a veta nad tabuľkami), šanca pod prahom značky len číslom od 5 %; pruhy, „Bez snehu“ a 10-dňový výhľad sa nekreslia, výpočet a log bežia ďalej; mokrá hodina zdvihnutá z 0,1 na 0,2 mm (dve hodiny po 0,1 mm nazývali deň „prší“) a zrážky cez deň sa v bunke píšu od 0,5 mm – obe sú voľby zobrazenia, nie koeficienty modelu, log ich neobsahuje; lavínový riadok nezávisí od toho, či prišlo počasie pre danú výšku; hodinový graf ostal (rozbaľovací), majiteľ rozhodne, či ho chce | Fable (rozloženie vybral majiteľ 9. 12.) |
| 9. 12. 2026 | Krok 11a (dáta): tretia, stredná stanica strediska (skutočná medzistanica, inak stred trate hlavného vleku); horizont `short` 5 dní (IFS, zákon prašanu platí do 131 h); vietor a „v oblaku“ vo výške stanice z tlakových hladín (ICON-D2 vlastné, IFS z produktu 0,25°) – neoverený odhad; prahy oblohy (mokrá hodina od 0,1 mm, v oblaku od 80 %, deň po zrážkach od 2 mokrých hodín, po oblaku od 4) a hranica lesa 1 900 m sú voľby zobrazenia; výška snehu po staniciach z ICON-D2, v IFS kotvená ako pokrývka (§4.7); „teraz“ je hodina modelu, nie meranie (živá stanica pri strediskách nie je); snímka v7; stránka sa v tomto kroku nemení okrem piatich dní v tabuľke | Fable (plán schválený odpoveďami majiteľa 9. 12.) |
| 24. 10. 2026 | Krok 10d (čísla): BSS brány pokrývky sa počíta proti klimatológii radu a mesiaca z jeho dlhého záznamu od 1998/99 bez testovanej sezóny (krátke rady z dlhého ručného radu na tom istom mieste alebo blízkej stanice, ako pri modeli prašanu), CI so 60-dňovými blokmi, sezóna s menej ako 30 dňami dvojíc vypadne → ICON-D2 0,31 (0,17–0,43) namiesto 0,46, IFS fakticky 1 zima a aj v rámci vzorky −0,50; hodnotenie po staniciach zo spoločnej krivky. Backtest prepočítaný na úplnom archíve ICON-D2 a so záporným ΔHS orezaným na 0 ako v modeli: ICON-D2 pri 0 h 0,27 namiesto 0,36, MAE a bias všetkých riadkov nižšie, údajné nadhodnotenie IFS +1,0 cm/deň v 1 400–1 900 m bol artefakt. Krivky na stránke a koeficienty sa nemenia; text stránky „15 staníc“. Rok 1998/99, 60 dní a 30 dní sú voľby | majiteľ (áno 23. 10.), Claude |
| 23. 10. 2026 | Krok 10c (CI): `actions/checkout` a `actions/setup-node` v7 (Node 24 natívne), limit behu 20 min; čerstvé načítanie mimo mesiacov cronu (november až apríl, `LOG_MONTHS` v `src/ski.ts`, test drží zhodu s `ski.yml`) zapíše riadok logu do dočasného priečinka systému namiesto `data/prospective/`, aby ručný beh v októbri neprimiešal riadok do sezóny; `SKI_LOG_DIR` platí vždy. Skúšobný beh cez `gh workflow run` | majiteľ (áno 23. 10.), Claude |
| 23. 10. 2026 | Krok 10b (stránka a log): včerajšia lavínová správa len kým platí, prepadnutá sa nekreslí; otvorená stránka kontroluje každú minútu a pri návrate na kartu, či sú dáta staršie ako 60 min, či sa zmenil najbližší lyžiarsky deň alebo skončila platnosť lavínovej správy (generátor to isté s 20 min); po polnoci prekreslí relatívne časy; sťahovanie v prehliadači má limit 45 s a po neúspešnej obnove čaká 10 min; generátor opakuje chybové odpovede Open-Meteo pod HTTP 200 a pri 429 čaká aspoň 60 s; nečitateľná odpoveď pre stanice zahodí len stanice horizontu (`stationsError`), nie riadok logu; podiely ansámblu so súčtom 100 ako pri deterministických dňoch; testy zhody pre pokrývku a `snowTemp`. Prahy 45 s, 10 min a 60 s sú voľby, nie merania | majiteľ (áno 23. 10.), Claude |
| 23. 10. 2026 | Krok 10 (review repozitára): dokumentácia = README.md ako vstupný bod (TODO.md zlúčené doň) + METODIKA.md s podrobnosťami; opravy z review v poradí 10a dokumentácia, 10b stránka a log, 10c CI, 10d čísla, každý krok jeden commit; odvodené čísla zo staníc LWD v `data/` ostávajú, majiteľ požiadal LWD o súhlas s ich použitím. Review našlo nadsadený BSS brány pokrývky (§4.7, §5.5) a riadky ICON-D2 v backteste z neúplného archívu (§5.1) – prepočet v 10d | majiteľ (voľby 23. 10.), Claude |
| 16. 10. 2026 | Krok 9: lavínový stupeň na karte najbližšieho dňa zo správy LWD Kärnten v systéme Euregia (CAAML v6 na static.avalanche.report, CC BY 4.0 podľa Open Data avalanche.report – súhlas LWD netreba, žiadosť majiteľa ostáva pre staničné súbory); región = mikroregión EAWS hornej stanice (Turracher Höhe korutánsky, dolná stanica v Štajersku ignorovaná); zobrazenie stupeň + výška + denný chod + tendencia, bez nemeckého textu (voľba majiteľa z troch); správa na deň lanoviek, inak včerajšia, nič staršie; 404 = bez správy; len karta, nie tabuľky; snímka v6 | majiteľ (žiadosť LWD odoslaná, plán a zobrazenie schválené 16. 10.), Fable |
| 16. 10. 2026 | Krok 8: deň sa hodnotí len s pokrývkou – brána z modelovej výšky snehu ICON-D2 (overená, 4 zimy, 17 staníc), IFS 9 km ako brána zamietnutý (2 zimy, biasy oboch znamienok); ostatné horizonty kotvené na úroveň ICON-D2 prvého dňa + vlastná zmena (predpoklad, overí sezóna 2026/27); „Bez snehu“ pod P 0,5 bez pruhu a dôvodov, prašan ostáva; sezónne termíny stredísk len ako poznámka; posledný deň výhľadu bez hodín prevádzky sa vypúšťa; snímka v5 | majiteľ (plán schválený 16. 10.), Fable |
| 5. 10. 2026 | Krok 7: stránka ukazuje pravdepodobnosti namiesto áno/nie (rozhodnutie majiteľa); jeden vizuálny jazyk = pruh dobré / ujde / zlé + „dobré X %“ aj pri deterministických dňoch; P(zlé) = súčin, overené proti priamemu fitu; dôvody od 20 %, inverzia od 50 %, prašan v tabuľke od 5 % (voľby zobrazenia); stará značka prašanu 10 cm / 72 h zo stránky preč; GeoSphere a eHYD v pätičke, LWD nie; snímka v4; `docs/` obnovené živým načítaním mimo sezóny CI (log mimo repozitára) | majiteľ (áno 5. 10.), Fable |
| 4. 10. 2026 | Krok 6b–6d: značka vetra pri powderi a „slnečný vrchol nad sivým údolím“ sa nevydávajú (bez zručnosti); inverzia len z ICON-D2; teplota počas sneženia z IFS +1,0 °C; dobrý deň = súčin kalibrovaných zložiek; krivky z predstihu 0 bez závislosti od predstihu; deterministické horizonty doťahujú nízku oblačnosť a vlhkosť; snímka v3 | Fable |
| 4. 10. 2026 | Krok 6a: hodinové značky GeoSphere = predchádzajúca hodina (overené krížovou koreláciou); áno/nie pravidlá stránky nahradia kalibrované pravdepodobnosti (6d); nárazy z IFS bez zručnosti → vietor len z ICON-D2 do 47 h alebo klimatológia; prahy stránky ostávajú definíciami | Fable (krok 6 schválený majiteľom 4. 10.) |
| 4. 10. 2026 | Krok 5a: každý čerstvý beh generátora pripíše riadok do `data/prospective/<sezóna>.jsonl` (strediská, šesť overovacích staníc, členovia ansámblu v okne); CI commituje `data/prospective`; vyhodnotenie až po sezóne 2026/27 | majiteľ (áno na plán), Fable |
| 4. 10. 2026 | Krok 4b: prah ALERTu p* = 0,20 (N = 4) ako predvolená hodnota, lebo majiteľ N nevedel určiť; stupne podľa poradia dňa (ALERT D0–D+1, POZOR D+2–D+3, VÝHĽAD D+4–D+9); horizont `short` ostáva 3 dni (D+3 bez stupňa) | Fable (majiteľ: „neviem“) |
| 4. 10. 2026 | Krok 4a: horizont D0 prepnutý z AROME na ICON-D2 (jediný krátkodobý model s overiteľným archívom); predstih od zverejnenia behu (IFS +7 h, ICON-D2 +1,5 h), bez metadát od času načítania; ansámbel zatiaľ bez pravdepodobnosti; snímka v2 s `powderSnow` | majiteľ (áno 4. 10.), Fable |
| 4. 10. 2026 | Krok 3: fyzika = dnešné pravidlo stránky (fitované fázy, pomer sneh/voda, výškový faktor a vietor nepridávajú zručnosť; výškový faktor ťahá jediná vrcholová stanica a zhoršuje pásmo 1 700–1 950 m); rozdelenie dvojdielne na √cm; zákon: len sklon b klesá s predstihom (6 parametrov) – zákon bez predstihu má rovnaké CV skóre, zvolený ten so závislosťou kvôli extrapolácii | Fable |
| 4. 10. 2026 | Krok 3: záporné ΔHS automatov = 0 cm; vzorka fitu = zimné dni, ručné stanice pri akejkoľvek pokrývke, automaty pri ≥ 30 cm; prah udalosti v spojitom rozdelení 15 cm (14,5 dáva to isté); kombinácia IFS + ICON-D2 pri 1 dni neprijatá (v šume) | Fable |
| 4. 10. 2026 | Krok 2: overovacie body = stanice s pravdou (nie lanovky); IFS zverejnenie +7 h; len 00z/12z; LOSO klimatológia na primárnom filtri; Katschberg preberá klimatológiu Kanzelhöhe, LWD preberajú eHYD Turracher; blokový bootstrap 10 dní | Fable (schválené body 1–3 majiteľom) |
| 4. 10. 2026 | Open-Meteo: 28 bodov × 11 premenných = ťažké volania → minútový limit čakáme, hodinový zastaví beh; Historical Forecast IFS kompletný, ICON-D2 do 12/2023 | Fable |
| 3. 10. 2026 | POWDER = ≥ 15 cm / 24 h; stupne ALERT / POZOR / VÝHĽAD; najprv len POWDER_SNEH pre D0–D+2 | majiteľ (prompt) |
| 3. 10. 2026 | Krok 0: audit dát bez zmien v repozitári; výsledok v `~/.cache/ztlzdrf/audit-2026-10-03/` | Fable |
| 3. 10. 2026 | LWD Kärnten: dáta používať, majiteľ píše LWD so žiadosťou o súhlas; kópia ostáva mimo verejného repozitára (`~/.cache/ztlzdrf/lwd-ktn/`) | majiteľ |
| 3. 10. 2026 | Návrh pravdy z auditu schválený (sekcia 3.6); hľadať ďalšie stanice eHYD pri strediskách | majiteľ |
| 3. 10. 2026 | Predpoklady kroku 1: sezóna prevádzky 1. 12. – 15. 4.; pokrývka = HS ≥ 30 cm; búrka = súvislé dni ≥ 15 cm | Fable |
| 3. 10. 2026 | Dátumové konvencie zdrojov určené empiricky proti INCA (3.9); eHYD = začiatok okna, GeoSphere ručný sneh = koniec okna, GeoSphere `rr` a SNOWGRID = začiatok | Fable (dáta) |
| 3. 10. 2026 | Pravda pre POWDER_SNEH v poradí: ručný nový sneh → ΔHS automatov o 06 UTC → SNOWGRID len ako kontext (3.9) | Fable (prijaté so schválením krokov 1–3) |
| 3. 10. 2026 | eHYD rozšírené o 9 staníc do 25 km (St. Oswald, Innerkrems, Afritz, Maitratten-Sonnleiten, Sirnitz, Thomatal, Kendlbruck, Hochegg, Dreifaltigkeit) | majiteľ (áno na hľadanie), Fable (výber) |
| 3. 10. 2026 | Surové dáta v `~/.cache/ztlzdrf/` (prepísateľné cez `ZTLZDRF_CACHE`), do gitu len malé odvodené JSON | Fable |

## 3. Dáta – audit (krok 0, 3. 10. 2026)

### 3.1 Archívy predpovedí (Open-Meteo)

| API | Model | Archív od | Čo má / nemá | Poznámka |
|---|---|---|---|---|
| Single Runs (`single-runs-api`) | IFS 9 km `ecmwf_ifs` | **2024-03-14 00z** (13. 3. chýba) | T, zrážky, snowfall, nárazy, wet-bulb, rosný bod, nízka oblačnosť, slnko; **bez** nulovej izotermy, 700 hPa, snowfall_height | 00z/12z 360 h, 06z/18z 144 h |
| Single Runs | IFS 0,25° `ecmwf_ifs025` | – | beh 2024-12-01 ani 2026-01-10 nie je | pre backtest nepoužiteľný |
| Single Runs | ICON-D2, AROME, ICON-CH2 | **2026-04-02** (1. 3. 2026 chýba) | | bez zimného archívu |
| Single Runs | ICON-EU, GFS | nie (testované 3/2026, 1/2025) | | |
| Previous Runs | ICON-D2 | **2024-01-19 15:00**, len N = 1 | snowfall, zrážky, T, nárazy, wet-bulb, slnko; **bez** nulovej izotermy, nízkej oblačnosti, snowfall_height | overené aj 1/2026 |
| Previous Runs | ICON-EU | 2024-01-19 (N = 1), N = 4 od 2024-01-22, N = 5 nie | | |
| Previous Runs | IFS 0,25° | 2024-02-03 (N = 1), N = 7 od 2024-02-09 | len zrážky a T; **bez** snowfall a nárazov | |
| Previous Runs | IFS 9 km | – (0 hodnôt) | | |
| Previous Runs | GFS | zrážky od 2024-01-19; snowfall medzi 10/2024 a 12/2024 | | |
| Previous Runs | ICON-CH2 | 2025-07-04 (N = 1–4) | | |
| Previous Runs | ICON-2I | medzi 10. 4. a 1. 5. 2025 (N = 1–2) | | |
| Previous Runs | AROME | nárazy 2026-03-25, zrážky 26. 3., snowfall až 30. 3. 2026 | | |
| Historical Forecast | IFS 9 km | 2017-01-01 | + wet-bulb, rosný bod, nízka oblačnosť, slnko, weather_code; bez nulovej izotermy a 700 hPa | zošité prvé hodiny behov |
| Historical Forecast | ICON-D2 | 2022-11-13 14:00 | **má nulovú izotermu** aj nízku oblačnosť | |
| Historical Forecast | ICON-EU | 1/2023 áno, 10.–20. 11. 2022 prázdne (docs: 2022-11-24) | | |
| Historical Forecast | GFS | 2021-03-23 | | |
| Historical Forecast | IFS 0,25° | 2024-02-03 | len T a zrážky | |
| Historical Forecast | ICON-CH2 | 2025-07-03 (s nulovou izotermou) | | |
| Historical Forecast | AROME | 2026-03-24 | | |
| Historical Forecast | **`ecmwf_ifs025_ensemble_mean`** (model id) | **2026-02-20 12:00** | T, zrážky, snowfall, nárazy ako priemer ENS | model `*_ensemble_spread` neexistuje; `ecmwf_ifs025_ensemble` (členovia) vracia len null |
| Ensemble API | všetky | členovia len ~4 dni dozadu (prvá hodnota 2026-09-29 22:00 pri past_days=10) | | archív členov neexistuje → vlastný log |
| Satellite API | SARAH-3 `eumetsat_sarah3` | 1983, oneskorenie ~2 dni (posledný deň 1. 10.) | SIS, priame žiarenie, sunshine_duration | pixel 0,05° |
| Satellite API | `satellite_radiation_seamless` | len nové produkty (1/2023 aj 1/2026 prázdne), dnes do 20:00 UTC | | DWD MTG od 2/2026, 0,025°, 10 min (docs); id `dwd_sis` neexistuje |
| Archive API | ERA5, CERRA, IFS analýza | 1940 / 1985–2021 / 2017 | ERA5-Land bez zrážok | hrubé bunky |

### 3.2 Živé predpovede (4 horné stanice, `elevation=nan`)

| Model | Horizont | Navyše oproti základu | Bunka: BKK 2043 / Falkert 2107 / Turracher 2197 / Hochrindl 1832 m |
|---|---|---|---|
| ICON-D2 | 67 h | nulová izoterma, snowfall_height, 800 + 700 hPa, viditeľnosť | 1742 / 1886 / 1962 / 1557 |
| AROME (GeoSphere) | 76 h | snowfall_height; **bez** nulovej izotermy, hladín, viditeľnosti | 1623 / 1900 / 1823 / 1468 |
| ICON-CH1 | 52 h | nulová izoterma | **1962 / 2018 / 2070 / 1686** (najbližšie k staniciam) |
| ICON-CH2 | 133 h | nulová izoterma | 1765 / 1934 / 1823 / 1607 |
| ICON-2I | 85 h | nulová izoterma, 700 hPa | 1880 / 1722 / 1993 / 1607 |
| ICON-EU | 133 h | nulová izoterma, 800 + 700 hPa, viditeľnosť | 1427 / 1580 / 1807 / 1278 |
| IFS 9 km | 373 h | viditeľnosť, BLH; bez nulovej izotermy/hladín/snowfall_height | 1357 / 1716 / 1864 / 1519 |
| IFS 0,25° | 375 h | 700 hPa; bez nulovej izotermy | 1143 / 1143 / 1618 / 1014 |
| GFS | 384 h | nulová izoterma, hladiny, viditeľnosť | 1416 / 1702 / 1702 / 1280 |

Všetky majú snowfall, snowfall_water_equivalent, wet_bulb, rosný bod, nízku a strednú oblačnosť, slnko,
weather_code. Oprava promptu: nulovú izotermu majú aj ICON-EU a GFS; 800 + 700 hPa aj ICON-EU a GFS.

Ensembly (členov / horizont): ENS 0,25° 51 / 360 h (má nízku oblačnosť, nie nulovú izotermu);
`ecmwf_ifs_europe_ensemble` 51 / **144 h** (bez nízkej oblačnosti); AIFS 51 / 366 h; ICON-D2-EPS 20 / 66 h;
ICON-EU-EPS 40 / 132 h; ICON-CH1-EPS 11 / 48–50 h a ICON-CH2-EPS 21 / ~126 h (oba s nulovou izotermou aj
nízkou oblačnosťou); GEFS 31 / 252 h; UKMO 18 / 258 h; GEM 21 / 384 h.

Oneskorenie zverejnenia (meta.json, jedna vzorka, dostupnosť − inicializácia): IFS 9 km 6,5 h; IFS 0,25°
7,8 h; **ENS 0,25° 10,2 h**; AIFS-ENS 9,5 h; ICON-D2 1,4 h (EPS 2,5 h); ICON-EU 2,9 h (EPS 3,3 h); AROME
3,5 h; ICON-CH1 1,9 h; ICON-CH2 3,0 h; ICON-2I 2,1 h; GFS 6,0 h; GEFS 5,7 h. Pri predstihu treba brať beh,
ktorý bol v čase behu CI (04:13 / 10:13 / 16:13 UTC) už zverejnený – pri IFS 00z je to až po ~06:30 UTC,
takže beh CI o 04:13 má k dispozícii IFS 12z z predošlého dňa a ENS 06z/12z z predošlého dňa.

### 3.3 Pravda – zdroje

| Zdroj | Stanice / pixel | Obdobie | Premenné | Formát, prístup, CORS | Licencia |
|---|---|---|---|---|---|
| **eHYD** (HD Steiermark) | Turracher Höhe HZB 123133, 1 777 m, 46°55'11" N 13°52'46" E (Bessel), ~1 km od stanice LWD | nový sneh a výška snehu **1. 9. 1998 – 31. 8. 2023** o 07:00; zrážky denné 1998–2023 (+ **5-min zrážky**, gz 3,8 MB); denná T 1998–2023 | ručný nový sneh (doska), výška snehu (ručne, od 2012 ultrazvuk), zrážky (od 2007 váha), T | `…/nlv?id=123133&file=N`: 1 Stammdaten, 2 N-Tagessummen, 3 NS-Tagessummen, 4 SH-Tageswerte, 5 N-5Minutensummen.csv.gz, 6 LT-Tageswerte (7, 8 prázdne); CP1252, `;`, „Lücke“, 0,001 = < 0,5 cm; **bez CORS** | CC BY 4.0, uvádzať „Datenquelle: ehyd.gv.at“ |
| eHYD (HD Kärnten) | Falkert HZB 114652, 1 887 m | zrážky 1985–2023, T 1985–2023 | – | file 2 N-Tagessummen, 3 LT-Tageswerte; laserová výška snehu (od 2015) a ručný nový sneh (1992–2002) sa **neexportujú** | CC BY 4.0 |
| **GeoSphere klima-v2-1d** (ručné stanice) | Villacher Alpe 20020 (2 140 m, 34 km), Kanzelhöhe 122 (1 520 m, 21 km), Flattnitz 186 (1 437 m, 13 km); nižšie Bad Bleiberg 6, Millstatt 62, Tamsweg 98, St. Michael 92 | 1998 → dnes (oneskorenie 1–2 dni) | `shneu_manu`, `sh_manu` o 06 UTC (−1 = bez snehu), `rr`, `ffx`, `so_h`, `tlmax/tlmin` | JSON, do 240 req/h, **CORS \*** | CC BY 4.0 |
| GeoSphere automatické | Flattnitz, Kanzelhöhe, Katschberg 15715 (1 635 m), Arriach 20105 (890 m), Weitensfeld 103 (704 m), Fresach, Stolzalpe, Villacher Alpe 20021 | `sh` denne / 10 min / hodinovo od ~2020–2022; `ffx`, `rr`, `so` dlhšie | výška snehu, nárazy, zrážky, slnko, T | `klima-v2-10min`, `klima-v2-1h`, denne `klima-v2-1d` | CC BY 4.0 |
| GeoSphere TAWES živé | 11222 Flattnitz, 11216 Kanzelhöhe, 11349 Katschberg, 11265 Villacher Alpe | posledných 10 min | `SCHNEE`, RR, FFX, TL, SO (overené dnes 21:00 UTC; SCHNEE Flattnitz/Katschberg teraz null) | `station/current/tawes-v1-10min` | CC BY 4.0 |
| GeoSphere SYNOP | 11265 Villacher Alpe, 11349 Katschberg… | 1972 → včera | `VV` viditeľnosť, `N` oblačnosť, `schnee` | `synop-v1-1h` | CC BY 4.0 |
| **GeoSphere gridy 1 km** | pixel pri každej stanici, viac `lat_lon` v jednom volaní funguje | INCA hodinovo **2011-03-15 → dnes 20:00 UTC**; SNOWGRID a SPARTACUS denne 1961 → včera; APOLIS 100 m slnko 2006 → 10/2025 | INCA: T2M, TD2M, RR, UU, VV, RH2M, GL, P0 (**bez nárazov**); SNOWGRID: snow_depth, swe_tot; SPARTACUS: RR, SA (slnko s), TX, TN | `timeseries/historical/{id}` | CC BY 4.0 (analýzy, nie nezávislá pravda; INCA vietor 14 m/s vs 1 m/s v susedných pixeloch) |
| **LWD Kärnten** (smet.hydrographie.info) | 27 staníc v GeoJSON, pri strediskách len **Turracherhoehe 2900265** (1 795 m, 1,4 km; TA, RH, VW, DW, VW_MAX, HS, ISWR) a **Falkert 2900240** (1 886 m, 1,6 km; TA, RH, HS); obe `startYear: 2025` | kĺzavých 12 mesiacov (`{ID}_12m.smet`), `{ID}.smet` = posledné dni; súbory sa priebežne prepisujú | 10 min, SMET, `tz=+01`, nodata −777 (**v škálovaných stĺpcoch −7,77**) | **bez CORS** (len allow-methods); zoznam `stations_ktn_destiny.geojson`, webkamery `webcams.geojson` | **žiadna zverejnená licencia**; Impressum lawinenwarndienst.ktn.gv.at: každé použitie mimo stránok Land Kärnten len s písomným súhlasom (Abt. 3, abt3.katastrophenschutz@ktn.gv.at) |
| LAWIS | v Korutánsku len 2 stanice, žiadna pri strediskách | | | | |
| Satelit | SARAH-3 pixel 0,05° pri hornej stanici | 1983 → pred 2 dňami | SIS, sunshine_duration | CORS \* | EUMETSAT CM SAF, uviesť zdroj |
| Webkamery | foto-webcam.eu: kaiserburg (0,7 km od BKK vrchol), falkert, falkert-nord, turrach-ost (0,7 km), turrach-west, gnesau; winterdienst360: turracher_hoehe, hochrindl, falkert; ktn.gv.at st_oswald | archív `…/webcam/{cam}/YYYY/MM/DD/HHMM_la.jpg` (overené 200) | obraz | robots.txt zakazuje len vybrané boty | len ručné kontroly |
| História prevádzky lanoviek | – | – | – | – | nenašla sa (neprehľadávané znova) |

### 3.4 Počty udalostí ≥ 15 cm / 24 h (náhľad, sezóna nov–apr)

| Zdroj (výška) | Sezóny | Dní ≥ 15 cm | Nezávislé búrky | Priemer / sezónu | Rozpätie |
|---|---|---|---|---|---|
| eHYD Turracher Höhe (1 777 m), ručne 07:00 | 25 (1998/99–2022/23) | 172 | 147 | 5,9 | 1–12 |
| GeoSphere Villacher Alpe 20020 (2 140 m), ručne | 28 (1998/99–2025/26) | 209 | 177 | 6,3 | 2–14 |
| GeoSphere Kanzelhöhe 122 (1 520 m) | 28 | 165 | 143 | 5,1 | |
| GeoSphere Flattnitz 186 (1 437 m) | 28 (2025/26 prázdne!) | 173 | 138 | 4,9 | |
| LWD Turracherhoehe, ΔHS 07:00–07:00 (surové) | 2025/26 | dec 0, jan 1, feb 0, mar 0 | | | leto: „udalosti“ v máji/júli/auguste → nutná QC |
| LWD Falkert, ΔHS surové | 2025/26 | nov 1, jan 1, feb 1 | | | max HS 0,79 m (feb) |

Dôsledok: za dve sezóny s predstihom (2024/25, 2025/26) je na stanicu ~12–14 búrok → binárnu udalosť
kalibrovať nemožno; potvrdzuje plán kroku 3 (spojitý úhrn, P(≥ 15 cm) odvodená). Dlhé rady (eHYD +
Villacher Alpe + Kanzelhöhe, spolu ~470 búrok) stačia na fázu, pomer sneh/voda a bias bunka → stanica.

### 3.5 CORS, limity, licencie

- Open-Meteo (všetky hostitele vrátane single-runs, previous-runs, historical-forecast, ensemble, archive,
  satellite): `Access-Control-Allow-Origin: *`, ale hlavička sa posiela **len keď požiadavka nesie Origin**
  (preto ju curl bez Origin neukáže). Limity: 10 000 / deň, 5 000 / h, 600 / min; CC BY 4.0, nekomerčne.
- GeoSphere Data Hub: CORS `*` (overené s Origin), 240 req/h, CC BY 4.0 → živý výpočet v prehliadači môže
  čítať aj stanice GeoSphere.
- eHYD: bez CORS, len generátor/offline. smet.hydrographie.info: bez CORS.
- Zdroje na stránku: Open-Meteo (už), GeoSphere („Datenquelle: GeoSphere Austria“), eHYD („Datenquelle:
  ehyd.gv.at“), EUMETSAT CM SAF pri satelite.
- Lavínová správa (krok 9, 16. 10. 2026): `static.avalanche.report/bulletins/` (presmeruje na `avalanche.report`)
  s CORS `*` aj bez Origin; Open Data avalanche.report: „All data provided, such as the avalanche report, weather
  station data, etc., are licensed under CC BY 4.0“ – platí aj pre spoločne vydávanú správu Kärnten (§4.8). Web
  LWD Kärnten sám (Impressum: každé ďalšie použitie len s písomným súhlasom) strojový výstup nemá.

### 3.6 Návrh pravdy pre každú zložku (schválený majiteľom 3. 10. 2026)

| Zložka | Primárna pravda | Kontrolná verzia | Poznámka |
|---|---|---|---|
| POWDER_SNEH (≥ 15 cm / 24 h do 06 UTC) – fyzika bez predstihu | eHYD Turracher Höhe 1998–2023 (ručný nový sneh + výška + zrážky + T) | GeoSphere ručný nový sneh Villacher Alpe 2 140 m, Kanzelhöhe 1 520 m, Flattnitz 1 437 m (1998 →) | proti Historical Forecast IFS 9 km (2017 →) a ICON-D2 (11/2022 →) |
| POWDER_SNEH – overenie s predstihom (2024/25, 2025/26) | GeoSphere ručný nový sneh (Villacher Alpe, Kanzelhöhe, Flattnitz) | ΔHS automatických staníc (Flattnitz, Kanzelhöhe, Katschberg) so sadaním; SNOWGRID ΔHS/ΔSWE; LWD ΔHS 2025/26 po QC a po vyriešení licencie | proti Single Runs IFS a Previous Runs ICON-D2/ICON-EU/IFS 0,25°/GFS |
| Prenos na hornú stanicu | žiadna priama pravda | LWD Turracher (1,4 km) a Falkert (1,6 km) ako jediný blízky bod, len 2025/26 | prenášať len korekcie nezávislé od miesta |
| Dážď dole | GeoSphere `rr` + T (Arriach 890 m, Weitensfeld 704 m); eHYD 5-min zrážky + T Turracher | INCA RR + T2M v pixeli dolnej stanice | |
| Nárazy hore | GeoSphere `ffx` Villacher Alpe 2 117 m (10 min / hod / denne), Kanzelhöhe, Katschberg | LWD Turracher VW_MAX (2025/26) | INCA nárazy nemá |
| Slnko / viditeľnosť | SARAH-3 sunshine_duration v pixeli hornej stanice (1983 →) | GeoSphere `so_h`, SPARTACUS SA, LWD ISWR | horná stanica v oblaku: len SYNOP VV Villacher Alpe + webkamery → bez strojovej pravdy (ostane pravidlo) |
| Teplota, wet-bulb na stanici | GeoSphere `tl`, `rf` (10 min) | LWD TA, RH; INCA T2M, RH2M | |
| Lanovky v prevádzke | žiadna | – | |
| Klimatológia udalosti | priamo z ručných radov (bod 4) | ERA5/CERRA len na synoptický kontext (hypotéza 700 hPa) | |

### 3.7 Opravy a doplnenia sekcie 4 promptu

- Single Runs: IFS 0,25° **nemá** behy (ani 12/2024, ani 1/2026); IFS 9 km 06z/18z len 144 h.
- Previous Runs: GFS zrážky už od 1/2024, snowfall od konca 2024; ICON-2I až od konca apríla 2025;
  AROME snowfall až od 30. 3. 2026. ICON-D2 previous_day má wet-bulb a slnko.
- Historical Forecast: ICON-D2 má nulovú izotermu (prompt tvrdil, že chýba všade – platí len pre Previous
  Runs a IFS). Priemer ensemblu je samostatný **model** `ecmwf_ifs025_ensemble_mean` od 20. 2. 2026,
  rozptyl neexistuje.
- `ecmwf_ifs_europe_ensemble`: 144 h, nie 150; bez nízkej oblačnosti.
- Nulová izoterma a tlakové hladiny: aj ICON-EU a GFS.
- Oneskorenie ENS 0,25° ~10 h; ovplyvní, ktorý beh je „známy“ v čase behu CI.
- GeoSphere: `shneu_manu`/`sh` = −1 znamená bez snehu (nie medzera); Flattnitz 2025/26 nemá ručný nový
  sneh; Katschberg nemá ručné merania; INCA nemá nárazy; Data Hub má CORS.
- eHYD Turracher Höhe má aj 5-minútové zrážky a dennú teplotu; Falkert na eHYD nemá sneh.
- LWD: obe stanice vznikli 2025, žiadna licencia; nodata v HS/RH je −7,77.
- Satelit: „DWD SIS“ je v Open-Meteo DWD MTG (od 2/2026), seamless nemá históriu pred 2026.
- eHYD sieť staníc existuje ako WMS/WFS/OAPIF (`gis.lfrz.gv.at/api/ehyd/` vracia 403 priamo) a ako
  GeoPackage na data.gv.at – odkaz som nenašiel; doriešiť v kroku 1.

### 3.8 Otvorené body auditu (stav k 23. 10. 2026)

1. **LWD licencia a archív** – majiteľ požiadal LWD Kärnten (Abt. 3) 16. 10. 2026 o súhlas s nekomerčným
   použitím; odpoveď čaká. Surové súbory ostávajú súkromne (`~/.cache/ztlzdrf/lwd-ktn/`, nie v gite).
   Odvodené súhrny v `data/` (búrky, skóre podľa staníc) v repozitári sú a ostávajú; majiteľ požiadal aj o
   súhlas s ich použitím (rozhodnutie 23. 10. 2026).
2. Návrh pravdy (bod 6) – schválený 3. 10. 2026.
3. Ďalšie stanice eHYD – doplnených 9 staníc do 25 km (§2, 3. 10. 2026).
4. Rozpočet Open-Meteo pre backtest – stiahnuté v kroku 2 postupne, s cache, v rámci limitov (§5.1).

### 3.9 Krok 1 – pravda a klimatológia (3. 10. 2026)

Všetko nižšie počíta `npm run truth` z dát, ktoré stiahol `npm run truth:fetch` (cache
`~/.cache/ztlzdrf`). Úplné tabuľky sú v `data/truth/REPORT.md`, katalóg búrok v
`data/truth/storms.json`, čísla s intervalmi v `data/truth/summary.json`. Intervaly sú 95 % bootstrap
po sezónach (sezóna = blok), 2 000 opakovaní, deterministický generátor.

**Zdroje a rozsah:** eHYD 11 staníc (8 s ručným novým snehom; Turracher Höhe 1 777 m 1998–2023,
Maitratten-Sonnleiten 976 m, Sirnitz 823 m, Thomatal 1 071 m, Kendlbruck 940 m, Hochegg 1 026 m,
Dreifaltigkeit 1 096 m; St. Oswald 1 373 m, Innerkrems 1 567 m, Afritz 712 m len zrážky a T; Turracher,
Afritz, Thomatal a Kendlbruck aj 5-min zrážky zhrnuté na hodiny); GeoSphere stanice denne od 1998 (ručný
nový sneh Villacher Alpe 2 140 m, Kanzelhöhe 1 520 m, Flattnitz 1 437 m; automaty Katschberg, Arriach,
Weitensfeld, Villacher Alpe), hodinovo od 11/2022 (automatická výška snehu o 06 UTC); SNOWGRID a SPARTACUS
denne 1998 → včera a INCA hodinovo (zimy 2011/12 →) v 28 bodoch (8 staníc lanoviek, 11 eHYD, 2 LWD, 7
GeoSphere); LWD Turracherhoehe a Falkert 10-min od 10/2025.

#### Zarovnanie dátumov (overené proti INCA)

| Zdroj | n | k = −1 | k = 0 | k = +1 | záver |
|---|---|---|---|---|---|
| eHYD Turracher Höhe nový sneh | 2029 | 0,19 | 0,71 | 0,15 | k = 0 (dátum = začiatok okna) |
| eHYD Turracher Höhe zrážky | 2090 | 0,27 | 0,91 | 0,23 | k = 0 (dátum = začiatok okna) |
| GeoSphere Villacher Alpe (ručná) nový sneh | 2567 | 0,91 | 0,28 | 0,09 | k = -1 (dátum = koniec okna) |
| GeoSphere Kanzelhöhe nový sneh | 2567 | 0,93 | 0,17 | 0,04 | k = -1 (dátum = koniec okna) |
| GeoSphere Flattnitz nový sneh | 2360 | 0,83 | 0,19 | 0,07 | k = -1 (dátum = koniec okna) |
| GeoSphere Kanzelhöhe zrážky rr | 2567 | 0,21 | 0,99 | 0,20 | k = 0 (dátum = začiatok okna) |
| SNOWGRID ΔHS @ eHYD Turracher | 2567 | 0,13 | 0,74 | 0,15 | k = 0 (dátum = začiatok okna) |
| SPARTACUS RR @ eHYD Turracher | 2567 | 0,23 | 0,92 | 0,21 | k = 0 (dátum = začiatok okna) |
| GeoSphere Flattnitz ΔHS automat (06 UTC) | 697 | 0,80 | 0,10 | 0,01 | k = -1 (dátum = koniec okna) |

Konvencie (k): ehyd=0, ehyd-rr=0, geosphere=-1, geosphere-rr=0, snowgrid=0, spartacus=0, geosphere-auto=-1, lwd=-1. Deň merania M = d + k + 1.

Dôsledok: hodnota eHYD s dátumom d (07:00) je nový sneh nameraný ráno d + 1; ručný nový sneh GeoSphere
s dátumom d je nameraný ráno d; zrážky GeoSphere `rr` s dátumom d sú však za d 06 UTC → d + 1 06 UTC;
výška snehu SNOWGRID s dátumom d je stav na konci dňa d. Skript to prepočítava na deň merania M (24 h
končiacich ráno M) automaticky a tlačí tabuľku, takže zmena v zdroji sa prejaví.

#### Nezávislé búrky ≥ 15 cm (sezóna prevádzky 1. 12. – 15. 4., pokrývka ≥ 30 cm ráno po sneženi)

| Rad | Sezóny s dátami | Dní ≥ 15 cm | Búrok | Búrok / sezónu (95 % CI) | Priemer búrky [cm] | Bez podmienky pokrývky | Celá zima nov–apr |
|---|---|---|---|---|---|---|---|
| eHYD Turracher Höhe (1777 m), ručne | 25 (1998/99–2022/23) | 117 | 100 | 4,0 (3,1–4,8) | 27,6 | 117 | 120 |
| eHYD Maitratten-Sonnleiten (976 m), ručne | 35 (1988/89–2022/23) | 35 | 34 | 1,0 (0,6–1,4) | 23,4 | 50 | 36 |
| eHYD Sirnitz (823 m), ručne | 53 (1970/71–2022/23) | 65 | 55 | 1,0 (0,7–1,4) | 26,6 | 78 | 60 |
| eHYD Thomatal (1071 m), ručne | 26 (1997/98–2022/23) | 29 | 24 | 0,9 (0,6–1,2) | 27,9 | 37 | 30 |
| eHYD Kendlbruck (940 m), ručne | 17 (2006/07–2022/23) | 9 | 9 | 0,5 (0,2–1,1) | 27,7 | 16 | 10 |
| eHYD Hochegg (1026 m), ručne | 53 (1970/71–2022/23) | 114 | 85 | 1,6 (1,2–2,0) | 40,8 | 134 | 101 |
| eHYD Dreifaltigkeit (1096 m), ručne | 53 (1970/71–2022/23) | 88 | 77 | 1,5 (1,1–1,9) | 27,9 | 119 | 82 |
| GeoSphere Villacher Alpe (ručná) (2140 m), ručne | 28 (1998/99–2025/26) | 154 | 131 | 4,7 (3,6–5,8) | 31,5 | 136 | 159 |
| GeoSphere Kanzelhöhe (1520 m), ručne | 28 (1998/99–2025/26) | 106 | 92 | 3,3 (2,4–4,2) | 29,1 | 111 | 105 |
| GeoSphere Flattnitz (1437 m), ručne | 27 (1998/99–2024/25) | 108 | 87 | 3,2 (2,3–4,1) | 29,4 | 106 | 106 |
| GeoSphere Kanzelhöhe (1520 m), ΔHS automat | 4 (2022/23–2025/26) | 13 | 13 | 3,3 (2,5–4,0) | 25,7 | 14 | 13 |
| GeoSphere Flattnitz (1437 m), ΔHS automat | 4 (2022/23–2025/26) | 7 | 7 | 1,8 (0,5–2,8) | 22,7 | 9 | 8 |
| GeoSphere Katschberg (1635 m), ΔHS automat | 4 (2022/23–2025/26) | 11 | 10 | 2,5 (0,8–3,8) | 27,1 | 11 | 11 |
| GeoSphere Arriach (890 m), ΔHS automat | 4 (2022/23–2025/26) | 2 | 2 | 0,5 (0,0–1,5) | 27,5 | 2 | 2 |
| GeoSphere Weitensfeld (704 m), ΔHS automat | 4 (2022/23–2025/26) | 0 | 0 | 0,0 (0,0–0,0) | – | 1 | 0 |
| LWD Turracherhoehe (1795 m), ΔHS automat | 1 (2025/26–2025/26) | 1 | 1 | 1,0 (–––) | 17,5 | 1 | 1 |
| LWD Falkert (1886 m), ΔHS automat | 1 (2025/26–2025/26) | 3 | 3 | 3,0 (–––) | 17,4 | 3 | 3 |
| SNOWGRID ΔHS @ Bad Kleinkirchheim / St. Oswald – Kaiserburgbahn II (2043 m) | 28 (1998/99–2025/26) | 66 | 62 | 2,2 (1,6–2,8) | 23,7 | 70 | 73 |
| SNOWGRID ΔHS @ Falkert (Heidi Alm) – Falkertlift, horná stanica (2107 m) | 28 (1998/99–2025/26) | 51 | 47 | 1,7 (1,1–2,3) | 23,4 | 55 | 55 |
| SNOWGRID ΔHS @ Turracher Höhe – Kornockbahn (2197 m) | 28 (1998/99–2025/26) | 82 | 73 | 2,6 (1,9–3,3) | 25,9 | 75 | 83 |
| SNOWGRID ΔHS @ Hochrindl – Kruckenlift (1832 m) | 28 (1998/99–2025/26) | 34 | 32 | 1,1 (0,7–1,6) | 23,8 | 47 | 38 |
| SNOWGRID ΔHS @ eHYD Turracher Höhe (1777 m) | 28 (1998/99–2025/26) | 61 | 57 | 2,0 (1,4–2,6) | 23,8 | 64 | 64 |
| SNOWGRID ΔHS @ LWD Turracherhoehe (1795 m) | 28 (1998/99–2025/26) | 61 | 57 | 2,0 (1,4–2,6) | 23,8 | 64 | 64 |
| SNOWGRID ΔHS @ LWD Falkert (1886 m) | 28 (1998/99–2025/26) | 53 | 48 | 1,7 (1,1–2,3) | 23,9 | 57 | 58 |
| SNOWGRID ΔHS @ Villacher Alpe (ručná) (2140 m) | 28 (1998/99–2025/26) | 120 | 107 | 3,8 (3,0–4,6) | 29,2 | 109 | 131 |
| SNOWGRID ΔHS @ Kanzelhöhe (1520 m) | 28 (1998/99–2025/26) | 22 | 21 | 0,8 (0,4–1,1) | 23,0 | 35 | 25 |
| SNOWGRID ΔHS @ Flattnitz (1437.2 m) | 28 (1998/99–2025/26) | 20 | 19 | 0,7 (0,4–1,0) | 23,6 | 28 | 25 |

Regionálne búrky (10 ručných radov: Turracher Höhe, Maitratten-Sonnleiten, Sirnitz, Thomatal, Kendlbruck, Hochegg, Dreifaltigkeit, Villacher Alpe (ručná), Kanzelhöhe, Flattnitz; aspoň jedna stanica ≥ 15 cm, zlúčené súvislé dni): 281 v 56 sezónach, 5,0 (4,1–6,0) za sezónu; podiel búrok, ktoré zasiahli ≥ 2 stanice: 56,9 %.

Po sezónach (regionálne búrky): 1970/71: 2, 1971/72: 3, 1972/73: 3, 1973/74: 1, 1974/75: 2, 1975/76: 1, 1976/77: 2, 1977/78: 5, 1978/79: 4, 1979/80: 4, 1980/81: 3, 1981/82: 3, 1982/83: 2, 1983/84: 6, 1984/85: 2, 1985/86: 3, 1986/87: 5, 1987/88: 2, 1988/89: 0, 1989/90: 1, 1990/91: 2, 1991/92: 2, 1992/93: 1, 1993/94: 3, 1994/95: 5, 1995/96: 6, 1996/97: 0, 1997/98: 0, 1998/99: 6, 1999/00: 5, 2000/01: 10, 2001/02: 3, 2002/03: 2, 2003/04: 9, 2004/05: 6, 2005/06: 11, 2006/07: 8, 2007/08: 6, 2008/09: 12, 2009/10: 10, 2010/11: 3, 2011/12: 5, 2012/13: 11, 2013/14: 12, 2014/15: 2, 2015/16: 8, 2016/17: 5, 2017/18: 11, 2018/19: 9, 2019/20: 4, 2020/21: 13, 2021/22: 10, 2022/23: 9, 2023/24: 8, 2024/25: 6, 2025/26: 4

Regionálne búrky (aspoň jedna z 10 ručných staníc ≥ 15 cm, súvislé dni zlúčené): 281 v 56 sezónach,
5,0 (4,1–6,0) za sezónu; od 1998/99, keď merajú aj stanice nad 1 400 m, 208 búrok = 7,4 za sezónu.
57 % búrok zasiahlo aspoň dve stanice. Po sezónach s archívom predstihu: 2024/25 šesť, 2025/26 štyri.

#### Citlivosť na prah a pokrývku

| Rad | prah 10 cm | 15 cm | 20 cm | 30 cm | pokrývka 0 | 20 cm | 30 cm | 50 cm |
|---|---|---|---|---|---|---|---|---|
| eHYD Turracher Höhe (1777 m), ručne | 6,9 | 4,0 | 2,3 | 1,1 | 4,7 | 4,5 | 4,0 | 3,0 |
| GeoSphere Villacher Alpe (ručná) (2140 m), ručne | 6,4 | 4,7 | 3,4 | 1,6 | 4,9 | 4,9 | 4,7 | 4,0 |
| GeoSphere Kanzelhöhe (1520 m), ručne | 5,5 | 3,3 | 2,2 | 1,0 | 4,0 | 3,8 | 3,3 | 2,6 |
| GeoSphere Flattnitz (1437 m), ručne | 4,8 | 3,2 | 2,2 | 1,2 | 3,9 | 3,7 | 3,2 | 2,4 |

#### Klimatológia

| Rad | nov | dec | jan | feb | mar | apr | P(≥15) sezóna prevádzky, pokrývka ≥ 30 cm | medián / 90. perc. úhrnu v dňoch ≥ 1 cm [cm] |
|---|---|---|---|---|---|---|---|---|
| eHYD Turracher Höhe (1777 m), ručne | 4,3 | 4,3 | 4,0 | 4,7 | 3,9 | 1,9 | 4,9 % (n = 2406) | 5,0 / 17,0 |
| eHYD Maitratten-Sonnleiten (976 m), ručne | 0,6 | 1,6 | 0,9 | 1,5 | 1,0 | 0,3 | 5,0 % (n = 706) | 3,0 / 13,0 |
| eHYD Sirnitz (823 m), ručne | 0,8 | 1,6 | 1,3 | 1,5 | 1,1 | 0,2 | 6,4 % (n = 1019) | 3,0 / 13,0 |
| eHYD Thomatal (1071 m), ručne | 0,9 | 0,9 | 1,4 | 1,9 | 1,2 | 0,5 | 4,9 % (n = 593) | 5,0 / 14,2 |
| eHYD Kendlbruck (940 m), ručne | 0,4 | 0,4 | 0,9 | 1,9 | 0,2 | 0,2 | 15,0 % (n = 60) | 3,0 / 11,0 |
| eHYD Hochegg (1026 m), ručne | 2,3 | 3,0 | 2,3 | 2,9 | 2,1 | 1,0 | 14,1 % (n = 810) | 5,0 / 20,0 |
| eHYD Dreifaltigkeit (1096 m), ručne | 1,4 | 2,1 | 1,8 | 2,2 | 1,8 | 0,8 | 7,2 % (n = 1219) | 5,0 / 17,0 |
| GeoSphere Villacher Alpe (ručná) (2140 m), ručne | 4,4 | 4,6 | 3,5 | 5,2 | 3,8 | 3,3 | 5,5 % (n = 2783) | 4,0 / 19,0 |
| GeoSphere Kanzelhöhe (1520 m), ručne | 3,8 | 3,5 | 2,6 | 4,9 | 3,0 | 1,8 | 6,0 % (n = 1778) | 5,0 / 18,0 |
| GeoSphere Flattnitz (1437 m), ručne | 4,3 | 4,2 | 2,6 | 4,7 | 3,8 | 1,7 | 7,9 % (n = 1369) | 5,0 / 20,0 |

#### Zhoda verzií pravdy

| A (referencia) | B | n dní | A∧B | len A | len B | POD | FAR | r | MAE [cm] | bias B−A [cm] |
|---|---|---|---|---|---|---|---|---|---|---|
| eHYD Turracher Höhe (1777 m), ručne | SNOWGRID ΔHS @ eHYD Turracher Höhe (1777 m) | 2406 | 40 | 77 | 17 | 0,34 (0,25–0,43) | 0,30 (0,17–0,43) | 0,73 | 5,0 | -3,4 |
| eHYD Turracher Höhe (1777 m), ručne | GeoSphere Villacher Alpe (ručná) (2140 m), ručne | 2406 | 48 | 69 | 70 | 0,41 (0,31–0,52) | 0,59 (0,49–0,69) | 0,61 | 5,6 | -0,2 |
| eHYD Turracher Höhe (1777 m), ručne | GeoSphere Kanzelhöhe (1520 m), ručne | 2406 | 55 | 62 | 49 | 0,47 (0,37–0,57) | 0,47 (0,38–0,57) | 0,70 | 4,8 | -0,5 |
| eHYD Turracher Höhe (1777 m), ručne | GeoSphere Flattnitz (1437 m), ručne | 2406 | 63 | 54 | 50 | 0,54 (0,44–0,65) | 0,44 (0,36–0,52) | 0,78 | 4,4 | -0,8 |
| GeoSphere Villacher Alpe (ručná) (2140 m), ručne | SNOWGRID ΔHS @ Villacher Alpe (ručná) (2140 m) | 2783 | 105 | 49 | 12 | 0,68 (0,59–0,77) | 0,10 (0,06–0,16) | 0,88 | 3,9 | -2,1 |
| GeoSphere Kanzelhöhe (1520 m), ručne | SNOWGRID ΔHS @ Kanzelhöhe (1520 m) | 1778 | 28 | 78 | 3 | 0,26 (0,20–0,33) | 0,10 (0,00–0,21) | 0,80 | 5,9 | -5,6 |
| GeoSphere Kanzelhöhe (1520 m), ručne | GeoSphere Kanzelhöhe (1520 m), ΔHS automat | 291 | 12 | 1 | 0 | 0,92 (0,82–1,00) | 0,00 (0,00–0,00) | 0,96 | 3,0 | -2,9 |
| GeoSphere Flattnitz (1437 m), ručne | GeoSphere Flattnitz (1437 m), ΔHS automat | 141 | 5 | 1 | 0 | 0,83 (–––) | 0,00 (–––) | 0,93 | 2,2 | -1,9 |
| GeoSphere Flattnitz (1437 m), ručne | SNOWGRID ΔHS @ Flattnitz (1437.2 m) | 1369 | 22 | 86 | 1 | 0,20 (0,15–0,26) | 0,04 (0,00–0,13) | 0,78 | 6,6 | -6,0 |
| GeoSphere Villacher Alpe (ručná) (2140 m), ručne | GeoSphere Kanzelhöhe (1520 m), ručne | 2783 | 80 | 74 | 39 | 0,52 (0,44–0,59) | 0,33 (0,25–0,42) | 0,76 | 4,7 | -1,1 |
| GeoSphere Villacher Alpe (ručná) (2140 m), ručne | GeoSphere Flattnitz (1437 m), ručne | 2654 | 61 | 89 | 58 | 0,41 (0,31–0,51) | 0,49 (0,39–0,58) | 0,62 | 6,0 | -1,7 |
| GeoSphere Kanzelhöhe (1520 m), ručne | GeoSphere Flattnitz (1437 m), ručne | 1724 | 66 | 38 | 38 | 0,63 (0,52–0,74) | 0,37 (0,28–0,46) | 0,82 | 4,5 | -1,0 |
| GeoSphere Villacher Alpe (ručná) (2140 m), ručne | LWD Turracherhoehe (1795 m), ΔHS automat | 114 | 0 | 4 | 1 | 0,00 (–––) | 1,00 (–––) | 0,75 | 3,0 | -0,8 |
| SNOWGRID ΔHS @ Turracher Höhe – Kornockbahn (2197 m) | SNOWGRID ΔHS @ eHYD Turracher Höhe (1777 m) | 2646 | 67 | 15 | 0 | 0,82 (0,72–0,92) | 0,00 (0,00–0,00) | 0,97 | 1,3 | -1,0 |
| eHYD Turracher Höhe (1777 m), ručne | eHYD Maitratten-Sonnleiten (976 m), ručne | 2406 | 21 | 96 | 14 | 0,18 (0,10–0,26) | 0,40 (0,19–0,60) | 0,61 | 5,6 | -4,4 |
| eHYD Turracher Höhe (1777 m), ručne | eHYD Sirnitz (823 m), ručne | 2406 | 20 | 97 | 17 | 0,17 (0,11–0,24) | 0,46 (0,28–0,61) | 0,53 | 6,1 | -4,7 |
| eHYD Turracher Höhe (1777 m), ručne | eHYD Thomatal (1071 m), ručne | 2406 | 31 | 86 | 9 | 0,26 (0,20–0,33) | 0,23 (0,11–0,36) | 0,61 | 5,8 | -3,7 |
| eHYD Turracher Höhe (1777 m), ručne | eHYD Kendlbruck (940 m), ručne | 1639 | 8 | 71 | 6 | 0,10 (0,04–0,16) | 0,43 (0,00–0,74) | 0,62 | 6,0 | -4,7 |
| eHYD Turracher Höhe (1777 m), ručne | eHYD Hochegg (1026 m), ručne | 2406 | 37 | 80 | 25 | 0,32 (0,24–0,40) | 0,40 (0,25–0,55) | 0,59 | 5,9 | -3,2 |
| eHYD Turracher Höhe (1777 m), ručne | eHYD Dreifaltigkeit (1096 m), ručne | 2406 | 25 | 92 | 15 | 0,21 (0,15–0,29) | 0,38 (0,20–0,54) | 0,62 | 5,7 | -4,0 |

| Stanica | POD surové | POD korigované | FAR surové | FAR korigované |
|---|---|---|---|---|
| Kanzelhöhe | 0,92 (0,82–1,00) | 0,92 (0,82–1,00) | 0,00 (0,00–0,00) | 0,00 (0,00–0,00) |
| Flattnitz | 0,83 (–––) | 0,83 (–––) | 0,00 (–––) | 0,00 (–––) |

**Čo z toho plynie (overené):**

- Automatická výška snehu o 06 UTC dáva po odčítaní takmer to isté ako ručné meranie na tej istej
  stanici (Kanzelhöhe POD 0,92, FAR 0,00, r 0,96; sadanie len −3 cm na snehový deň, korekcia 2 %/deň
  nič nemení). ΔHS automatov je preto plnohodnotná pravda pre Katschberg, LWD aj ďalšie automaty.
- SNOWGRID udalosť ≥ 15 cm väčšinou nevidí (POD 0,20–0,34, bias −3 až −6 cm na snehový deň), okrem
  pixelu Villacher Alpe (POD 0,68). Ostáva len slabou treťou verziou, nie pravdou.
- Stanice vzdialené 13–35 km zdieľajú približne polovicu udalostí (POD 0,41–0,54, FAR 0,44–0,59, r
  0,6–0,8). Pravda je lokálna: horná stanica lanovky bez vlastného merania má neistotu tohto rádu
  a model treba overovať na viacerých staniciach naraz.
- Údolné stanice (700–1 100 m) majú 0,5–1,6 búrky za sezónu, Hochegg (juhozápad) najväčšie úhrny
  (priemer búrky 41 cm) – podporuje hypotézu o južnom prúdení; test príde v kroku 3.
- Za dve zimy s archívom predstihu je 10 regionálnych búrok (Villacher Alpe 6 + 4, Kanzelhöhe 2 + 2,
  Katschberg automat 3 + 0, LWD Falkert 3, LWD Turracher 1). Binárna kalibrácia je vylúčená; krok 3
  modeluje spojitý úhrn, presne ako predpokladal prompt.
- LWD: surový rad HS má v lete falošné „sneženia“ (vegetácia, šum); v zime po mediáne zo siedmich hodnôt
  okolo 07:00 vyzerá čisto. Turracher 2025/26 zaznamenal jediný deň ≥ 15 cm, Falkert tri, SNOWGRID v tých
  istých pixeloch dva – chudobná zima, nie chyba zarovnania (r = 0,75 oproti Villacher Alpe).

**Predpoklady kroku 1:** sezóna prevádzky 1. 12. – 15. 4.; pokrývka = výška snehu ≥ 30 cm ráno po
sneženi z toho istého prístroja (pri SNOWGRID z analýzy); búrka = súvislé dni ≥ 15 cm; GeoSphere −1 = 0
pre nový sneh, výšku snehu a zrážky; LWD výška o 07:00 = medián 06:40–07:40 SEČ, záporné hodnoty = 0,
aspoň 4 platné z 7; bootstrap po sezónach (nie po búrkach – sezóny sú nezávislé, búrky v sezóne nie).

## 4. Model (krok 3, 4. 10. 2026)

Všetko počíta `npm run model` (`scripts/model-fit.ts`; čisté funkcie modelu v `scripts/lib/powder-model.ts`,
bez importov, aby ich stránka mohla prevziať doslovne). Úplné tabuľky sú v `data/model/REPORT.md`,
koeficienty pre stránku v `data/model/powder-model.json`. Pravda a vzorky ako v §3.9 a §5.1; naviac
**vzorka fitu** = zimné dni nov–apr s pravdou, ručný nový sneh pri akejkoľvek pokrývke, ΔHS automatov len
pri pokrývke ≥ 30 cm; záporné ΔHS (sadanie, topenie) = 0 cm. Skóre vždy mimo vzorky (pri predstihu 0
leave-one-season-out, pri predstihoch zima proti zime) a na primárnej vzorke z kroku 2, aby sa dalo
porovnať s bránou.

### 4.1 Tvar modelu (výsledok)

1. **Úhrn x** (cm) za 24 h okna = Σ hodín zrážky × 0,7 cm/mm, keď je teplota vo výške stanice
   (Open-Meteo `elevation=` výška stanice, tak to robí aj stránka) ≤ 1 °C – **presne dnešné pravidlo
   stránky**. Fitované alternatívy (fáza z wet-bulb, rampa, pomer sneh/voda podľa teploty, výškový
   faktor, vietor) nepridali zručnosť (§4.2).
2. **Rozdelenie pozorovaného úhrnu Y pri danom x** je dvojdielne:
   P(Y > 0) = Φ(h0 + h1·√x) a √Y | Y > 0 ~ N(a + b·√x, c) orezané v nule.
   **P(POWDER_SNEH) = P(Y > 0) · P(√Y ≥ √15 | Y > 0).** Medián a kvantily úhrnu sú z toho istého
   rozdelenia (`hurdleQuantileCm`).
3. **Predstih L** (hodiny od zverejnenia behu do konca okna): len sklon polohy klesá,
   b = b0 + b1·(L − L_ref)/24 h; ostatné koeficienty sú konštantné. L sa oreže na [0, L_max].

| Zdroj | L_ref | platnosť | h0 | h1 | a | b0 | b1 [/deň] | c | fit na |
|---|---|---|---|---|---|---|---|---|---|
| IFS 9 km (`ecmwf_ifs`) | 23 h | 23–131 h (pod 23 h extrapolácia, nad 131 h zafixované) | −1,339 | 0,896 | 1,419 | 0,570 | −0,032 | 0,891 | celé behy 00z/12z, zimy 2024/25 + 2025/26, 6 staníc, 6 460 staničných dní |
| ICON-D2 (`icon_d2`) | 0 h | 0–47 h | −1,594 | 1,700 | 0,933 | 0,875 | −0,086 | 0,727 | Historical Forecast 2022/23 → (14 staníc) + Previous Runs 1 d (6 staníc) |

Príklady pre IFS: x = 10 cm → P ≈ 0,22 (23 h); x = 20 cm → 0,54 (23 h), 0,41 (71 h), 0,27 (131 h);
x = 30 cm → 0,77 (23 h). Pri x = 0 je P(Y > 0) = Φ(−1,34) = 9 % a P(≥ 15 cm) ≈ 0.

### 4.2 Ako sa k tomu došlo (overené)

**Fyzika (3a, predstih 0, Historical Forecast IFS 2016/17–2025/26, 13 899 staničných dní, 381 udalostí,
14 staníc; ICON-D2 2022/23–2025/26, 3 551 dní, 108 udalostí; LOSO, cieľ fitu = stredná kvadratická chyba
√úhrnu):**

| Variant (IFS) | parametre | RMSE √cm | MAE sneh [cm] | bias [cm] | bias 1 700–1 950 m | bias ≥ 1 950 m | AUC@15 |
|---|---|---|---|---|---|---|---|
| surový `snowfall` modelu | 0 | 0,730 | 4,09 | −0,28 | −0,41 | −0,86 | 0,967 |
| **dnešné pravidlo** | 0 | 0,675 | 3,63 | −0,20 | −0,42 | +0,16 | 0,976 |
| fáza z T (rampa) | 2 (stred −0,2 °C, polšírka 1,8 °C) | 0,642 | 3,62 | −0,41 | −0,64 | +0,15 | 0,977 |
| fáza z wet-bulb + pomer podľa T | 4 | 0,642 | 3,63 | −0,41 | −0,68 | +0,16 | 0,977 |
| … + výškový faktor | 5 (β = −0,48/km) | 0,637 | 3,55 | −0,40 | −0,75 | −0,19 | 0,979 |
| … + vietor | 6 | 0,636 | 3,53 | −0,40 | −0,86 | −0,12 | 0,978 |

- Vlastný `snowfall` modelu je horší než zrážky × 0,7 pri T stanice ≤ 1 °C: IFS 9 km rozhoduje o fáze
  v nižšej a teplejšej bunke, teplota prepočítaná na výšku stanice je lepšia. Pri ICON-D2 to isté a navyše
  surový úhrn podhodnocuje o tretinu (násobok 1,35) – to v §4.1 absorbuje poloha rozdelenia.
- Rampa okolo 0 °C zlepší RMSE √cm o 5 %, ale na primárnej vzorke MAE snehových dní nie (4,42 → 4,45–4,59),
  a v pravdepodobnostnej fáze je pravidlo pri každom predstihu rovnako dobré alebo lepšie (cenzurované
  rozdelenie pri 23 h: BSS 0,22 pravidlo vs 0,14 rampa vs 0,14 wet-bulb + pomer + výška; dvojdielne 0,26 vs
  0,23 vs 0,23, pri 71 h 0,21 vs 0,18 vs 0,18). Wet-bulb oproti
  teplote nič nemení. Výškový faktor ťahá jediná vrcholová stanica (Villacher Alpe 2 140 m) a zhoršuje
  pásmo 1 700–1 950 m, kde ležia naše horné stanice – zamietnutý. Vietor nič.
- Ostáva nevyriešený bias pásma 1 700–1 950 m (−0,4 až −0,7 cm/deň, model podhodnocuje); spoločné
  koeficienty opravia len priemer. Overí sa prospektívne.

**Rodina rozdelenia (3b):** cenzurované normálne na √cm (jedna krivka pre nuly aj veľké úhrny) proti
dvojdielnemu. Empiricky (REPORT.md, tabuľka podľa predpovedaného úhrnu): pri x 1–3 cm je 46 % pozorovaní
0 cm, pri 3–6 cm 20 %, ale medián pozorovania je ≈ x (19 cm pri x 15–25). Cenzurované rozdelenie to rieši
strmou polohou (a −2,0, b 1,7) a pri veľkých x prestreľuje (bin p̄ 0,8 → pozorované 0,5–0,65). Dvojdielne
(fyzika = pravidlo, primárna vzorka, mimo vzorky):

| Zdroj | Predstih | n | udal. | BSS cenzurované (95 % CI) | **BSS dvojdielne** (95 % CI) | CRPSS cenz. | **CRPSS dvojdielne** (95 % CI) |
|---|---|---|---|---|---|---|---|
| IFS hist | 0 h | 4265 | 254 | 0,45 (0,36–0,53) | 0,42 (0,35–0,50) | 0,38 | 0,50 (0,47–0,54) |
| ICON-D2 hist | 0 h | 1572 | 81 | 0,57 (0,44–0,68) | 0,54 (0,43–0,64) | 0,54 | 0,58 (0,55–0,62) |
| IFS single | 23 h | 646 | 24 | 0,22 (−0,16–0,40) | **0,26 (0,01–0,42)** | 0,38 | 0,51 (0,39–0,57) |
| IFS single | 35 h | 646 | 24 | 0,23 (−0,10–0,41) | 0,26 (0,06–0,42) | 0,38 | 0,50 (0,41–0,57) |
| IFS single | 47 h | 646 | 24 | 0,06 (−0,25–0,26) | 0,19 (0,00–0,36) | 0,23 | 0,43 (0,33–0,52) |
| IFS single | 59 h | 646 | 24 | 0,20 (−0,03–0,34) | 0,25 (0,07–0,39) | 0,27 | 0,39 (0,26–0,51) |
| IFS single | 71 h | 646 | 24 | 0,16 (−0,15–0,36) | **0,21 (0,00–0,37)** | 0,25 | 0,39 (0,28–0,48) |
| IFS single | 83 h | 646 | 24 | 0,09 (−0,15–0,22) | 0,12 (−0,01–0,22) | 0,18 | 0,30 (0,18–0,40) |
| IFS single | 95 h | 646 | 24 | 0,04 (−0,17–0,24) | 0,09 (−0,05–0,26) | 0,22 | 0,33 (0,22–0,44) |
| IFS single | 107 h | 646 | 24 | 0,06 (−0,21–0,24) | 0,13 (−0,02–0,26) | 0,20 | 0,35 (0,24–0,44) |
| IFS single | 119 h | 646 | 24 | 0,08 (−0,12–0,26) | 0,10 (−0,02–0,24) | 0,14 | 0,22 (0,09–0,33) |
| IFS single | 131 h | 646 | 24 | −0,13 (−0,53–0,08) | −0,13 (−0,43–0,08) | 0,03 | 0,08 (−0,10–0,20) |
| ICON-D2 prev | 1 d (24–47 h) | 637 | 24 | 0,29 (0,01–0,46) | **0,34 (0,16–0,50)** | 0,34 | 0,55 (0,48–0,61) |

Pri predstihu 0 je cenzurované o 0,03 BSS lepšie (a dobre kalibrované), od 23 h je dvojdielne lepšie vo
všetkom a jeho CI pri 23–71 h neobsahuje nulu. Stránka predstih 0 nepoužíva, preto dvojdielne. Pozn.:
CRPSS = 1 − CRPS / CRPS nepodmieneného dvojdielneho rozdelenia fitovaného na tréningu; BSS proti LOSO
klimatológii po mesiacoch ako v §5.1. Prah udalosti v spojitom rozdelení 15 cm (14,5 cm dáva to isté).

**Zákon podľa predstihu (3c, IFS, krížová validácia zima proti zime, zlúčené cez 23–131 h):** voľných
6 parametrov na predstih vs. jeden fit so sklonmi v predstihu:

| Zákon | parametrov | BSS zlúčené (95 % CI) | CRPSS zlúčené (95 % CI) |
|---|---|---|---|
| h0, h1, b, c lineárne; a, d konštantné | 10 | 0,15 (0,02–0,25) | 0,36 (0,27–0,41) |
| d = 0 | 9 | 0,14 (0,03–0,25) | 0,36 (0,28–0,41) |
| h0 konštantné | 8 | 0,14 (0,03–0,25) | 0,36 (0,28–0,41) |
| h1 konštantné | 7 | 0,14 (0,03–0,25) | 0,35 (0,28–0,41) |
| **len b klesá s predstihom** | **6** | **0,15 (0,04–0,25)** | **0,36 (0,28–0,41)** |
| bez závislosti od predstihu | 5 | 0,14 (0,02–0,24) | 0,35 (0,27–0,41) |

Voľba: najjednoduchší zákon do 0,01 CRPSS od najlepšieho, ktorý zachováva pokles sklonu b (voľné fity:
b 0,69 pri 23 h → 0,25 pri 131 h, h1 1,25 → 0,67, c 0,48 → 0,99). Zákon bez predstihu má v dvoch zimách
rovnaké skóre, ale stránka extrapoluje na predstihy, kde má vzorka málo udalostí; to je rozhodnutie, nie
meranie, overí ho krok 5. Spoľahlivosť zvoleného zákona (primárna vzorka, všetky predstihy): p̄ 0,09 →
pozorované 0,21 (n 341), 0,21 → 0,28 (188), 0,39 → 0,30 (114), 0,57 → 0,60 (25), 0,77 → 0,50 (10);
pri 23–47 h: 0,10 → 0,18 (71), 0,22 → 0,30 (56), 0,40 → 0,41 (34), 0,58 → 0,45 (20), 0,79–0,94 → 0,40–0,50
(9). Nízke pravdepodobnosti sú podhodnotené, vysoké sú na málo prípadoch; nič sa nedolaďuje ručne.

**Kombinácia modelov (3d, tie isté okná, dvojdielne):** len IFS 35 h BSS 0,26 (0,07–0,41), CRPSS 0,50;
len ICON-D2 1 d 0,34 (0,17–0,50), 0,55; vážený priemer úhrnov (váha ICON-D2 0,7) 0,35 (0,17–0,49), 0,56.
Kombinácia je v šume → neprijatá; na D0–D+1 je najlepší samostatný ICON-D2, ďalej IFS.

**Brána z kroku 2:** splnená – pri 23 h 0,26 (0,01–0,42) proti 0,13 surového IFS a −0,04 pravidla;
pri 71 h 0,21 (0,00–0,37) a 83 h 0,12 (−0,01–0,22) proti −0,04 až −0,26; pri predstihu 0 0,42 (0,35–0,50)
proti 0,28–0,30. Dolné hranice CI pri 23–71 h ležia na nule, nie nad ňou – s 24 udalosťami viac nejde.

### 4.3 Predpoklady a hranice modelu

- Zverejnenie IFS = inicializácia + 7 h; len behy 00z/12z (predstihy 23, 35, …, 131 h). Stránka počíta
  predstih ako hodiny od zverejnenia behu, ktorý práve použila, do konca okna D−1 09:00 → D 09:00; pod
  23 h extrapoluje k predstihu 0 (archív pri 0 h dáva b 0,69, zákon 0,60 – konzistentné), nad 131 h drží
  hodnoty pre 131 h, kde je zručnosť ≈ 0 (BSS −0,13, CRPSS 0,08). Dni za horizontom IFS (D+3 a ďalej)
  preto v kroku 4 ostali bez pravdepodobnosti prašanu (archív členov ENS neexistuje, nedá sa overiť; §4.4).
- Koeficienty sú spoločné pre stanice (3 ručné: Villacher Alpe, Kanzelhöhe, Flattnitz; 3 automaty:
  Katschberg, LWD Turracher, LWD Falkert) a dve zimy, 24 udalostí na predstih; intervaly sú široké.
- Okno modelu končí 06 UTC, okno produktu 09:00 SEČ: posun o 2–3 h sa zanedbáva.
- AROME (model stránky pre D0 do 4. 10. 2026) sa overiť nedá; v kroku 4a ho nahradil ICON-D2 s vlastným
  zákonom (0–47 h), IFS 9 km ostal pre D0–D+2 (zákon 23–131 h; §4.4).
- Klimatológia v JSON (štyri vysoké ručné stanice): P(≥ 15 cm) po mesiacoch bez podmienky pokrývky
  (podmienka pokrývky v novembri necháva len dni hneď po búrkach) a sadzba v sezóne prevádzky s pokrývkou.
- Prah ALERTu p* závisí od pomeru nákladov N (zmeškaný powder deň : zbytočná cesta), p* ≈ 1/(N + 1).
  Majiteľ N neurčil, v kroku 4b je preto predvolené p* = 0,20 (N = 4; §4.4, rozhodovacia tabuľka v
  `data/model/REPORT.md`).

### 4.4 Zapojenie do stránky (krok 4a, 4. 10. 2026)

- **Kód:** funkcie modelu sú prenesené do `src/ski-core.js` (`normalCdf`, `powderLawAt`,
  `powderDistribution`, `powderProbAtLeast`, `powderCdf`, `powderQuantileCm`, `publishedAtMs`,
  `powderWindow`, `windowSnowCm`, `powderSnow`); test v `scripts/lib/powder-model.test.ts` porovnáva
  kópiu so `scripts/lib/powder-model.ts` na mriežke predstihov a úhrnov.
- **Koeficienty:** `src/powder-model.ts` (`version` 1, `fittedOn` 2026-10-04) je kópia zákonov z
  `data/model/powder-model.json`; test v `src/ski.test.ts` kontroluje rovnosť, a tiež že fyzika modelu
  (T ≤ 1 °C, 0,7 cm/mm) je presne pravidlo stránky. Do stránky idú v konfigurácii snímky.
- **Snímka v2:** každý deň deterministických horizontov má `powderSnow = { forecastCm, leadH,
  probability, medianCm, p90Cm }`, alebo `null` (medzera v okne, model bez zákona); horizont nesie
  `powderLaw` a `publishedAtMs`. Ansámbel (D+3–D+9) zatiaľ bez pravdepodobnosti – nemá archív členov,
  z ktorého by sa dal fitovať zákon.
- **Okno:** D−1 09:00 → D 09:00 miestneho času na hornej stanici, značky (začiatok, koniec] ako
  „predchádzajúca hodina“ Open-Meteo; úhrn = pravidlo stránky (ako `freshSnowCm`, iné okno).
- **Predstih** = koniec okna − (inicializácia behu + oneskorenie zverejnenia: IFS 7 h ako v backteste,
  ICON-D2 1,5 h, z meta.json); bez metadát behu sa použije čas načítania (predstih vyjde kratší, model
  mierne ostrejší, než je kalibrovaný). Záporný predstih znamená, že okno už skončilo (D0 doobeda) –
  zákon ho oreže na 0.
- **Zdroje:** horizont `now` (D0) prepnutý z GeoSphere AROME na **DWD ICON-D2 2,2 km** – jediný
  krátkodobý model s overiteľným zimným archívom (zákon 0–47 h); AROME archív nemá. Horizont `short`
  (IFS 9 km, D0–D+2) používa zákon IFS (23–131 h, pod 23 h extrapolácia). Overené naživo 4. 10. 2026:
  ICON-D2 cez forecast API vracia všetky štyri premenné v očakávaných jednotkách, minulé dni aj 48 h
  dopredu, CORS `*`, oneskorenie zverejnenia 1,4 h, beh každé 3 h.
- **Stupne a prah (4b, 4. 10. 2026):** `powderSnow.stage` = ALERT (D0–D+1), POZOR (D+2–D+3), VÝHĽAD
  (D+4–D+9) podľa poradia dňa od prvého lyžiarskeho dňa; `powderSnow.alert` = pravdepodobnosť ≥ p*.
  Majiteľ pomer nákladov N nevedel určiť („neviem“, 4. 10. 2026), preto je p* **predvolená hodnota,
  nie meranie**: strediská sú na krátku cestu od domu, zbytočná cesta je lacná a zmeškaný deň drahý,
  N = 4 → p* = 1/(N + 1) = 0,20. Mimo vzorky to deň vopred zachytí 3 zo 4 powder dní (POD 0,75) za
  cenu asi 2,7 falošného poplachu na stanicu a sezónu, tri dni vopred POD 0,38 pri 1,4 falošného
  (rozhodovacia tabuľka v `data/model/REPORT.md`). Jedno číslo v `src/powder-model.ts` (`alert`).
  Pokryté dni: D0 (ICON-D2 aj IFS), D+1 a D+2 (IFS); D+3 by potreboval štvrtý deň horizontu `short`
  (zmena tabuľky stránky), D+4–D+9 ansámbel bez zákona.
- **Ešte nie je:** pravdepodobnosť pre ansámbel, D+3. Zobrazenie v UI pribudlo v kroku 7 (§4.6).


### 4.5 Zložky lyžiarskeho dňa (krok 6)

**6a – dnešné pravidlá stránky proti staniciam (4. 10. 2026).** `npm run rules`
(`scripts/rules-verify.ts`, kalibrácia `scripts/lib/calibrate.ts`), úplné tabuľky v
`data/rules/REPORT.md`, čísla v `data/rules/rules-verification.json`; výsledky v §5.3.

- **Pravda** = hodinové dáta šiestich automatov GeoSphere (Weitensfeld 704 m, Arriach 890 m,
  Flattnitz 1 437 m, Kanzelhöhe 1 520 m, Katschberg 1 635 m, Villacher Alpe 2 117 m; rr, tl, ffx,
  so_h; zimy 2022/23–2025/26) zhrnuté na lyžiarsky deň 10:00–16:00 presne ako na stránke. Dážď na
  stanici = zrážky v hodinách s T > 1 °C (rovnaké pravidlo ako na model; zrážkomer typ nepozná).
  Hodinové značky GeoSphere sú „predchádzajúca hodina“ ako Open-Meteo (krížová korelácia s modelom má
  maximum pri posune 0 pre zrážky, slnko aj nárazy; denné zrážky 06–06 UTC sedia so súčtom značiek
  07..06 na r = 1,000) – overené, nie predpoklad.
- **Čo sa hodnotí:** každé pravidlo ako áno/nie na prahu stránky (deterministicky) a ako logistická
  krivka na hodnote modelu (dve čísla, fit bez testovanej sezóny). Nárazy len na horských staniciach.
- **Rozhodnutia:** (1) áno/nie pravidlá nahradia v kroku 6d kalibrované pravdepodobnosti podľa
  modelu a predstihu – vo všetkých piatich zložkách majú vyšší BSS, deterministické sú väčšinou pod
  nulou (§5.3). (2) Nárazy z IFS 9 km nemajú na vrcholoch zručnosť (AUC 0,74–0,79, bias −5,5 až −6,9
  km/h, kalibrovaný BSS ≈ 0 pri každom predstihu) – zložku vetra pre D+1 a ďalej treba buď vypustiť,
  alebo brať z ICON-D2 len do 47 h a potom z klimatológie; rozhodne 6d. (3) Prahy stránky ostávajú
  (sú to definície „zlého“ a „ujde“ dňa), mení sa len to, že sa k nim dá pravdepodobnosť.
- **Predpoklady:** stanice nestoja na vrcholoch lanoviek (Villacher Alpe je exponovaný vrchol, kde
  deterministický prah 60 km/h funguje, FAR 0,11; na 1 437–1 635 m má FAR 0,71–0,87 – naše horné
  stanice 1 832–2 197 m sú niekde medzi); slnko na stanici meria heliograf, model dáva
  `sunshine_duration`; predstih IFS +7 h ako v §5.1.


**6b/6c – kvalita powderu, oblak, inverzie (4. 10. 2026).** `npm run quality`
(`scripts/quality-verify.ts`), tabuľky v `data/quality/REPORT.md`, výsledky v §5.4, krivky pre
stránku v `data/quality/quality-model.json`.

- **Teplota počas sneženia** (vážená snehom v okne D−1 09:00 → D 09:00; pásma z literatúry, nefitujú
  sa: suchý ≤ −4 °C, vlhší −4…−1 °C, mokrý > −1 °C): ICON-D2 ju trafí (MAE 0,5 °C, zhoda pásma 0,88,
  P(stanica suchý │ model suchý) 0,76), IFS je o 1,0 °C príliš studený a „suchý“ hlási dvakrát častejšie,
  než sa stane. Rozhodnutie: značka pásma z ICON-D2 priamo, z IFS s korekciou +1,0 °C (jedno číslo,
  overené na troch predstihoch: −1,0 / −1,2 / −1,2 °C). Hustota snehu sa nemeria – pásmo je
  predpoklad, teplota je overená.
- **Vietor počas sneženia** („nezničený vetrom“): na snehových dňoch je náraz > 35 km/h na staniciach
  normou (77 %) a žiadny model ho nerozlíši (BSS kalibrované −0,02 až −0,29, pri 60 km/h −1,3 až −2,7).
  Rozhodnutie: značka vetra pri powderi sa **nevydáva**; stránka nesie len surový najsilnejší náraz v
  okne ako informáciu bez nároku na zručnosť.
- **Inverzia o 13:00** (vrchol teplejší než údolie): ICON-D2 BSS kalibrované 0,52 (0,41–0,60), AUC 0,96
  na troch dvojiciach staníc; IFS bez zručnosti (−0,05). Rozhodnutie: príznak inverzie len z ICON-D2
  (D0), logistická krivka na modelovom rozdiele T vrchol − údolie; dvojice staníc majú prevýšenie
  630–1 230 m, strediská 270–1 030 m – prenos je predpoklad.
- **Slnečný vrchol nad sivým údolím** (vrchol ≥ 3 h slnka, údolie < 1 h): 3 % dní, ani jeden model
  (BSS ≈ 0). Rozhodnutie: nevydáva sa.
- **Zamračenie:** k predpovedanému slnku pridajú nízka oblačnosť a vlhkosť z ICON-D2 zručnosť (0,54 →
  0,62, intervaly sa neprekrývajú), z IFS nie (0,54 → 0,55). Rozhodnutie: ICON-D2 krivka s tromi
  vstupmi (slnko, nízka oblačnosť, vlhkosť; stránka si ich doťahuje len pre deterministické horizonty),
  IFS so slnkom.
- **Dobrý deň stránky** (dážď < 0,2 mm, náraz ≤ 40 km/h, slnko ≥ 1 h na jednej stanici): dnešné áno/nie
  má BSS −0,06 (IFS) / 0,06 (ICON-D2) – ako pravdepodobnosť bez zručnosti; súčin troch nezávisle
  kalibrovaných zložiek 0,35 / 0,44 a priama logistická kalibrácia 0,35 / 0,44 sú rovnaké. Rozhodnutie:
  pravdepodobnosť dobrého dňa = súčin (1 − P dážď)(1 − P veterno)(1 − P zamračené) – jednoduchšie,
  priehľadné a rovnako dobré; nezávislosť je zjednodušenie, ktoré dáta na tejto vzorke nepotrestali.
- **Krivky pre stránku (6d):** jedna logistická krivka na zložku a model z Historical Forecast
  (predstih 0, štyri zimy, šesť staníc); závislosť od predstihu sa nemodeluje – podľa §5.3 sa krivky do
  ~3 dní menia málo (dážď a −5,3 → −4,6, b 2,7 → 2,0) a za tým zručnosť mizne, čo sa prejaví v
  prospektívnom overení.

**6d – zapojenie do stránky (4. 10. 2026).** `src/quality-model.ts` je kópia krivek z
`data/quality/quality-model.json` (verzia 1, test rovnosti); `dayQuality` v `src/ski-core.js` dáva
každému dňu deterministických horizontov `quality = { rainBad, rainFair, gustBad, gustFair, sunLow,
good, inversion, snowTemp, windowGustKmh }`: pravdepodobnosti udalostí stránky z logistických kriviek
na tých istých agregátoch, z akých vznikajú dnešné verdikty; `good` = (1 − P dážď ≥ 0,2)(1 − P náraz >
40)(1 − P slnko < 1 h); `inversion` (ΔT vrchol − dolná stanica o 13:00 a jej pravdepodobnosť) len z
ICON-D2; `snowTemp` (teplota počas sneženia s korekciou modelu a pásmo suchý / vlhší / mokrý) len pri
≥ 4,9 cm snehu v powder okne; `windowGustKmh` surový náraz v okne bez nároku na zručnosť.
Deterministické horizonty si doťahujú `cloud_cover_low` a `relative_humidity_2m` (ansámbel nie);
odpoveď bez nich sa spracuje s krivkou len zo slnka. Snímka v3; log predpovedí nesie `quality` aj pre
overovacie stanice (stanica je sama sebe dolnou stanicou, bez inverzie). Verdikty stránky
(`status`, `reasons`) ostávajú v snímke; od kroku 7 stránka kreslí podiely z pravdepodobností (§4.6). Overené naživo
4. 10. 2026 (ICON-D2 aj IFS vracajú obe premenné v %).

### 4.6 Zobrazenie na stránke (krok 7, 5. 10. 2026)

> **Od kroku 11b (9. 12. 2026) stránka toto zobrazenie nemá:** pruhy dobré / ujde / zlé, dôvody, inverziu
> ani tabuľku deň × stredisko nekreslí (§4.9). Podiely dňa sa počítajú ďalej a idú do logu sezóny; zobrazenie
> prašanu (značka, „okolo / až“, pásmo teploty) ostalo. Text nižšie je záznam stavu z októbra 2026.

Majiteľ 5. 10. 2026 rozhodol, že stránka má ukazovať pravdepodobnosti namiesto áno/nie („Ano zobrazovat
pravdepodobnosti“); pôvodné „UI/UX nerieš“ zo zadania tým padlo. Plán kroku (jeden vizuálny jazyk, podiely
aj pri deterministických dňoch, prašan s ALERTom, dôvody od 20 %, živé načítanie do `docs/`) schválený
„Áno“ s odporúčanými voľbami.

- **Podiely dňa (overené):** deterministické dni nesú `goodPct / fairPct / badPct` ako ansámblové
  (`dayShares` v `src/ski-core.js`): P(zlé) = 1 − (1 − P dážď ≥ 1 mm)(1 − P náraz > 60 km/h), P(dobré) =
  súčin z §4.5, pri mäkkom snehu dole (teplotné pravidlo, deterministicky, nové pole `softSnow`) 0, ujde =
  zvyšok; celé percentá so súčtom 100. Súčin pre zlý deň má mimo vzorky rovnaký BSS ako priamy fit
  (ICON-D2 0,24 pri 0 h, 0,29 pri 1 d; IFS 0,05 – nárazy z IFS nemajú na vrcholoch zručnosť), §5.4. Snímka
  v4; log predpovedí nesie podiely.
- **Čo stránka kreslí:** karta najbližšieho dňa a trojdňová tabuľka majú pruh dobré / ujde / zlé a
  „dobré X %“ ako 10-dňový výhľad (tam ostávajú podiely scenárov, v poznámke a v texte metódy výslovne
  nekalibrované); slová Dobré / Ujde / Zlé zmizli, ostali len pre model bez kriviek (nenastáva) a
  „Nedostatok dát“. Riadok dôvodov = zložky s pravdepodobnosťou ≥ 20 % (dážď dole / slabý dážď dole,
  nárazy nad 60 km/h / veterno, zamračené), mäkký sneh dole a pri D0 inverzia ≥ 50 % („hore teplejšie než
  dole“). Riadok „Prašan do rána (≥ 15 cm)“ s P(POWDER_SNEH); pri `alert` značka POWDER ALERT (D0–D+1) /
  POWDER POZOR (D+2) v samostatnom riadku karty a v bunke tabuľky; „Nový sneh do rána: okolo (medián), až
  (90. percentil)“ pri p90 ≥ 1 cm s pásmom suchý / vlhší / mokrý; v tabuľke „prašan X %“ od 5 %. Stará
  značka „prašan“ (10 cm / 72 h) sa nezobrazuje, pole `powder` ostáva. Náraz v okne sa nezobrazuje (bez
  zručnosti). Text „Ako sa počítajú percentá?“ vysvetľuje kalibráciu, hranice (~3 dni) a prašan z
  konfigurácie; pätička uvádza GeoSphere Austria (CC BY 4.0) a eHYD (Datenquelle: ehyd.gv.at) ako zdroje
  kalibrácie. Staničné dáta LWD Kärnten sa na stránke neuvádzajú (súhlas podľa majiteľa prišiel 11. 12. 2026, merania sa však na stránke neukazujú, §2; lavínovú správu LWD
  uvádza pätička od kroku 9, §4.8).
- **Predpoklady (voľby zobrazenia, nie merania):** prah 20 % pre dôvody, 5 % pre riadok prašanu v
  tabuľke, 50 % pre inverziu; slová pásiem; „okolo / až“ pre medián a p90. Pri rovnakej modelovej teplote
  hore a dole dáva krivka inverzie 62 % – nulový modelový rozdiel je už inverzia oproti bežnému poklesu
  teploty s výškou, teda správne, nie chyba.
- **Testy a kontrola:** `src/ski.test.ts` – podiely (súčin, mäkký sneh, medzera, ansámbel nezmenený),
  stránka (56 pruhov, žiadne slovné verdikty, dôvody s percentom, mäkký sneh, inverzia, text metódy z
  konfigurácie), prašan (riadok, značka, okolo / až, pásmo). Rozloženie overené v headless Chrome na šírke
  telefónu aj plochy; značka ALERT dostala vlastný riadok, lebo v stĺpci hodnôt lámala popis.

### 4.7 Snehová pokrývka ako predpoklad dňa (krok 8, 16. 10. 2026)

> **Od kroku 11b (9. 12. 2026) stránka „Bez snehu“ neukazuje** – kreslí priamo modelovú výšku snehu pri
> každej stanici (§4.9) a od kroku 11c výšku zo snehovej správy (§4.10). Brána sa počíta ďalej pre log.

Majiteľ 16. 10. 2026 ukázal, že stránka v októbri kreslí „dobré 0 %“ a oranžový pruh, hoci nikde nie je
sneh: pravidlá hodnotia počasie lyžiarskeho dňa, nie to, či je na čom lyžovať. Plán kroku (brána z
overenej modelovej pokrývky + sezónne termíny ako poznámka; sivé „Bez snehu“ bez pruhu a percent, prašan
ostáva; posledný deň výhľadu) schválený s odporúčanými voľbami.

- **Dáta:** Open-Meteo `snow_depth` (m) dávajú IFS, ICON-D2 aj všetkých 51 členov ansámblu, bez CORS
  problémov. V archíve Historical Forecast ho má ICON-D2 od zimy 2022/23, IFS 9 km až od roku 2025 (s
  dierami, napr. 3/2025 chýba), ansámbel 0,25° vôbec. `npm run backtest:fetch -- --only=snow` →
  `hist-snow-<model>.json` v cache (36 volaní, 12 MB).
- **Overenie** (`npm run cover` = `scripts/cover-verify.ts`, výsledky §5.5, `data/cover/`): model o
  06 UTC proti nameranej výške snehu ráno na 17 radoch z 15 miest (ručné GeoSphere, automaty, LWD, eHYD do
  2023; Kanzelhöhe a Flattnitz ručne aj automat; SNOWGRID vynechaný ako model), mesiace nov–apr, udalosť
  stanica ≥ 30 cm (podmienka pokrývky z kroku 1). BSS proti klimatológii radu a mesiaca z jeho dlhého
  záznamu od 1998/99 bez testovanej sezóny (krátke rady ju berú z dlhého ručného radu na tom istom mieste
  alebo z blízkej stanice), CI blokový bootstrap so 60-dňovými blokmi. ICON-D2: 6 971 dvojíc, 4 zimy,
  kalibrovaný BSS 0,31 (0,17–0,43), AUC 0,95, P(stanica ≥ 30 │ model 0 cm) = 0,01, P = 0,5 pri 30,5 cm
  modelu; samotné áno/nie „model ≥ 30 cm“ má BSS len 0,02 (−0,18–0,20) – hodnotu dáva kalibrovaná krivka.
  Bias +2,5 cm v pásme 1 200–1 700 m, −15 cm nad 1 700 m (ťahá Villacher Alpe −28 cm, LWD body v
  1 800–1 900 m sú bez biasu). IFS 9 km: v zime 2024/25 má výšku snehu len 7 dní (vynechané), ostáva jedna
  zima a 1 609 dvojíc; krivka sa mimo vzorky overiť nedá a aj v rámci vzorky má BSS −0,50, AUC 0,82,
  biasy staníc −43 až +23 cm → ako brána nepoužiteľný. Na spoločných dňoch IFS − ICON-D2 −5,7 cm, MAE
  16 cm, zhoda áno/nie 0,80.
- **Prepočet 23. 10. 2026 (krok 10d):** pôvodné čísla (ICON-D2 BSS 0,46 (0,36–0,55), IFS 0,25, „17 staníc“,
  IFS „2 zimy“) stáli na klimatológii len z dvojíc: rady s jednou sezónou dvojíc (eHYD, LWD; 1 538 zo 6 971)
  dostali natvrdo 0,2 namiesto vlastných okolo 0,6, čo BSS nadsadilo, a 10-dňové bloky podhodnotili
  neistotu. Krivka (fit klimatológiu nepoužíva) ani rozhodnutie „brána len z ICON-D2“ sa nemenia.
- **Rozhodnutia:** krivka len z ICON-D2 (`src/cover-model.ts`: a −6,7266, b 1,2188 na √cm, kópia
  `data/cover/cover-model.json`, test rovnosti v `src/ski.test.ts` od kroku 10b, 23. 10. 2026). Úroveň
  pokrývky pre všetky horizonty = ICON-D2 pri hornej
  stanici o otváracej hodine prvého dňa (`coverAnchors` v `src/ski-core.js`); ostatné modely k nej
  pridajú len svoju zmenu odvtedy (`snowCover` s `anchorCm`), ansámbel po členoch (medián cm, priemer
  P). Brána na stránke: P(pokrývka ≥ 30 cm) < 0,5 → „Bez snehu“, deň sa nehodnotí (pruh a dôvody sa
  nekreslia, prašan, teploty a vietor ostávajú). Bez hodnoty (chýbajúca premenná, medzera o 09:00) sa
  nebráni – chýbajúce dáta nikdy neznamenajú „bez snehu“. Snímka v5; log nesie `snowCover` pre strediská
  aj overovacie stanice (kotvené rovnako na stanici).
- **Sezóna stredísk:** `season` pri stredisku v `src/config.ts` z oznámení na 2025/26 (Bad
  Kleinkirchheim 5. 12.–6. 4. z infolistu strediska; Turracher Höhe 22. 11.–26. 4. bergfex; Falkert od
  13. 12. austria.info, koniec 6. 4. predpoklad; Hochrindl 6. 12.–15. 3. austria.info a lyžiarska škola).
  Mimo nich stránka pridá poznámku „mimo sezóny (bežne od … do …)“, nič viac – či lanovky bežia, povie
  snehová správa.
- **Posledný deň výhľadu:** ansámbel na Open-Meteo siaha ~240 h od behu, ráno preto desiaty deň nemá
  hodiny prevádzky. Snímka vypustí koncové dni bez verdiktu vo všetkých strediskách (diera uprostred ostane
  dierou), stránka ukáže „Výhľad na 9 dní“ s poznámkou, že deň pribudne s novým behom.
- **Predpoklady:** kotvenie zmeny (model zmenu výšky snehu predpovedá rozumne, úroveň nie) nie je
  overené – overí ho sezóna 2026/27 z logu; prah 0,5 je voľba zobrazenia (zodpovedá ~30 cm modelu);
  krivka pooluje stanice 700–2 140 m; sezónne termíny sú orientačné a menia sa rok od roka.
- **Testy:** pokrývka priamo / kotvená / bez hodnoty, ansámbel po členoch, orezanie výhľadu a diera
  uprostred, stránka („Bez snehu“ bez pruhu, poznámka sezóny s prelomom roka, kratší výhľad s vysvetlením).

### 4.8 Lavínové nebezpečenstvo na karte (krok 9, 16. 10. 2026)

> **Od kroku 11b (9. 12. 2026)** nie je stupeň na karte, ale v riadku „Lavíny (1–5)“ tabuľky „Teraz“ pre
> výšku každej stanice (`avalancheAt`, §4.9) a vo vete pod ňou; zdroj, platnosť a čítanie správy platia ďalej.

Majiteľ 16. 10. 2026: pridať lavínové nebezpečenstvo k strediskám; písomnú žiadosť LWD Kärnten odoslal.
Plán schválený s odporúčaným zobrazením (stupeň + výška + denný chod + tendencia, bez nemeckého textu správy).

- **Zdroj (overené 16. 10. 2026):** LWD Kärnten vydáva od 29. 11. 2025 správu v spoločnom systéme Euregia
  (ALBINA; blog.avalanche.report „NEWS in Avalanche Bulletins for 2025/26 season“: cezhraničné spoločné
  bulletiny s Východným Tirolskom, automatický preklad do 6 jazykov). Súbory:
  `https://static.avalanche.report/bulletins/<dátum>/<dátum>_AT-02_de_CAAMLv6.json` (CAAML v6 JSON, ~10 kB,
  HTTP 301 na `avalanche.report`, CORS `*`; aj en/it/fr/es/ca/oc a XML; `AT-02.json` v tom istom priečinku je
  interný formát ALBINA s autormi). V priečinku `latest/` sú len regióny Euregia (EUREGIO, AT-07, IT-32-BZ,
  IT-32-TN), AT-02 nie – preto adresa podľa dátumu. Sezóna 2025/26: súbory 28. 11. 2025 – 1. 5. 2026, mimo nej
  404 (API `api.avalanche.report/albina/api/bulletins/latest?region=AT-02` → 2. 5. 2026, samotné volania
  `caaml/json` pre AT-02 vracajú prázdny zoznam). Zrkadlo všetkých služieb EAWS
  `static.avalanche.report/eaws_bulletins/<dátum>/<dátum>-AT-02.json` (pyAvaCore) existuje tiež, ale celý
  archív bol 7. 10. 2026 pregenerovaný (last-modified), preto berieme originál. Vlastný web LWD Kärnten
  strojový výstup nemá (navigácia: info, standards, wetter-schneedecke, blog); starý zdroj
  `avalanche-warnings.eu/public/kaernten/caaml` má expirovaný certifikát. Štajersko (dolná stanica Turrachbahn)
  vydáva cez rakúsku platformu `static.lawinen-warnung.eu/bulletins/` (AT-03…AT-06, `latest/` má len SI a
  GEOSPHERE), licencia neoverená – nepoužité.
- **Licencia:** stránka Open Data avalanche.report (`/content/more/open-data/en.html`): „All data provided,
  such as the avalanche report, weather station data, etc., are licensed under CC BY 4.0“. Správa Kärnten je
  súčasťou tohto spoločného reportu, preto ide na stránku s uvedením zdroja (pätička: Lawinenwarndienst
  Kärnten v spoločnej správe lawinen.report, CC BY 4.0). Písomný súhlas LWD (žiadosť majiteľa z 16. 10.)
  ostáva relevantný len pre staničné SMET súbory (§3.5).
- **Časy:** vydanie o 17:00 miestneho času na nasledujúci deň s platnosťou 17:00 → 17:00 (`validTime`
  16:00Z v zime, 15:00Z v letnom čase), o 8:00 možná aktualizácia, ktorá prepíše ten istý súbor
  (`publicationTime` 07:00Z, napr. 1. 12. 2025 a 25. 1. 2026; príručka avalanche.report). Pre deň lanoviek D sa
  skúša súbor D, potom D−1 (po 16:00 je D zajtrajšok a jeho správa vychádza až o 17:00; stránka vtedy napíše
  „správa na D−1, platí do 17:00“); nič staršie, lebo správa, ktorá skončila včera, o dnešku nehovorí. 404 je
  stav „bez správy“, nie chyba (bez opakovania); zlyhanie siete alebo neznámy tvar nechá stránku bez správy
  s vetou pod nadpisom a predpoveď nestratí. CI o 16:13 UTC už vidí večerné vydanie; otvorená stránka sa
  obnoví do hodiny a vezme aj rannú aktualizáciu. **Od kroku 10b (23. 10. 2026)** sa D−1 berie len kým platí
  (`avalancheCurrent`): na konci sezóny služby alebo v deň bez nového vydania by sa inak prepadnutý stupeň
  tváril ako dnešný. Snímka s prepadnutou správou sa kreslí ako bez správy a otvorená stránka sa vtedy
  obnoví sama (`snapshotStale`, §2). Ak nové vydanie o 17:00 ešte nie je vonku, stránka je do ďalšej
  obnovy (najneskôr o hodinu) bez správy.
- **Regióny:** mikroregióny EAWS z `regions.avalanches.org/micro-regions/AT-02_micro-regions.geojson.json`
  (polygóny s `start_date`/`end_date`; Kärnten prekreslené k 1. 10. 2022 a 1. 8. 2025), bod v polygóne pre
  stanice lanoviek: Kaiserburgbahn II → AT-02-04-02 Nockberge Süd (Sonnwiesenbahn dole je v AT-02-04-01),
  Falkertlift → AT-02-04-01 Nockberge Mitte, Kornockbahn → AT-02-04-01 (Turrachbahn dole → AT-06-18,
  Štajersko), Kruckenlift → AT-02-05-02 Gurktaler Alpen Süd. Stránka berie región hornej stanice (tam sa
  lyžuje). `npm run regions` (`scripts/avalanche-regions.ts`, cache 7 dní) to zopakuje pred sezónou a skončí
  chybou, keď `avalancheRegion` v `src/config.ts` nesedí.
- **Čo sa berie:** `dangerRatings[]` (`mainValue` low/moderate/considerable/high/very_high → 1–5;
  `no_snow`/`no_rating` bez stupňa), `elevation.lowerBound`/`upperBound` (metre ako reťazec alebo
  `treeline`), `validTimePeriod` all_day/earlier/later, `tendency[0].tendencyType`, `regions[].name`,
  `publicationTime`, `validTime`. Texty (`highlights`, `comment`) sa neberú (rozhodnutie majiteľa; stránka na
  správu odkazuje). Tvary zo sezóny 2025/26 (13 dní prezretých): jeden stupeň na celý deň; dva stupne s
  hranicou 1800/1900 m; ráno/popoludní s hranicou lesa (25. 1. 2026); v apríli správa bez Nockberge Süd a
  Gurktaler Alpen (región → null, karta „Lavínová správa pre túto oblasť nevyšla“). Fixtúry
  `src/fixtures/avalanche/` sú tieto skutočné súbory orezané na bulletiny s našimi regiónmi.
- **Zobrazenie (§4.6):** riadok pod hlavičkou karty (za značkou prašanu, pred dôvodmi): číslo vo farbách
  stupnice EAWS (1 #ccff66, 2 #ffff00, 3 #ff9900, 4 #ff0000, 5 #800000, vždy s číslom) + slovenský názov
  stupňa (nízke, mierne, zvýšené, vysoké, veľmi vysoké – slová stupnice HZS), „nad/pod 1800 m“, „nad/pod
  hranicou lesa“, „ráno …; popoludní …“, „ďalší deň bez zmeny / stúpa / klesá“, názov regiónu; odkaz
  „Lavínová správa“ na `lawinen.report/bulletin/<dátum>`; v riadku zdroja sekcie „lavínová správa dnes 8:00“;
  bez správy jedna veta pod nadpisom a žiadny odkaz; odsek v „Ako sa počítajú percentá?“ a pätička so zdrojom
  a licenciou. Tabuľky na 3 a 10 dní bez lavín – správa je na jeden deň, pre D+1 má len tendenciu.
- **Snímka v6:** `avalanche: { date, publishedAtMs, validFromMs, validToMs, pageUrl, resorts: { <id>:
  { regionId, regionName, ratings: [{ level, period, lower, upper }], maxLevel, noSnow, tendency } | null } }
  | null`. Log predpovedí (§5.2) sa nemení, nesie len `snapshotVersion` 6.
- **Testy:** adresa a poradie dní; parser na štyroch skutočných dňoch + syntetický `no_snow`/`no_rating` a
  chybný tvar; snímka v6 a odmietnutie v5; generátor s podvrhnutým `fetch` (D → 404 → D−1; všetko 404 →
  null; zlyhanie siete → null bez výnimky); stránka (riadok na každej karte, denný chod, región bez správy,
  včerajšia správa po 16:00 s „platí do dnes 17:00“, bez správy jedna veta a bez odkazu, pätička, odkazy
  len na povolené adresy).
- **Limity:** stupeň platí pre voľný terén mimo zabezpečených zjazdoviek; na otvorenej zjazdovke rozhoduje
  stredisko (stránka to píše). Jeden región na stredisko; Turracher Höhe má dolnú stanicu v Štajersku s inou
  službou. Zdroj je tretia strana (Euregio) – pri zmene adresy alebo sady regiónov stačí `avalanche` v
  `src/config.ts`.

### 4.9 Počasie v troch výškach (krok 11a, 9. 12. 2026; od kroku 14 len hore a dole)

Majiteľ chce pri každom stredisku počasie dole, v strede a hore – teraz a na 3 a 5 dní – a predpokladaný
nový sneh. Krok 11a pridáva dáta do snímky; stránka ich kreslí od kroku 11b (odsek „Zobrazenie“ nižšie).

- **Tri stanice:** dolná a horná ako doteraz, k nim `mid` v `src/config.ts`: Bad Kleinkirchheim
  medzistanica Kaiserburgbahn 1 363 m, Turracher Höhe dolná stanica Kornockbahn v sedle 1 785 m, Falkert a
  Hochrindl stred trate hlavného vleku (1 969 m, 1 607 m; medzistanicu nemajú). Polohy z línií lanoviek v
  OpenStreetMap, výšky z údajov strediska alebo z modelu terénu Copernicus 90 m. V požiadavke idú stredné
  stanice až za všetkými pármi (index 2R + r), aby páry, z ktorých sa počíta všetko kalibrované, ostali na
  mieste; ansámbel ich nesťahuje.
- **Čo sa medzi výškami naozaj líši:** teplota (Open-Meteo ju prepočíta na výšku), teda dážď alebo sneh z
  tých istých zrážok bunky, a modelová výška snehu, keď stanice padnú do rôznych buniek. Zrážky, nárazy,
  slnko a celková oblačnosť sú hodnoty bunky.
- **Vietor (od kroku 16)** je `wind_speed_10m`: 10 m nad terénom tej istej bunky, modelu a behu ako nárazy
  (`wind_gusts_10m`), bez prepočtu na výšku stanice. Vietor je hodnota v čase údaja, náraz maximum hodiny,
  ktorá ním končí. Kde ho odpoveď napriek tomu dá nad nárazom, oreže sa na náraz (`meanWind`; náraz sa
  nezvyšuje) a kontrola `windOverGust` taký údaj vypíše v logu stiahnutia. Je to vietor bunky modelu, nie
  exponovaného vrcholu – proti meraniam neoverené. V krokoch 11a–15 sa priemer bral z tlakových hladín ako
  oblak nižšie; bol to vietor voľnej atmosféry a vychádzal nad nárazmi (§2, krok 16).
- **Oblak vo výške stanice** (do kroku 15 aj vietor) sa berie z tlakových hladín: oblačnosť hladiny pod
  stanicou a nad ňou, lineárne podľa geopotenciálnej výšky (`atHeight`); mimo rozsahu hladín najbližšia.
  Overené naživo 9. 12. 2026: ICON-D2 má na Open-Meteo 900, 850, 800 a 700 hPa (750 nie) do 48 h; `ecmwf_ifs`
  (9 km) nemá žiadne hladiny; `ecmwf_ifs025` má 925, 850 a 700 hPa (800 nie); ICON-EU má všetky do 120 h.
  Horizont `short` preto posiela druhú požiadavku na `ecmwf_ifs025` (`levelsUrl`) – ten istý model, hrubšia
  mriežka. Keď zlyhá, stránka nevie, či je stanica v oblaku, a nič iné sa nestratí.
  **Neoverené:** hladina pod terénom modelu je extrapolácia; medzi 850 a 700 hPa (1 500 a 3 000 m) sa pri IFS interpoluje cez celú výšku stredísk.
- **Pásik oblačnosti (krok 17)** v grafe dňa ukazuje celkovú oblačnosť bunky po hodinách (pri IFS v kroku
  modelu) v štyroch stupňoch s hranicami oblohy nižšie (`cloudLevel`); zrážky ani oblak vo výške stanice doň
  nevstupujú – tie nesú riadok „Zrážky“ a pásik „Viditeľnosť“.
- **Obloha** jedným slovom (`skyOf`): mokrá hodina (od 0,2 mm; v kroku 11a 0,1 mm, zdvihnuté v 11b, lebo dve hodiny po 0,1 mm nazývali
  deň „prší“) je sneh alebo dážď podľa teploty stanice
  (do +1 °C sneh, pravidlo stránky); inak „v oblaku“, keď oblačnosť vo výške stanice dosiahne 80 %; inak
  jasno / polojasno / oblačno / zamračené podľa celkovej oblačnosti bunky (do 20 / 60 / 90 %). Deň (hodiny
  prevádzky) sa volá po zrážkach od dvoch mokrých hodín, po oblaku od štyroch hodín v ňom, inak po priemernej
  oblačnosti. Všetky prahy sú voľby zobrazenia v `SKI_CONFIG.weather`, nie overené hodnoty. Viditeľnosť v
  metroch má na Open-Meteo len IFS (ICON-D2 nie), preto sa nepoužíva.
- **Nový sneh** pre každú stanicu: to isté okno ako prašan (9:00 predošlého dňa až 9:00) a to isté pravidlo,
  surový úhrn modelu (`newSnowCm`); k tomu sneh počas prevádzky (`snowDayCm`). Kalibrovaná pravdepodobnosť
  prašanu ostáva len pre hornú stanicu (§4.1).
- **Výška snehu** po staniciach: z ICON-D2 priamo, v IFS úroveň ICON-D2 z prvého dňa plus zmena IFS – rovnaký
  neoverený predpoklad ako pri pokrývke (§4.7). Je to prírodný sneh bunky modelu, nie sneh na zjazdovke
  (9. 12. 2026 model 9–23 cm, snehová správa Bad Kleinkirchheim 40 / 80 cm).
- **„Teraz“** je hodina modelu ICON-D2, nie meranie: najbližšie živé stanice GeoSphere sú 7–14 km od
  stredísk v údoliach (Arriach, Flattnitz, Kanzelhöhe). Snímka nesie hodinové čiary od hodiny načítania na
  12 h dopredu (`current`), aby stránka ukázala hodinu najbližšiu k času čítania.
- **Lavíny podľa výšky** (`avalancheAt`): stupeň pásma správy, v ktorom stanica leží („nad 1 800 m“ od
  1 800 m vrátane); „hranica lesa“ sa berie ako 1 900 m (`weather.treelineM`, odhad pre Nockberge). Na 3 a
  5 dní lavínová predpoveď neexistuje – správa je na jeden deň s tendenciou na ďalší.
- **Zvláštnosť Open-Meteo pri IFS (overené 9. 12. 2026):** `elevation=` teplotu prepočíta gradientom
  0,65 °C / 100 m len vtedy, keď sa žiadaná výška líši od výšky bunky modelu o viac ako 100 m; v pásme
  ±100 m vráti hodnotu bunky bez úpravy (Hochrindl: bunka 1 519 m, 1 420–1 610 m dáva tú istú teplotu,
  1 620 m o 0,7 °C nižšiu). Dolná a stredná stanica Hochrindlu tak majú z IFS rovnakú teplotu. ICON-D2 toto
  pásmo nemá. Kalibrácie (§4) vznikli s tým istým správaním, nič sa na nich nemení; pri prefite to treba vedieť.
- **Zdroje prevádzky stredísk (rešerš 9. 12. 2026; intermaps a kaernten.at sú od kroku 11c použité, §4.10):** otvorené lanovky a zjazdovky dáva
  pre všetky štyri strediská JSON `winter.intermaps.com/<stredisko>/data` (CORS `*`; robots.txt cestu
  zakazuje, licencia nezverejnená); výšku snehu má prehľad kaernten.at (HTML; podmienky žiadajú písomný
  súhlas) a schneehoehen.de (podmienky prevzatie zakazujú); Bergfex a skiresort.info odpovedajú automatom
  chybou 403 (ochrana proti robotom). Webkamery: foto-webcam.eu vloženie obrázka výslovne povoľuje (odkaz
  na kameru, pomer 16:9, uvedený zdroj) pre Bad Kleinkirchheim, Falkert a Turracher Höhe; Hochrindl
  (PanoCloud) a Kornock (feratel) len so súhlasom.
- **Zobrazenie (krok 11b):** „Teraz“ berie hodinu modelu najbližšiu k času čítania (`nearestHour`); keď je
  od nej ďalej ako 90 minút, nadpis povie „posledná hodina v dátach“. Predpoveď skladá prvý deň z ICON-D2
  a ďalšie z IFS, takže medzi prvým a druhým dňom sa mení model (pri Hochrindli aj mŕtve pásmo teploty,
  nižšie). V bunke dňa: slovo oblohy, teplota od–do za hodiny prevádzky, vietor, nový sneh do rána (okno
  prašanu), zrážky počas prevádzky od 0,5 mm (dážď v mm, sneh v cm) a pokrývka. „Hmla“ znamená stanicu v
  oblaku podľa tlakových hladín, nie nameranú dohľadnosť. Lavínový stupeň je v riadku „Teraz“, lebo správa
  platí jeden deň; pre ďalšie dni stránka stupeň neukazuje. Šanca na prašan je pri dni od 5 %, značka od
  prahu `p*`; platí pre hornú stanicu.
- **Od kroku 12a** sa tabuľka „Teraz“ volá „Počasie“ a nemá riadky „Nový sneh za 24 h“ a „Sneh podľa modelu“
  (`snow24Cm`, `depthCm` v snímke ostávajú); kde sa nižšie a vyššie píše „Teraz“, myslí sa táto tabuľka.
- **Sekcia „Počasie“ od kroku 12b** (namiesto tabuľky dole / stred / hore):
  - *Riadok „teraz“* (`nowFacts`): hodina modelu najbližšia k času čítania z `current`. Teplota hore a
    dole; dole je zvýraznená, keď je jej hodnota (na desatinu) nad 0 °C – presne 0 nie. Vietor je vo výške
    hornej stanice, nárazy sú bunky modelu. Obloha a zrážky sú jedna hodnota: slovo a úhrn hornej stanice;
    keď hore sneží a dole prší, pripíše sa „dole dážď“. Od kroku 12c je sneženie v cm nového snehu za
    hodinu (zrážky × 0,7), dážď v mm. Lavínový stupeň: `avalancheAt` pre hornú a dolnú
    stanicu; rovnaké (vrátane denného chodu) dajú jeden odznak so slovom, rôzne „hore N · dole M“; pod
    ním v tej istej dlaždici tendencia na ďalší deň, oblasť a pri správe z iného dňa jej deň a koniec
    platnosti (`avalancheNote`, krok 12c – samostatná veta pod riadkom zanikla). Bez správy pomlčka
    s dôvodom. Stred
    sa v sekcii nečíta; tabuľka „Predpoveď“ ho má ďalej.
  - *Viditeľnosť hore* (krok 13, `visibilityOf`; pre riadok „teraz“ `visibilityAt`): z hodiny riadku „teraz“ – `inCloud` hornej stanice
    (tlakové hladiny ICON-D2, oblačnosť vo výške stanice ≥ `inCloudPct`), sneh hore za hodinu (zrážky ×
    0,7 pri teplote do 1 °C) a `visibilityM` (IFS 9 km z bunky hornej stanice, celé metre, pripojené k
    hodinám „teraz“ pri skladaní snímky). Poradie od najhoršieho: oblak → zlá; sneh ≥ 0,7 cm/h → zlá;
    IFS < 1000 m → zlá („v okolí hmla“); sneženie (≥ `precipMinMm`) → zhoršená; IFS < 5000 m → zhoršená
    („v okolí opar“); inak dobrá, ale len keď sú známe oblak, zrážky s teplotou aj IFS – inak pomlčka.
    Zlá je zvýraznená ako teplota dole nad nulou.
  - *Čas prevádzky* (`liftHoursOf` v `src/ski-core.js`): vlastné `liftHours` strediska (desatinné hodiny,
    8.5 = 8:30), inak `liftOpenHour` / `liftCloseHour` z konfigurácie (to, z čoho je pás v hodinovom
    priebehu), inak 8:00–17:00. Vlastné hodiny menia len grafy a nočný sneh strediska; verdikty, tabuľka
    „Predpoveď“ a log sezóny ostávajú na spoločných hodinách. Dnes žiadne stredisko vlastné hodiny nemá.
  - *Hodinové čiary* (`liftHourly` v snímke, prvý horizont, ICON-D2): od 13:00 dňa pred prvým dňom lanoviek
    po 23:00 dňa po ňom – teplota hore a dole, vietor vo výške hornej stanice (od kroku 16 10 m vietor bunky), nárazy, zrážky bunky hornej
    stanice a z nich sneh hore (pravidlo 1 °C, 0,7 cm na mm); od kroku 13b aj `topInCloud` (oblak vo výške
    hornej stanice) a `visibilityM` (IFS z bunky hornej stanice, celé metre). Chýbajúca hodina je null.
  - *Grafy* (`liftCharts`): panely so spoločnou osou od otvorenia po záverečnú – teplota (značky
    každú hodinu, plná čiara 0 °C), vietor (plná čiara nárazy, prerušovaná priemerný vietor, obe
    pomenované na pravom konci; hranice `gustFairKmh` a `gustBadKmh`; od kroku 13c priemerný vietor plná
    čiara a nárazy pás nad ňou – `bandZones` ho reže na pásma pod 40, 40–60 a nad 60 km/h s rohmi v
    priesečníkoch, varovné pásma jantárové a oranžové; hranice nesú význam z pravidiel hodnotenia dňa
    „veterno“ a „lanovky môžu stáť“) a od kroku 12c to, čo hore padá:
    „Nový sneh hore (cm za hodinu)“ a „Dážď hore (mm za hodinu)“ ako samostatné panely (stĺpec na hodinu,
    ktorá značkou končí; farba dažďa `--rain` overená proti modrej a oranžovej aj pre poruchy farbocitu;
    od kroku 13c sneh `--snow` o stupeň svetlejší než čiary, pri snehu aj daždi legenda).
    Panel je tam, len keď súčet za čas prevádzky dá aspoň 0,05; bez oboch je pod grafmi jedna veta.
    Od kroku 13b pod panelmi pásik „Viditeľnosť hore“ (`visibilityStrip`): úroveň každej hodiny podľa
    `visibilityOf`, políčko od pol do pol hodiny, rovnaké úrovne spojené do úseku so slovom, s dôvodom
    len keď ho majú všetky hodiny úseku a zmestí sa (odhad šírky 5,2 jednotky na znak); úsek bez slova
    → odtiene pomenované v riadku nadpisu; hodina bez úrovne prázdna. Bublina hodiny pridá úroveň,
    dôvod a vzdialenosť z IFS, `aria-label` úseky s časmi. Bez `weather.visibility` pásik nie je.
    Od kroku 13c má každý úsek `<title>` (hodiny, úroveň, dôvod), prúžky hodín končia nad pásikom a čiara
    „teraz“ ide pod slovom (podložka vo farbe úseku). Pod grafmi riadok s modelom (`H.now.label`); keď
    riadok toho dňa v Predpovedi nie je z prvého horizontu, aj veta, že je z modelu `H.short.label`.
    Zvislá čiara „teraz“ len keď čas čítania padne do osi; slovo „teraz“ stojí nad prvým panelom. `aria-label` zhrnie deň slovami; pásik nad
    každou hodinou má `<title>` s jej hodnotami. Medzera čiaru preruší.
  - *Ktorý deň* (`liftDayAt`): dnes, kým lanovky strediska nezavrú, potom zajtra. Snímka nesie aj deň po
    prvom dni lanoviek, takže neobnovená stránka po záverečnej prepne sama; obnovená má zajtrajšok ako
    prvý deň. Deň, pre ktorý čiary nie sú, nahradí najbližší, ktorý v nich je; nadpis vždy menuje deň a
    pri inom ako dnešnom píše „predpoveď“.
  - *Nočný sneh* (`nightSnow`, `snowBetween`): súčet snehu hore za hodiny, ktoré končia po záverečnej
    predošlého dňa až po otvorenie zobrazeného dňa (pri 9:00–16:00 značky 17:00 … 9:00; pri necelých
    hodinách sa obe hranice berú nadol na celú hodinu). Od 0,5 cm číslo, pod tým „poprašok“, nula „v noci
    nesnežilo“; chýbajúca hodina dá „bez údaja“, nie menší súčet. Kým otvorenie ešte len príde, je pri
    hodnote „(predpoveď)“. Je to úhrn modelu, nie meranie.
  - *Hodinový priebeh na 5 dní:* os je po úsekoch – každý deň rovnako široký, hodina prevádzky 4× širšia
    než hodina mimo nej (28 zo 45 dielov dňa pri 9:00–16:00); polnoci sú zvislé čiary, pod grafom dni.
    Od kroku 13c v rovnakých farbách ako grafy počas prevádzky (CSS premenné `--top`, `--base`, `--snow`,
    `--warn-1`, `--warn-2`): sneh svetlejšou modrou, nárazy nad hranicami vyplnené od hranice nahor;
    `aria-label` povie, koľko hodín sú nárazy nad 40 a nad 60 km/h.
- **Záložky (krok 12a):** strediská sa neukazujú pod sebou, ale po jednom. Pred blokmi je pre každé
  stredisko prepínač (`input[name="sk-tab"]`), jeho `label` je tlačidlo záložky; `tabStyles()` v
  `src/ski-page.ts` píše do štýlov stránky pre každé stredisko pravidlo „skry blok, kým jeho prepínač nie je
  zvolený“ – obrátene by stredisko bez pravidla zmizlo, takto ostane viditeľné. V HTML sú vždy všetky
  strediská, takže prepnutie nič nesťahuje. Otvorenú záložku číta `paint()` z dokumentu pred každým
  prekreslením (rovnako ako voľbu 3 / 5 dní) a pri zmene ju uloží do `localStorage` pod kľúčom `sk-resort`.
- **Snímka v7:** deterministické dni nesú `levels: { base, mid, top }`, každá `{ tempMin, tempMax, windKmh,
  windFrom, precipMm, rainMm, snowDayCm, newSnowCm, depthCm, sky, skyHours }`; strediská prvého horizontu
  `current: { timesMs, gustKmh, levels: { base, mid, top: { tempC, precipMm, windKmh, sky, snow24Cm,
  depthCm } } }`; horizonty `levelsFrom`. Chýbajúca hodina dáva `null`, nie nulu. Log predpovedí nesie pri
  `short` päť dní namiesto troch (D+3 a D+4 pribudli), inak sa nemení.
- **Testy:** poradie bodov a obe požiadavky; interpolácia medzi hladinami a jej okraje; prahy oblohy; tri
  stanice s tou istou zrážkou (dážď dole, sneh hore); názov dňa; bez hladín a s medzerou; druhá odpoveď
  IFS vrátane pokazenej; hodinové čiary „teraz“; lavíny podľa výšky na skutočných správach.

- **Od kroku 14 (9. 12. 2026)** platí z tejto časti len to, čo sa týka hornej a dolnej stanice: stredná
  stanica (`mid`), tabuľka troch výšok, `levels` dní, `hourly` stredísk, `snow24Cm` a `depthCm` v „teraz“
  a modelová výška snehu po staniciach sú preč; tabuľka „Predpoveď“, grafy „Počas prevádzky“ (`liftCharts`)
  a hodinový priebeh na 5 dní nahradil jeden graf (`weatherChart` v `src/ski-ui.js`):
  - *Hodinové čiary* (`liftHourly`) nesú oba deterministické horizonty – ICON-D2 v `now`, IFS 9 km v `short`
    (vietor do kroku 15 z tlakových hladín `ecmwf_ifs025`, od kroku 16 10 m vietor IFS 9 km) – od poludnia dňa pred prvým dňom po koniec posledného dňa
    (aspoň dňa po prvom); navyše `sky`, `cloudPct` a `sunS` pre hlavičku dňa.
  - *Deň* (`liftDay` v `src/ski-core.js`) z hodinových čiar ktoréhokoľvek modelu: teplota hore a dole od–do
    a najsilnejší priemerný vietor a náraz zo značiek od otvorenia po záverečnú; sneh a dážď hore, slnko a
    slovo oblohy (`daySky`: zrážky od 2 mokrých hodín, oblak od 4 hodín, inak priemerná oblačnosť) z hodín,
    ktoré končia v čase prevádzky; `complete`, keď má každá značka teploty, náraz a zrážky. Chýbajúca hodina
    dá null hodnoty, nikdy menší súčet. Hlavička hodinového dňa aj súhrnný deň sa počítajú týmto istým
    spôsobom.
  - *Ktoré dni* (`chartDays`): od prvého dňa lanoviek (`liftDayAt`) po hodinách, kým je deň v čiarach ICON-D2
    `complete` a boli po hodinách aj všetky predošlé; potom súhrny z IFS, kým má deň teplotu hore. Pri
    „Dnes“ jeden deň.
  - *Geometria:* panely dní vedľa seba so spoločnou stupnicou v každom riadku; súhrnný stĺpec 64–88
    jednotiek; deň užší ako 150 jednotiek má na osi len otvorenie a záverečnú a pásik viditeľnosti bez slov.
    Šírka je `view.width` z merania kontajnera; 5 dní na úzkom displeji má hodinové dni aspoň 110 jednotiek
    a posúva sa vnútri `.sk-wx`.
  - *Nočný sneh* medzi dňami: `nightSnow` (súčet `snowBetween` od záverečnej po otvorenie) z hodinových
    čiar modelu nasledujúceho dňa, a keď ten nemá celú noc, z druhého modelu; pri nule bez značky,
    chýbajúca hodina „bez údaja“.
  - *Snímka v12;* log sezóny sa nemení (verdikty, podiely a brána pokrývky ostávajú).
  - *Testy:* hranica hodinových a súhrnných dní (aj s dierou, po záverečnej), hlavičky proti `liftDay`,
    nočná značka, súhrny a ich pásma vetra, dlaždice nad hranicou, šírky 360 / 600 / 1000 px.
- **Od kroku 14b (9. 12. 2026)** je graf rozdelený na „Dnes“ a „Predpoveď“ (obe `weatherChart`):
  - *„Dnes“* = `chartDays(..., 1, ...)`: deň lanoviek (`liftDayAt`), nad ním riadok dňa (`dayHead`, bez mena
    dňa); nočný sneh pred týmto dňom, kým noc neskončila, je značka na ľavom okraji riadku snehu.
  - *„Predpoveď“* = `chartDays(..., 3 alebo 5, ...)`: dni deň lanoviek + 1 až + N; po hodinách, kým je deň
    v čiarach ICON-D2 `complete` a boli po hodinách aj predošlé dni predpovede, potom súhrny z IFS, kým má
    deň teplotu hore. Bez hlavičiek; pod každým riadkom os (`axis`): hodiny, pod nimi deň a dátum
    (`axisDayName`, dlhý tvar, ak sa zmestí), pri súhrne „výhľad“. Nočné značky pred každým dňom, kladené
    zľava doprava so skracovaním textu.
  - *Hodinové čiary* oboch horizontov siahajú po koniec dňa po poslednom dni (`judgeDeterministic`,
    `linesTo`), aby piaty deň predpovede mal hodiny IFS; bez nového sťahovania a bez zmeny logu sezóny.
  - *Geometria:* keď by súhrnný stĺpec v riadku bez hodinových dní klesol pod 64 jednotiek, graf sa posúva
    (rovnako ako hodinové dni pod 64 jednotiek).
- **Od kroku 14c (9. 12. 2026)** sú sneh a dážď hore jeden riadok grafu, **„Zrážky (mm za hodinu)“**, na
  jednej stupnici v milimetroch vody:
  - *Hodinové dni:* stĺpec hodiny je `precipMm` – zelený, keď je hodina snehová (`snowCm > 0`), inak modrý;
    v jednej hodine nikdy oboje.
  - *Súhrnné dni, nočný sneh, riadok dňa, dlaždica:* sneh v mm je `snowCm / snowCmPerMm` – presný opak
    `snowCm` v `src/ski-core.js` (0,7 cm z 1 mm), takže sú to pôvodné milimetre modelu. Deň so snehom aj
    dažďom má v súhrne dva užšie stĺpce vedľa seba, súčty písané od stĺpcov von.
  - *Čo ostalo v cm:* výška snehu zo strediska (pokrývka, nie zrážky) a POWDER ALERT (prah 15 cm nového
    snehu, na ňom je model kalibrovaný). Prah hustého sneženia pre viditeľnosť (`heavySnowCmH`) sa nemenil,
    vo vysvetlivkách je len prepočítaný na mm.
  - *Farby:* sneh `--snow` #2f9e44 (tmavý režim #3ba556), dážď `--rain` #6aabf1 (#5a9ff0); medzi sebou
    OKLab ΔE 22 pri deuteranopii, 25 bez poruchy (tmavý režim 21 a 24). Od kroku 14d inak, pozri nižšie.
- **Od kroku 14d (9. 12. 2026)** platí pre riadok „Zrážky“ a graf „Dnes“:
  - *Jednotky:* stĺpce ostávajú v mm vody (hodinový stĺpec `precipMm`, súhrnný `snowCm / snowCmPerMm`
    na hodinu prevádzky), ale **čísla snehu sú v cm nového snehu** (`snowCm`): značka „v noci +X cm“, súčet
    nad stĺpcom súhrnného dňa, dlaždica „Obloha a zrážky“, slovný opis; bublina hodiny píše
    „nový sneh X cm (Y mm)“. Dážď je všade v mm. Prah `heavySnowCmH` je vo vysvetlivkách znova v cm.
  - *Farby:* sneh `--snow` #ffffff s obrysom `--snow-edge` #5f6b75 (tmavý režim #e6ebef bez viditeľného
    obrysu), dážď `--rain` #6aabf1 (#5a9ff0). Biela je neutrálna, od dažďa ju odlišuje aj prázdny stĺpec
    s obrysom; ΔE medzi nimi 27 pri poruche farbocitu (tmavý režim 25).
  - *Os a šírka:* „Dnes“ má hodiny v riadku nad grafom a kreslí sa na celú šírku okna; riadok dňa nad
    grafom (`dayHead`) je zrušený, takže obloha slovom (`sky`) a hodiny slnka pri „Dnes“ nie sú; súčet
    snehu a dažďa dňa ostáva v slovnom opise grafu, slnko v bubline súhrnných dní „Predpovede“.
- **Od kroku 14e (9. 12. 2026)** kreslí „Dnes“ (`weatherChart` s `count` 1) len hornú stanicu:
  - *Teplota:* jedna čiara `topTempC`; jej časť nad 0 °C má triedu `sk-warm` (`--warn-2` – bledá
    `--warn-1` je farba plôch a 2 px čiaru by neuniesla). Priesečník s nulou sa počíta lineárne medzi
    dvoma hodinovými hodnotami; hodnota presne 0 °C nie je „nad nulou“; medzera v dátach čiaru preruší.
  - *Dolná stanica:* `valleyNote` z `baseTempC` v celých hodinách prevádzky: žiadna hodina nad 0 °C →
    nič; všetky → „dole (výška) celý deň nad nulou, do X °C“; inak hodiny nad nulou ako súvislé úseky
    („11:00 – 15:00“). X je najvyššia teplota dole počas prevádzky.
  - *Nočný sneh* (`nightSnow`) sa pri „Dnes“ nezobrazuje; „Predpoveď“ ho ukazuje pred každým svojím dňom.
  - „Predpoveď“ sa nemení: teplota hore aj dole, legenda staníc pri nadpise riadku „Teplota“.
- **Od kroku 15 (9. 12. 2026)** je graf jeden na deň, so štyrmi tabmi dní (`resortDays`, `daysSection`,
  `dayChart`); „Predpoveď“, denné súhrny a nočný sneh odišli:
  - *Deň a model:* deň sa kreslí z hodín ICON-D2, kým pokrýva každú jeho hodinu prevádzky (prvý deň stačia
    dve hodiny teploty) a z ICON-D2 boli aj všetky dni pred ním; inak z hodín IFS; deň bez dát má tab bez grafu.
  - *Krok modelu:* `modelStepH(horizont, beh, čas)` – IFS 1 h do `steps.hourlyLeadH` = 90 h od behu, potom
    `steps.laterH` = 3 h; bez času behu 3 h; viditeľnosť (do kroku 15 aj vietor) navyše najmenej `levels.stepH` = 3 h, keď
    hladiny pochádzajú z modelu 0,25°. `onStep` vyberá hodiny, ktoré na krok padnú (00, 03, … UTC); ostatné
    hodiny z odpovede Open-Meteo sa nekreslia ani nepočítajú do súhrnov. Dve výnimky: zrážky – súčet za krok
    je súčet hodín, ktoré Open-Meteo z trojhodinovej sumy rozdelí rovnakým dielom, orezaný na čas prevádzky –
    a piktogram oblohy na tabe, ktorý `daySky` počíta zo všetkých hodín prevádzky v odpovedi.
  - *Okraj grafu (15d):* čiara, ktorej prvá hodnota je po otvorení, začína na ľavom okraji v bode, kde
    úsečka od predošlej hodnoty modelu pretne čas otvorenia (lineárne medzi dvoma hodnotami modelu, ako
    každý úsek čiary); rovnako na pravom okraji. Bod nemá, do súhrnov nejde, bez hodnoty mimo prevádzky
    sa nekreslí.
  - *Spoločné stupnice:* rozsah osi Y každého riadku je zo všetkých dní strediska vrátane bodov na okraji;
    výška grafu a poloha riadkov sú v taboch rovnaké.
  - *Tab:* obloha `daySky` z hodín prevádzky, nový sneh ako súčet `snowCm` stĺpcov dňa, inak najnižšia a
    najvyššia teplota hore z kreslených hodnôt; bodka pri nárazoch nad `gustBadKmh` alebo daždi hore.
- **Od kroku 18 (11. 12. 2026)** stránka nemá „Počasie teraz“ (snímka `current` nesie ďalej) ani bodku na
  tabe; riadok „Vietor“ kreslí nárazy ako stĺpce a priemer ako čiaru cez ne, s číslami 0, 40 a 60 na osi;
  pod grafom sú odkazy strediska a pri dni z IFS jedna veta o menšej presnosti (podrobnosti v §2).
- **Od kroku 19 (11. 12. 2026)** je pod riadkom „Vietor“ náraz pri dolnej stanici v čase najsilnejšieho
  nárazu hore (`baseGustKmh`, `gustAtTopPeak`), len kde má dolná stanica vlastnú bunku modelu (§2).

### 4.10 Čo hlásia strediská (krok 11c, 9. 12. 2026)

Majiteľ chce pri stredisku aktuálny počet otvorených lanoviek a zjazdoviek a snehovú správu. To nie je
predpoveď ani výpočet stránky, ale prevzatý údaj strediska; stránka ho ukazuje v časti „Stredisko hlási“ (v krokoch 14b–14e tabuľka bez nadpisu, od kroku 15 znova s nadpisom)
so zdrojom, odkazom a časom poslednej zmeny. Od kroku 12a (rozhodnutie majiteľa) pod tabuľkou riadok so
zdrojom a časom zmeny nie je: zdroje sú s odkazom v dialógu „Použité dáta“ (od kroku 15c; predtým v pätičke a vo vysvetlivkách), mapa strediska medzi
odkazmi strediska; čas zmeny ostáva v snímke (`updatedAtMs`), stránka ho neukazuje.

- **Lanovky a zjazdovky – intermaps.** Všetky štyri strediská majú interaktívnu mapu na
  `winter.intermaps.com/<stredisko>`; jej dáta sú JSON na `…/data?lang=de` (CORS `*`, bez kľúča). Polia
  `lifts[]` a `slopes[]` majú pri každej položke `status`: `open`, `open_ungroomed` (rátame ako otvorené),
  `in_preparation` (ukážeme zvlášť ako „sa pripravuje“), `closed`, `closed_outoforder` a `unknown`.
  Neznámy alebo nový stav sa ráta ako „bez údaja“, nie ako zatvorené. Rátajú sa všetky položky, ktoré mapa
  uvádza – aj vleky, detské pásy a lyžiarske trasy – preto sa súčet môže líšiť od čísla v prospekte
  (Bad Kleinkirchheim 23 lanoviek a 37 zjazdoviek, Falkert 3 a 8, Turracher Höhe 16 a 40, Hochrindl 8 a 11).
  Dĺžky zjazdoviek v mape pri časti položiek chýbajú, preto kilometre neukazujeme.
- **Výška snehu – Kärnten Werbung.** Prehľad `kaernten.at/service/wetter/schneeberichte` je jedna HTML
  stránka s blokom na stredisko (`resortid45` Bad Kleinkirchheim, `resortid152` Turracher Höhe,
  `resortid318` Hochrindl; Falkert v prehľade nie je): „Am Berg“, „Im Tal“, „Letzter Schneefall“ a „Zuletzt
  geändert“. Hodnota, ktorá nie je číslo, alebo chýbajúce políčko je `null` („výšku neuvádza“), nie nula;
  „Im Ort“ nečítame. Stránka bez blokov stredísk (prerábka webu) je chyba čítania, nie „bez snehu“.
  Značku bloku `ok` / `not-ok` nepreberáme – jej význam sme si neoverili.
- **Čas hlásenia** je miestny čas poslednej zmeny (`lastUpdate`, „Zuletzt geändert“), nie čas potvrdenia:
  9. 12. 2026 o 10:11 mal Bad Kleinkirchheim stav lanoviek z 8. 12. 04:05 a snehovú správu z 9. 12. 09:42;
  Falkert pred otvorením (19. 12.) stav z 22. 10. Starý čas teda neznamená zlý stav, a hlásenie preto
  podľa veku neskrývame – ukážeme ho s časom a čitateľ vidí, aké je staré.
- **Kto a ako často číta.** Generátor pri každom čerstvom stiahnutí: štyri požiadavky na intermaps a jedna
  na kaernten.at, každá jeden pokus bez opakovania (CI trikrát denne). Otvorená stránka pri obnove (najviac
  raz za hodinu a po stlačení tlačidla) číta znova len intermaps; kaernten.at čítanie z cudzej stránky
  nepovoľuje, takže snehová správa ostáva z generátora. Čo sa nenačíta, ostane zo staršej snímky so svojím
  časom; hlásenia sú doplnok a ich zlyhanie nikdy nestojí predpoveď. Do logu sezóny sa nezapisujú.
- **Povolenia.** intermaps nemá zverejnenú licenciu a jeho `robots.txt` cesty stredísk robotom zakazuje;
  podmienky kaernten.at žiadajú na prevzatie obsahu písomný súhlas. Majiteľ 9. 12. 2026 rozhodol údaje
  ukazovať so zdrojom a odkazom a oboch požiadať o súhlas. **Kärnten Werbung súhlasil e-mailom 9. 12. 2026**
  (Stabsstelle Brand-Management; e-mail má majiteľ). Pri intermaps je to do odpovede riziko majiteľa;
  každý zdroj má vypínač (`operations.lifts.enabled`, `operations.snow.enabled`), ktorý ho odstráni zo
  stránky a zastaví požiadavky. Nepoužité: Bergfex a skiresort.info (403, ochrana proti robotom – tú
  neobchádzame), schneehoehen.de (podmienky prevzatie zakazujú).
- **Výška snehu strediska a modelu sa líšia a obe sú na stránke:** 9. 12. 2026 Bad Kleinkirchheim hlásil
  80 / 40 cm, model 23 / 9 cm. Model ráta prírodný sneh v bunke, stredisko meria zjazdovku s technickým
  snehom.
- **Snímka v8:** `operations: { resorts: { <id>: { status: { lifts, slopes: { open, total, preparing,
  unknown }, updatedAtMs } | null, snow: { mountainCm, valleyCm, lastSnowDate, updatedAtMs } | null } } }`
  alebo `null`.
- **Testy:** adresa a vypínač; počty podľa stavov vrátane neznámeho; miestny čas v zime a v lete; iný tvar
  odpovede je chyba; snehová správa s prázdnym políčkom, s cudzím strediskom a bez blokov; staršie hlásenie
  ostáva, vypnutý zdroj sa zahodí; generátor pri zlyhaní nič nehodí a vypnutý zdroj nevolá; stránka
  (riadky, zdroj, „bez hlásenia“ namiesto nuly, pätička, vypnuté zdroje); obnova v prehliadači.

### 4.11 Webkamery (krok 11d, 9. 12. 2026)

**Od kroku 12c (9. 12. 2026) sú obrázky vypnuté** (`webcams.enabled: false` v `src/config.ts`,
rozhodnutie majiteľa): stránka ukazuje len odkaz „Webkamera“ pri každom stredisku. Všetko nižšie platí
pre zapnutý stav a ostáva pre prípad, že sa obrázky vrátia.

Majiteľ chce pri stredisku webkameru; rozhodol, že obrázok sa vloží tam, kde to prevádzkovateľ povoľuje,
a inde ostane odkaz.

- **Zdroj: foto-webcam.eu.** Každá kamera má v „Webcam-Infos“ rovnaké podmienky (prečítané 9. 12. 2026
  pre všetkých šesť použitých kamier, `webcam/include/wcinfos.php?wc=<id>`): odkaz na kameru je povolený;
  živé vloženie obrázka je povolené, keď klik na obrázok otvorí stránku kamery
  `https://www.foto-webcam.eu/webcam/<id>/`; obrázok `…/current/<šírka>.jpg` má pomer 16:9 a musí sa tak aj
  ukázať – naťahovať a orezávať je zakázané; zdroj `www.foto-webcam.eu` musí byť zreteľne čitateľný a na
  webe ako klikateľný odkaz. Stránka to plní značkami: obrázok je celý odkazom na kameru, má `width="720"
  height="405"` a v štýloch len `width: 100 %; height: auto` (žiadny `object-fit`), pod každou dvojicou je
  veta „Zdroj: www.foto-webcam.eu“ s odkazom a zdroj je aj v pätičke. Testy tieto tri podmienky strážia.
- **Kamery** (zoznam `webcam/include/metadata.php`, výšky odtiaľ): Bad Kleinkirchheim `kaiserburg`
  (1 910 m, pohľad na hornú stanicu Kaiserburg) a `kaiserburg-tal` (1 084 m, Thermenschuss v doline);
  Falkert `falkert-nord` (2 145 m, pohľad zhora na celé stredisko) a `falkert` (2 000 m, Heidi Alm pri
  vleku); Turracher Höhe `turrach-ost` (1 900 m, Hirschkogel) a `turrach-west` (1 855 m, Weitentallift,
  pohľad na jazero). Vybrané tak, aby jedna bola vysoko a jedna nízko a bolo vidno zjazdovku. Ďalšie kamery
  toho istého poskytovateľa (Bad Kleinkirchheim ich má vyše desať, Falkert `heidi-chalets`) nájde čitateľ
  po kliknutí.
- **Bez obrázka:** Hochrindl má panorámy PanoCloud bez povolenia pre cudzie stránky a Kornock na Turracher
  Höhe kameru feratel, ktorá žiada súhlas; pri Hochrindli je preto jedna veta s odkazom na webkamery
  strediska, obrázok sa odinakiaľ neberie.
- **Ako sa načíta.** Obrázok si berie prehliadač čitateľa priamo od poskytovateľa (`loading="lazy"`, šírka
  400 alebo 720 px podľa obrazovky); generátor ani snímka sa obrázkov nedotýkajú. Poskytovateľ obrázok mení
  každých 5 až 10 minút a dovoľuje ho držať v pamäti 5 minút; stránka ho načíta pri otvorení a pri každom
  prekreslení po obnove dát. Čas snímky a teplota pri kamere sú vpísané v obrázku.
- **Vypínač:** `webcams.enabled` v `src/config.ts`; zoznam kamier je pri stredisku (`webcams`).

## 5. Výsledky podľa predstihu

### 5.1 Krok 2 – backtest a baseline (4. 10. 2026)

Všetko počíta `npm run backtest` z archívov, ktoré stiahol `npm run backtest:fetch`; úplné tabuľky
v `data/backtest/REPORT.md`, čísla v `data/backtest/summary.json`. Udalosť POWDER_SNEH = ≥ 15 cm za
deň merania M. Použité sú len predpovede zverejnené pred koncom okna (M 06 UTC): IFS 9 km celé behy 00z
a 12z zo Single Runs (zverejnenie = inicializácia + 7 h; jedno meranie dalo 6,5 h), Previous Runs ako
kompozity „pred N dňami“ (predstih 24N–24N+23 h podľa hodiny), Historical Forecast ako hranica predstihu 0.
Pravda: ručný nový sneh (Villacher Alpe, Kanzelhöhe, Flattnitz; eHYD Turracher Höhe do 2023 len pri
predstihu 0), inak ΔHS automatov o 06 UTC (Katschberg, Flattnitz 2025/26, LWD Turracher a Falkert
2025/26). Klimatológia = leave-one-season-out po staniciach a mesiacoch z dlhých radov (Katschberg
preberá Kanzelhöhe, LWD preberajú eHYD Turracher Höhe). Verzie predpovede: surový `snowfall` modelu
a **dnešné pravidlo stránky** (zrážky × 0,7 cm/mm, keď je T stanice ≤ 1 °C) – obe ako deterministické
áno/nie pri 15 cm, AUC však hodnotí samotný úhrn. CI = 95 % blokový bootstrap po dňoch (10-dňové bloky,
všetky stanice dňa spolu); BSS a AUC v bootstrape len z výberov s ≥ 5 udalosťami.

**Primárna vzorka** (sezóna prevádzky 1. 12. – 15. 4., pokrývka ≥ 30 cm, zimy 2024/25 a 2025/26;
pri predstihu 0 aj 2016/17 →): 646 staničných dní, 24 udalostí; výber riadkov (všetky v REPORT.md):

| Zdroj | Verzia | Predstih | n | udalostí | Brier | Brier klim. | **BSS** (95 % CI) | POD | FAR | CSI | AUC | bias [cm] | MAE / MAE klim. [cm] |
| IFS 9 km, celé behy 00z/12z | surový `snowfall` | 23 h | 646 | 24 | 0,03 | 0,04 | **0,13 (-0,02–0,27)** | 0,25 (0,04–0,43) | 0,25 (0,00–0,50) | 0,23 | 0,96 (0,93–0,98) | -0,7 | 1,3 / 3,2 |
| IFS 9 km, celé behy 00z/12z | dnešné pravidlo (zrážky × 0,7 pri T ≤ 1 °C) | 23 h | 646 | 24 | 0,04 | 0,04 | **-0,04 (-0,43–0,25)** | 0,29 (0,00–0,56) | 0,50 (0,25–1,00) | 0,23 | 0,97 (0,94–0,98) | -0,3 | 1,2 / 3,2 |
| IFS 9 km, celé behy 00z/12z | surový `snowfall` | 35 h | 646 | 24 | 0,04 | 0,04 | **-0,08 (-0,37–0,18)** | 0,13 (0,00–0,28) | 0,57 (0,00–1,00) | 0,11 | 0,97 (0,94–0,99) | -0,7 | 1,3 / 3,2 |
| IFS 9 km, celé behy 00z/12z | dnešné pravidlo (zrážky × 0,7 pri T ≤ 1 °C) | 35 h | 646 | 24 | 0,04 | 0,04 | **0,00 (-0,43–0,29)** | 0,33 (0,09–0,50) | 0,47 (0,21–0,83) | 0,26 | 0,97 (0,95–0,98) | -0,3 | 1,2 / 3,2 |
| IFS 9 km, celé behy 00z/12z | surový `snowfall` | 47 h | 646 | 24 | 0,04 | 0,04 | **-0,04 (-0,22–0,20)** | 0,21 (0,00–0,45) | 0,50 (0,29–1,00) | 0,17 | 0,90 (0,79–0,97) | -0,7 | 1,4 / 3,2 |
| IFS 9 km, celé behy 00z/12z | dnešné pravidlo (zrážky × 0,7 pri T ≤ 1 °C) | 47 h | 646 | 24 | 0,04 | 0,04 | **-0,08 (-0,47–0,27)** | 0,29 (0,00–0,60) | 0,53 (0,32–1,00) | 0,22 | 0,96 (0,94–0,98) | -0,4 | 1,2 / 3,2 |
| IFS 9 km, celé behy 00z/12z | surový `snowfall` | 71 h | 646 | 24 | 0,04 | 0,04 | **-0,04 (-0,22–0,16)** | 0,21 (0,00–0,46) | 0,50 (0,20–1,00) | 0,17 | 0,90 (0,80–0,97) | -0,7 | 1,5 / 3,2 |
| IFS 9 km, celé behy 00z/12z | dnešné pravidlo (zrážky × 0,7 pri T ≤ 1 °C) | 71 h | 646 | 24 | 0,04 | 0,04 | **-0,08 (-0,49–0,23)** | 0,29 (0,00–0,56) | 0,53 (0,25–1,00) | 0,22 | 0,96 (0,92–0,98) | -0,3 | 1,4 / 3,2 |
| IFS 9 km, celé behy 00z/12z | surový `snowfall` | 83 h | 646 | 24 | 0,04 | 0,04 | **-0,08 (-0,28–0,09)** | 0,08 (0,00–0,18) | 0,60 (0,00–1,00) | 0,07 | 0,89 (0,77–0,95) | -0,7 | 1,7 / 3,2 |
| IFS 9 km, celé behy 00z/12z | dnešné pravidlo (zrážky × 0,7 pri T ≤ 1 °C) | 83 h | 646 | 24 | 0,04 | 0,04 | **-0,26 (-0,63–0,01)** | 0,13 (0,00–0,24) | 0,73 (0,50–1,00) | 0,09 | 0,92 (0,83–0,96) | -0,3 | 1,7 / 3,2 |
| IFS 9 km, celé behy 00z/12z | surový `snowfall` | 107 h | 646 | 24 | 0,04 | 0,04 | **-0,26 (-0,50–-0,04)** | 0,13 (0,03–0,29) | 0,73 (0,67–0,80) | 0,09 | 0,91 (0,84–0,97) | -0,6 | 1,6 / 3,2 |
| IFS 9 km, celé behy 00z/12z | dnešné pravidlo (zrážky × 0,7 pri T ≤ 1 °C) | 107 h | 646 | 24 | 0,05 | 0,04 | **-0,30 (-0,61–-0,05)** | 0,25 (0,07–0,50) | 0,67 (0,54–0,81) | 0,17 | 0,95 (0,92–0,97) | -0,1 | 1,6 / 3,2 |
| IFS 9 km, celé behy 00z/12z | surový `snowfall` | 131 h | 646 | 24 | 0,05 | 0,04 | **-0,52 (-1,47–-0,02)** | 0,08 (0,00–0,13) | 0,87 (0,50–1,00) | 0,05 | 0,78 (0,56–0,92) | -0,5 | 2,1 / 3,2 |
| IFS 9 km, celé behy 00z/12z | dnešné pravidlo (zrážky × 0,7 pri T ≤ 1 °C) | 131 h | 646 | 24 | 0,06 | 0,04 | **-0,78 (-1,81–-0,24)** | 0,08 (0,00–0,13) | 0,90 (0,82–1,00) | 0,05 | 0,79 (0,56–0,93) | -0,1 | 2,3 / 3,2 |
| ICON-D2, previous runs | surový `snowfall` | 1 d (24–47 h) | 646 | 24 | 0,03 | 0,04 | **0,18 (-0,12–0,50)** | 0,38 (0,09–0,63) | 0,31 (0,00–0,62) | 0,32 | 0,98 (0,96–0,99) | -0,8 | 1,1 / 3,2 |
| ICON-D2, previous runs | dnešné pravidlo (zrážky × 0,7 pri T ≤ 1 °C) | 1 d (24–47 h) | 637 | 24 | 0,03 | 0,04 | **0,09 (-0,20–0,35)** | 0,38 (0,08–0,64) | 0,40 (0,18–0,73) | 0,30 | 0,98 (0,97–0,99) | -0,5 | 1,0 / 3,3 |
| ICON-EU, previous runs | dnešné pravidlo (zrážky × 0,7 pri T ≤ 1 °C) | 1 d (24–47 h) | 646 | 24 | 0,04 | 0,04 | **-0,04 (-0,32–0,23)** | 0,13 (0,00–0,28) | 0,50 (0,00–1,00) | 0,11 | 0,98 (0,96–0,99) | -0,8 | 1,1 / 3,2 |
| ICON-EU, previous runs | dnešné pravidlo (zrážky × 0,7 pri T ≤ 1 °C) | 2 d (48–71 h) | 646 | 24 | 0,03 | 0,04 | **0,18 (-0,08–0,47)** | 0,33 (0,08–0,65) | 0,27 (0,00–0,67) | 0,30 | 0,96 (0,92–0,98) | -0,8 | 1,2 / 3,2 |
| IFS 0,25°, previous runs | dnešné pravidlo (zrážky × 0,7 pri T ≤ 1 °C) | 1 d (24–47 h) | 646 | 24 | 0,03 | 0,04 | **0,05 (-0,24–0,24)** | 0,38 (0,17–0,57) | 0,44 (0,20–0,67) | 0,29 | 0,97 (0,94–0,98) | -0,3 | 1,2 / 3,2 |
| GFS, previous runs | surový `snowfall` | 1 d (24–47 h) | 646 | 24 | 0,03 | 0,04 | **0,05 (-0,12–0,20)** | 0,13 (0,00–0,22) | 0,25 (0,00–1,00) | 0,12 | 0,92 (0,81–0,98) | -1,1 | 1,4 / 3,2 |
| GFS, previous runs | dnešné pravidlo (zrážky × 0,7 pri T ≤ 1 °C) | 1 d (24–47 h) | 646 | 24 | 0,04 | 0,04 | **-0,04 (-0,38–0,23)** | 0,25 (0,08–0,36) | 0,50 (0,00–0,80) | 0,20 | 0,96 (0,94–0,98) | -0,2 | 1,3 / 3,2 |
| IFS 9 km, Historical Forecast | surový `snowfall` | 0 h (zošité behy) | 3590 | 187 | 0,04 | 0,05 | **0,28 (0,19–0,39)** | 0,37 (0,28–0,48) | 0,14 (0,07–0,22) | 0,35 | 0,96 (0,95–0,98) | -0,8 | 1,5 / 3,8 |
| IFS 9 km, Historical Forecast | dnešné pravidlo (zrážky × 0,7 pri T ≤ 1 °C) | 0 h (zošité behy) | 3590 | 187 | 0,04 | 0,05 | **0,30 (0,19–0,42)** | 0,47 (0,37–0,57) | 0,23 (0,15–0,33) | 0,41 | 0,97 (0,96–0,98) | -0,4 | 1,5 / 3,8 |
| ICON-D2, Historical Forecast | surový `snowfall` | 0 h (zošité behy) | 1458 | 69 | 0,04 | 0,05 | **0,19 (0,04–0,36)** | 0,22 (0,07–0,38) | 0,00 (0,00–0,00) | 0,22 | 0,98 (0,96–0,99) | -1,3 | 1,5 / 3,7 |
| ICON-D2, Historical Forecast | dnešné pravidlo (zrážky × 0,7 pri T ≤ 1 °C) | 0 h (zošité behy) | 1458 | 69 | 0,03 | 0,05 | **0,27 (0,09–0,45)** | 0,36 (0,19–0,52) | 0,17 (0,06–0,33) | 0,34 | 0,98 (0,97–0,99) | -0,9 | 1,2 / 3,7 |
| – | klimatológia (LOSO) | (vzorka IFS 23 h) | 646 | 24 | 0,04 | 0,04 | 0,00 | – | – | – | 0,64 (0,46–0,74) | 0,6 | 3,2 |

**Sekundárna vzorka** (všetky zimné dni s pravdou, bez pokrývky): 1 507 dní, 30 udalostí:

| Zdroj | Verzia | Predstih | n | udalostí | Brier | Brier klim. | **BSS** (95 % CI) | POD | FAR | CSI | AUC | bias [cm] | MAE / MAE klim. [cm] |
| IFS 9 km, celé behy 00z/12z | surový `snowfall` | 23 h | 1507 | 30 | 0,02 | 0,02 | **0,23 (0,11–0,37)** | 0,23 (0,06–0,41) | 0,22 (0,00–0,31) | 0,22 | 0,97 (0,95–0,99) | -0,4 | 0,9 / 3,1 |
| IFS 9 km, celé behy 00z/12z | surový `snowfall` | 23 h | 1507 | 30 | 0,02 | 0,02 | **0,23 (0,11–0,37)** | 0,23 (0,06–0,41) | 0,22 (0,00–0,31) | 0,22 | 0,97 (0,95–0,99) | -0,4 | 0,9 / 3,1 |
| IFS 9 km, celé behy 00z/12z | dnešné pravidlo (zrážky × 0,7 pri T ≤ 1 °C) | 23 h | 1507 | 30 | 0,02 | 0,02 | **0,04 (-0,21–0,32)** | 0,23 (0,04–0,47) | 0,53 (0,29–0,88) | 0,18 | 0,98 (0,97–0,99) | -0,1 | 0,8 / 3,1 |
| IFS 9 km, celé behy 00z/12z | surový `snowfall` | 71 h | 1507 | 27 | 0,02 | 0,02 | **0,12 (-0,01–0,30)** | 0,26 (0,07–0,46) | 0,46 (0,20–0,70) | 0,21 | 0,92 (0,84–0,98) | -0,3 | 1,0 / 3,0 |
| IFS 9 km, celé behy 00z/12z | dnešné pravidlo (zrážky × 0,7 pri T ≤ 1 °C) | 71 h | 1507 | 27 | 0,02 | 0,02 | **0,09 (-0,17–0,37)** | 0,33 (0,10–0,58) | 0,50 (0,21–0,80) | 0,25 | 0,97 (0,96–0,99) | -0,1 | 0,9 / 3,0 |
| ICON-D2, previous runs | surový `snowfall` | 1 d (24–47 h) | 1787 | 34 | 0,02 | 0,02 | **0,24 (0,07–0,48)** | 0,29 (0,08–0,55) | 0,29 (0,00–0,50) | 0,26 | 0,99 (0,98–0,99) | -0,5 | 0,7 / 3,0 |
| ICON-D2, previous runs | dnešné pravidlo (zrážky × 0,7 pri T ≤ 1 °C) | 1 d (24–47 h) | 1769 | 34 | 0,02 | 0,02 | **0,18 (0,02–0,37)** | 0,32 (0,13–0,54) | 0,39 (0,20–0,63) | 0,27 | 0,99 (0,98–0,99) | -0,3 | 0,7 / 3,0 |
| ICON-EU, previous runs | dnešné pravidlo (zrážky × 0,7 pri T ≤ 1 °C) | 1 d (24–47 h) | 1787 | 34 | 0,02 | 0,02 | **0,07 (-0,07–0,24)** | 0,12 (0,00–0,24) | 0,50 (0,00–1,00) | 0,11 | 0,98 (0,97–0,99) | -0,5 | 0,7 / 3,0 |
| IFS 9 km, Historical Forecast | surový `snowfall` | 0 h (zošité behy) | 7481 | 275 | 0,03 | 0,04 | **0,23 (0,15–0,30)** | 0,32 (0,25–0,40) | 0,21 (0,14–0,31) | 0,30 | 0,96 (0,95–0,97) | -0,5 | 1,2 / 3,4 |
| IFS 9 km, Historical Forecast | dnešné pravidlo (zrážky × 0,7 pri T ≤ 1 °C) | 0 h (zošité behy) | 7481 | 275 | 0,03 | 0,04 | **0,21 (0,10–0,31)** | 0,42 (0,35–0,50) | 0,33 (0,24–0,43) | 0,35 | 0,98 (0,97–0,98) | -0,2 | 1,2 / 3,4 |
| ICON-D2, Historical Forecast | surový `snowfall` | 0 h (zošité behy) | 3324 | 96 | 0,02 | 0,03 | **0,19 (0,08–0,33)** | 0,18 (0,07–0,31) | 0,00 (0,00–0,00) | 0,18 | 0,99 (0,98–0,99) | -0,9 | 1,0 / 3,2 |
| ICON-D2, Historical Forecast | dnešné pravidlo (zrážky × 0,7 pri T ≤ 1 °C) | 0 h (zošité behy) | 3324 | 96 | 0,02 | 0,03 | **0,32 (0,17–0,45)** | 0,35 (0,22–0,49) | 0,13 (0,04–0,24) | 0,34 | 0,99 (0,98–0,99) | -0,5 | 0,8 / 3,2 |
| – | klimatológia (LOSO) | (vzorka IFS 23 h) | 1507 | 30 | 0,02 | 0,02 | 0,00 | – | – | – | 0,55 (0,42–0,66) | 1,6 | 3,1 |

**Prepočet 23. 10. 2026 (krok 10d):** pôvodná správa (4. 10. 2026, 00:16) vznikla skôr, než sa archív
ICON-D2 Historical Forecast dosťahoval (00:27): riadky ICON-D2 pri predstihu 0 mali n 542 a 1 066 a BSS
pravidla 0,36 a 0,37, na úplnom archíve 0,27 (0,09–0,45) a 0,32 (0,17–0,45). Backtest navyše neorezával
záporné ΔHS automatov (sadanie) na 0 cm ako model (§2, krok 3); po oprave sú MAE a bias v tabuľkách nižšie
(napr. IFS 23 h MAE 1,3 cm namiesto 1,9, klimatológia 3,2 namiesto 3,9). BSS, POD, FAR a AUC ostatných
riadkov sa nezmenili. Model prašanu (§4) bežal na úplnom archíve a s orezaním, jeho čísla to nemení.

**Podľa stanice** (IFS surový `snowfall`, primárna vzorka; CI pri 1–4 udalostiach nič nehovoria):

| Stanica | Predstih | n | udalostí | BSS (95 % CI) | POD | FAR | AUC | bias [cm] | MAE [cm] |
| Villacher Alpe 2140 m (ručne) | 23 h | 216 | 11 | 0,13 (-0,28–0,46) | 0,27 (0,00–0,50) | 0,25 (0,00–1,00) | 0,95 (0,91–0,98) | -0,9 | 1,5 |
| Villacher Alpe 2140 m (ručne) | 71 h | 216 | 11 | -0,07 (-0,48–0,32) | 0,18 (0,00–0,50) | 0,50 (0,00–1,00) | 0,86 (0,69–0,99) | -1,0 | 1,7 |
| Kanzelhöhe 1520 m (ručne, automat) | 23 h | 99 | 4 | -0,06 (-0,09–-0,06) | 0,00 (0,00–0,00) | – (–––) | 0,98 (0,96–1,00) | -1,7 | 1,7 |
| Kanzelhöhe 1520 m (ručne, automat) | 71 h | 99 | 4 | 0,20 (-0,08–0,79) | 0,25 (0,00–1,00) | 0,00 (0,00–0,00) | 0,93 (0,94–1,00) | -1,8 | 1,9 |
| Flattnitz 1437 m (ručne, automat) | 23 h | 73 | 2 | 0,53 (0,10–0,79) | 0,50 (0,00–1,00) | 0,00 (0,00–0,00) | 1,00 (1,00–1,00) | 0,1 | 0,9 |
| Flattnitz 1437 m (ručne, automat) | 71 h | 73 | 2 | 0,53 (0,14–0,82) | 0,50 (0,00–1,00) | 0,00 (0,00–0,00) | 1,00 (1,00–1,00) | 0,2 | 1,1 |
| Katschberg 1635 m (automat) | 23 h | 58 | 3 | 0,31 (0,09–0,79) | 0,33 (0,00–1,00) | 0,00 (0,00–0,00) | 0,94 (0,88–1,00) | -0,2 | 1,1 |
| Katschberg 1635 m (automat) | 71 h | 58 | 3 | -0,38 (-0,51–-0,06) | 0,00 (0,00–0,00) | 1,00 (1,00–1,00) | 0,96 (0,92–1,00) | -0,1 | 1,6 |
| LWD Turracherhoehe 1795 m (automat, 2025/26) | 23 h | 108 | 1 | -0,74 (-0,47–-0,26) | 0,00 (0,00–0,00) | 1,00 (1,00–1,00) | 0,99 (0,99–1,00) | -0,3 | 1,0 |
| LWD Turracherhoehe 1795 m (automat, 2025/26) | 71 h | 108 | 1 | -0,74 (-0,05–-0,05) | 0,00 (0,00–0,00) | 1,00 (1,00–1,00) | 0,96 (0,97–0,98) | -0,4 | 1,1 |
| LWD Falkert 1886 m (automat, 2025/26) | 23 h | 92 | 3 | 0,30 (-0,07–0,79) | 0,33 (0,00–1,00) | 0,00 (0,00–0,00) | 0,98 (0,95–1,00) | -0,3 | 1,2 |
| LWD Falkert 1886 m (automat, 2025/26) | 71 h | 92 | 3 | -0,04 (-0,48–0,79) | 0,33 (0,00–1,00) | 0,50 (0,00–1,00) | 0,91 (0,80–0,97) | -0,3 | 1,4 |

**Čo z toho plynie (overené):**

- Deterministický prah 15 cm na surovom úhrne má voči klimatológii malú alebo žiadnu Brierovu zručnosť
  pri každom predstihu: najlepšie IFS 23 h BSS 0,13 (−0,02 až 0,27) a ICON-D2 kompozit 1 d 0,18 (−0,12
  až 0,50); od ~80 h je záporná (FAR 0,6–0,9 – model hlási udalosti, ktoré neprídu). Dnešné pravidlo
  stránky dopadá rovnako alebo horšie (23 h: −0,04).
- Rozlišovacia schopnosť úhrnu je však výborná: AUC 0,96–0,98 do ~35 h, 0,90 pri 47–71 h, 0,86–0,91
  pri 95–119 h, 0,78 pri 131 h; klimatológia 0,64. MAE úhrnu 1,3 cm pri 23 h oproti 3,2 cm klimatológie
  a stále 2,1 cm pri 131 h. Informácia je v predpovedi do ~5 dní; chýba kalibrácia – prevod úhrnu
  a jeho neistoty na pravdepodobnosť. To je úloha kroku 3.
- Ani predstih 0 (zošité behy, 3 590 dní, 187 udalostí) nedá deterministickému prahu viac než POD 0,37
  (surový) / 0,47 (pravidlo) pri BSS 0,28–0,30: strop „áno/nie“ je nízky, pravdepodobnostný výstup
  je nutný, nie kozmetický.
- Bias: IFS podhodnocuje na ručných staniciach (Villacher Alpe 2 140 m −0,9 cm/deň, Kanzelhöhe −1,7);
  na automatoch 1 400–1 900 m je bias blízko nuly (−0,4 až +0,2 cm/deň). Pôvodne uvádzané nadhodnotenie
  +1,0 cm/deň v tomto pásme bolo artefaktom neorezaného záporného ΔHS (prepočet 23. 10. 2026). ICON-EU
  surový `snowfall` je sústavne nízky (−1,2 cm/deň, POD 0,04) – ako surový nepoužiteľný; pravidlo z jeho
  zrážok je lepšie.
- Previous Runs ICON-D2 (2,2 km) je pri ~1 dni najlepší surový zdroj (POD 0,38, FAR 0,31, AUC 0,98,
  MAE 1,1 cm) – kandidát na D0–D+1 namiesto AROME, ktorý archív nemá (prijaté v kroku 4a).

**Brána pre krok 3** (tá istá vzorka, tie isté CI): pri 23 h prekonať BSS 0,13 surového IFS aj −0,04
pravidla s CI nad nulou; pri 71–83 h prekonať −0,04 až −0,26; pri predstihu 0 prekonať 0,28–0,30.

**Predpoklady a limity kroku 2:** oneskorenie IFS 7 h; len behy 00z/12z (06z a 18z by dali predstihy
17 h a 29 h pre sloty CI 16:13 a 04:13 UTC – stiahnuť, keď dovolí denný limit); kompozity Previous Runs
miešajú predstihy v rámci dňa; ICON-D2 Historical Forecast bol pri prvej správe neúplný (do 12/2023),
riadky ICON-D2 pri predstihu 0 sú od 23. 10. 2026 z úplného archívu; 24 udalostí v primárnej vzorke –
všetky intervaly sú široké a rozhodujúci test ostáva sezóna 2026/27.


### 5.2 Krok 5 – prospektívne overovanie (od 11/2026, vyhodnotenie po sezóne 2026/27)

**5a – log predpovedí (4. 10. 2026).** Každý beh generátora, ktorý stiahol čerstvé dáta (CI 04:13,
10:13, 16:13 UTC, november–apríl; nie opakované renderovanie zo snímky), pripíše jeden riadok JSON do
`data/prospective/<sezóna>.jsonl` (sezóna „2026-27“ = august 2026 – júl 2027; CI ho commituje spolu so
stránkou). Riadok (`src/prospective.ts`, formát `v: 1`):

- `fetchedAtMs`, `firstDate`, `snapshotVersion`, `modelVersion` (verzia koeficientov);
- pre každý horizont `model`, `runAtMs`, `publishedAtMs`;
- `resorts`: pre každé stredisko a deň `date`, `status`, `freshSnowCm`, `rainBaseMm`, `maxGustKmh`,
  `sunHours` a celý `powderSnow` (úhrn okna, predstih, pravdepodobnosť, medián, p90, stupeň, značka);
  pri ansámbli `goodPct/fairPct/badPct`, `snowCm` (p10/p50/p90) a **`members`** – úhrn okna D−1 09:00
  → D 09:00 pre každého z 51 členov na 0,1 cm (D0 má `null`, ansámbel sa nesťahuje spätne); z toho sa
  po sezóne dá fitovať zákon pre D+3–D+9;
- `stations`: tá istá predpoveď (rovnaké premenné, dátumy, `elevation=` výška stanice, ten istý beh)
  pre šesť staníc s pravdou – Villacher Alpe 2 140 m, Kanzelhöhe 1 520 m, Flattnitz 1 437 m,
  Katschberg 1 635 m, LWD Turracherhoehe 1 795 m, LWD Falkert 1 886 m – s `powderSnow` na deň, pre
  horizonty ICON-D2 a IFS (dve požiadavky navyše na beh, 6 bodov, v limitoch). Keď sa stanice
  nepodarí stiahnuť, riadok sa zapíše bez nich a generátor to vypíše; log nikdy nezastaví stránku. Keď
  odpoveď pre stanice prišla, ale nedá sa prečítať (chybová odpoveď, chýbajúci bod), horizont nesie
  `stationsError` namiesto `stations` (od kroku 10b, 23. 10. 2026; predtým sa stratil celý riadok).
  Čerstvé načítanie mimo novembra až apríla (miestny dátum načítania) zapíše riadok do dočasného
  priečinka systému, nie do `data/prospective/` (od kroku 10c; `SKI_LOG_DIR` má prednosť).

Veľkosť: ~20 kB na riadok, ~3 riadky denne, ~10 MB za sezónu v jednom textovom súbore. Riadok
s rovnakým `fetchedAtMs` sa nezdvojí. Overené naživo 4. 10. 2026 (`SKI_LOG_DIR` do scratch adresára).

**Čo sa z toho po sezóne vyhodnotí (5b, `npm run verify`, skript napísaný 4. 10. 2026 a testovaný na syntetických riadkoch; ostré spustenie po sezóne 2026/27):** pravda zo staníc (GeoSphere ručný nový
sneh a ΔHS automatov o 06 UTC, LWD po súhlase) cez `npm run truth:fetch`; pre každý horizont, deň
poradia (D0, D+1, D+2) a stanicu BSS proti klimatológii, spoľahlivosť, CRPS a rozhodovacia tabuľka
pri použitom p*, s blokovým bootstrapom po dňoch ako v §5.1; stupne ALERT/POZOR a značka presne tak,
ako ich stránka mala v čase behu (nič sa neprepočítava z neskorších dát). Horné stanice lanoviek
nemajú vlastnú pravdu: Turracher Höhe a Falkert sa porovnajú s LWD stanicami 1,4–1,6 km od lanoviek,
Hochrindl a Bad Kleinkirchheim len orientačne s najbližšími stanicami (10–15 km, viď §3.9 – polovica
udalostí sa nezdieľa). Počas sezóny sa nič nefituje; prekalibrovanie (§7) až po sezóne.


### 5.3 Krok 6a – dnešné pravidlá stránky podľa predstihu (4. 10. 2026)

Sezóna prevádzky, zimy 2022/23–2025/26 (IFS celé behy a ICON-D2 previous runs len 2024/25–2025/26,
štyri horské stanice); „det.“ = BSS áno/nie na prahu stránky, „kal.“ = BSS logistickej kalibrácie mimo
vzorky; klimatológia = početnosť udalosti na stanici a v mesiaci z ostatných sezón.

| Zložka | Zdroj | Predstih | n | udal. | POD | FAR | **BSS det.** (CI) | AUC | bias | **BSS kal.** (CI) |
|---|---|---|---|---|---|---|---|---|---|---|
| dážď ≥ 1 mm | IFS hist | 0 h | 3215 | 108 | 0,84 | 0,61 | −0,55 (−1,21–−0,12) | 0,94 | +0,2 mm | 0,40 (0,30–0,50) |
| dážď ≥ 1 mm | ICON-D2 hist | 0 h | 3209 | 108 | 0,74 | 0,34 | 0,34 (0,10–0,53) | 0,95 | 0,0 | **0,56 (0,42–0,68)** |
| dážď ≥ 1 mm | ICON-D2 prev | 1 d | 1071 | 24 | 0,58 | 0,53 | −0,09 (−0,59–0,26) | 0,93 | 0,0 | 0,34 (0,15–0,56) |
| dážď ≥ 1 mm | IFS behy | 12 h | 1079 | 24 | 0,63 | 0,65 | −0,55 (−1,64–0,02) | 0,92 | +0,1 | 0,24 (0,08–0,40) |
| dážď ≥ 1 mm | IFS behy | 24 h | 1079 | 24 | 0,71 | 0,60 | −0,38 (−1,33–0,11) | 0,94 | +0,1 | 0,18 (0,04–0,30) |
| dážď ≥ 1 mm | IFS behy | 72 h | 1079 | 24 | 0,54 | 0,73 | −0,93 (−1,74–−0,35) | 0,82 | +0,1 | 0,21 (0,10–0,32) |
| dážď ≥ 1 mm | IFS behy | 120 h | 1079 | 24 | 0,38 | 0,78 | −0,93 (−2,15–−0,24) | 0,78 | 0,0 | −0,06 (−0,15–0,03) |
| dážď ≥ 0,2 mm | IFS hist | 0 h | 3215 | 202 | 0,87 | 0,67 | −1,06 (−1,63–−0,67) | 0,92 | +0,2 | 0,37 (0,27–0,44) |
| dážď ≥ 0,2 mm | ICON-D2 hist | 0 h | 3209 | 202 | 0,72 | 0,37 | 0,23 (0,03–0,39) | 0,87 | 0,0 | 0,45 (0,34–0,54) |
| dážď ≥ 0,2 mm | ICON-D2 prev | 1 d | 1071 | 52 | 0,63 | 0,41 | 0,12 (−0,15–0,44) | 0,82 | 0,0 | 0,41 (0,23–0,59) |
| náraz > 60 km/h | IFS hist | 0 h | 2161 | 214 | 0,18 | 0,61 | −0,37 (−0,55–−0,22) | 0,74 | −5,5 km/h | −0,03 (−0,10–0,06) |
| náraz > 60 km/h | ICON-D2 hist | 0 h | 2161 | 214 | 0,64 | 0,55 | −0,43 (−0,62–−0,25) | 0,91 | +3,4 | 0,18 (0,11–0,26) |
| náraz > 60 km/h | ICON-D2 prev | 1 d | 1088 | 102 | 0,59 | 0,52 | −0,30 (−0,57–−0,04) | 0,91 | +1,1 | 0,17 (0,05–0,30) |
| náraz > 60 km/h | IFS behy | 12–72 h | 1088 | 102 | 0,14–0,20 | 0,49–0,59 | −0,23 až −0,32 | 0,76 | −6,5 | −0,01 až −0,03 |
| náraz > 40 km/h | IFS hist | 0 h | 2161 | 676 | 0,44 | 0,32 | −0,35 (−0,48–−0,21) | 0,75 | −5,5 | 0,03 (−0,06–0,12) |
| náraz > 40 km/h | ICON-D2 hist | 0 h | 2161 | 676 | 0,77 | 0,35 | −0,11 (−0,25–0,03) | 0,88 | +3,4 | 0,26 (0,18–0,35) |
| náraz > 40 km/h | ICON-D2 prev | 1 d | 1088 | 321 | 0,76 | 0,30 | 0,05 (−0,10–0,20) | 0,90 | +1,1 | 0,34 (0,25–0,43) |
| náraz > 40 km/h | IFS behy | 12–72 h | 1088 | 321 | 0,38–0,45 | 0,26–0,30 | −0,19 až −0,30 | 0,76–0,79 | −6,5 | 0,06–0,11 |
| slnko < 1 h | IFS hist | 0 h | 3253 | 996 | 0,52 | 0,07 | 0,27 (0,17–0,34) | 0,91 | +1,4 h | **0,54 (0,47–0,59)** |
| slnko < 1 h | ICON-D2 hist | 0 h | 3253 | 996 | 0,34 | 0,02 | 0,07 (−0,01–0,15) | 0,91 | +1,9 h | 0,54 (0,47–0,59) |
| slnko < 1 h | ICON-D2 prev | 1 d | 1087 | 316 | 0,33 | 0,10 | 0,01 (−0,10–0,11) | 0,87 | +1,9 h | 0,41 (0,32–0,48) |

Po staniciach (ICON-D2, predstih 0): dážď ≥ 1 mm je najlepší v údolí (Weitensfeld det. 0,43, kal.
0,50; Arriach 0,25 / 0,62), kde na tom záleží; náraz > 60 km/h deterministicky funguje len na Villacher
Alpe (det. 0,36, FAR 0,11, bias −8 km/h), na Flattnitzi, Kanzelhöhe a Katschbergu má FAR 0,71–0,87
(bias +7 až +9 km/h; det. −0,99 až −4,70, kal. 0,09–0,41); zamračenie má kalibrované 0,46–0,62 všade.

**Čo z toho plynie (overené):** áno/nie pravidlá stránky sú zle kalibrované – dážď varuje príliš
často (IFS FAR 0,6), vietor je bez zručnosti z IFS a s vysokým FAR z ICON-D2 pod 1 700 m, zamračenie
varuje príliš málo (modely majú o 1,4–1,9 h slnka viac než stanice). Kalibrovaná pravdepodobnosť má
pri predstihu 0 a 1 d kladný BSS s intervalom nad nulou pre dážď, zamračenie a náraz z ICON-D2;
z IFS má zmysel pre dážď do ~3 dní a pre zamračenie pri predstihu 0 (pre dlhšie predstihy slnko v archíve
behov nie je). Slnko z IFS celých behov sa nedá overiť podľa predstihu (premenná v Single Runs chýba).


### 5.4 Krok 6b/6c – kvalita powderu, oblak a inverzie (4. 10. 2026)

Pravda a vzorky ako v §5.3; „snehové dni“ = stanica ≥ 7 mm snehovej vody (≈ 5 cm) v powder okne.

| Čo | Zdroj | Predstih | n | výsledok |
|---|---|---|---|---|
| teplota počas sneženia (obaja ≥ 7 mm) | ICON-D2 hist | 0 h | 90 | bias −0,1 °C, MAE 0,5, zhoda pásma 0,88, P(suchý│suchý) 0,76 (29), P(mokrý│mokrý) 0,92 (24) |
| | ICON-D2 prev | 1 d | 41 | bias 0,0, MAE 0,6, zhoda 0,83 |
| | IFS hist | 0 h | 111 | bias −1,0 °C, MAE 1,3, zhoda 0,67, P(suchý│suchý) 0,47 (40); model „suchý“ 36 % dní, stanica 17 % |
| | IFS behy | 24 / 48 / 72 h | 50 / 37 / 36 | bias −1,0 / −1,2 / −1,2 °C, zhoda 0,58 / 0,57 / 0,58 |
| náraz v okne > 35 km/h, všetky dni | ICON-D2 hist / prev | 0 h / 1 d | 2152 / 1088 | kal. 0,24 (0,17–0,32) / 0,33 (0,24–0,43), AUC 0,86–0,88, bias +3,8 / +1,6 km/h |
| | IFS hist / behy 24–72 h | | 2152 / 1216 | kal. 0,02–0,08, AUC 0,76–0,77, bias −9 až −10 km/h |
| náraz v okne > 35 km/h, snehové dni | všetky | | 136 / 61 | klimatológia 0,77; kal. −0,02 (ICON-D2) až −0,29 (IFS), AUC 0,66–0,80 |
| náraz v okne > 60 km/h, snehové dni | všetky | | 136 / 61 | kal. −1,3 (ICON-D2), −1,9 (IFS hist), −2,7 (IFS 24 h) |
| inverzia o 13:00, všetky dvojice | ICON-D2 hist | 0 h | 1593 | det. 0,36 (0,21–0,48), **kal. 0,52 (0,41–0,60)**, AUC 0,96 (Kanzelhöhe–Weitensfeld 0,60, Flattnitz–Weitensfeld 0,55, Villacher Alpe–Arriach 0,35) |
| | IFS hist | 0 h | 1596 | det. −0,32, kal. −0,05, AUC 0,82 |
| slnečný vrchol nad sivým údolím | ICON-D2 / IFS hist | 0 h | 1616 | 46 udalostí (3 %); det. −0,31 / −0,24, kal. 0,02 / 0,02 |
| zamračenie: slnko → + nízka oblačnosť → + vlhkosť | ICON-D2 hist | 0 h | 3253 | kal. 0,54 (0,47–0,59) → 0,61 (0,55–0,65) → **0,62 (0,57–0,66)**, AUC 0,91 → 0,95 |
| | IFS hist | 0 h | 3253 | 0,54 → 0,54 → 0,55 |
| dobrý deň: áno/nie stránky / súčin zložiek / priamo | ICON-D2 hist | 0 h | 2122 | 0,06 (−0,05–0,15) / **0,44 (0,39–0,48)** / 0,44 (0,39–0,49), AUC 0,89 |
| | ICON-D2 prev | 1 d | 1070 | 0,05 / 0,40 / 0,39 |
| | IFS hist | 0 h | 2126 | −0,06 (−0,17–0,03) / 0,35 (0,29–0,40) / 0,35 |
| zlý deň (dážď ≥ 1 mm alebo náraz > 60): áno/nie stránky / súčin zložiek / priamo (krok 7, 5. 10. 2026) | ICON-D2 hist | 0 h | 2122 | −0,24 (−0,41–−0,09) / **0,24 (0,17–0,32)** / 0,25 (0,18–0,32), AUC 0,90 |
| | ICON-D2 prev | 1 d | 1070 | −0,10 / 0,29 (0,19–0,37) / 0,28 |
| | IFS hist | 0 h | 2126 | −0,44 (−0,62–−0,29) / 0,05 (−0,02–0,11) / 0,03 |

**Čo z toho plynie (overené):** teplota počas sneženia je z ICON-D2 spoľahlivá a z IFS po korekcii
+1 °C; vietor počas sneženia sa nepredpovie (vo vetre sneží skoro vždy); inverziu vidí ICON-D2, IFS nie;
slnečný vrchol nad hmlou v údolí nevidí nikto; zamračenie z ICON-D2 zlepší nízka oblačnosť a vlhkosť;
„dobrý deň“ ako pravdepodobnosť je súčin zložiek (0,35–0,44) a dnešné áno/nie nemá zručnosť; „zlý deň“
rovnako: súčin P(dážď ≥ 1 mm) a P(náraz > 60 km/h) = priamy fit, z ICON-D2 BSS 0,24–0,29, z IFS len 0,05
(vietor z IFS nemá na vrcholoch zručnosť, §5.3), áno/nie stránky −0,24 až −0,44 (krok 7, 5. 10. 2026).

### 5.5 Krok 8 – snehová pokrývka z modelu (16. 10. 2026)

Pravda: nameraná výška snehu ráno (06 UTC), 17 radov z 15 miest 704–2 140 m, nov–apr; model Historical
Forecast `snow_depth` o 06 UTC, predstih 0. Udalosť: stanica ≥ 30 cm. BSS proti klimatológii z dlhých radov
a CI so 60-dňovými blokmi (prepočet 23. 10. 2026, §4.7). Plné tabuľky v `data/cover/REPORT.md`.

| Model | dvojíc | zimy | klim. | model ≥ 30 ako áno/nie (BSS, POD / FAR) | **BSS kal.** (CI) | AUC | P(≥ 30 │ model 0 / 10 / 20 / 30 / 50 cm) |
|---|---|---|---|---|---|---|---|
| ICON-D2 | 6 971 | 4 | 0,29 | 0,02 (-0,18–0,20), 0,81 / 0,19 | **0,31 (0,17–0,43)** | 0,95 | 0,00 / 0,05 / 0,22 / 0,49 / 0,87 |
| IFS 9 km | 1 609 | 1 | 0,36 | -1,09 (-1,79–-0,78), 0,49 / 0,18 | -0,50 (-0,68–-0,38), v rámci vzorky | 0,82 | 0,10 / 0,34 / 0,49 / 0,61 / 0,77 |

Podiel dní so stanicou ≥ 30 cm podľa modelovej výšky ICON-D2: 0 cm → 0,01 (nad 1 700 m 0,11), 1–10 → 0,03,
11–20 → 0,08, 21–30 → 0,35, 31–50 → 0,70, 51–100 → 0,98. Bias ICON-D2 podľa pásma: údolie +0,8 cm,
1 200–1 700 m +2,5 cm, nad 1 700 m −15 cm (Villacher Alpe −28, LWD Falkert −0,1, LWD Turracherhöhe −2,6).
IFS 9 km podľa stanice (zima 2025/26): LWD +18 / +23 cm, Kanzelhöhe −20 / −19, Flattnitz −14, Villacher
Alpe −43 → žiadna jedna korekcia; prah ≥ 50 cm má BSS kal. −0,24 (v rámci vzorky).

**Čo z toho plynie (overené):** výška snehu ICON-D2 je dobrý predpoklad lyžovania – keď model ukáže
0 cm, sneh na lyžovanie je len v 1 % dní, pri 30 cm v polovici; kalibrovaná krivka má BSS 0,31 (0,17–0,43)
proti klimatológii stanice, pevný prah „model ≥ 30 cm“ takmer nič. IFS 9 km sa na to nehodí.

## 6. Limity

- Žiadny dlhý rad pravdy neleží na hornej stanici lanovky; LWD body sú 1,4–1,6 km od nich a existujú len
  od 2025 (bez zverejnenej licencie).
- Archív s predstihom: IFS 9 km od 14. 3. 2024, ICON-D2/ICON-EU previous runs od 19. 1. 2024 → dve zimy.
  AROME (do 4. 10. 2026 model pre D0) a členovia ensemblov zimný archív nemajú.
- Za dve zimy s predstihom je v regióne 10 búrok ≥ 15 cm (sezóna prevádzky, s pokrývkou) → binárna
  udalosť sa nekalibruje, modeluje sa spojitý úhrn.
- SNOWGRID nie je pravda pre udalosť ≥ 15 cm (POD 0,2–0,3 mimo Villacher Alpe). Stanice 13–35 km od seba
  zdieľajú len ~polovicu udalostí, horná stanica bez merania má neistotu tohto rádu.
- eHYD končí 31. 8. 2023 (sneh) / 31. 12. 2023 (zrážky, T): použiteľné len na fyziku bez predstihu.
- Deterministický prah na surovom úhrne nemá zručnosť (BSS ≤ 0,13 pri 23 h, záporná od ~80 h), hoci AUC
  je 0,9–0,98: bez kalibrovanej pravdepodobnosti sa POWDER ALERT postaviť nedá (§5.1).
- Zložky dňa (§4.5): vietor počas sneženia a slnečný vrchol nad hmlou v údolí sa predpovedať nedajú, inverziu vidí
  len ICON-D2, nárazy na vrcholoch z IFS nemajú zručnosť; krivky zložiek sú z predstihu 0 a za ~3 dni
  strácajú zručnosť (§5.3).
- Kalibrovaný model (§4) má pri 23–71 h BSS 0,19–0,26 s dolnou hranicou CI na nule a od ~83 h zručnosť
  slabne (BSS ≈ 0,1, pri 131 h ≈ 0); jeho spoľahlivosť pri vysokých pravdepodobnostiach stojí na jednotkách
  prípadov. Rozhodujúce overenie príde až zo sezóny 2026/27.

- Podiely 10-dňového výhľadu sú podiely členov ansámblu, nie kalibrované pravdepodobnosti; od kroku 11b sa
  na stránke nekreslia. Log zbiera členov, aby sa po sezóne 2026/27 dala kalibrácia doplniť.

- Pokrývka (§4.7): krivka je len z ICON-D2 a z predstihu 0; úroveň pre ďalšie dni je dnešná, zmena z iného
  modelu je neoverený predpoklad; nad 1 700 m model podhodnocuje (Villacher Alpe), čo brána rieši len
  pravdepodobnosťou. Sezónne termíny stredísk sú z jednej zimy.

- Počasie pri staniciach (§4.9): oblak vo výške stanice z tlakových hladín a prahy oblohy sú
  neoverené; zrážky sú jedna hodnota na bunku; IFS dáva staniciam do 100 m od výšky svojej bunky rovnakú
  teplotu; „teraz“ je model, nie meranie. Priemerný vietor aj nárazy sú od kroku 16 10 m nad terénom bunky
  modelu, nie na exponovanom vrchole – skutočný vietor pri hornej stanici bude často silnejší; neoverené.
  Denné súhrny (krok 14) sú z IFS bez hodinového priebehu; hranice vetra 40 / 60 km/h sú pravidlá
  stránky, nie limity lanoviek.

- Webkamery (§4.11) ukazujú posledný obrázok poskytovateľa, nie živý prenos; pri výpadku kamery ostane
  starý obrázok alebo prázdne miesto a stránka to nevie rozlíšiť (čas je len v obrázku); Hochrindl obrázok
  nemá.

- Hlásenia stredísk (§4.10) sú prevzaté údaje bez zverejnenej licencie a bez záruky: ukazujú stav, ako ho
  stredisko naposledy zapísalo, nie stav v tejto chvíli; počet položiek sa môže líšiť od čísla, ktoré
  stredisko uvádza inde; na ďalšie dni sa nepredpovedajú; Falkert nemá výšku snehu.

- Lavínový stupeň (§4.8) je prevzatý údaj na jeden deň pre mikroregión hornej stanice, nie predpoveď stránky;
  o zjazdovkách nehovorí, mimo sezóny lavínovej služby (2025/26: 28. 11. – 1. 5.) chýba a medzi 16:00 a 17:00
  (deň lanoviek = zajtra) je k dispozícii len dnešná správa.

## 7. Prekalibrovanie

Po sezóne 2026/27: `npm run verify` nad `data/prospective/2026-27.jsonl` (§5.2) rozhodne, či koeficienty
v `src/powder-model.ts` ostanú (BSS a spoľahlivosť v medziach §4), alebo sa `npm run model` spustí znova
aj s novou zimou v archíve a `version` koeficientov sa zvýši. Prah p* (§4.4) sa zmení len rozhodnutím
majiteľa z rozhodovacej tabuľky. Počas sezóny sa nič nemení.

## 8. Reprodukcia

```sh
npm test                  # testy stránky aj parserov (fixtúry zo skutočných odpovedí)
npm run check:scripts     # typová kontrola offline skriptov
npm run truth:fetch       # stiahne históriu pravdy do ~/.cache/ztlzdrf (s cache)
npm run truth             # zarovnanie, búrky, klimatológia, zhoda zdrojov → data/truth/{storms,summary}.json, REPORT.md
npm run backtest:fetch    # archív predpovedí: --only=single,prev,hist (obnoviteľné z cache)
npm run backtest          # baseline podľa predstihu → data/backtest/{summary.json,REPORT.md}
npm run model             # fyzika, rozdelenie, zákon podľa predstihu, kombinácia → data/model/{powder-model.json,REPORT.md}; --only=physics,explore,lead,law,blend
npm run verify            # po sezóne: data/prospective/<sezóna>.jsonl proti pravde → data/prospective/REPORT-<sezóna>.md; --season=2026-27, --log=súbor
npm run rules             # krok 6a: pravidlá stránky (dážď, nárazy, slnko) proti staniciam podľa predstihu → data/rules/{REPORT.md,rules-verification.json}
npm run quality           # krok 6b/6c: teplota počas sneženia, vietor v okne, inverzie, oblak, dobrý deň; krivky pre stránku → data/quality/{REPORT.md,quality-verification.json,quality-model.json}; --only=snowtemp,gust,inversion,sunnytop,overcast,good,curves
npm run cover             # krok 8: modelová výška snehu (ICON-D2, IFS) proti nameranej pokrývke → data/cover/{REPORT.md,cover-verification.json,cover-model.json}; vstup: npm run backtest:fetch -- --only=snow
npm run regions           # krok 9: mikroregióny EAWS pre stanice lanoviek (regions.avalanches.org, cache 7 dní) proti avalancheRegion v src/config.ts; chyba pri nezhode
```
