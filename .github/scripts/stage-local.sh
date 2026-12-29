#!/usr/bin/env bash
# Called by local-tests.py after the checks pass.
set -euo pipefail
os=$1 rev=$2 key=$3 out=$4
W=$(dirname "$out")
if [ "$5" = upload ]; then
  cd "$out"
  file=perecix-capture ext=
  if [ "$os" = windows ]; then file=capture-setup.exe; ext=.exe; fi
  export GH_REPO=gyorgyreti/perecix-capture
  tag=local-capture-$os-$key
  gh release create "$tag" --draft --title "Build input $os $key" --notes "Temporary build input. Never publish." "$file" ready.json checks.json "drive$ext" "record$ext"
  exit 0
fi
if [ "$os" = windows ]; then
  # local-tests.py built these in the same locked checkout before running the driver.
  test -s app/dist/index.html && test -s app/extension/dist/manifest.json || exit 1
  (cd app && npx --no-install tauri build --bundles nsis --config '{"build":{"beforeBuildCommand":null},"bundle":{"useLocalToolsDir":true}}')
  version=$(node -p "require('./app/package.json').version")
  cp "target/release/bundle/nsis/Perecix Capture_${version}_x64-setup.exe" "$out/capture-setup.exe"
  file=capture-setup.exe
else
  unset MAC_CERTIFICATE MAC_CERTIFICATE_PASSWORD APPLE_SIGNING_IDENTITY USE_LOCAL_MAC
  bash .github/scripts/mac-installer.sh --unsigned --web-ready
  version=$(node -p "require('./app/package.json').version")
  hdiutil verify -quiet "target/universal-apple-darwin/release/bundle/dmg/Perecix Capture_${version}_universal.dmg"
  file=perecix-capture ext=
  cp target/universal-apple-darwin/release/$file "$out/$file"
  lipo "$out/$file" -verify_arch arm64 x86_64
fi
cd "$out"
digest=$(node -e 'console.log(require("crypto").createHash("sha256").update(require("fs").readFileSync(process.argv[1])).digest("hex"))' "$file")
jq -n --arg key "$key" --arg commit "$rev" --arg platform "$os" --arg sha256 "$digest" --arg file "$file" '$ARGS.named' > ready.json
node "$W/src/.github/scripts/receive.mjs" "$os" "$key" .
echo "$os ready in ${SECONDS}s at $(date -u +%FT%TZ): $out"
cat ready.json
