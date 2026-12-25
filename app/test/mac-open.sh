#!/usr/bin/env bash
# A picture file started from the Finder while the app is not running: mac-open.sh <the .app> <the program built with "drive">
# It works on a copy of the app and with its own empty folder.
set -euo pipefail
d=$(mktemp -d); trap 'rm -rf "$d"' EXIT
root=$(cd "$(dirname "$0")/../.." && pwd)
cp -R "$1" "$d/Try.app"; cp "$2" "$d/Try.app/Contents/MacOS/perecix-capture"; codesign --force --deep -s - "$d/Try.app" 2> /dev/null
mkdir -p "$d/data"; echo '{"language":"en","folder":"'"$d"'/pictures","hotkeys":{"area":"","window":"","screen":"","again":"","bar":"","clipboard":""}}' > "$d/data/settings.json"
cp "$root/app/test/sample.pcapture" "$d/From a friend.pcapture"
mkfifo "$d/in"; : > "$d/out"
open -g -n -a "$d/Try.app" --env PERECIX_CAPTURE_DATA="$d/data" --stdin "$d/in" --stdout "$d/out" --stderr "$d/err" "$d/From a friend.pcapture" &
exec 3> "$d/in"
for _ in $(seq 30); do
  echo '{"window":"main","js":"document.querySelector(\"main canvas\")?.width > 0 && document.body.innerText.includes(\"From a friend\")"}' >&3
  sleep .4
  if grep -q 'DRIVE true' "$d/out"; then ok=yes; break; fi
done
exec 3>&-; sleep 1
/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -u "$d/Try.app" || true
[ -n "${ok:-}" ] || { echo "::error title=Opening a file::the picture did not open"; cat "$d/out" "$d/err"; exit 1; }
echo "ok: a picture file starts the app"
