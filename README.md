# NER-team

**Szatirikus, kooperatív, kiabálós party játék 2–10 főre, ugyanazon a Wi-Fi-hálózaton.**

A játékmenet a „mindenki kiabál, senki sem érti” típusú kooperatív játékokat idézi: mindenki telefonján egy vezérlőpult van 12-féle kis minijátékkal (megyeválasztó térkép, nyomva tartás, elhúzás, koppintásszámlálás, ráhúzás célra, aláírás, kurbli, kódbillentyűzet, kapcsolók, tekerők, csúszkák…), fent pedig egy **parancs** és egy fogyó időzítő. A parancs szinte mindig egy *másik* játékos pultján lévő vezérlőre vonatkozik – ezért be kell kiabálni a csapatnak, hogy „Ki tudja eltemetni a milliárdokat?!”. A sikeres parancsok töltik a **Haladás** sávot, a lejártak fogyasztják a közös **Kétharmad**ot. Ha elfogy, vége.

A témája a NER: a parancsok közismert hazai közéleti botrányokra utalnak (Hagyd ott Hankot!, Mássz le az ereszen!, Bújtasd el Matolcsyt! …), a katasztrófák pedig:

| Katasztrófa | Mi történik | Mit kell tenni (érintéses minijáték) |
|---|---|---|
| **Ellenzéki összefogás** | 7 tüntetőtábla takarja el a pultot | **Söpörd le** mindet: fogd meg a táblát, és húzd ki a képernyő szélén túlra, vagy pöccintsd el gyorsan. (Koppintásra vagy rövid húzásra visszaugrik.) |
| **EU jogállamisági eljárás** | EU-kék fagy borítja a pultot, rajta 8 csillag véletlen sorrendű számokkal | **Koppints a csillagokra 1-től 8-ig** (a mérföldkövek): a következő csillag lüktet, egy ujj is mutatja, középen számláló. Rossz sorrendnél egy mérföldkő visszavonódik. A végén: „Források feloldva!” |
| **Árad a Tisza** | Víz borítja a képernyőt | **Töröld le** az ujjaddal (~70%-ig) |
| **Budapest Pride** | 8 szivárványzászlós felvonuló vonul át a pulton | **Pecsételd le** mindet: koppints rájuk, hogy BETILTVA. Aki átér, balról újra bejön. |

**A katasztrófa mindenkit egyszerre ér:** minden telefonon ugyanaz indul, ugyanannyi időre. Amíg a minijáték fut, az adott pult nem kezelhető, és **a parancsok órája mindenkinél áll**, amíg az utolsó telefon is végez. Egy figyelmes játékos 3–6 mp alatt megoldja; ha 11–16 mp alatt nem sikerül, minden kimaradt telefon külön fogyasztja a Kétharmadot (5%, nagyobb csapatnál 3–4%, hogy egy katasztrófa ne vigye el a felét). A kivetítő közös eseményként jelzi, és mutatja, hány telefon van kész. Mozgásérzékelő nem kell (sima http-n a telefonok nem is engednék), minden érintéssel/egérrel működik.

> Ez egy humoros, fikciós paródia. Minden grafika, hang és kód saját; nem kapcsolódik semmilyen kereskedelmi játékhoz.

## 🚀 Gyors indítás – puska a laptophoz

Ha már egyszer leklónoztad (pl. `~/Documents/NER-team`), csak ennyi kell:

```bash
cd ~/Documents/NER-team
git pull          # legfrissebb verzió (ha volt változás)
npm install       # csak az első alkalommal, vagy ha a git pull új csomagot hozott
npm start
```

1. A laptopon nyisd meg: **http://localhost:3000/** – ez a kivetítő a QR-kóddal (érdemes TV-re tükrözni).
2. A játékosok **ugyanazon a Wi-Fi-n** beolvassák a QR-kódot a telefonjukkal, és beírják a nevüket.
3. Ha mindenki bent van (2–10 fő): **Indítás** a kivetítőn. Kiabáljatok!
4. Leállítás: a terminálban **Ctrl + C**.

Első alkalom egy új gépen (Node.js 20+ kell: https://nodejs.org):

```bash
cd ~/Documents
git clone https://github.com/protocsillag/ner-team.git NER-team
cd NER-team
npm install
npm start
```

Nem tud csatlakozni a telefon? Nézd meg lent a [Ha a telefon nem éri el a laptopot](#ha-a-telefon-nem-éri-el-a-laptopot) részt (tűzfal, vendég Wi-Fi, rossz IP-cím).

## 📦 Hordozható zip (Node.js telepítése nélkül)

`scripts/build-portable.sh` készít egy `dist/NER-team-hordozhato.zip` csomagot, benne a játékkal és beépített Node.js-sel macOS-re (Apple Silicon és Intel), Windowsra (x64) és Linuxra (x64). Kicsomagolás után elég dupla kattintás az `Inditas-Mac.command` / `Inditas-Windows.bat` fájlra (Linuxon `./Inditas-Linux.sh`); a kivetítő magától megnyílik a böngészőben. Részletek a zipben lévő `OLVASS-EL.txt`-ben.

```bash
scripts/build-portable.sh            # → dist/NER-team-hordozhato.zip
NODE_VERSION=v24.24.0 scripts/build-portable.sh
```

## Képernyőképek

| Kivetítő – lobbi QR-kóddal | Kivetítő – játék közben |
|---|---|
| ![Lobbi](docs/screenshots/02-host-lobby.png) | ![Játék](docs/screenshots/05-host-play.png) |

| Belépés | Lobbi | Pult 1 | Pult 2 | Pult 3 |
|---|---|---|---|---|
| ![](docs/screenshots/01-phone-join.png) | ![](docs/screenshots/03-phone-lobby.png) | ![](docs/screenshots/04-phone-play-1.png) | ![](docs/screenshots/04-phone-play-2.png) | ![](docs/screenshots/04-phone-play-3.png) |

**Vezérlők – a pultok minijátékai** (Matolcsy-térkép, választócsempék, nyomva tartás, elhúzás, koppintásszám, ráhúzás, aláírás, kurbli, kódbillentyűzet):

| 390 px – A | 390 px – B | 360 px – A | 360 px – B | Mozdulat közben | Tartás + számláló | „Rossz!” |
|---|---|---|---|---|---|---|
| ![](docs/screenshots/18-controls-390-a.png) | ![](docs/screenshots/18-controls-390-b.png) | ![](docs/screenshots/18-controls-360-a.png) | ![](docs/screenshots/18-controls-360-b.png) | ![](docs/screenshots/19-controls-in-action-drag-sign-keypad.png) | ![](docs/screenshots/19-controls-in-action-hold-tap.png) | ![](docs/screenshots/20-controls-rossz.png) |

| Összefogás | …lesöprés közben | EU-eljárás | …mérföldkövek közben | Árad a Tisza | …törlés közben |
|---|---|---|---|---|---|
| ![](docs/screenshots/06-event-osszefogas.png) | ![](docs/screenshots/06b-event-osszefogas-solving.png) | ![](docs/screenshots/07-event-eu-eljaras.png) | ![](docs/screenshots/07b-event-eu-eljaras-solving.png) | ![](docs/screenshots/08-event-tisza.png) | ![](docs/screenshots/08b-event-tisza-solving.png) |

| Szint kész | Vége | Összefogás 360 px | EU 360 px | Tisza 360 px |
|---|---|---|---|---|
| ![](docs/screenshots/09-phone-levelup.png) | ![](docs/screenshots/11-phone-gameover.png) | ![](docs/screenshots/15-small-osszefogas.png) | ![](docs/screenshots/16b-small-eu-eljaras-solving.png) | ![](docs/screenshots/17-small-tisza.png) |

| Budapest Pride | …pecsételés közben | Pride 360 px | Közös katasztrófa a kivetítőn |
|---|---|---|---|
| ![](docs/screenshots/21-event-pride.png) | ![](docs/screenshots/21b-event-pride-solving.png) | ![](docs/screenshots/23-small-pride.png) | ![](docs/screenshots/22-host-team-disaster.png) |

További képek: [docs/screenshots](docs/screenshots) (szintváltás és vége a kivetítőn, 360 px széles telefon hosszú szövegekkel, tablet).

## Követelmények

- **Node.js 20 vagy újabb** (22 ajánlott)
- Egy laptop/PC, ami ugyanazon a Wi-Fi-n van, mint a telefonok
- Telefonok modern böngészővel (iOS Safari 16+, Android Chrome)
- Internet **nem** kell játék közben (minden a laptopról töltődik)

## Indítás

```bash
npm install
npm start
```

A terminál kiírja a címeket és egy QR-kódot:

```
  Kivetítő (ezen a gépen):   http://localhost:3000/
  Telefonok (azonos Wi-Fi):  http://192.168.1.23:3000/join
```

1. A laptopon nyisd meg a **http://localhost:3000/** címet (érdemes kivetítőre/TV-re tenni). Ez a **kivetítő**.
2. A játékosok a telefonjukkal **beolvassák a QR-kódot** (vagy beírják a `/join` címet), megadják a nevüket.
3. Ha mindenki bent van (2–10 fő), a kivetítőn **Indítás**.
4. Szintek között mindenki megnyomja a **Kész** gombot (vagy a kivetítőn „Tovább”).

Ha egy telefon elalszik vagy újratöltődik, ugyanazzal a pulttal visszalép (a böngésző megjegyzi).

### Ha a telefon nem éri el a laptopot

- **Ugyanazon a Wi-Fi-n** legyetek (nem vendéghálózat – ott gyakran tiltott az eszközök közti forgalom).
- **Windows**: az első indításkor felugró tűzfal-ablakban engedélyezd a Node.js-t **magánhálózaton**. Ha lemaradt: *Windows Defender tűzfal → Alkalmazás engedélyezése → Node.js → Magán ✔*.
- **macOS**: *Rendszerbeállítások → Hálózat → Tűzfal*: engedélyezd a bejövő kapcsolatokat a `node` számára (vagy kapcsold ki ideiglenesen).
- Ha a gépnek több hálózati címe van (VPN, Docker, virtuális gép), lehet, hogy rossz címet választott. A terminál kiírja a többi lehetséges címet; így választhatsz:

```bash
HOST_IP=192.168.1.23 npm start        # macOS / Linux
set HOST_IP=192.168.1.23 && npm start # Windows cmd
$env:HOST_IP="192.168.1.23"; npm start # Windows PowerShell
```

### Környezeti változók

| Változó | Alapérték | Leírás |
|---|---|---|
| `PORT` | `3000` | A szerver portja |
| `HOST_IP` | automatikus | A QR-kódba kerülő LAN-cím |
| `CONTENT_DIR` | `./content` | Tartalommappa |
| `NER_DEBUG` | – | `1` esetén teszt-parancsok engedélyezése (csak teszteléshez) |

**Solo/teszt mód:** a kivetítőt a `http://localhost:3000/?solo=1` címen megnyitva 1 játékossal is indítható.

## A tartalom szerkesztése

Minden szöveg a `content/` mappában van, kód módosítása nélkül szerkeszthető:

- **`controls.json`** – a vezérlők. Közös mezők: `id` (egyedi), `type`, `label` (≤22 karakter, a pult címkéje), `command` (a parancs; értékes típusoknál `{value}` helyőrzővel), `source` (forrás URL), `note` (háttér). **A parancsnak meg kell neveznie a vezérlőt** (a címke valamelyik szavának töve szerepeljen benne), különben a játékosok nem tudják, kinek kiabáljanak. Javasolt: parancs ≤44 karakter behelyettesítés után, érték ≤12 karakter (csempe: ≤11, ráhúzós cél: ≤10, tekerő/csúszka: ≤16). Ha a toldalék nem illeszkedne, használd a „X: {value}!” formát.

  | `type` | Mit csinál a játékos | Mezők | Példa parancs |
  |---|---|---|---|
  | `button` | megnyomja a gombot | `command` | Oltass Szputnyikkal! |
  | `toggle` | átbillenti a kapcsolót (tartós állapot) | `on`, `off`, `onLabel`/`offLabel` (≤8 kar., alap: BE/KI) | Hirdess veszélyhelyzetet! |
  | `dial` | a tekerőt a kért állásba forgatja (tartós) | `values` (3–5), `command` | Mondasd le Novákot! |
  | `slider` | a csúszkát a kért értékre húzza (tartós) | `values` (3–6, lentről felfelé), `command` | Tekerd az adót: 27%! |
  | `choice` | a kért csempére koppint (2–4 opció, emojival) – vagy `"layout": "map"` esetén **Magyarország-térképen** a kért megyére (a legközelebbi kiemelt megye számít) | `values` (2–4; térképnél pontosan 5 megyenév, rövidítve is jó; egymástól távoliakat érdemes választani), `icons` (opcionális emojik), `layout` | Bújtasd el Matolcsyt Zala megyében! |
  | `hold` | nyomva tartja, amíg a gyűrű körbeér (közben mozog az ikon; korai elengedésnél újrakezdi) | `ms` (800–3000, alap 1800), `icon` | Ásd el a milliárdokat! |
  | `swipe` | a jelet a megadott irányba húzza | `dirs` (`up`/`down`/`left`/`right`); egy irány: sima parancs; több irány: `values` (irányonkénti felirat) + `{value}`; `icon` | Költöztesd a CEU-t Bécsbe! (balra = nyugat) |
  | `tapcount` | pontosan annyiszor koppint, ahányszor kell; a „Kész” gombbal vagy 2 mp szünet után számol | `values` (darabszámok 2–6, alap 2–5), `icon` | Írj ki 4 Mészáros-tendert! |
  | `drag` | a tárgyat a kért célra húzza | `values` (2–3 cél), `icon` (a tárgy), `icons` (célok emojijai) | Add el a cégedet neki: Tiborcz! |
  | `sign` | ujjal aláírja (elég hosszú, oda-vissza vonal) | `hint` (halvány szöveg a lapon, ≤14 kar.) | Írd alá a státusztörvényt! |
  | `crank` | a kurblit annyiszor tekeri körbe, ahány kör kell; elengedés után számol | `values` (körök 1–3), `icon` | Hajtsd a felcsúti kisvasutat: 2 kör! |
  | `keypad` | beüti a kódot az 1–6 billentyűzeten | `values` (azonos hosszú, 2–4 jegyű kódok 1–6 számjegyekkel, pl. `"3-1-4"`) | Titkosítsd a belgrádi vasutat: 3-1-4! |

  A `toggle`, `dial` és `slider` **állapotos**: a parancs sosem a mostani állást kéri. A többi **pillanatnyi**: nincs állása, a mozdulat végén küldi el, mit csinált (melyik opció / irány / hány koppintás / melyik cél / milyen kód), és ha ez egy élő parancsnak megfelel, teljesül. Rossz értéknél a kártyán „Rossz!” felirat villan, de büntetés nincs. A hosszabb mozdulatok több időt kapnak (tartás, aláírás, kurbli, kód: +2 mp; koppintásszám, ráhúzás: +1 mp).
- **`events.json`** – a négy katasztrófa címe, alcíme és táblái/feliratai (`osszefogas.slogans`, `eu_eljaras.captions`, `tisza.captions`, `pride.captions` és `pride.cleared`).
- **`texts.json`** – `title`, `subtitle`, `intro`, `healthName` (pl. „Kétharmad”), `levelUp` és `gameOver` üzenetlisták.

Szerkesztés után ellenőrizd:

```bash
npm run validate-content
```

Ez jelzi a túl hosszú szövegeket, ismétlődő azonosítókat/címkéket/parancsokat, és hogy van-e elég vezérlő. 10 játékos × 6 vezérlőhöz **60 vezérlő** kell; kevesebb esetén a játék kisebb pultokat oszt ki.

Példa:

```json
{ "id": "afa", "type": "slider", "label": "Áfa", "values": ["5%", "18%", "27%", "45%"],
  "command": "Tekerd az áfát ennyire: {value}!", "source": "https://telex.hu/..." },
{ "id": "matolcsy", "type": "choice", "layout": "map", "label": "Matolcsy",
  "values": ["Győr", "Zala", "Pest", "Szabolcs", "Békés"], "command": "Bújtasd el Matolcsyt {value} megyében!" },
{ "id": "tiborcz", "type": "drag", "label": "Cégeladás", "icon": "🏢",
  "values": ["Tiborcz", "Mészáros", "Szíjj"], "command": "Add el a cégedet neki: {value}!" },
{ "id": "milliardok", "type": "hold", "label": "Milliárdok", "icon": "⛏️", "ms": 2000, "command": "Ásd el a milliárdokat!" }
```

## Tesztek

```bash
npm test                 # egységtesztek (node:test) – játéklogika, tartalom, hálózat
npm run e2e              # böngészős végponttól végpontig tesztek (Playwright): 2, 4, 10 játékos + mind a 71 vezérlő egyenként
npm run screenshots      # képernyőképek a docs/screenshots mappába + elrendezés-ellenőrzés
npm run validate-content # tartalomfájlok ellenőrzése
```

Az emojik kinézete a telefon betűkészletétől függ (iOS/Android eltér).

Az E2E tesztek a telepített Google Chrome-ot használják (Linuxon `/usr/bin/google-chrome`, macOS-en és Windowson a `chrome` csatorna). Legalább 8 magos gépen három forgatókönyv fut egyszerre; egyesével: `E2E_JOBS=1 npm run e2e`. Ha nincs, előtte: `npx playwright install chromium`.

Az E2E-ben minden telefonon egy „bot” elolvassa a parancsát, megkeresi, melyik telefonon van a vezérlő, és ott **valódi érintéssel/egérrel** működteti (kattintás, tekerő körbehúzása, csúszka húzása, térképre/csempére koppintás, nyomva tartás, elhúzás, N koppintás, ráhúzás, aláírás, kurblizás, kódbeütés), megoldja a katasztrófa-minijátékokat (táblák kihúzása/pöccintése egérrel és CDP-érintéssel, csillagok koppintása sorban – a rossz sorrendet is ellenőrizve –, törlés), ellenőrzi, hogy a megoldatlan katasztrófa lejártakor fogy a Kétharmad, szinteket lép, majd tétlenül hagyja elfogyni a Kétharmadot. Külön teszt (`node e2e/controls.js`) **minden egyes vezérlőt** kipróbál parancs-kiosztással: minden típust érintéssel (CDP touch) és egérrel is, a rossz értéket és a félbehagyott mozdulatot is (nem teljesülhet), és közben ellenőrzi, hogy 390 és 360 px széles telefonon semmi nem lóg ki és nincs levágott szöveg.

## Felépítés

```
server.js            Express + socket.io szerver, QR-kód, LAN-cím
src/game.js          Szerveroldali játéklogika (tiszta, tesztelhető)
src/content.js       Tartalom betöltése, normalizálása, ellenőrzése
src/net.js           A legjobb LAN IPv4 cím kiválasztása
public/host.html     Kivetítő nézet          public/js/host.js
public/phone.html    Telefonos nézet          public/js/phone.js, controls.js, hungary.js, disasters.js, sound.js
content/             Szerkeszthető tartalom (JSON)
test/                Egységtesztek           e2e/  Playwright tesztek és képernyőkép-szkript
```

---

## English

**NER-team** is a satirical, cooperative shouting party game (2–10 players) about Hungarian political scandals, played on phones over the local Wi-Fi with a laptop as the shared screen. All in-game text is Hungarian.

- **Run:** `npm install && npm start` (Node 20+). Open `http://localhost:3000/` on the laptop (host screen with a QR code); players scan the QR code with their phones (same Wi-Fi) and join at `/join`.
- **Gameplay:** each phone shows a control panel of 12 kinds of tactile mini-controls (buttons, toggles, rotary dials, sliders, option tiles incl. a tappable map of Hungary, press-and-hold, swipe, tap-N-times, drag-onto-target, finger signature, crank, keypad code) and a timed command (often with a specific value: which county, how many, which code) that usually refers to a control on someone else's phone – shout it out! Successes fill the progress bar; timeouts drain the shared health bar ("Kétharmad"). Disasters are touch mini games that block the panel: fling/drag the protest signs off the screen, tap the 8 EU stars ("milestones") in numeric order, wipe away the flood with your finger, stamp BETILTVA ("banned") on the Budapest Pride marchers. A disaster hits every phone at the same time, command timers pause until all phones are done, and each phone that fails costs health. No motion sensors are needed.
- **Config:** `PORT`, `HOST_IP` (override the LAN IP placed in the QR code), `CONTENT_DIR`. `/?solo=1` on the host allows a 1-player test game.
- **Firewall:** allow incoming connections for Node.js (Windows: private networks; macOS: Firewall settings).
- **Content:** edit `content/controls.json`, `events.json`, `texts.json`; check with `npm run validate-content`.
- **Tests:** `npm test` (unit), `npm run e2e` (Playwright, 2/4/10 players with bots using real UI gestures), `npm run screenshots`.
- **Offline:** no CDNs or external fonts; the socket.io client is served by the server and the QR code is generated server-side.
