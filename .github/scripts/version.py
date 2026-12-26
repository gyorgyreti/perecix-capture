#!/usr/bin/env python3
"""Sets the version everywhere: version.py 1.2.3. Without a number it checks that every place says the same."""
import json, pathlib, re, sys

root = pathlib.Path(__file__).parents[2]
JSON = {"app/src-tauri/tauri.conf.json": 1, "app/package.json": 1, "app/package-lock.json": 2, "app/extension/public/manifest.json": 1}
found = {}


def change(name, pattern, count):
    p = root / name
    text = p.read_text(encoding="utf-8")
    found[name] = {m.group(2) for m in list(re.finditer(pattern, text, re.M))[:count]}
    if len(sys.argv) > 1:
        p.write_text(re.sub(pattern, lambda m: m.group(1) + sys.argv[1] + m.group(3), text, count=count, flags=re.M), encoding="utf-8")


if len(sys.argv) > 1 and not re.fullmatch(r"\d+\.\d+\.\d+", sys.argv[1]):
    sys.exit("the version is three numbers: 1.2.3")
for name, count in JSON.items():
    change(name, r'^(\s*"version": ")([^"]+)(")', count)
change("Cargo.toml", r'^(version = ")([^"]+)(")', 1)
change("Cargo.lock", r'^(name = "(?:perecix-capture|capture-core|capture-screen|capture-video)"\nversion = ")([^"]+)(")', 4)
if len(sys.argv) == 1 and len(set.union(*found.values())) != 1:
    sys.exit(f"the versions differ: {found}")
print(sys.argv[1] if len(sys.argv) > 1 else set.union(*found.values()).pop())
