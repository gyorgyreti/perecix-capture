# Perecix Capture

[In English](README.md)

Képet készít egy területről, egy ablakról, a képernyőről vagy egy teljes weboldalról, aztán rajzolhatsz rá, kivehetsz egy
sávot a közepéből, tépetté teheted a szélét, és szép háttérre teheted. Videót is felvesz, hanggal, megvágja, és MP4-be vagy
GIF-be menti. Windowsra és macOS-re, Chrome-bővítménnyel. Magyarul és angolul. A képek és a videók a gépeden maradnak.

- `crates/capture-core` – a képek és videók könyvtára, a `.pcapture` fájl és a fájlnevek (Rust, tesztekkel)
- `crates/capture-screen` – a képernyő vagy egy ablak képe, mindkét rendszeren
- `crates/capture-video` – videó felvétele, olvasása és vágása a rendszer saját kódolóival (Macen ScreenCaptureKit és
  AVFoundation, Windowson Windows.Graphics.Capture, WASAPI és Media Foundation), és a GIF készítése
- `app/src-tauri` – az alkalmazás (Tauri 2): kijelölés a kimerevített képen, gyorsbillentyűk, tálcaikon, könyvtár, frissítés
- `app/src` – a felület (Svelte + TypeScript); az `editor` mappában lévő szerkesztő ugyanaz az appban és a
  bővítményben, a videók vágója a `cutter` mappában van, és ugyanezzel a szerkesztővel rajzol rájuk
- `app/extension` – a Chrome-bővítmény; az appban is benne van, kérésre kicsomagolja
- [perecix-common](https://github.com/gyorgyreti/perecix-common) – ami a Perecix appokban közös (a fül a képernyő szélén, a főablak és a beállítások elemei, a logó, a
  színek, a frissítés, az indítás a rendszerrel), az külön tárhelyen van
- `.github/workflows` – a GitHub ezekkel építi, próbálja ki és adja ki őket

## Telepítés

### Windows

1. A **Releases** oldalról (https://github.com/gyorgyreti/perecix-capture/releases/latest) töltsd le a
   `Perecix.Capture_…_x64-setup.exe`-t, és indítsd el. A program nincs aláírva, ezért a Windows (SmartScreen) elsőre
   figyelmeztet: **További információ → Futtatás mindenképp**.
2. Rendszergazdai jog nem kell: a saját felhasználód mappájába települ (`%LOCALAPPDATA%\Perecix Capture`).

### macOS (14-től, Apple Silicon és Intel)

1. A **Releases** oldalról töltsd le a `.dmg`-t, nyisd meg, és húzd a **Perecix Capture**-t az **Applications** mappára.
2. **Első indítás:** a program nincs Apple-tanúsítvánnyal aláírva. Kattints duplán → **Kész**, majd
   **Rendszerbeállítások → Adatvédelem és biztonság** → **Megnyitás mindenképp**. Ezt csak egyszer kell.
3. **Engedély:** az első képnél a macOS megkérdezi, láthatja-e az app a képernyőt. Kapcsold be a Perecix Capture-t a
   **Rendszerbeállítások → Adatvédelem és biztonság → Képernyő- és rendszerhang-felvétel** részben, majd indítsd újra az
   appot. Ha a macOS szerint megvan az engedély, de a képek üresek, az app beállításaiban ott van **Az engedély javítása**.
   A mikrofonnak külön engedélye van: a macOS akkor kérdezi meg, amikor először kapcsolod be a mikrofont egy videóhoz.

### Chrome

1. Az appban: **Beállítások → Chrome-bővítmény → Telepítés**. Kicsomagolja a bővítményt egy saját mappába, és megmutatja a
   további lépéseket. Amit be kell illeszteni, azt egy gombbal kimásolhatod.
2. A Chrome-ban nyisd meg a `chrome://extensions` oldalt, kapcsold be a **Fejlesztői módot**, és hagyd is bekapcsolva,
   kattints a **Kicsomagolt bővítmény betöltése** gombra, és válaszd ki azt a mappát. Ezt csak te teheted meg, a Chrome
   egyetlen programnak sem engedi.

A bővítmény csak akkor lát egy lapot, amikor azon a lapon rákattintasz. Az app a frissülésekor a mappát is frissíti, a
bővítmény pedig magától átveszi az új változatot: a menüje bezárása után, ha a szerkesztője nincs nyitva, vagy a Chrome
következő indításakor.

**Az app nélkül:** a **Releases** oldalról töltsd le a `perecix-capture-extension-….zip`-et, csomagold ki egy olyan mappába,
amely ott is marad, és azt válaszd ki. Így nem frissíti magát. Ha erről váltasz az app mappájára, a Chrome két külön
bővítménynek látja őket: a régiből mentsd el a képeket, amelyek kellenek, aztán távolítsd el.

### Frissítés

Az app induláskor és 6 óránként megnézi, van-e újabb változat, és csak a saját aláírókulcsával készült frissítést fogadja
el. A képek és a beállítások megmaradnak.

## Használat

Az app a tálcán ül (Macen a menüsorban).

| | |
|---|---|
| Print Screen | képernyőkép: egy ablak, a teljes képernyő vagy egy terület; a Ctrl+Shift+1 ugyanezt indítja (Macen csak az) |
| Ctrl+Shift+4 | a legutóbbi terület újra |
| Ctrl+Shift+5 | ugyanez sávval: késleltetés, videó, előző terület |
| Ctrl+Shift+6 | a vágólapon lévő kép a szerkesztőben |
| Ctrl+Shift+7 | videó; felvétel közben a felvétel vége |

A **Beállítások → Gyorsbillentyűk** résznél mást is választhatsz, vagy kikapcsolhatod őket. Ott külön gombot is adhatsz annak,
hogy csak ablakot vegyen fel, vagy rögtön a teljes képernyőt; az 1.7 előtt ez a Ctrl+Shift+2 és 3 volt, és akinél megvolt, annál meg is marad.

**Ha a Print Screen mást nyit meg** Windowson, akkor másik program tartja, és ezt az app ablaka is kiírja. Adj a Snagitnek, a OneDrive-nak
vagy a Dropboxnak másik gombot, vagy kapcsold ki a Windows saját kapcsolóját: **Gépház → Kisegítő lehetőségek → Billentyűzet**. Az app
magától átveszi a gombot.

- **Egy kijelölés mindenre:** ablakra kattintva az ablak, az asztalra kattintva a teljes képernyő, húzással egy terület készül el.
  Ami a képre kerülne, az világos. Ha az ablakok eltakarják az asztalt, az **F** a teljes képernyőt veszi fel; több képernyőnél a
  következő kattintás mondja meg, melyiket. A videó ugyanígy indul.
- **Kijelölés közben** a képernyő ki van merevítve. A kép elkészül, amint elengeded az egérgombot; az Esc megszakítja. Ha a
  beállításokban kikapcsolod **A kijelölés után rögtön kész** sort, a kijelölés még igazítható: a nyilak képpontonként
  mozgatják, Shifttel tízesével, Alttal a méretét állítják, az Enter pedig elkészíti.
- **A fül** a képernyő szélén képernyőképet és videófelvételt kínál, ha ráviszed az egeret, és onnan nyílik a főablak is. Bármelyik képernyő
  bármelyik szélére húzhatod; pontosan ott marad, ahol húzás közben látod, a többi Perecix app füle pedig helyet ad neki (amelyiket csak arrébb tolta, az visszarugózik a helyére). A beállításokban elrejthető.
- **A Perecix Notes cetlijei** kimaradnak a képekből. Ez kikapcsolható, és a **Csak ablak** gombjával egy cetli külön is
  lefényképezhető.
- **Utána** a szerkesztő nyílik meg, teljes méretben azon a képernyőn, ahol legutóbb volt. Ha már nyitva van, a mérete és a helye nem változik. A beállításokban választhatsz helyette egy kis előnézetet a sarokban (onnan másolhatod,
  mentheted, szerkesztheted, vagy áthúzhatod egy másik programba), vagy azt, hogy a kép csak a vágólapra kerüljön.
- **A szerkesztőben** később is minden módosítható, mentés után is. Az alsó sávból húzz egy korábbi képet a képre: ott marad,
  ahol elengeded, a négy felirat egyikén pedig a kép mellé kerül. Ha kilóg, a vászon kitágul, és ami üres marad, az átlátszó
  (szürke kockák jelzik). A **Szöveg** a gép bármelyik
  betűtípusával írható, körvonallal, árnyékkal; a doboza átméretezhető és forgatható. A **Sáv kivétele** egy sávot vesz ki a középből, egyenes, tépett vagy hullámos széllel.
- **Rajzoló eszközzel a kezedben** egy kattintás kijelöli, amit már odarajzoltál: rögtön mozgathatod, átméretezheted, beállíthatod vagy
  törölheted, és az eszköz is megmarad. Húzással új rajz készül, a többi fölé is. Képre vagy reflektorba a szám, a szöveg és a bélyeg
  kattintásra ugyanúgy lekerül, mint eddig. A videókon is így működik.
- **A Kijelölés** a kép egy részére való: a Ctrl+C (Cmd+C) másolja, a Ctrl+X vagy a Delete kiveszi, ha pedig elhúzod,
  kivágódik, és mozog. Alttal a másolata mozog. A Ctrl+A mindent kijelöl.
- **A nyíl** a két kék pontjával hajlítható. Mindkét vége lehet nyíl, hegyes nyíl, pont, karika vagy semmi.
- **A Kitakarás** egy színnel fedi el, ami alatta van, és a mentett képben semmi nem marad belőle. Az elmosás és a mozaik
  csak dísznek való: ami alattuk van, az néha kitalálható.
- **Mentés:** PNG, JPG, WebP vagy PDF (egy hosszú oldal vagy A4-es lapok), a választott mappába (`Képek/Perecix Capture`).
  Minden kép a könyvtárban is ott van, a mappa `Library` részében, `.pcapture` fájlként: Windowson és Macen is megnyílik.
  Ez az eredeti képet őrzi, azt is, amit letakartál, kivágtál vagy levágtál, ezért másnak a mentett képet küldd, ne ezt a fájlt.

### Videó

- **Felvétel:** kattints egy ablakra vagy az asztalra, vagy húzz körbe egy területet, aztán a sávban azt, hogy mi hallatszódjon és látszódjon:
  a mikrofon, a gép hangja, egy karika a kattintások körül, és legyen-e visszaszámlálás. Felvétel közben a sáv mutatja az időt és a mikrofon hangerejét;
  szüneteltetheted, befejezheted vagy eldobhatod. A sáv, a keret és a Perecix Notes cetlijei nincsenek rajta a videón.
- **Ha a felvett ablak bezárul,** vagy majdnem betelt a lemez, a felvétel véget ér, és ami addig elkészült, megmarad.
- **A vágóban** húzd végig az egeret a képkockákon, és vedd ki a kijelölt részt. A sárga
  kijelölést a közepénél fogva arrébb húzhatod, a két szélénél fogva átméretezheted. A zöld fogók az elejét és a végét vágják le.
  Ami kikerült, csíkosan ott marad: kattints rá, és rakd vissza. Az eredeti felvétel sosem változik.
- **Rajzolás a videóra:** nyomd meg a Rajzolás gombot, válassz a képszerkesztő eszközei közül (nyíl, keret, szöveg, lépés,
  kitakarás és a többi), és rajzolj a megállított videóra. A rajz ott jelenik meg, ahol a videóban tartasz. Minden rajznak van
  egy sora az idővonal alatt, az egész videó hosszában, a végén egy ✕ jellel: ezt húzd oda, ahol a rajznak el kell tűnnie.
  A kitakarás is onnan látszik, ahová leteszed, ezért ha az egész videón kell, előbb menj az elejére. A rajzok mentéskor
  kerülnek a videóra, és bármikor átírhatók.
- **A rajz mozoghat is:** kattints a kijelölt rajz kék vonalára, ettől ott egy új pont lesz. Utána húzd a rajzot a képen oda, ahol
  akkor lennie kell, és az egyik ponttól a másikig mozog. Így a kitakarás követheti, amit takar, a nyíl pedig fordulhat, nyúlhat
  és hajolhat is. Két egyforma pont között a rajz áll. A pontokat időben is húzhatod. Az ✕ mögöttiek elhalványulnak és nem
  számítanak, de megmaradnak.
- **Mozgás két pont között** – Kattints egy pontra, majd nyisd le a fölötte megjelenő mozgáslistát.
  A sárga pötty az egér alatti mozgást mutatja. A sárga vonal jelzi a kijelölt szakaszt.
  Nyolc lehetőségből választhatsz. A kitakarásnál a Rugózik, Pattan és Rezeg kimarad.
  Az első pontnál és az ✕-nél azt állítod be, hogy
  azonnal vagy áttűnéssel jelenjen meg és tűnjön el, és mennyi idő alatt. A nyíl meg is rajzolódhat. A kitakarás mindig azonnali:
  áttűnés közben olvasható lenne, ami alatta van.
- **Mentés:** MP4 vagy GIF, eredeti vagy kisebb méretben, az egész vagy csak a kijelölt rész, a választott mappába
  (`Videók/Perecix Capture`, Macen `Filmek/Perecix Capture`). Meglévő fájlt sosem ír felül.
- **A könyvtárban** egy videó két azonos nevű fájl: a felvétel (`.mp4`), valamint a vágásai és a rajzai (`.pcapture`). A felvételben
  az is benne van, amit kivágtál vagy kitakartál, ezért másnak a mentett videót küldd.

| A vágóban | |
|---|---|
| Szóköz | lejátszás, megállítás |
| ← → | egy képkocka; Shifttel egy másodperc |
| Home, End | a kész videó eleje és vége |
| I, O | a kijelölés eleje és vége, vagy a kijelölt rajz itt jelenik meg és tűnik el |
| Delete | kiveszi a kijelölést, visszarakja a kiválasztott részt, vagy törli a kijelölt rajzot vagy annak kijelölt pontját |
| S | vágás itt |
| D | rajzolás a videóra, és vissza; az Esc is visszavisz |
| E | a kijelölt rajz itt tűnjön el |
| P | új pont a kijelölt rajznak |
| K | a képkocka mentése képként, a rajzokkal együtt |
| + − 0 | nagyítás; Ctrl (Cmd) és görgő is |
| Ctrl+Z, Ctrl+Shift+Z | visszavonás, mégis |
| Ctrl+S | mentés |

## Fejlesztés

Rust, Node.js 22 és a [Tauri előfeltételei](https://v2.tauri.app/start/prerequisites/) kellenek hozzá.

```
cd app
npm install
npx tauri dev                 # futtatás
npm run check && npm test     # a felület ellenőrzése
npm run build && cargo test --workspace
npm run build:extension       # csak a bővítmény, az app/extension/dist mappába
```

**A valódi app és a valódi bővítmény kipróbálása** (soha nem látják a képernyődet és a saját képeidet):

```
cd app && npm run build && cd ..
cargo build -p perecix-capture --features drive,tauri/custom-protocol
python3 app/test/drive.py target/debug/perecix-capture      # az app, mintaképernyővel
node app/test/extension.mjs                                  # a bővítmény, üres Chrome-ban
```

- **A felület böngészőben:** `npm run dev`, majd `http://localhost:1440/demo/` (a szerkesztő) és `/demo/app.html?window=main`.
- **Szövegek:** a felületé az `app/src/lib/messages.ts`-ben, a menüké és a hibáké az `app/src-tauri/src/i18n.rs`-ben, a
  bővítmény sajátjai az `app/extension/public/_locales` mappában. Minden szöveg kell mindkét nyelven. A kódban minden más
  angol.
- **Ikonok:** a `python3 app/icons.py` mindet az `app/icon.svg`-ből készíti.
- **Arculat:** a logó és a színek szabályai a [perecix](https://github.com/gyorgyreti/perecix) tárhely README-jében vannak.

### Kiadás

1. A pull requestben emeld a verziót: `python3 .github/scripts/version.py 1.2.3`.
2. Próbáld ki a változást a saját gépeden, majd olvaszd be a `main` ágba. A pull request, a feltöltés és a címke nem indít el
   semmit.
3. A kiadást a [Perecix Deploy](https://github.com/gyorgyreti/perecix-deploy) készíti a `main` ágból. A saját gépeinken elkészítteti és
   kipróbáltatja a telepítőket, a GitHub pedig tiszta gépeken is kipróbálja és aláírja őket. Utána pontosan a kipróbált
   fájlokat adja ki, minden rendszerre egyszerre. Ha egy próba hibázik, semmi nem jelenik meg.

**Melyik szám nő** (X.Y.Z): X, ha valami megszokott nem működik tovább, vagy a képeket az előző változat már nem tudja
megnyitni; Y új funkciónál; Z javításnál és szövegváltozásnál.

**A Mac tanúsítványa:** a macOS az app aláírásából jegyzi meg, ki láthatja a képernyőt. Ezért minden változatot ugyanazzal a
saját tanúsítvánnyal írunk alá (a `MAC_CERTIFICATE` titok egy `.p12` base64-ben, mellette a `MAC_CERTIFICATE_PASSWORD`), és
a `mac-installer.sh` csak azt fogadja el, amelyik a `.github/mac-certificate.sha1`-ben van. Másikkal mindenkinek újra meg
kellene adnia az engedélyt.

## Licenc

MIT
