#!/usr/bin/env bash
# Run on a trusted checkout. Both machines may build the same revision simultaneously.
# Default and --no-hand stay local. --hand stages only the current platform after success.
set -euo pipefail
mode=${1:---no-hand}
case "$mode" in --no-hand|--hand|--tests-only) ;; *) echo 'Use --no-hand, --tests-only or --hand'; exit 2 ;; esac
repo=$(git rev-parse --show-toplevel)
cd "$repo"
[ -z "$(git status --porcelain)" ] || { echo "Commit changes first."; exit 1; }
rev=$(git rev-parse HEAD)
key=$(bash .github/scripts/tested.sh key)
user=$HOME
T=${PERECIX_BUILD:-$HOME/.perecix-build}
case $(uname) in
  Darwin)
    os=mac
    for n in $(ls -d "$user"/.nvm/versions/node/v* 2>/dev/null | sort -V | tail -1); do PATH=$n/bin:$PATH; done
    ;;
  MINGW*|MSYS*|CYGWIN*) os=windows; T=$(cygpath -u "$T");;
  *) echo "Use Git Bash on Windows or bash on macOS."; exit 2;;
esac
[ -d "$T/rustup" ] && [ -d "$T/cargo/bin" ] || { echo "Set PERECIX_BUILD to the build tools folder."; exit 1; }
export RUSTUP_HOME=$T/rustup CARGO_HOME=$T/cargo npm_config_cache=$T/npm CI=true
if [ "$os" = windows ]; then
  export RUSTUP_HOME=$(cygpath -m "$RUSTUP_HOME") CARGO_HOME=$(cygpath -m "$CARGO_HOME") npm_config_cache=$(cygpath -m "$npm_config_cache")
fi
export PATH="$T/bin:$T/cargo/bin:$PATH"
W=$T/perecix-capture/parallel-$os
mkdir -p "$W"
mkdir "$W/lock" || { echo "Another $os build may be running in $W"; exit 1; }
trap 'rmdir "$W/lock"' EXIT
echo "$os $rev $key $(date -u +%FT%TZ)"
# Dedicated reusable checkout. No resets of the developer's worktree.
if [ ! -d "$W/src/.git" ]; then
  git clone -q --no-checkout -c core.autocrlf=false -c core.longpaths=true "$repo" "$W/src"
fi
cd "$W/src"
git fetch -q --no-tags "$repo" "$rev"
git checkout -q --detach "$rev"
[ -z "$(git status --porcelain)" ] || { echo 'Build copy has local edits'; exit 1; }
if ! cmp -s app/package-lock.json app/node_modules/.made-from; then
  (cd app && npm ci)
  cp app/package-lock.json app/node_modules/.made-from
fi
out=$(mktemp -d "$W/run.XXXXXXXX")
py=python3
if [ "$os" = windows ]; then py=python; fi
"$py" -u .github/scripts/local-tests.py "$os" "$rev" "$key" "$out"
if [ "$mode" = --tests-only ]; then exit 0; fi
if [ "$os" = windows ]; then
  (cd app && npx --no-install tauri build --bundles nsis --config '{"bundle":{"useLocalToolsDir":true}}')
  version=$(node -p "require('./app/package.json').version")
  cp "target/release/bundle/nsis/Perecix Capture_${version}_x64-setup.exe" "$out/capture-setup.exe"
  file=capture-setup.exe
else
  unset MAC_CERTIFICATE MAC_CERTIFICATE_PASSWORD APPLE_SIGNING_IDENTITY USE_LOCAL_MAC
  bash .github/scripts/mac-installer.sh --unsigned
  version=$(node -p "require('./app/package.json').version")
  hdiutil verify -quiet "target/universal-apple-darwin/release/bundle/dmg/Perecix Capture_${version}_universal.dmg"
  file=perecix-capture
  cp target/universal-apple-darwin/release/$file "$out/$file"
  lipo "$out/$file" -verify_arch arm64 x86_64
fi
cd "$out"
digest=$(node -e 'console.log(require("crypto").createHash("sha256").update(require("fs").readFileSync(process.argv[1])).digest("hex"))' "$file")
jq -n --arg key "$key" --arg commit "$rev" --arg platform "$os" --arg sha256 "$digest" --arg file "$file" '$ARGS.named' > ready.json
node "$W/src/.github/scripts/receive.mjs" "$os" "$key" .
echo "$os ready in ${SECONDS}s at $(date -u +%FT%TZ): $out"
cat ready.json
if [ "$mode" = --hand ]; then
  export GH_REPO=gyorgyreti/perecix-capture
  tag=local-capture-$os-$key
  gh release create "$tag" --draft --title "Build input $os $key" --notes "Temporary build input. Never publish." "$file" ready.json checks.json drive* record*
fi
