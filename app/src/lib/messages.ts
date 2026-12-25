// The texts of the interface, in both languages. The type check reports it if one of them is missing.
// The tray's and the errors' texts: app/src-tauri/src/i18n.rs; the extension's name: extension/_locales.

const en = {
  // Tools
  tools: 'Tools', toolSettings: 'The tool’s settings',
  cursor: 'Select', cursorHint: 'Click something, then drag, resize or delete it.',
  arrow: 'Arrow', arrowHint: 'Drag to what it should point at. The middle dot bends it.',
  line: 'Line', lineHint: 'Drag a line. The middle dot bends it.',
  rect: 'Frame', rectHint: 'Drag a frame around what matters.',
  ellipse: 'Ellipse', ellipseHint: 'Drag an ellipse around what matters.',
  pen: 'Draw', penHint: 'Draw freely.',
  hi: 'Highlight', hiHint: 'Drag over the important part.',
  spot: 'Spotlight', spotHint: 'Drag around what matters, the rest goes dark.',
  text: 'Text', textHint: 'Click where you want to write.',
  bubble: 'Bubble', bubbleHint: 'Drag from what it is about to where the text should be.',
  step: 'Step', stepHint: 'Every click puts down the next number.',
  stamp: 'Stamp', stampHint: 'Choose one, then click on the picture.',
  cover: 'Cover', coverHint: 'Drag over what others must not see.',
  crop: 'Crop', cropHint: 'Drag around what should stay. You can shape the edge below.',
  band: 'Cut out', bandHint: 'Drag along what is not needed. The two parts move together.',
  size: 'Size', sizeHint: 'Resize, turn, or add space around the picture.',
  fx: 'Effects', fxHint: 'They apply to the whole picture and can be changed later.',
  img: 'Added picture', imgHint: 'Drag it, or resize it at its corners.',
  // Settings of the tools
  color: 'Colour', red: 'Red', yellow: 'Yellow', green: 'Green', blue: 'Blue', black: 'Black', white: 'White', otherColor: 'Another colour',
  width: 'Thickness', thin: 'Thin', medium: 'Medium', thick: 'Thick', look: 'Look', clean: 'Clean', hand: 'Hand-drawn',
  textSize: 'Text size', itemSize: 'Size', words: 'Text', straighten: 'Straighten',
  solid: 'Full cover', solidHint: 'Nothing can be recovered from it.', blur: 'Blur', blurHint: 'Only for less important parts.', mosaic: 'Mosaic', mosaicHint: 'Only for less important parts.',
  direction: 'Direction', horizontal: 'Horizontal', vertical: 'Vertical',
  edgeShape: 'Shape of the edge', straight: 'Straight', torn: 'Torn', wave: 'Wavy', saw: 'Saw-tooth', fade: 'Fading', whichSide: 'Which side', top: 'Top', right: 'Right', bottom: 'Bottom', left: 'Left', depth: 'Depth',
  moreFx: 'More effects', wholeBack: 'Bring back the whole picture', partsBack: 'Bring back the parts taken out',
  dimensions: 'Size in pixels', widthPx: 'Width', heightPx: 'Height', turn: 'Turn', turnLeft: 'Turn left', turnRight: 'Turn right', mirror: 'Mirror',
  space: 'Space around it', spaceHint: 'Room for an explanation beside the picture.', add: 'Add', everySide: 'Every side', spaceColor: 'Its colour',
  // Effects
  styles: 'Styles', none: 'None', shadow: 'Shadow', outline: 'Outline', tornSheet: 'Torn sheet', photo: 'Photo', present: 'Presentation',
  saveStyle: 'Save as a style', ownStyle: 'My style', removeStyle: 'Delete this style',
  edge: 'Edge', round: 'Rounded corners', radius: 'Radius', roundOff: 'Only seen where both neighbouring edges are straight.',
  lightTo: 'Where the shadow falls', distance: 'Distance', softness: 'Softness', strength: 'Strength',
  back: 'Background', margin: 'Margin', free: 'Free', lightgray: 'Light grey', darkgray: 'Dark', dawn: 'Dawn', sea: 'Sea', forest: 'Forest', evening: 'Evening',
  device: 'Device frame', laptop: 'Laptop', phone: 'Phone',
  center: 'Centre',
  // Head and foot of the editor
  undo: 'Undo', redo: 'Redo', copy: 'Copy', copied: 'On the clipboard', save: 'Save', saved: 'Saved', saveAs: 'Save as…', print: 'Print', more: 'Other formats',
  asPng: 'PNG picture', asJpg: 'JPG picture', asWebp: 'WebP picture', asPdf: 'PDF, one long page', asA4: 'PDF, A4 pages', pdfNotes: 'Title and date in the PDF',
  remove: 'Delete', duplicate: 'Duplicate', pixels: 'pixels', editable: 'Everything can be changed after saving too.', zoomIn: 'Zoom in', zoomOut: 'Zoom out', fit: 'Fit', editedPicture: 'The edited picture',
  recent: 'Earlier pictures', recentHint: 'Click to open. Drag onto the picture to put it beside or on it.', all: 'All', hide: 'Hide', show: 'Show', fromComputer: 'From the computer', putOn: 'Put on the picture', isOpen: 'open now', open: 'Open',
  zoneL: 'Beside it, left', zoneR: 'Beside it, right', zoneT: 'Above', zoneB: 'Below', zoneOn: 'On the picture',
  nothingOpen: 'No picture is open.', nothingOpenHint: 'Take a picture, or open one from the computer.', loadFailed: 'This picture can’t be opened.', failed: 'It did not work.', unsaved: 'The change could not be saved.',
  // Capture
  area: 'Area', window: 'Window', screen: 'Full screen', again: 'Previous area', now: 'Now', inSeconds: 'In {n} s', edit: 'Edit', done: 'Done', cancel: 'Cancel', whatToCapture: 'What to capture',
  areaHint: 'Drag around what you need', stopCount: 'Click to stop',
  areaHelp: 'Drag to select. Arrow keys: pixel by pixel. Enter: done, Esc: cancel.', windowHelp: 'Click the window you need.', screenHelp: 'Click the screen you need.', noAgain: 'There is no previous area yet.',
  pictureReady: 'The picture is ready', dragOut: 'Drag it into any window.', close: 'Close', savedTo: 'Saved',
  // Library
  library: 'Library', views: 'Views', everything: 'All pictures', web: 'Web pages', apps: 'Apps', newPicture: 'New picture', openFile: 'Open a file', openClipboard: 'From the clipboard',
  search: 'Search by name, app or page', anyTime: 'Any time', today: 'Today', yesterday: 'Yesterday', last7: 'Last 7 days', last30: 'Last 30 days', when: 'When',
  noPictures: 'There are no pictures yet.', noPicturesHint: 'Take the first one with {key}, or with the button above.', noMatch: 'Nothing matches.', otherView: 'Show all pictures', rename: 'Rename', showFile: 'Show in the folder', toTrash: 'Move to the trash', askRemove: 'Delete “{name}” for good?', askTrash: 'Move “{name}” to the trash?', name: 'Name',
  // Settings
  settings: 'Settings', shortcuts: 'Shortcuts', shortcutsHint: 'Click one, then press the new combination. Backspace turns it off.', pressKeys: 'Press the keys…', off: 'Off', taken: 'Another program uses this combination.', needModifier: 'Use it with Ctrl, Alt, Shift or Cmd.',
  allInOne: 'One bar for every kind', allInOneHint: 'It is enough to remember this one.', clipboard: 'Open the picture on the clipboard', delayed: 'After {n} seconds',
  saving: 'Saving', folder: 'Folder of the pictures', changeFolder: 'Change folder', openFolder: 'Open', format: 'Format', filename: 'File names', filenameHint: 'Click to add a part:', tokenDate: 'date', tokenTime: 'time', tokenApp: 'app', tokenTitle: 'window title', tokenNumber: 'number', sample: 'For example',
  afterCapture: 'After a capture', afterPreview: 'Small preview in the corner', afterEditor: 'Open the editor', afterCopy: 'Only copy to the clipboard', alsoCopy: 'Copy every picture to the clipboard too', quick: 'Finish as soon as an area is selected', quickHint: 'Without it the selection can still be adjusted.', delay: 'Length of the delay', seconds: '{n} seconds',
  behaviour: 'Behaviour', autostart: 'Start with the computer', theme: 'Appearance', system: 'As the system', light: 'Light', dark: 'Dark', language: 'Language',
  about: 'About', version: 'version', checkUpdate: 'Check for updates', checking: 'Checking…', upToDate: 'This is the latest version.', updateReady: 'Version {v} is available.', updateNow: 'Update', updating: 'Updating…', license: 'Free, open source (MIT). Your pictures stay on your computer.', quit: 'Quit',
  // The Mac's permission
  permission: 'Permission to see the screen', permissionHint: 'macOS only lets the app see other windows if you allow it. Turn on Perecix Capture in System Settings, then start the app again.', openSettings: 'Open System Settings', restart: 'Start again', repair: 'Repair the permission', repairHint: 'If macOS says it is allowed but the pictures are empty: this deletes the old permission and asks for a new one.', permissionOk: 'Allowed', permissionMissing: 'Missing',
  // Extension
  fullPage: 'Full page', fullPageHint: 'From top to bottom, in one picture', visible: 'Visible part', visibleHint: 'What is on the screen now', selectArea: 'Selected area', selectAreaHint: 'Drag around what you need', element: 'One element', elementHint: 'Click what you need from the page',
  onlyThisTab: 'It sees only this tab, and only when you click it.', capturing: 'Capturing the page', part: 'Part {n} of {all}', cantHere: 'Chrome does not let extensions see this page.', captureFailed: 'The page could not be captured.', pickArea: 'Drag around what you need. Esc: cancel', pickElement: 'Click what you need. Esc: cancel', shortened: 'The page is very long: the picture ends at {n} pixels.',
};

export type Key = keyof typeof en;
export type Lang = 'hu' | 'en';

const hu: Record<Key, string> = {
  tools: 'Eszközök', toolSettings: 'Az eszköz beállításai',
  cursor: 'Kijelölés', cursorHint: 'Kattints egy elemre, majd húzd arrébb, méretezd át vagy töröld.',
  arrow: 'Nyíl', arrowHint: 'Húzd oda, ahová mutasson. A középső pontnál meghajlítható.',
  line: 'Vonal', lineHint: 'Húzz egy vonalat. A középső pontnál meghajlítható.',
  rect: 'Keret', rectHint: 'Húzz keretet a lényeg köré.',
  ellipse: 'Ellipszis', ellipseHint: 'Húzz ellipszist a lényeg köré.',
  pen: 'Rajz', penHint: 'Rajzolj szabadon.',
  hi: 'Kiemelő', hiHint: 'Húzd végig a fontos részen.',
  spot: 'Reflektor', spotHint: 'Húzd körbe a lényeget, a többi elsötétül.',
  text: 'Szöveg', textHint: 'Kattints oda, ahová írnál.',
  bubble: 'Buborék', bubbleHint: 'Húzd onnan, amiről szól, oda, ahová a szöveg kerül.',
  step: 'Lépés', stepHint: 'Minden kattintás a következő számot teszi le.',
  stamp: 'Bélyeg', stampHint: 'Válassz egyet, majd kattints a képre.',
  cover: 'Kitakarás', coverHint: 'Húzd rá arra, amit más ne lásson.',
  crop: 'Körbevágás', cropHint: 'Húzd körbe, ami megmaradjon. Alatta a kép szélét is átalakíthatod.',
  band: 'Sáv kivétele', bandHint: 'Húzd végig, ami nem kell. A két rész közelebb kerül egymáshoz.',
  size: 'Méret', sizeHint: 'Átméretezés, forgatás vagy üres hely a kép köré.',
  fx: 'Effektek', fxHint: 'Az egész képre érvényesek, és később is átállíthatók.',
  img: 'Behúzott kép', imgHint: 'Húzd arrébb, vagy a sarkainál méretezd át.',
  color: 'Szín', red: 'Piros', yellow: 'Sárga', green: 'Zöld', blue: 'Kék', black: 'Fekete', white: 'Fehér', otherColor: 'Másik szín',
  width: 'Vastagság', thin: 'Vékony', medium: 'Közepes', thick: 'Vastag', look: 'Stílus', clean: 'Szabályos', hand: 'Kézzel rajzolt',
  textSize: 'Betűméret', itemSize: 'Méret', words: 'Szöveg', straighten: 'Kiegyenesítés',
  solid: 'Teljes fedés', solidHint: 'Nem fejthető vissza.', blur: 'Elmosás', blurHint: 'Csak kevésbé fontos részhez.', mosaic: 'Kockásítás', mosaicHint: 'Csak kevésbé fontos részhez.',
  direction: 'Irány', horizontal: 'Vízszintes', vertical: 'Függőleges',
  edgeShape: 'A szél formája', straight: 'Egyenes', torn: 'Tépett', wave: 'Hullámos', saw: 'Fűrészfog', fade: 'Elhalványuló', whichSide: 'Melyik oldalon', top: 'Felül', right: 'Jobbra', bottom: 'Alul', left: 'Balra', depth: 'Mélység',
  moreFx: 'További effektek', wholeBack: 'Teljes kép vissza', partsBack: 'Kivett részek vissza',
  dimensions: 'Méret képpontban', widthPx: 'Szélesség', heightPx: 'Magasság', turn: 'Forgatás', turnLeft: 'Balra', turnRight: 'Jobbra', mirror: 'Tükrözés',
  space: 'Üres hely köré', spaceHint: 'Hogy a magyarázat a kép mellé férjen.', add: 'Hozzáadás', everySide: 'Minden oldalon', spaceColor: 'A színe',
  styles: 'Kész stílusok', none: 'Nincs', shadow: 'Árnyék', outline: 'Korvonal', tornSheet: 'Tépett lap', photo: 'Fotó', present: 'Bemutató',
  saveStyle: 'Beállítás mentése stílusként', ownStyle: 'Saját', removeStyle: 'A stílus törlése',
  edge: 'Szél', round: 'Lekerekített sarkok', radius: 'Sugár', roundOff: 'Csak ott látszik, ahol mindkét szomszédos szél egyenes.',
  lightTo: 'Merre essen az árnyék', distance: 'Távolság', softness: 'Lágyság', strength: 'Erősség',
  back: 'Háttér', margin: 'Margó', free: 'Szabad', lightgray: 'Világosszürke', darkgray: 'Sötét', dawn: 'Hajnal', sea: 'Tenger', forest: 'Erdő', evening: 'Este',
  device: 'Készülékkeret', laptop: 'Laptop', phone: 'Telefon',
  center: 'Középen',
  undo: 'Visszavonás', redo: 'Újra', copy: 'Másolás', copied: 'Vágólapon', save: 'Mentés', saved: 'Mentve', saveAs: 'Mentés másként…', print: 'Nyomtatás', more: 'Más formátumok',
  asPng: 'PNG kép', asJpg: 'JPG kép', asWebp: 'WebP kép', asPdf: 'PDF, egy hosszú lap', asA4: 'PDF, A4-es lapok', pdfNotes: 'Cím és dátum a PDF-ben',
  remove: 'Törlés', duplicate: 'Másolat', pixels: 'képpont', editable: 'Mentés után is minden átírható.', zoomIn: 'Nagyítás', zoomOut: 'Kicsinyítés', fit: 'Illesztés', editedPicture: 'A szerkesztett kép',
  recent: 'Korábbi képek', recentHint: 'Kattintásra megnyílik. Húzd rá a képre, és bekerül mellé vagy fölé.', all: 'Összes', hide: 'Elrejtés', show: 'Megnyitás', fromComputer: 'Kép a gépről', putOn: 'Rá a képre', isOpen: 'ez van nyitva', open: 'Megnyitás',
  zoneL: 'Mellé, balra', zoneR: 'Mellé, jobbra', zoneT: 'Fölé', zoneB: 'Alá', zoneOn: 'Rá a képre',
  nothingOpen: 'Nincs megnyitott kép.', nothingOpenHint: 'Készíts egy képet, vagy nyiss meg egyet a gépről.', loadFailed: 'Ez a kép nem nyitható meg.', failed: 'Nem sikerült.', unsaved: 'A módosítást nem sikerült elmenteni.',
  area: 'Terület', window: 'Ablak', screen: 'Teljes képernyő', again: 'Előző terület', now: 'Azonnal', inSeconds: '{n} mp múlva', edit: 'Szerkesztés', done: 'Kész', cancel: 'Mégse', whatToCapture: 'Mit vegyen fel',
  areaHint: 'Húzd körbe, ami kell', stopCount: 'Kattintásra leáll',
  areaHelp: 'Húzással jelölj ki. Nyilak: pixelenként. Enter: kész, Esc: mégse.', windowHelp: 'Kattints arra az ablakra, amelyik kell.', screenHelp: 'Kattints arra a képernyőre, amelyik kell.', noAgain: 'Még nincs előző terület.',
  pictureReady: 'Kész a kép', dragOut: 'Húzd be bármelyik ablakba.', close: 'Bezárás', savedTo: 'Mentve',
  library: 'Könyvtár', views: 'Nézetek', everything: 'Minden kép', web: 'Weboldalak', apps: 'Alkalmazások', newPicture: 'Új kép', openFile: 'Fájl megnyitása', openClipboard: 'A vágólapról',
  search: 'Keresés név, app vagy oldal szerint', anyTime: 'Bármikor', today: 'Ma', yesterday: 'Tegnap', last7: 'Az elmúlt 7 nap', last30: 'Az elmúlt 30 nap', when: 'Mikor',
  noPictures: 'Még nincs egy kép sem.', noPicturesHint: 'Készítsd el az elsőt ezzel: {key}, vagy a fenti gombbal.', noMatch: 'Nincs találat.', otherView: 'Minden kép mutatása', rename: 'Átnevezés', showFile: 'Megmutatás a mappában', toTrash: 'A kukába', askRemove: 'Végleg törlöd ezt: „{name}”?', askTrash: 'A kukába kerüljön ez: „{name}”?', name: 'Név',
  settings: 'Beállítások', shortcuts: 'Gyorsbillentyűk', shortcutsHint: 'Kattints az egyikre, majd nyomd le az új kombinációt. A Backspace kikapcsolja.', pressKeys: 'Nyomd le…', off: 'Kikapcsolva', taken: 'Ezt a kombinációt másik program használja.', needModifier: 'Ctrl, Alt, Shift vagy Cmd is kell hozzá.',
  allInOne: 'Közös sáv minden felvételhez', allInOneHint: 'Elég ezt az egyet megjegyezni.', clipboard: 'A vágólapon lévő kép megnyitása', delayed: '{n} másodperc múlva',
  saving: 'Mentés', folder: 'Hová kerüljenek a képek', changeFolder: 'Mappa módosítása', openFolder: 'Megnyitás', format: 'Képek formátuma', filename: 'Fájlnevek', filenameHint: 'Kattints, és bekerül a névbe:', tokenDate: 'dátum', tokenTime: 'idő', tokenApp: 'alkalmazás', tokenTitle: 'ablak címe', tokenNumber: 'sorszám', sample: 'Például',
  afterCapture: 'Felvétel után', afterPreview: 'Kis előnézet a sarokban', afterEditor: 'A szerkesztő nyíljon meg', afterCopy: 'Csak a vágólapra kerüljön', alsoCopy: 'Minden kép a vágólapra is kerüljön', quick: 'A kijelölés után rögtön kész', quickHint: 'Enélkül a kijelölés még igazítható.', delay: 'A késleltetés hossza', seconds: '{n} másodperc',
  behaviour: 'Működés', autostart: 'Indulás a géppel', theme: 'Megjelenés', system: 'A rendszer szerint', light: 'Világos', dark: 'Sötét', language: 'Nyelv',
  about: 'Névjegy', version: 'verzió', checkUpdate: 'Frissítés keresése', checking: 'Keresés…', upToDate: 'Ez a legfrissebb verzió.', updateReady: 'Megjelent a(z) {v} verzió.', updateNow: 'Frissítés', updating: 'Frissítés…', license: 'Ingyenes, nyílt forrású (MIT). A képeid a gépeden maradnak.', quit: 'Kilépés',
  permission: 'Engedély a képernyő látásához', permissionHint: 'A macOS csak akkor engedi látni a többi ablakot, ha te megengeded. Kapcsold be a Perecix Capture-t a Rendszerbeállításokban, majd indítsd újra az appot.', openSettings: 'Rendszerbeállítások megnyitása', restart: 'Újraindítás', repair: 'Az engedély javítása', repairHint: 'Ha a macOS szerint megvan az engedély, de a képek üresek: ez törli a régit, és újat kér.', permissionOk: 'Megvan', permissionMissing: 'Hiányzik',
  fullPage: 'Teljes oldal', fullPageHint: 'Az elejétől a legaljáig, egy képben', visible: 'Látható rész', visibleHint: 'Ami most a képernyőn van', selectArea: 'Kijelölt terület', selectAreaHint: 'Húzd körbe, ami kell', element: 'Egy elem', elementHint: 'Kattints arra, ami kell az oldalról',
  onlyThisTab: 'Csak ezt a lapot látja, és csak akkor, amikor rákattintasz.', capturing: 'Az oldal felvétele', part: '{n}. rész a {all}-ból', cantHere: 'Ezt az oldalt a Chrome nem mutatja meg a bővítményeknek.', captureFailed: 'Az oldalt nem sikerült felvenni.', pickArea: 'Húzd körbe, ami kell. Esc: mégse', pickElement: 'Kattints arra, ami kell. Esc: mégse', shortened: 'Az oldal nagyon hosszú: a kép {n} képpontnál véget ér.',
};

export const messages: Record<Lang, Record<Key, string>> = { en, hu };

export function translate(lang: Lang, key: Key, values: Record<string, string | number> = {}): string {
  let s = messages[lang][key];
  for (const [k, v] of Object.entries(values)) s = s.replace(`{${k}}`, String(v));
  return s;
}
