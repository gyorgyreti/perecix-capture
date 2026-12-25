"""The real app tried from outside, with sample screens and its own empty folder: it never sees the user's screen or pictures.

cargo build -p perecix-capture --features drive
python3 app/test/drive.py target/debug/perecix-capture [folder for the pictures of the windows]
"""
import json, os, pathlib, struct, subprocess, sys, tempfile, threading, time, zlib

EXE, SHOTS = sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else None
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
        env = {**os.environ, "PERECIX_CAPTURE_SAMPLE": str(folder / "sample"), "PERECIX_CAPTURE_DATA": str(folder / "data")}
        self.p = subprocess.Popen([EXE, "--autostart"], env=env, stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True, encoding="utf-8")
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
press = lambda key: f"document.body.dispatchEvent(new KeyboardEvent('keydown', {{ key: '{key}', bubbles: true }})); true"
click = lambda text: f"(() => {{ const b = [...document.querySelectorAll('button')].find((b) => (b.textContent + (b.ariaLabel ?? '')).includes({json.dumps(text)})); b?.click(); return !!b; }})()"


def main():
    with tempfile.TemporaryDirectory() as d:
        folder = pathlib.Path(d)
        (folder / "sample").mkdir()
        (folder / "data").mkdir()
        pictures = folder / "pictures"
        settings = folder / "data" / "settings.json"
        off = dict.fromkeys(["area", "window", "screen", "again", "bar", "clipboard"], "")
        settings.write_text(json.dumps({"language": "en", "theme": "light", "folder": str(pictures), "hotkeys": off}))
        at = {"x": 60, "y": 60, "w": W * (1 if MAC else SCALE), "h": H * (1 if MAC else SCALE)}
        (folder / "sample" / "screens.json").write_text(json.dumps({
            "monitors": [{"id": 1, "rect": at, "scale": SCALE if MAC else 1, "zoom": SCALE, "main": True}],
            "windows": [{"id": 7, "rect": {"x": 160, "y": 140, "w": 400, "h": 300}, "app": "Sheets", "title": "Sample table"}],
        }))
        (folder / "sample" / "screen-1.png").write_bytes(png(W * SCALE, H * SCALE, pixel))
        saved = lambda: sorted((pictures / "Library").rglob("*.pcapture"))
        app = App(folder)
        done = []

        def check(name):
            done.append(name)
            print("ok:", name)

        try:
            app.until("the overlay's page", lambda: app.js("overlay-0", "!!document.querySelector('.all')"))
            assert not app.visible("overlay-0") and not app.visible("main")
            check("started in the tray, nothing is seen")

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

            app.ask(start="window")
            app.until("the overlay", lambda: app.visible("overlay-0"))
            app.js("overlay-0", drag((300, 200), (300, 200)))
            app.until("the second picture", lambda: len(saved()) == 2)
            check("a window is captured")

            app.ask(start="again")
            app.until("the third picture", lambda: len(saved()) == 3)
            app.ask(start="screen")
            app.until("the fourth picture", lambda: len(saved()) == 4)
            check("the previous area and the whole screen, without asking")

            app.ask(start="area", delay=1)
            app.until("the countdown", lambda: app.visible("countdown"))
            app.shot("countdown", "countdown")
            app.until("the overlay after it", lambda: app.visible("overlay-0"))
            app.js("overlay-0", press("Escape"))
            app.until("the overlay is gone", lambda: not app.visible("overlay-0"))
            assert len(saved()) == 4
            check("a delayed one, cancelled")

            app.js("main", click("All"))
            n = app.until("the library", lambda: app.js("main", "[...document.querySelectorAll('article img')].filter((i) => i.naturalWidth > 0).length === 4"))
            app.shot("main", "library")
            sizes = app.js("main", "[...document.querySelectorAll('article .muted')].map((m) => m.textContent.split(' · ').slice(1).reverse().join(' '))")
            want = sorted([f"Sheets {300 * SCALE} × {200 * SCALE}"] * 2 + [f"Sheets {400 * SCALE} × {300 * SCALE}", f"Sheets {W * SCALE} × {H * SCALE}"])
            assert sorted(sizes) == want, sizes
            check("the library shows all four, with the right sizes")

            app.js("main", click("Settings"))
            app.until("the settings", lambda: app.js("main", "!!document.querySelector('.settings')"))
            app.shot("main", "settings")
            app.js("main", "(() => { const s = [...document.querySelectorAll('select')].find((s) => s.value === 'light'); s.value = 'dark'; s.dispatchEvent(new Event('change', { bubbles: true })); return true; })()")
            app.until("the dark theme", lambda: app.js("main", "document.documentElement.dataset.theme === 'dark'"))
            assert json.loads(settings.read_text())["theme"] == "dark"
            app.shot("main", "settings-dark")
            check("settings are saved")
        finally:
            app.p.stdin.close()
            try:
                app.p.wait(10)
            except subprocess.TimeoutExpired:
                app.p.kill()
        assert app.p.returncode == 0, app.p.returncode
        check("quit")
        print(f"{len(done)} checks passed")


main()
