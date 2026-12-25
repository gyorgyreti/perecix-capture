"""Makes the icon files from icon.svg, by the rules of the perecix repository (README, "Icons of the system").

python3 icons.py      (on a Mac with Google Chrome; only needed when the logo changes)
"""
import base64, json, pathlib, re, struct, subprocess, tempfile

HERE = pathlib.Path(__file__).parent
CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
ICO, ICNS = (16, 24, 32, 48, 64, 256), (16, 32, 64, 128, 256, 512, 1024)
MARGIN = .0525  # of the picture on each side, from 64 pixels up on macOS: its icons do not fill the picture

svg = (HERE / "icon.svg").read_text()
# The menu bar's icon: only the mark, one colour, the system paints it.
mark = re.sub(r"<rect[^>]*/>", "", svg).replace("#fff", "#000").replace("#1FA971", "#000").replace("scale(1.25)", "scale(1.6)").replace('stroke-width="13"', 'stroke-width="15"')


def draw(jobs):
    """[(name, svg, size, margin)] -> {name: png}, drawn by Chrome."""
    page = """<body><script>
const jobs = %s, out = {};
for (const [name, svg, size, margin] of jobs) {
  const i = new Image(); i.src = 'data:image/svg+xml;base64,' + svg; await i.decode();
  const c = document.createElement('canvas'); c.width = c.height = size;
  c.getContext('2d').drawImage(i, size * margin, size * margin, size * (1 - 2 * margin), size * (1 - 2 * margin));
  out[name] = c.toDataURL().split(',')[1];
}
document.body.textContent = JSON.stringify(out);
</script></body>""".replace("<script>", '<script type="module">') % json.dumps([[n, base64.b64encode(s.encode()).decode(), z, m] for n, s, z, m in jobs])
    with tempfile.TemporaryDirectory() as d:
        (pathlib.Path(d) / "p.html").write_text(page)
        r = subprocess.run([CHROME, "--headless", "--disable-gpu", f"--user-data-dir={d}/profile", "--virtual-time-budget=5000", "--dump-dom", f"file://{d}/p.html"],
                           capture_output=True, text=True, timeout=60)
    return {k: base64.b64decode(v) for k, v in json.loads(re.search(r"\{.*\}", r.stdout).group()).items()}


def main():
    big = svg.replace("<svg ", '<svg width="1024" height="1024" ')
    p = draw([(f"full{s}", big, s, 0) for s in (*ICO, 128)] + [(f"mac{s}", big, s, MARGIN if s >= 64 else 0) for s in ICNS]
             + [("tray", mark.replace("<svg ", '<svg width="1024" height="1024" '), 44, 0)])
    out = HERE / "src-tauri" / "icons"
    out.mkdir(parents=True, exist_ok=True)
    for name, png in {"32x32.png": "mac32", "128x128.png": "mac128", "128x128@2x.png": "mac256", "icon.png": "mac512", "tray-mac.png": "tray", "tray.png": "full32"}.items():
        (out / name).write_bytes(p[png])
    head, body = struct.pack("<HHH", 0, 1, len(ICO)), b""
    for s in ICO:
        png = p[f"full{s}"]
        head += struct.pack("<BBBBHHII", s % 256, s % 256, 0, 0, 1, 32, len(png), 6 + 16 * len(ICO) + len(body))
        body += png
    (out / "icon.ico").write_bytes(head + body)
    with tempfile.TemporaryDirectory(suffix=".iconset") as d:
        for s in ICNS:
            if s != 1024 and s != 64:
                (pathlib.Path(d) / f"icon_{s}x{s}.png").write_bytes(p[f"mac{s}"])
            if s > 16:
                (pathlib.Path(d) / f"icon_{s // 2}x{s // 2}@2x.png").write_bytes(p[f"mac{s}"])
        subprocess.run(["iconutil", "-c", "icns", d, "-o", str(out / "icon.icns")], check=True)
    ext = HERE / "extension" / "public" / "icons"
    ext.mkdir(parents=True, exist_ok=True)
    for s in (16, 32, 48, 128):
        (ext / f"{s}.png").write_bytes(p[f"full{s}"])


main()
