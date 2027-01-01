"""The real app tried from outside, with sample screens and its own empty folder: it never sees the user's screen or pictures.

cargo build -p perecix-capture --features drive
python3 app/test/drive.py target/debug/perecix-capture [folder for the pictures of the windows]

With --real as the first word it captures the machine's own screen and uses its clipboard: for GitHub's machines. On a Mac it
needs an .app that may see the screen (signed with the certificate that has the permission), and it keeps only pictures of its
own window with four colours, not of the whole screen.
"""
import json, os, pathlib, re, struct, subprocess, sys, tempfile, threading, time, zipfile, zlib

REAL = "--real" in sys.argv
EXE, SHOTS = [*(a for a in sys.argv[1:] if not a.startswith("--")), None, None][:2]
MAC = sys.platform == "darwin"
# A small "screen" in the corner of the real one, so that the test does not cover the whole of it.
W, H, SCALE = 900, 600, 2 if MAC else 1


def png(w, h, color):
    rows = b"".join(b"\0" + b"".join(bytes(color(x, y)) for x in range(w)) for y in range(h))
    part = lambda k, d: struct.pack(">I", len(d)) + k + d + struct.pack(">I", zlib.crc32(k + d))
    return b"\x89PNG\r\n\x1a\n" + part(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)) + part(b"IDAT", zlib.compress(rows, 1)) + part(b"IEND", b"")


def pixel(x, y):
    x, y = x / SCALE, y / SCALE
    if 100 <= x < 500 and 80 <= y < 380:
        return (40, 90, 160) if y < 110 else (255, 255, 255) if int(y / 20) % 2 else (225, 232, 240)
    return (125, 151, 140)


class App:
    def __init__(self, folder):
        env = {**os.environ, "PERECIX_CAPTURE_DATA": str(folder / "data"), "PERECIX_CAPTURE_PRINT": str(folder), **({} if REAL else {"PERECIX_CAPTURE_SAMPLE": str(folder / "sample")})}
        command = [EXE, "--autostart"]
        if EXE.endswith(".app"):
            # Started so, macOS asks for the app's own permission, not for that of the terminal.
            os.mkfifo(folder / "in"), os.mkfifo(folder / "out")
            opened = ["open", "-g", "-n", "-W", "-a", os.path.abspath(EXE), "--stdin", folder / "in", "--stdout", folder / "out", "--stderr", folder / "err"]
            command = ["sh", "-c", 'exec 3<&0; cat <&3 > "$0" & cat "$1" & shift; "$@"; code=$?; wait; exit $code', folder / "in", folder / "out", *opened]
            command += [x for k, v in env.items() if k.startswith("PERECIX_") for x in ("--env", f"{k}={v}")] + ["--args", "--autostart"]
        self.p = subprocess.Popen(command, env=env, stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True, encoding="utf-8")
        self.answers, self.lock = [], threading.Condition()
        threading.Thread(target=self.read, daemon=True).start()

    def read(self):
        for line in self.p.stdout:
            if line.startswith("DRIVE "):
                with self.lock:
                    self.answers.append(json.loads(line[6:]))
                    self.lock.notify()
            else:
                print("app:", line, end="")

    def ask(self, **what):
        self.p.stdin.write(json.dumps(what) + "\n")
        self.p.stdin.flush()
        with self.lock:
            assert self.lock.wait_for(lambda: self.answers, 15), f"no answer: {what}"
            return self.answers.pop(0)

    def js(self, window, code):
        return self.ask(window=window, js=code)

    def visible(self, name):
        return self.ask(windows=True).get(name, {}).get("visible", False)

    def until(self, what, f, seconds=12):
        end = time.time() + seconds
        while time.time() < end:
            r = f()
            if r and not (isinstance(r, dict) and "error" in r):
                return r
            time.sleep(.05)
        raise AssertionError(f"never happened: {what}; windows: {self.ask(windows=True)}")

    def shot(self, window, name):
        if SHOTS and MAC:
            time.sleep(.3)
            path = f"{SHOTS}/{name}.tiff"
            assert self.ask(window=window, shot=path) is True, name
            subprocess.run(["sips", "-s", "format", "png", path, "--out", f"{SHOTS}/{name}.png"], check=True, stdout=subprocess.DEVNULL)
            os.remove(path)


DRAG = """(() => {
  const all = document.querySelector('.all'), at = (type, x, y, buttons) => all.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: y, button: 0, buttons, pointerId: 1, bubbles: true }));
  all.setPointerCapture = () => {};
  at('pointermove', %d, %d, 0); at('pointerdown', %d, %d, 1); at('pointermove', %d, %d, 1); at('pointerup', %d, %d, 0);
  return true;
})()"""
drag = lambda a, b: DRAG % (*a, *a, *b, *b)
# A hand that clicks moves a little.
tap = lambda x, y: drag((x, y), (x + 2, y + 1))
press = lambda key: f"document.body.dispatchEvent(new KeyboardEvent('keydown', {{ key: '{key}', bubbles: true }})); true"
click = lambda text: f"(() => {{ const b = [...document.querySelectorAll('button')].find((b) => (b.textContent + (b.ariaLabel ?? '')).includes({json.dumps(text)})); b?.click(); return !!b; }})()"


def sample(folder):
    """Two sample windows on a small screen, and an empty library."""
    (folder / "sample").mkdir()
    (folder / "data").mkdir()
    pictures = folder / "pictures"
    settings = folder / "data" / "settings.json"
    off = dict.fromkeys(["area", "window", "screen", "again", "bar", "clipboard", "video"], "")
    settings.write_text(json.dumps({"language": "en", "theme": "light", "folder": str(pictures), "hotkeys": off, "after": "preview", "quick": False}))
    at = {"x": 60, "y": 60, "w": W * (1 if MAC else SCALE), "h": H * (1 if MAC else SCALE)}
    (folder / "sample" / "screens.json").write_text(json.dumps({
        "monitors": [{"id": 1, "rect": at, "scale": SCALE if MAC else 1, "zoom": SCALE, "main": True}],
        "notes": True,
        "windows": [{"id": 7, "rect": {"x": 160, "y": 140, "w": 400, "h": 300}, "app": "Sheets", "title": "Sample table"},
                    {"id": 9, "rect": {"x": 700, "y": 100, "w": 200, "h": 200}, "app": "Perecix Notes", "title": "Perecix Notes"}],
    }))
    (folder / "sample" / "screen-1.png").write_bytes(png(W * SCALE, H * SCALE, pixel))
    return pictures, settings


def main():
    with tempfile.TemporaryDirectory() as d:
        folder = pathlib.Path(d)
        pictures, settings = sample(folder)
        # A tab of another Perecix app: a file with its place, and a lock while it runs.
        (folder / "data" / "tabs").mkdir()
        neighbour = open(folder / "data" / "tabs" / "safe.lock", "wb+")
        if os.name == "nt":
            import msvcrt
            msvcrt.locking(neighbour.fileno(), msvcrt.LK_NBLCK, 1)
        else:
            import fcntl
            fcntl.flock(neighbour, fcntl.LOCK_EX)
        saved = lambda: sorted((pictures / "Library").rglob("*.pcapture"))
        app = App(folder)
        done = []

        def check(name):
            done.append(name)
            print("ok:", name)

        try:
            app.until("the overlay's page", lambda: app.js("overlay-0", "!!document.querySelector('.all')"), 60)
            assert not app.visible("overlay-0") and not app.visible("main")
            check("started in the tray, only the tab is seen")

            # In the app's own units: points on a Mac, pixels on Windows.
            app.ask(pointer=[0, 0, False])
            def where(name="tab"):
                """The tab itself: its window is larger."""
                # The webview can still have its initial scale before the window is on its screen.
                window = app.ask(windows=True)[name]
                unit = window["scale"] if MAC else 1
                x, y, w, h = [n / unit for n in window["at"]]
                if name != "tab":
                    return [x, y, w, h]
                ratio, dx, dy, width, height = app.js("tab", """
                    (r => [devicePixelRatio, r.x, r.y, r.width, r.height])(document.querySelector('.tab').getBoundingClientRect())
                """)
                k = ratio / unit
                return [x + dx * k, y + dy * k, width * k, height * k]
            # Of the tab's window. It is always the same: a window that gets another size is not seen for a moment.
            size = lambda: sorted(app.ask(windows=True)["tab"]["at"][2:])
            app.until("the tab", lambda: app.visible("tab") and app.js("tab", "!!document.querySelector('.tab.right')"))
            wish = json.loads((folder / "data" / "tabs" / "capture.json").read_text())
            def at_right_edge():
                x, _, width, _ = where()
                return abs(x + width - wish["area"][0] - wish["area"][2]) < 0.1
            try:
                app.until("it is all there: it slides in", at_right_edge)
            except AssertionError as error:
                raise AssertionError(f"{error}; tab: {where()}; work area: {wish['area']}") from error
            always = size()
            x, y, w, h = where()
            assert abs(w - wish["short"]) < 2 and abs(h - wish["long"]) < 2 and abs(x + w - wish["area"][0] - wish["area"][2]) < 2, (where(), wish)
            (folder / "data" / "tabs" / "safe.json").write_text(json.dumps({**wish, "app": "safe", "rank": 0}))
            app.until("it makes room", lambda: abs(abs(where()[1] - y) - h) < 2)
            app.shot("tab", "tab")
            check("the tab is beside that of another app")

            x, y, w, h = where()
            app.ask(pointer=[x + w / 2, y + h / 2, False])
            app.until("the panel", lambda: app.visible("tab-panel") and app.js("tab-panel", "document.querySelectorAll('.list button').length === 2"))
            px, py, pw, ph = app.until("its size", lambda: (lambda r: r if abs(r[3] / wish["short"] * 18 - 20 - app.js("tab-panel", "document.querySelector('section').offsetHeight")) < 2 else None)(where("tab-panel")))
            assert abs(px + pw - x) < 2 and py >= wish["area"][1] - 11 * w / 18, ((px, py, pw, ph), (x, y, w, h))
            app.shot("tab-panel", "tab-panel")
            app.ask(pointer=[px + 40, py + 60, False])
            time.sleep(.5)
            assert app.visible("tab-panel")
            app.ask(pointer=[px - 60, py, False])
            app.until("the panel is gone", lambda: not app.visible("tab-panel"))
            check("the panel opens under the pointer, and closes without it")

            touch = lambda kind, x: f"(() => {{ const t = document.querySelector('.tab'); t.setPointerCapture = () => {{}}; t.dispatchEvent(new PointerEvent('{kind}', {{ screenX: {x}, screenY: 0, button: 0, pointerId: 1, bubbles: true }})); return 1; }})()"
            left, top, wide, tall = wish["area"]
            app.ask(pointer=[x + w / 2, y + h / 2, True])
            app.js("tab", touch("pointerdown", 0)), app.js("tab", touch("pointermove", 20))
            app.until("it is dragged", lambda: app.js("tab", "!!document.querySelector('.drag')") and (folder / "data" / "tabs" / "now.moving").exists())
            app.ask(pointer=[left + 5, top + tall / 2, True])
            app.until("it is at the left edge, and thicker", lambda: abs(where()[0] - left) < 2 and where()[2] > w * 1.3)
            assert size() == always, (size(), always)
            app.shot("tab", "tab-dragged")
            tabs = folder / "data" / "tabs"
            # A real hand: many small steps down past the other tab, and fast ones. The tab is always at the pointer, and tells
            # the other one where to go to make room.
            other = json.loads((tabs / "safe.json").read_text())
            room = tall - h
            grab = where()[1] + where()[3] / 2 - top - tall / 2
            def follow(py):
                app.ask(pointer=[left + wide - 3, py, True])
                middle = max(top + h / 2, min(top + tall - h / 2, py + grab))
                app.until(f"the tab is at the pointer ({py:.0f})", lambda: abs(where()[1] + where()[3] / 2 - middle) < 2 and where()[0] > left + w)
                time.sleep(.02)
                moving = json.loads((tabs / "now.moving").read_text())
                mine, its = room * moving["wish"]["ratio"], room * dict(moving["places"]).get("safe", other["ratio"])
                assert abs(top + mine + h / 2 - middle) < 2 and abs(mine - its) > h - 2, (middle, moving)
                return mine, its
            at = top + room * other["ratio"]
            begin_y, end_y = at - h, at + 2 * h
            for i in range(61):
                follow(begin_y + (end_y - begin_y) * i / 60)
            for py in (begin_y, end_y, top + tall * .8, begin_y):
                follow(py)
            check("dragged past the other tab it goes with the pointer, and the other one is told to make room")
            # Let go past the middle of the other tab: it has taken the place of that, and is there where it was seen.
            def let_go(py):
                """Returns where it and the other one settle."""
                app.ask(pointer=[left + wide - 3, py, False])
                time.sleep(.1)
                moving = json.loads((tabs / "now.moving").read_text())
                app.until("it is let go", lambda: abs(where()[2] - w) < 2 and not (tabs / "now.moving").exists())
                mine, its = room * moving["wish"]["ratio"], room * dict(moving["places"]).get("safe", other["ratio"])
                assert abs(where()[1] - top - mine) < 2, (where(), top + mine)
                assert size() == always, (size(), always)
                return mine, its
            seen = follow(at + h * .7)
            mine, its = let_go(at + h * .7)
            assert abs(mine - seen[0]) < 2 and abs(its - seen[1]) < 2, (seen, mine, its)
            other["ratio"] = its / room
            (tabs / "safe.json").write_text(json.dumps(other))
            time.sleep(1)
            assert abs(where()[1] - top - mine) < 2, (where(), top + mine)
            check("it takes the place of the one it has passed, where it was seen while it was dragged")
            # Only a little over the other one: that springs back, and it settles right beside it.
            x, y, grab = left + wide - 3, where()[1] + h / 2, 0
            app.ask(pointer=[x, y, True])
            app.js("tab", touch("pointerdown", 0)), app.js("tab", touch("pointermove", 20))
            app.until("it is dragged", lambda: app.js("tab", "!!document.querySelector('.drag')") and (tabs / "now.moving").exists())
            way = 1 if its > mine else -1
            goal = top + its + h / 2 - way * h * .7
            for i in range(1, 31):
                pushed = follow(y + (goal - y) * i / 30)
            assert abs(pushed[1] - its) > h * .2, (pushed, its)
            mine, now = let_go(goal)
            assert abs(now - its) < 1 and abs(mine - its + way * h) < 2, (mine, now, its)
            check("the one it has only pushed aside springs back, and it settles beside that")
            # Another one is dragged over it: it makes room at once, and stays there when that is let go.
            y = where()[1]
            aside = (mine - h if mine > room / 2 else mine + h) / room
            mover = {**other, "ratio": mine / room, "moved": 9999999999999}
            (tabs / "now.moving").write_text(json.dumps({"wish": mover, "places": [["capture", aside]]}))
            app.until("it makes room", lambda: abs(where()[1] - top - room * aside) < 1, 1)
            (tabs / "safe.json").write_text(json.dumps(mover))
            (tabs / "now.moving").unlink()
            time.sleep(1.5)
            assert abs(where()[1] - top - room * aside) < 1, where()
            check("it makes room for another one that is being dragged")
            kept = json.loads(settings.read_text())["tab"]
            assert kept["edge"] == "right" and kept["moved"] > 0, kept
            app.ask(pointer=[0, 0, False])
            check("where it was put is kept")

            app.ask(start="bar")
            app.until("the overlay", lambda: app.visible("overlay-0"))
            begin = "window.__TAURI_INTERNALS__.invoke('capture_begin', { index: 0 }).then((b) => { window.names = b.windows.map((w) => w.name) }), 1"
            app.js("overlay-0", begin)
            assert app.until("the windows", lambda: app.js("overlay-0", "window.names")) == ["Sheets – Sample table"]
            app.js("overlay-0", "window.names = null, " + press("Escape"))
            app.until("the overlay is gone", lambda: not app.visible("overlay-0"))
            assert app.js("tab-panel", "[...document.querySelectorAll('.list button')].map((b) => b.innerText.trim())") == ["Screenshot", "Video recording"]
            app.js("tab-panel", click("Screenshot"))
            app.until("the overlay", lambda: app.visible("overlay-0"))
            app.js("overlay-0", press("Escape"))
            app.until("the overlay is gone", lambda: not app.visible("overlay-0"))
            app.ask(start="window")
            app.until("the overlay", lambda: app.visible("overlay-0"))
            app.js("overlay-0", begin)
            assert app.until("the windows", lambda: app.js("overlay-0", "window.names")) == ["Sheets – Sample table", "Perecix Notes – Perecix Notes"]
            app.js("overlay-0", press("Escape"))
            app.until("the overlay is gone", lambda: not app.visible("overlay-0"))
            check("notes are left out, but one can be chosen; a capture starts from the panel")

            t = time.time()
            app.ask(start="area")
            app.until("the overlay", lambda: app.visible("overlay-0"))
            print(f"    the frozen screen is there in {time.time() - t:.2f} s")
            size = app.js("overlay-0", "[innerWidth, innerHeight, document.querySelector('.frame').width]")
            assert size == [W, H, W * SCALE], size
            app.js("overlay-0", drag((120, 100), (420, 300)))
            app.shot("overlay-0", "area")
            app.js("overlay-0", press("ArrowRight"))
            app.js("overlay-0", press("Enter"))
            app.until("the preview", lambda: app.visible("preview"))
            assert not app.visible("overlay-0") and len(saved()) == 1
            check("an area is captured, the preview comes")
            app.until("the preview's picture", lambda: app.js("preview", "document.querySelector('img')?.naturalWidth > 0"))
            app.shot("preview", "preview")

            assert app.js("preview", click("Save"))
            app.until("the saved picture", lambda: list(pictures.glob("*.png")))
            check("saved from the preview: " + next(pictures.glob("*.png")).name)

            assert app.js("preview", click("Edit"))
            app.until("the editor", lambda: app.visible("main") and app.js("main", "document.querySelector('main canvas')?.width > 0"))
            app.until("the preview is gone", lambda: "preview" not in app.ask(windows=True))
            app.shot("main", "editor")
            check("the editor opens")

            app.until("the tools", lambda: app.js("main", "[...document.querySelectorAll('button')].some((b) => b.textContent.trim() === 'Text' && !b.disabled)"))
            assert app.js("main", click("Text"))
            app.until("the text's settings", lambda: app.js("main", "!!document.querySelector('aside .head')"))
            app.js("main", "document.querySelector('aside .head').click(), 1")
            app.until("the fonts of the computer", lambda: app.js("main", "[...document.querySelectorAll('aside .list button')].some((b) => b.textContent.trim() === 'Arial') && document.querySelectorAll('aside .list button').length > 20"))
            app.shot("main", "fonts")
            app.js("main", "document.querySelector('aside .head').click(), 1")
            check("a text can have any font of the computer")

            app.ask(start="area")
            app.until("the overlay", lambda: app.visible("overlay-0"))
            app.js("overlay-0", drag((120, 100), (420, 300)))
            app.until("the selection", lambda: app.js("overlay-0", "!!document.querySelector('.hole.area')"))
            app.js("overlay-0", tap(700, 500))
            app.until("it is let go", lambda: app.js("overlay-0", "!!document.querySelector('.hole.screen') && document.body.innerText.includes('Full screen')"))
            assert len(saved()) == 1
            app.js("overlay-0", tap(300, 200))
            app.until("the second picture", lambda: len(saved()) == 2)
            check("a click on a window captures it")

            app.ask(start="again")
            app.until("the third picture", lambda: len(saved()) == 3)
            app.ask(start="screen")
            app.until("the fourth picture", lambda: len(saved()) == 4)
            check("the previous area and the whole screen, without asking")
            for i, way in enumerate((tap(700, 500), press("f"))):
                app.ask(start="area")
                app.until("the overlay", lambda: app.visible("overlay-0"))
                app.js("overlay-0", way)
                app.until("the whole screen", lambda: len(saved()) == 5 + i)
            check("a click beside the windows captures the whole screen, and so does F")

            app.ask(start="area", delay=3)
            app.until("the countdown", lambda: app.visible("countdown"))
            app.shot("countdown", "countdown")
            app.until("the overlay after it", lambda: app.visible("overlay-0"))
            app.js("overlay-0", press("Escape"))
            app.until("the overlay is gone", lambda: not app.visible("overlay-0"))
            assert len(saved()) == 6
            check("a delayed one, cancelled")

            app.js("main", click("All"))
            n = app.until("the library", lambda: app.js("main", "[...document.querySelectorAll('article img')].filter((i) => i.naturalWidth > 0).length === 6"))
            app.shot("main", "library")
            sizes = app.js("main", "[...document.querySelectorAll('article .muted')].map((m) => m.textContent.split(' · ').slice(1).reverse().join(' '))")
            want = sorted([f"Sheets {300 * SCALE} × {200 * SCALE}"] * 2 + [f"Sheets {400 * SCALE} × {300 * SCALE}", *[f"Sheets {W * SCALE} × {H * SCALE}"] * 3])
            assert sorted(sizes) == want, sizes
            check("the library shows all six, with the right sizes")

            # A picture file from somewhere else, started from the system's file manager.
            other = folder / "From a friend.pcapture"
            other.write_bytes(saved()[0].read_bytes())
            subprocess.run([EXE, str(other)], env={**os.environ, "PERECIX_CAPTURE_DATA": str(folder / "data")}, timeout=10, check=True)
            app.until("the file in the editor", lambda: app.js("main", "document.querySelector('main canvas')?.width > 0 && document.body.innerText.includes('From a friend')"))
            app.shot("main", "opened")
            check("a picture file opens in the running app")
            if MAC:
                def printed(paper, size, pages):
                    f = folder / f"printed-{paper}.pdf"
                    app.until("the printed file", lambda: f.exists() and b"%%EOF" in f.read_bytes()[-20:])
                    pdf = f.read_bytes()
                    if SHOTS:
                        (pathlib.Path(SHOTS) / f"printed-{paper}-{pages}.pdf").write_bytes(pdf)
                    got = len(re.findall(rb"/Type\s*/Page\b", pdf))
                    box = [round(float(n)) for n in re.search(rb"/MediaBox\s*\[([^]]+)\]", pdf)[1].split()[2:]]
                    assert (got, *box) == (pages, *size), f"{paper}: {got} pages, {box}"

                papers = {"a4": (595, 842), "letter": (612, 792)}
                for paper, size in papers.items():
                    app.js("main", "document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'p', metaKey: true, bubbles: true })); true")
                    printed(paper, size, 1)
                time.sleep(0.5)
                for paper in papers:
                    (folder / f"printed-{paper}.pdf").unlink()
                app.js("main", "(() => { const p = document.getElementById('pages'); p.append(p.firstChild.cloneNode()); return true; })()")
                for paper, size in papers.items():
                    app.js("main", "window.__TAURI_INTERNALS__.invoke('print'); true")
                    printed(paper, size, 2)
                    time.sleep(0.5)
                check("one page is printed on one sheet, two on two, on A4 and on American paper")

            app.js("main", click("All"))
            app.until("the library again", lambda: app.js("main", click("Settings")))
            app.until("the settings", lambda: app.js("main", "!!document.querySelector('.settings')"))
            app.shot("main", "settings")
            unpacked = folder / "data" / "Chrome extension"
            assert not unpacked.exists()
            app.until("the extension's button", lambda: app.js("main", "(() => { const b = document.querySelector('.extension .btn.primary'); b?.click(); return !!b; })()"))
            app.until("the steps", lambda: app.js("main", "document.querySelectorAll('.extension li').length === 3"))
            assert json.loads((unpacked / "manifest.json").read_text())["manifest_version"] == 3
            assert app.js("main", "document.querySelectorAll('.extension code')[1].textContent") == str(unpacked)
            assert all((unpacked / f).is_file() for f in ("background.js", "popup.html", "editor.html", "_locales/hu/messages.json"))
            app.shot("main", "settings-extension")
            check("the Chrome extension is unpacked, and the steps are shown")
            app.js("main", "[...document.querySelectorAll('label')].find((l) => l.textContent.includes('Tab at the edge')).querySelector('input').click(), 1")
            app.until("the tab is hidden", lambda: not app.visible("tab"))
            app.until("the others know", lambda: not (folder / "data" / "tabs" / "capture.json").exists())
            app.js("main", "(() => { const s = [...document.querySelectorAll('select')].find((s) => s.value === 'light'); s.value = 'dark'; s.dispatchEvent(new Event('change', { bubbles: true })); return true; })()")
            app.until("the dark theme", lambda: app.js("main", "document.documentElement.dataset.theme === 'dark'"))
            assert json.loads(settings.read_text())["theme"] == "dark"
            app.shot("main", "settings-dark")
            check("settings are saved")

            # As it is after installing: the picture is made when the button is released, and the editor opens.
            app.js("main", "(() => { const s = [...document.querySelectorAll('select')].find((s) => s.value === 'preview'); s.value = 'editor'; s.dispatchEvent(new Event('change', { bubbles: true })); return true; })()")
            app.js("main", "[...document.querySelectorAll('label')].find((l) => l.textContent.includes('Finish as soon as')).querySelector('input').click(), 1")
            # Reading the file at once could keep Windows from putting the new one in its place.
            time.sleep(1)
            app.until("they are saved", lambda: (lambda s: s["after"] == "editor" and s["quick"])(json.loads(settings.read_text())))
            before = len(saved())
            # The preview of an earlier one may still be there.
            shown = lambda: app.visible("preview") and app.js("preview", "document.querySelector('img')?.src")
            earlier = shown()
            app.ask(start="area")
            app.until("the overlay", lambda: app.visible("overlay-0"))
            app.js("overlay-0", drag((150, 120), (390, 280)))
            app.until("the editor", lambda: len(saved()) == before + 1 and app.js("main", f"document.querySelector('main canvas')?.width > 0 && document.body.innerText.includes('{240 * SCALE} × {160 * SCALE}')"))
            assert not app.visible("overlay-0") and shown() in (False, earlier), (earlier, shown())
            check("without another press, straight into the editor")
        finally:
            neighbour.close()
            app.p.stdin.close()
            try:
                app.p.wait(10)
            except subprocess.TimeoutExpired:
                app.p.kill()
        assert app.p.returncode == 0, app.p.returncode
        check("quit")
        print(f"{len(done)} checks passed")


def screens():
    """Two screens with different numbers of pixels in a point: the whole screen is the one that is clicked."""
    with tempfile.TemporaryDirectory() as d:
        folder = pathlib.Path(d)
        pictures, _ = sample(folder)
        about = folder / "sample" / "screens.json"
        s = json.loads(about.read_text())
        left = 70 + s["monitors"][0]["rect"]["w"]
        s["monitors"].append({"id": 2, "rect": {"x": left, "y": 60, "w": 400, "h": 300}, "scale": 2, "zoom": 2, "main": False})
        s["windows"].append({"id": 11, "rect": {"x": left + 50, "y": 100, "w": 200, "h": 120}, "app": "Other", "title": "On the second"})
        about.write_text(json.dumps(s))
        (folder / "sample" / "screen-2.png").write_bytes(png(800, 600, lambda x, y: (90, 110, 160)))
        saved = lambda: list((pictures / "Library").rglob("*.pcapture"))
        both = lambda: app.visible("overlay-0") and app.visible("overlay-1")
        marked = lambda i: app.js(f"overlay-{i}", "!!document.querySelector('.hole.screen')")
        asked = lambda: app.js("overlay-1", "document.body.innerText.includes('Click the screen you need')")
        app = App(folder)

        def picture(what, size, *steps):
            n = len(saved())
            for window, code in steps:
                app.js(window, code)
            app.until(what, lambda: len(saved()) == n + 1 and not app.visible("overlay-0") and not app.visible("overlay-1"))
            time.sleep(.3)
            with zipfile.ZipFile(max(saved(), key=lambda f: f.stat().st_mtime)) as z:
                base = json.loads(z.read("doc.json"))["base"]
            assert [base["w"], base["h"]] == size, (what, base)
            print("ok:", what)

        def choosing(start, then=None):
            app.ask(start=start)
            app.until("both overlays", both)
            if then:
                app.js("overlay-0", then)
            # The pointer goes over to the second screen: that is marked, the first is not.
            app.js("overlay-1", "document.querySelector('.all').dispatchEvent(new PointerEvent('pointermove', { clientX: 380, clientY: 280, bubbles: true })), 1")
            app.until("the second one is marked", lambda: marked(1) and not marked(0))

        try:
            app.until("the overlays' pages", lambda: all(app.js(f"overlay-{i}", "!!document.querySelector('.all')") for i in (0, 1)), 60)
            choosing("area")
            picture("a click on the desktop of the second screen", [800, 600], ("overlay-1", tap(350, 260)))
            choosing("area")
            picture("a click on a window of the second screen", [400, 240], ("overlay-1", tap(100, 80)))
            for start, then, name in (("area", press("f"), "F"), ("bar", click("Full screen"), "the button"), ("screen", None, "the hotkey of the full screen")):
                choosing(start, then)
                app.until("it is asked which one", asked)
                assert both(), name
                app.shot("overlay-1", "screens")
                # Over a window too: now only the screen matters.
                picture(f"with {name} the screen is chosen", [800, 600], ("overlay-1", tap(100, 80)))
            choosing("screen")
            picture("the first one can be chosen too", [W * SCALE, H * SCALE], ("overlay-0", tap(300, 200)))

            choosing("video", click("Full screen"))
            app.until("it is asked which one", asked)
            app.js("overlay-1", tap(100, 80))
            app.until("the bar", lambda: app.visible("rec-bar"))
            app.js("rec-bar", press("Escape"))
            app.until("the bar is gone", lambda: "rec-bar" not in app.ask(windows=True))
            print("ok: the screen of a video is chosen")
        finally:
            app.p.stdin.close()
            try:
                app.p.wait(10)
            except subprocess.TimeoutExpired:
                app.p.kill()


def monitors():
    """The real screens, the main one first: x, y, width, height."""
    if MAC:
        return []
    import ctypes
    from ctypes import wintypes
    found = []
    each = ctypes.WINFUNCTYPE(ctypes.c_int, wintypes.HMONITOR, wintypes.HDC, ctypes.POINTER(wintypes.RECT), wintypes.LPARAM)
    ctypes.windll.user32.EnumDisplayMonitors(None, None, each(lambda m, d, r, l: found.append((r[0].left, r[0].top, r[0].right - r[0].left, r[0].bottom - r[0].top)) or 1), 0)
    return sorted(found, key=lambda m: m[:2] != (0, 0))


def window():
    """The main window opens as large as the screen it was on last, and stays as it is while it is open."""
    with tempfile.TemporaryDirectory() as d:
        folder = pathlib.Path(d)
        pictures, settings = sample(folder)
        s = json.loads(settings.read_text())
        settings.write_text(json.dumps({**s, "after": "editor"}))
        real = monitors()
        main = lambda: app.ask(windows=True).get("main", {"visible": False, "maximized": False, "at": [0] * 4})

        def capture():
            n = len(list((pictures / "Library").rglob("*.pcapture")))
            app.ask(start="screen")
            app.until("the picture", lambda: len(list((pictures / "Library").rglob("*.pcapture"))) == n + 1)
            app.until("the editor", lambda: main()["visible"] and app.js("main", "document.querySelector('main canvas')?.width > 0"))
            # It would be seen jumping after this too.
            time.sleep(.7)
            return main()

        def on(w, m):
            x, y, wide, high = w["at"]
            return m[0] <= x + wide / 2 < m[0] + m[2] and m[1] <= y + high / 2 < m[1] + m[3]

        def large(w, m=None):
            assert w["maximized"] and (not m or on(w, m) and w["at"][2] >= m[2] - 2), (w, m)

        def close():
            app.ask(do="close")
            app.until("it is closed", lambda: "main" not in app.ask(windows=True))

        def ready():
            app.until("the overlay's page", lambda: app.js("overlay-0", "!!document.querySelector('.all')"), 60)

        app = App(folder)
        try:
            ready()
            large(capture(), *real[:1])
            print("ok: the editor opens as large as the screen")
            app.ask(do="minimize")
            time.sleep(.5)
            large(capture(), *real[:1])
            print("ok: minimized, it comes back as large")
            app.ask(do="restore")
            app.until("it is smaller", lambda: not main()["maximized"])
            there = real[-1] if real else (0, 0, 0, 0)
            app.ask(move="main", to=[there[0] + 60, there[1] + 50])
            time.sleep(.7)
            before = main()
            after = capture()
            assert (after["at"], after["maximized"]) == (before["at"], False), (before, after)
            print("ok: while it is open, a new picture moves and resizes nothing")
            close()
            large(capture(), *real[-1:])
            print(f"ok: opened again, it is on the screen where it was ({len(real) or 'a Mac, not counted'} screens)")
            app.p.stdin.close()
            app.p.wait(10)
            time.sleep(.5)
            app = App(folder)
            ready()
            large(capture(), *real[-1:])
            close()
            print("ok: after a restart too")
            # A screen that is not there any more.
            app.p.stdin.close()
            app.p.wait(10)
            s = json.loads(settings.read_text())
            assert s["screen"], s
            settings.write_text(json.dumps({**s, "screen": [90000, 90000]}))
            app = App(folder)
            ready()
            large(capture(), *real[:1])
            print("ok: if that screen is gone, it opens on the main one")
        finally:
            app.p.stdin.close()
            try:
                app.p.wait(10)
            except subprocess.TimeoutExpired:
                app.p.kill()


def film():
    """A video from the hotkey until it is saved, on the sample screen with a sample sound."""
    with tempfile.TemporaryDirectory() as d:
        folder = pathlib.Path(d)
        pictures, settings = sample(folder)
        saved = lambda: sorted((pictures / "Library").rglob("*.pcapture"))
        app = App(folder)
        done = []

        def check(name):
            done.append(name)
            print("ok:", name)

        def there(window, text):
            """The button is there, and is clicked."""
            app.until(f"{text} in {window}", lambda: app.js(window, click(text)))

        def words(window):
            return app.js(window, "document.body.innerText") or ""

        def at_least(seconds):
            """The time in the bar. A slow computer may skip a second of it."""
            m = re.search(r"(\d+):(\d\d)", words("rec-bar"))
            return bool(m) and int(m[1]) * 60 + int(m[2]) >= seconds

        def choose():
            app.ask(start="video")
            app.until("the overlay", lambda: app.visible("overlay-0"))
            app.js("overlay-0", drag((120, 100), (440, 340)))

        try:
            app.until("the overlay's page", lambda: app.js("overlay-0", "!!document.querySelector('.all')"), 60)
            app.ask(microphone=False)
            choose()
            app.shot("overlay-0", "video-area")
            there("overlay-0", "Next")
            app.until("the bar and the frame", lambda: app.visible("rec-bar") and app.visible("rec-frame") and not app.visible("overlay-0"))
            app.until("no microphone", lambda: app.js("rec-bar", "document.querySelector('.wish').disabled"))
            app.shot("rec-bar", "video-setup"), app.shot("rec-frame", "video-frame")
            app.js("rec-bar", press("Escape"))
            app.until("the bar is gone", lambda: "rec-bar" not in app.ask(windows=True))
            check("a video can be given up before it starts; without a microphone it says so")

            app.ask(microphone=True)
            choose()
            app.js("overlay-0", press("Enter"))
            app.until("the bar", lambda: app.visible("rec-bar"))
            there("rec-bar", "Microphone")
            app.until("the microphone is on", lambda: json.loads(settings.read_text())["video"]["microphone"])
            there("rec-bar", "Start recording")
            app.until("the countdown", lambda: app.visible("countdown"))
            app.js("countdown", "document.querySelector('button').click(), 1")
            app.until("the countdown is gone", lambda: not app.visible("countdown") and "Start recording" in words("rec-bar"))
            there("rec-bar", "3 s countdown")
            app.until("no countdown", lambda: not json.loads(settings.read_text())["video"]["count"])
            there("rec-bar", "Start recording")
            app.until("it is being recorded", lambda: at_least(2))
            assert app.js("rec-bar", "Math.max(...[...document.querySelectorAll('.level i')].map((i) => i.offsetHeight))") > 6, "the microphone is not seen"
            app.shot("rec-bar", "video-live"), app.shot("rec-frame", "video-frame-live")
            x, y = (60 + 200, 60 + 200) if MAC else (60 + 200 * SCALE, 60 + 200 * SCALE)
            app.ask(press=[x, y])
            time.sleep(.4)
            app.ask(press=[])
            there("rec-bar", "Pause")
            app.until("it is paused", lambda: "paused" in words("rec-bar"))
            before = words("rec-bar")
            time.sleep(1.2)
            assert words("rec-bar") == before
            there("rec-bar", "Continue")
            app.until("it goes on", lambda: at_least(4))
            check("recorded with a microphone, paused, continued; the countdown can be stopped")

            app.ask(start="video")
            app.until("the preview", lambda: app.visible("preview") and "The video is ready" in words("preview"))
            assert "rec-bar" not in app.ask(windows=True) and len(saved()) == 1
            film = saved()[0].with_suffix(".mp4")
            assert film.stat().st_size > 10_000 and b"ftyp" in film.read_bytes()[:16]
            app.until("its picture", lambda: app.js("preview", "document.querySelector('img')?.naturalWidth > 0"))
            app.shot("preview", "video-preview")
            check("the same hotkey ends it, and the preview comes")

            there("preview", "Save")
            videos = pictures / "Videos"
            whole = app.until("the saved video", lambda: list(videos.glob("*.mp4")))[0]
            app.until("all of it is saved", lambda: whole.read_bytes() == film.read_bytes())
            there("preview", "Cut")
            app.until("the cutter", lambda: app.visible("main") and app.js("main", "document.querySelector('video')?.readyState >= 2"))
            size = app.js("main", "[document.querySelector('video').videoWidth, document.querySelector('video').videoHeight]")
            assert size == [320 * SCALE, 240 * SCALE], size
            app.until("the frames", lambda: app.js("main", "[...document.querySelectorAll('.frames img')].filter((i) => i.naturalWidth > 0).length > 5"))
            app.shot("main", "cutter")
            check("saved as it is, and it plays in the cutter")

            stroke = """(() => {
              const l = document.querySelector('.line'), r = l.getBoundingClientRect(), at = (type, x) => l.dispatchEvent(new PointerEvent(type, { clientX: r.left + r.width * x, clientY: r.top + 70, button: 0, pointerId: 1, bubbles: true }));
              l.setPointerCapture = () => {};
              at('pointerdown', %s); at('pointermove', %s); at('pointerup', %s);
              return true;
            })()"""
            pull = lambda a, b: app.js("main", stroke % (a, b, b))
            def doc():
                for left in range(50, -1, -1):
                    try:
                        with zipfile.ZipFile(saved()[0]) as z:
                            return json.loads(z.read("doc.json"))
                    except PermissionError:  # Windows, while the app puts the new file in the place of the old one
                        if not left:
                            raise
                        time.sleep(.1)
            def cuts(n):
                return app.until(f"{n} cuts are saved", lambda: (lambda c: c if len(c) == n else None)(doc()["cuts"]) if n else doc()["cuts"] == [])
            pull(.3, .6)
            app.until("the selection", lambda: "Selected" in words("main"))
            place = lambda: app.js("main", "(({ left, width }) => [parseFloat(left), parseFloat(width)])(document.querySelector('.sel').style)")
            cursor = lambda x: app.js("main", """(() => {
              const l = document.querySelector('.line'), r = l.getBoundingClientRect();
              l.dispatchEvent(new PointerEvent('pointermove', { clientX: r.left + r.width * %s, clientY: r.top + 70, bubbles: true }));
              return true;
            })()""" % x) and (time.sleep(.1), app.js("main", "getComputedStyle(document.querySelector('.strip')).cursor"))[1]
            left, wide = place()
            assert [cursor(x) for x in (left / 100, left / 100 + wide / 200, (left + wide) / 100, .9)] == ["ew-resize", "grab", "ew-resize", "text"]
            pull(.42, .5)
            now = place()
            assert abs(now[0] - left - 8) < 1.5 and abs(now[1] - wide) < .01, (left, wide, now)
            app.shot("main", "cutter-selected")
            app.js("main", press("Delete"))
            one = cuts(1)[0]
            app.shot("main", "cutter-cut")
            pull(0, .1)
            two = cuts(2)
            assert two[0][0] == 0 and two[1] == one, two
            app.js("main", press("z").replace("bubbles", ("metaKey" if MAC else "ctrlKey") + ": true, bubbles"))
            assert cuts(1) == [one]
            check("a part is taken out, the beginning is cut off, and that is undone")

            key = lambda k: app.js("main", press(k))
            shift = lambda k: app.js("main", press(k).replace("bubbles", "shiftKey: true, bubbles"))
            key("Escape"), key("Home"), shift("ArrowRight"), key("s"), key("ArrowRight"), key("ArrowRight")
            app.until("it is split", lambda: doc()["splits"] == [30] and app.js("main", "document.querySelectorAll('.split').length") == 1)
            tap = lambda x: app.js("main", stroke % (x, x, x))
            tap(.02)
            app.until("the first piece is selected", lambda: "Selected: 1 s" in words("main"))
            key("+"), key("+")
            app.until("it is larger", lambda: app.js("main", "!!document.querySelector('.map .part')"))
            app.shot("main", "cutter-zoomed")
            key("0"), key("Escape"), tap((one[0] + one[1]) / 2 / app.js("main", "document.querySelector('video').duration * 30"))
            app.until("the cut is picked", lambda: "Taken out: " in words("main"))
            app.shot("main", "cutter-picked")
            key("Delete")
            cuts(0)
            app.js("main", press("z").replace("bubbles", ("metaKey" if MAC else "ctrlKey") + ": true, bubbles"))
            assert cuts(1) == [one]
            check("split, a piece selected, larger; a cut is put back")

            app.js("main", "document.querySelector('.play').click(), 1")
            end = app.until("it is played to its end", lambda: (lambda t: t if app.js("main", "document.querySelector('video').paused") else None)(app.js("main", "document.querySelector('video').currentTime")), 20)
            assert end > one[1] / 30, end
            check("it plays over the cut to the end")

            key("Home"), key("d")
            app.until("the tools", lambda: app.js("main", "!!document.querySelector('.over.draws .stage')"))
            over = """(() => {
              const s = document.querySelector('.over .stage'), r = document.querySelector('video').getBoundingClientRect(), at = (type, x, y) => s.dispatchEvent(new PointerEvent(type, { clientX: r.left + r.width * x, clientY: r.top + r.height * y, button: 0, pointerId: 1, bubbles: true }));
              s.setPointerCapture = () => {};
              at('pointerdown', %s, %s); at('pointermove', %s, %s); at('pointerup', %s, %s);
              return true;
            })()"""
            put = lambda a, b: app.js("main", over % (*a, *b, *b))
            draws = lambda n: app.until(f"{n} drawings are saved", lambda: (lambda d: d if len(d) == n else None)(doc()["draws"]))
            there("main", "Cover"), put((.1, .1), (.4, .4))
            pictures_in = draws(1)[0]["at"][1]
            # The arrow keys would move the selected drawing.
            def onwards(n):
                now = lambda: app.js("main", "Math.floor(document.querySelector('video').currentTime * 30 + .01)")
                to = now() + n
                for _ in range(n):
                    app.js("main", "document.querySelector('.play').nextElementSibling.click(), 1")
                app.until(f"picture {to}", lambda: now() == to)
            onwards(30)
            there("main", "Frame"), put((.5, .5), (.9, .9))
            cover, frame = draws(2)
            assert cover["s"]["k"] == "cover" and cover["at"] == [0, pictures_in] and "in" not in cover, cover
            assert frame["s"]["k"] == "rect" and frame["at"] == [30, pictures_in] and frame["in"] == "fade", frame
            assert frame["inFor"] == 15 and "Appears" not in words("main"), frame
            app.js("main", "document.querySelector('.point[title]').click(), 1")
            app.until("the settings of its first point", lambda: app.js("main", "document.querySelector('.point-bar')?.innerText.includes('0.5 s')"))
            app.shot("main", "cutter-point")
            there("main", "At once")
            app.until("it appears at once", lambda: "in" not in doc()["draws"][1])
            app.shot("main", "cutter-drawing")
            check("drawn on, from where the video is until its end")

            # It moves to the top right, and then it disappears.
            onwards(4)
            app.until("the settings are away", lambda: not app.js("main", "!!document.querySelector('.point-bar')"))
            put((.6, .5), (.6, .3))
            keys = app.until("its second point", lambda: (lambda k: k if len(k) == 2 else None)(doc()["draws"][1].get("keys", [])))
            assert [k["t"] for k in keys] == [30, 34] and keys[1]["s"]["y1"] < keys[0]["s"]["y1"] - 20 and abs(keys[1]["s"]["x1"] - keys[0]["s"]["x1"]) < 2, keys
            app.shot("main", "cutter-moving")
            onwards(4), key("e")
            gone = app.until("it disappears", lambda: (lambda d: d if d["at"][1] < pictures_in else None)(doc()["draws"][1]))
            assert gone["at"] == [30, 39] and gone["out"] == "fade" and gone["stay"] and len(gone["keys"]) == 2, gone
            app.shot("main", "cutter-disappears")
            check("a drawing moves from point to point, and disappears")

            # The settings of its end, the selection, the tool, and the tools.
            for _ in range(4):
                key("Escape")
            app.until("the tools are away", lambda: not app.js("main", "!!document.querySelector('.over.draws')"))
            key("Home"), key("k")
            app.until("the frame", lambda: "Frame saved" in words("main") and len(saved()) == 2)
            app.shot("main", "cutter-frame")
            with zipfile.ZipFile(next(p for p in saved() if p.with_suffix(".mp4") != film)) as z:
                assert [s["k"] for s in json.loads(z.read("doc.json"))["shapes"]] == ["cover"]
            check("a frame becomes a picture, with what is drawn on it")

            app.js("main", click("Save"))
            app.until("the panel", lambda: app.js("main", "!!document.querySelector('section .go')"))
            app.shot("main", "cutter-save")
            app.js("main", "document.querySelector('section .go').click(), 1")
            app.until("the cut video", lambda: len(list(videos.glob("*.mp4"))) == 2 and "Another folder" not in words("main") and "Folder" in words("main"), 60)
            app.shot("main", "cutter-saved")
            # The saved one is looked at by the app itself, as if it were a recording.
            made = next(v for v in videos.glob("*.mp4") if v != whole)
            trial = film.with_name("trial.pcapture")
            trial.write_bytes(film.with_suffix(".pcapture").read_bytes()), trial.with_suffix(".mp4").write_bytes(made.read_bytes())
            before = set(saved())
            def colors(n):
                app.js("main", """window.seen = null, (async () => {
                  const ask = window.__TAURI_INTERNALS__.invoke, item = await ask('film_picture', { id: %s, n: %d }), b = await createImageBitmap(new Blob([await ask('item_asset', { id: item.id, name: 'base' })]));
                  const c = document.createElement('canvas'), g = c.getContext('2d'); [c.width, c.height] = [b.width, b.height]; g.drawImage(b, 0, 0);
                  const at = (x, y) => [...g.getImageData(Math.round(x * c.width), Math.round(y * c.height), 1, 1).data.slice(0, 3)];
                  window.seen = [at(.25, .25), at(.7, .5), at(.7, .7), at(.7, .3)];
                })().catch((e) => (window.seen = String(e))), 1""" % (json.dumps(f"{trial.parent.name}/{trial.name}"), n))
                return app.until("its colours", lambda: app.js("main", "window.seen"))
            first, later, moved, faint, away = (colors(n) for n in (5, 30, 34, 37, 45))
            dark, red = lambda c: max(c) < 60, lambda c: c[0] > c[1] + 60 and c[0] > c[2] + 60
            assert dark(first[0]) and dark(later[0]) and not red(first[1]) and red(later[1]) and min(later[2]) > 180 and not red(later[3]) and red(moved[3]) and not red(moved[1]), (first, later, moved)
            # Its lower edge: where the upper one is, the sample has something red itself later.
            assert red(moved[2]) and moved[2][1] + 40 < faint[2][1] < away[2][1] - 10 and min(away[2]) > 180 and dark(away[0]), (moved, faint, away)
            assert film.read_bytes() == whole.read_bytes(), "the recording was changed"
            for p in {*saved()} - before | {trial, trial.with_suffix(".mp4")}:
                p.unlink()
            check("the drawings are on the saved video when they should be, and the recording is as it was")
            there("main", "Done")
            app.js("main", click("Save")), there("main", "GIF")
            app.until("GIF is chosen", lambda: json.loads(settings.read_text())["film"]["gif"])
            app.js("main", "document.querySelector('section .go').click(), 1")
            # Its name is there for a moment at the beginning too, when the folder is tried.
            app.until("the GIF", lambda: list(videos.glob("*.gif")) and "Another folder" not in words("main") and "Folder" in words("main"), 60)
            gif = next(videos.glob("*.gif"))
            assert gif.read_bytes()[:6] == b"GIF89a" and not list(videos.glob(".*")), (gif, gif.read_bytes()[:12], list(videos.iterdir()))
            if SHOTS:
                (pathlib.Path(SHOTS) / "video.gif").write_bytes(gif.read_bytes())
                for i, f in enumerate(sorted(videos.glob("*.mp4"))):
                    (pathlib.Path(SHOTS) / f"video-{i}.mp4").write_bytes(f.read_bytes())
            check("saved as MP4 and as GIF")

            app.js("main", click("Back"))
            app.until("the library", lambda: app.js("main", "[...document.querySelectorAll('article img')].filter((i) => i.naturalWidth > 0).length === 2"))
            app.js("main", click("Videos"))
            app.until("only the video", lambda: app.js("main", "document.querySelectorAll('article').length === 1 && !!document.querySelector('.length')"))
            app.shot("main", "library-videos")
            check("the library shows the video with its length")

            app.ask(start="video")
            app.until("the overlay", lambda: app.visible("overlay-0"))
            app.js("overlay-0", click("Full screen"))
            there("rec-bar", "Start recording")
            app.until("it is being recorded", lambda: at_least(3))
            there("rec-bar", "Discard"), there("rec-bar", "Discard")
            app.until("it is gone", lambda: "rec-bar" not in app.ask(windows=True) and not list((folder / "data" / "recording").iterdir()))
            assert len(saved()) == 2
            check("the whole screen, thrown away")
        finally:
            app.p.stdin.close()
            try:
                app.p.wait(10)
            except subprocess.TimeoutExpired:
                app.p.kill()
        assert app.p.returncode == 0, app.p.returncode
        print(f"{len(done)} checks of videos passed")


# A window with four colours, in a program of its own.
COLORS = [(200, 30, 40), (30, 160, 60), (40, 60, 210), (240, 200, 20)]
WINDOW = f"""
import tkinter as tk
w = tk.Tk(); w.title("Four colours"); w.geometry("400x300+200+150"); w.attributes("-topmost", True); w.resizable(False, False)
for i, c in enumerate({COLORS}): tk.Frame(w, bg="#%02x%02x%02x" % c).place(relx=i % 2 / 2, rely=i // 2 / 2, relwidth=.5, relheight=.5)
w.update()
scale = 1
if {MAC}:
    # On every desktop, also over a full screen program.
    import ctypes, ctypes.util
    o = ctypes.cdll.LoadLibrary(ctypes.util.find_library("objc")); o.objc_getClass.restype = o.sel_registerName.restype = ctypes.c_void_p
    def call(to, name, *a, give=ctypes.c_void_p):
        return ctypes.CFUNCTYPE(give, ctypes.c_void_p, ctypes.c_void_p, *(ctypes.c_ulong for _ in a))(("objc_msgSend", o))(to, o.sel_registerName(name), *a)
    program = call(o.objc_getClass(b"NSApplication"), b"sharedApplication"); call(program, b"setActivationPolicy:", 1)
    all = call(program, b"windows")
    for i in range(call(all, b"count", give=ctypes.c_ulong)):
        n = call(all, b"objectAtIndex:", i); call(n, b"setCollectionBehavior:", 257); call(n, b"orderFrontRegardless")
    scale = int(call(call(o.objc_getClass(b"NSScreen"), b"mainScreen"), b"backingScaleFactor", give=ctypes.c_double))
    w.update()
print(w.winfo_rootx(), w.winfo_rooty(), w.winfo_screenwidth(), w.winfo_screenheight(), scale, flush=True); w.mainloop()
"""


def real():
    """The real screen, with a real window on it, and the real clipboard."""
    global SCALE
    import tkinter
    with tempfile.TemporaryDirectory() as d:
        folder = pathlib.Path(d)
        (folder / "data").mkdir()
        pictures = folder / "pictures"
        off = dict.fromkeys(["area", "window", "screen", "again", "bar", "clipboard", "video"], "")
        (folder / "data" / "settings.json").write_text(json.dumps({"language": "en", "folder": str(pictures), "hotkeys": off, "after": "preview", "quick": False, "also_copy": True}))
        other = subprocess.Popen([sys.executable, "-c", WINDOW], stdout=subprocess.PIPE, text=True)
        x, y, w, h, SCALE = map(int, other.stdout.readline().split())
        time.sleep(1)
        app = App(folder)
        reader = tkinter.Tk()
        reader.withdraw()
        seen = [""]
        library = lambda: len(list((pictures / "Library").rglob("*.pcapture")))

        def saved(name):
            """Saves the picture of the preview, and gives a function that tells its colours."""
            before = set(pictures.glob("*.png"))
            app.until("the preview", lambda: app.visible("preview") and app.js("preview", f"((i) => i?.naturalWidth > 0 && i.src !== {json.dumps(seen[0])})(document.querySelector('img'))"))
            seen[0] = app.js("preview", "document.querySelector('img').src")
            assert app.js("preview", click("Save"))
            new = app.until("the saved picture", lambda: set(pictures.glob("*.png")) - before).pop()
            time.sleep(.3)
            p = tkinter.PhotoImage(master=reader, file=str(new))
            if SHOTS:
                (pathlib.Path(SHOTS) / f"real-{name}.png").write_bytes(new.read_bytes())
            print("   ", new.name, p.width(), p.height())
            return p

        def four(p, left, top, what):
            for i, c in enumerate(COLORS):
                got = p.get(left + (100 + i % 2 * 200) * SCALE, top + (75 + i // 2 * 150) * SCALE)
                assert max(abs(a - b) for a, b in zip(got, c)) < 12, f"{what}: {got} instead of {c}"

        def overlay():
            """The overlay of the main screen, where the window is: with several screens it can have any number."""
            seen = [(k, v["at"]) for k, v in app.ask(windows=True).items() if k.startswith("overlay-") and v["visible"]]
            return next((k for k, at in seen if len(seen) == 1 or at[:2] == [0, 0]), None)

        done = []
        def check(name):
            done.append(name)
            print("ok:", name)

        try:
            app.until("the overlay's page", lambda: app.js("overlay-0", "!!document.querySelector('.all')"), 60)
            if not MAC:
                app.ask(start="screen")
                # With several screens one has to be chosen: the main one, where the window is.
                mine = app.until("the picture or the choice", lambda: app.visible("preview") or overlay())
                if mine is not True:
                    app.js(mine, drag((w // 2, h // 2), (w // 2, h // 2)))
                p = saved("screen")
                assert (p.width(), p.height()) == (w, h), (p.width(), p.height(), w, h)
                four(p, x, y, "the screen")
                check("the whole screen")

            taken = library()
            app.ask(start="window")
            mine = app.until("the overlay", overlay)
            over = drag((x + 50, y + 50), (x + 50, y + 50))
            app.js(mine, over.split("at('pointerdown'")[0] + "return true; })()")
            app.until("our own window under the pointer", lambda: app.js(mine, "document.body.innerText.includes('Four colours')"), 3)
            app.js(mine, over)
            app.until("the second picture", lambda: library() == taken + 1)
            p = saved("window")
            side = p.width() - 400 * SCALE
            assert 0 <= side <= 20 and 300 * SCALE < p.height() < 360 * SCALE, (p.width(), p.height())
            four(p, side // 2, p.height() - 300 * SCALE - side // 2, "the window")
            check("one window, by itself")

            app.ask(start="area")
            mine = app.until("the overlay", overlay)
            app.js(mine, drag((x, y), (x + 400, y + 300)))
            app.js(mine, press("Enter"))
            app.until("the third picture", lambda: library() == taken + 2)
            p = saved("area")
            assert (p.width(), p.height()) == (400 * SCALE, 300 * SCALE), (p.width(), p.height())
            four(p, 0, 0, "the area")
            check("an area, to the pixel")

            app.ask(start="clipboard")
            app.until("the last picture", lambda: library() == taken + 3)
            app.until("the editor", lambda: app.visible("main") and app.js("main", "document.querySelector('main canvas')?.width > 0"))
            app.until("its size", lambda: app.js("main", f"document.body.innerText.includes('{400 * SCALE} × {300 * SCALE}')"))
            check("it was on the clipboard too, and opens from there in the editor")

            # A video of the same place, with the app's own bar right over it: the bar must not be in it.
            videos = lambda: list((pictures / "Library").rglob("*.mp4"))
            app.ask(start="video")
            mine = app.until("the overlay", overlay)
            app.js(mine, drag((x, y), (x + 400, y + 300)))
            app.js(mine, press("Enter"))
            app.until("the bar", lambda: app.visible("rec-bar") and app.js("rec-bar", click("3 s countdown")))
            app.until("no countdown", lambda: not json.loads((folder / "data" / "settings.json").read_text())["video"]["count"])
            app.js("rec-bar", click("Start recording"))
            app.until("it is being recorded", lambda: "recording" in (app.js("rec-bar", "document.body.innerText") or ""), 30)
            # Over the lower right colour, which is looked at in the video.
            unit = SCALE if MAC else 1

            def covers():
                place = app.ask(windows=True)["rec-bar"]
                left, top, wide, high = place["at"]
                return place["visible"] and left < (x + 300) * unit < left + wide and top < (y + 225) * unit < top + high

            def moved():
                # The bar may be fitted to its new text at the same moment, and that puts it elsewhere.
                assert app.ask(move="rec-bar", to=[x - 60, y + 180]) is True
                time.sleep(.5)
                return covers()

            app.until("the bar over the colour", moved)
            time.sleep(3)
            assert covers(), app.ask(windows=True)["rec-bar"]
            app.ask(start="video")
            app.until("the video's preview", lambda: videos() and app.visible("preview") and app.js("preview", click("Cut")), 30)
            app.until("the cutter", lambda: app.js("main", "document.querySelector('video')?.readyState >= 2"), 30)
            before = library()
            app.js("main", press("End")), app.js("main", press("k"))
            app.until("the frame", lambda: library() == before + 1)
            time.sleep(.3)
            newest = max((pictures / "Library").rglob("*.pcapture"), key=lambda f: f.stat().st_mtime)
            with zipfile.ZipFile(newest) as z:
                data = z.read(next(n for n in z.namelist() if "base" in n))
            if SHOTS:
                (pathlib.Path(SHOTS) / "real-video.mp4").write_bytes(videos()[0].read_bytes())
                (pathlib.Path(SHOTS) / "real-frame.png").write_bytes(data)
            p = tkinter.PhotoImage(master=reader, data=data)
            assert (p.width(), p.height()) == (400 * SCALE, 300 * SCALE), (p.width(), p.height())
            four(p, 0, 0, "the video")
            check("a video of an area, without the app's own bar over it")
        finally:
            other.kill()
            app.p.stdin.close()
            try:
                app.p.wait(10)
            except subprocess.TimeoutExpired:
                app.p.kill()
        print(f"{len(done)} checks passed")


if REAL:
    real()
else:
    # With --main, --screens, --window or --video only those.
    parts = {"--main": main, "--screens": screens, "--window": window, "--video": film}
    for part in [f for name, f in parts.items() if name in sys.argv] or parts.values():
        part()
