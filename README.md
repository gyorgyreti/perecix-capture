# Perecix Capture

[Magyarul](README.hu.md)

Takes a picture of an area, a window, the screen or a whole web page, then you can draw on it, cut a band out of its middle,
tear its edge and put it on a nice background. It records video too, with sound, cuts it, and saves it as MP4 or GIF. For
Windows and macOS, with an extension for Chrome. Available in English and Hungarian. The pictures and videos stay on your
computer.

- `crates/capture-core`: the library of pictures and videos, the `.pcapture` file and the names of the files (Rust, with tests)
- `crates/capture-screen`: takes the picture of the screen or of one window, on both systems
- `crates/capture-video`: records, reads and cuts video with the system's own encoders (on a Mac ScreenCaptureKit and
  AVFoundation, on Windows Windows.Graphics.Capture, WASAPI and Media Foundation), and makes the GIF
- `app/src-tauri`: the app (Tauri 2): selecting on the frozen screen, hotkeys, tray icon, library, update
- `app/src`: the interface (Svelte + TypeScript); the editor in `editor` is the same in the app and in the extension,
  the cutter of the videos is in `cutter`, and draws on them with the same editor
- `app/extension`: the Chrome extension; the app has it inside, and unpacks it when it is asked to
- [perecix-common](https://github.com/gyorgyreti/perecix-common): what the Perecix apps have in common (the tab at the edge of
  the screen, the parts of the main window and the settings, the logo, the colours, updating, starting with the system) is in a repository of its own
- `.github/workflows`: GitHub builds, tries and releases them with these

## Installing

### Windows

1. Download `Perecix.Capture_…_x64-setup.exe` from the **Releases** page
   (https://github.com/gyorgyreti/perecix-capture/releases/latest) and start it. The app is not signed, so Windows
   (SmartScreen) warns the first time: **More info → Run anyway**.
2. No administrator rights are needed: it is installed into your own user folder (`%LOCALAPPDATA%\Perecix Capture`).

### macOS (14 or newer, Apple silicon and Intel)

1. Download the `.dmg` from the **Releases** page, open it, and drag **Perecix Capture** onto the **Applications** folder.
2. **First start:** the app is not signed with an Apple certificate. Double-click it → **Done**, then **System Settings →
   Privacy & Security** → **Open Anyway**. This is needed only once.
3. **Permission:** at the first picture macOS asks whether the app may see the screen. Turn on Perecix Capture in **System
   Settings → Privacy & Security → Screen & System Audio Recording**, then start the app again. If macOS says it is allowed
   but the pictures are empty, use **Repair the permission** in the app's settings. The microphone has a permission of its
   own: macOS asks for it when you first turn the microphone on for a video.

### Chrome

1. In the app: **Settings → Chrome extension → Install**. It unpacks the extension into a folder of its own and shows the
   next steps, with buttons that copy what they need.
2. In Chrome open `chrome://extensions`, turn on **Developer mode** and leave it on, click **Load unpacked**, and choose that
   folder. Only you can do this, Chrome lets no program do it instead of you.

The extension sees a tab only when you click it on that tab. The app refreshes the folder when it is updated, and the
extension takes the new version over by itself: after its menu has been closed, if its editor is not open, or when Chrome is
started again.

**Without the app:** download `perecix-capture-extension-….zip` from the **Releases** page, unpack it into a folder that stays
there, and choose that one. This way it does not update itself. If you change from this to the app's folder, Chrome takes them
for two extensions: save the pictures you need from the earlier one, then remove it.

### Updating

The app looks for a newer version at start and every 6 hours, and accepts only an update made with its own signing key. The
pictures and the settings are kept.

## Using it

The app sits in the tray (on a Mac in the menu bar).

| | |
|---|---|
| Print Screen | a screenshot: a window, the whole screen or an area; Ctrl+Shift+1 does the same (on a Mac only that) |
| Ctrl+Shift+4 | the area of last time again |
| Ctrl+Shift+5 | the same with a bar: a delay, a video, the previous area |
| Ctrl+Shift+6 | the picture on the clipboard, in the editor |
| Ctrl+Shift+7 | a video; while it is being recorded, the end of it |

Others can be chosen, or turned off, in **Settings → Shortcuts**. There a key can also be given to only a window, and to the full
screen at once; before 1.7 these were Ctrl+Shift+2 and 3, and who had them keeps them.

**If Print Screen opens something else** on Windows, another program holds it, and the app's window says so. Give Snagit, OneDrive or
Dropbox another key, or turn Windows' own switch off in **Settings → Accessibility → Keyboard**. The app takes the key over by itself.

- **One selection for everything:** click a window to take it, click the desktop for the whole screen, or drag around an area.
  What would be taken is bright. **F** takes the full screen when windows cover the desktop; with several screens the next click tells
  which one. A video is started the same way.
- **While selecting** the screen is frozen. The picture is made when you release the mouse button; Esc cancels. If **Finish
  as soon as an area is selected** is turned off in the settings, the selection can still be adjusted: the arrow keys move it by
  a pixel, with Shift by ten, with Alt they change its size, and Enter takes it.
- **The tab** at the edge of the screen offers a screenshot and a video recording when the mouse is over it, and opens the main window. Drag it to any
  edge of any screen; it lands exactly where you see it while dragging, and the tabs of the other Perecix apps make room for it (one it has only pushed aside springs back). It can be hidden in the settings.
- **The notes of Perecix Notes** are left out of the pictures. This can be turned off, and with the
  key of **Only a window** one note can still be taken.
- **After it** the editor opens, as large as the screen where it was last. If it is open already, its size and place stay. In the settings a small preview in the corner can be chosen instead (copy, save, edit, or drag
  it into another program), or that the picture only goes on the clipboard.
- **In the editor** everything can be changed later too, also after saving. Drag an earlier picture from the strip at the
  bottom onto the picture: it stays where you drop it, or goes beside the picture on one of the four labels. If it hangs over
  the edge, everything grows to hold it, and what is empty then is transparent (shown with grey squares). **Text** can have any
  font of the computer, an outline and a shadow; its box can be stretched and turned. **Cut out** takes a band out of the middle, with a straight, torn or
  wavy edge.
- **While a drawing tool is chosen,** a click on something already drawn selects it: it can be moved, resized, set or deleted at once, and
  the tool stays. Dragging draws a new one, also on top of others. A number, a text or a stamp is put on a picture or into a spotlight
  by a click as before. On a video it is the same.
- **Select** is for a part of the picture: Ctrl+C (Cmd+C) copies it, Ctrl+X or Delete takes it out, and if you drag it, it is
  cut out and moves. With Alt a copy of it moves. Ctrl+A selects everything.
- **An arrow** is bent by its two blue dots. Both of its ends can be an arrow, a sharp arrow, a dot, a ring or nothing.
- **Cover** hides what is under it with a solid colour, and in the saved picture nothing of it is left. Blur and mosaic are
  only for the look: what is under them can sometimes be guessed.
- **Saving:** PNG, JPG, WebP or PDF (one long page, or A4 pages), into the chosen folder (`Pictures/Perecix Capture`). Every
  capture is also in the library, in the folder's `Library` part, as a `.pcapture` file: it opens on Windows and on a Mac.
  It keeps the original picture, also what is covered, cut out or cut off, so send the saved picture to others, not this file.

### Video

- **Recording:** click a window or the desktop, or drag around an area, then in the bar what should be heard and seen: the microphone, the
  sound of the computer, a ring around the clicks, and a countdown. While it is being recorded, the bar shows the time and how loud the microphone is;
  you can pause, finish or throw it away. The bar, the frame and the notes of Perecix Notes are not in the video.
- **If the recorded window is closed** or the disk is nearly full, the recording ends, and what was recorded is kept.
- **In the cutter** drag along the frames and take the selected part out. The yellow
  selection can be moved by its middle and made longer or shorter by its two ends. The green handles cut off the beginning and the end.
  What was taken out stays there striped: click it and put it back. The original recording never changes.
- **Drawing on the video:** press Draw, choose a tool of the picture editor (arrow, frame, text, step, cover and the others) and
  draw on the stopped video. The drawing appears where you are in the video. Every drawing has a row under the time line, as long
  as the whole video, with an ✕ at its end: drag that to where the drawing should disappear. A cover is seen from where you put it
  too, so to hide something all through the video, go to its beginning first. The drawings get onto the video when it is saved,
  and can be changed any time.
- **A drawing can move:** click on the blue line of the selected one: that makes a point there. Then drag the drawing on the picture
  to where it should be at that time, and it moves from one point to the next. This way a cover can follow what it hides, and an
  arrow can also turn, grow and bend. Between two equal points it stands still. The points can be dragged in time. Those behind the
  ✕ turn faint and do not count, but they are kept.
- **Motion between points** — Click a point and open the motion menu above it. Hover over a row to preview
  Soft, Even, Jump, Accelerate, Decelerate, Spring, Bounce or Shake. The yellow line shows the selected segment.
  Covers omit Spring, Bounce and Shake. At the first point and at the ✕ you choose whether it
  appears and disappears at once or fading, and how long that takes. An arrow can also draw itself. A cover is always at once: while
  fading, what is under it could be read.
- **Saving:** MP4 or GIF, in the original size or smaller, the whole or only the selected part, into the chosen folder
  (`Videos/Perecix Capture`, on a Mac `Movies/Perecix Capture`). A file that is already there is never overwritten.
- **In the library** a video is two files with the same name: the recording (`.mp4`), and its cuts and drawings (`.pcapture`). The
  recording also holds what you have cut out or covered, so send the saved video to others.

| In the cutter | |
|---|---|
| Space | play, stop |
| ← → | a frame; with Shift a second |
| Home, End | the beginning and the end of the finished video |
| I, O | the beginning and the end of the selection, or where the selected drawing appears and disappears |
| Delete | takes out the selection, puts back the picked part, or removes the selected drawing or its selected point |
| S | split here |
| D | draw on the video, and back; Esc also goes back |
| E | the selected drawing disappears here |
| P | a new point of the selected drawing |
| K | saves the frame as a picture, with the drawings on it |
| + − 0 | zoom; also Ctrl (Cmd) with the wheel |
| Ctrl+Z, Ctrl+Shift+Z | undo, redo |
| Ctrl+S | save |

## Development

It needs Rust, Node.js 22 and [Tauri's prerequisites](https://v2.tauri.app/start/prerequisites/).

```
cd app
npm install
npx tauri dev                 # run
npm run check && npm test     # check the interface
npm run build && cargo test --workspace
npm run build:extension       # only the extension, into app/extension/dist
```

**Trying the real app and the real extension** (they never see your screen or your own pictures):

```
cd app && npm run build && cd ..
cargo build -p perecix-capture --features drive,tauri/custom-protocol
python3 app/test/drive.py target/debug/perecix-capture      # the app, with sample screens
node app/test/extension.mjs                                  # the extension, in an empty Chrome
```

- **Interface in a browser:** `npm run dev`, then `http://localhost:1440/demo/` (the editor) and `/demo/app.html?window=main`.
- **Texts:** the interface's are in `app/src/lib/messages.ts`, those of the menus and errors in
  `app/src-tauri/src/i18n.rs`, the extension's own in `app/extension/public/_locales`. Every text is needed in both
  languages. Everything else in the code is in English.
- **Icons:** `python3 app/icons.py` makes all of them from `app/icon.svg`.
- **Brand:** the rules of the logo and the colours are in the README of the
  [perecix](https://github.com/gyorgyreti/perecix) repository.

### Releasing

1. In the pull request, raise the version: `python3 .github/scripts/version.py 1.2.3`.
2. Try the change on your own computer, then merge it to `main`. Pull requests, pushes and tags start no workflow.
3. [Perecix Deploy](https://github.com/gyorgyreti/perecix-deploy) makes the release from `main`. It has the installers made and tried on our own computers,
   and GitHub tries them on clean machines and signs them. Then it publishes the very files that were tried, all systems
   together. If a trial fails, nothing is published.

**Which number goes up** (X.Y.Z): X if something people are used to stops working or their pictures can no longer be opened by
the version before; Y for a new feature; Z for fixes and for changes of texts.

**The Mac's certificate:** macOS remembers by the app's signature who may see the screen. So every version is signed with
the same certificate of our own (the secrets `MAC_CERTIFICATE`, a `.p12` in base64, and `MAC_CERTIFICATE_PASSWORD`), and
`mac-installer.sh` accepts no other than the one in `.github/mac-certificate.sha1`. With another one everybody would have to
give the permission again.

## Licence

MIT
