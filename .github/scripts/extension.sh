#!/usr/bin/env bash
set -euo pipefail
out="$PERECIX_TEST_HOME/out"
mkdir -p "$out" "$PERECIX_TEST_HOME/screens"
python=python3
case "$(uname)" in MINGW*|MSYS*|CYGWIN*) python=python ;; esac
"$python" .github/scripts/version.py
cd app
npm ci
npm run build:extension
# The Windows worker starts Chrome directly after packaging, with a fresh browser profile.
if [ "${1:-}" != --prepare ]; then
  node test/extension.mjs "$PERECIX_TEST_HOME/screens"
fi
"$python" - "$out" <<'PY'
import json, pathlib, shutil, subprocess, sys
out = pathlib.Path(sys.argv[1])
version = json.loads(pathlib.Path('extension/dist/manifest.json').read_bytes())['version']
shutil.make_archive(str(out / ('perecix-capture-extension-' + version)), 'zip', 'extension/dist')
(out / 'ready.json').write_text(json.dumps({'commit': subprocess.check_output(['git','rev-parse','HEAD'],text=True).strip()}))
PY
