#!/usr/bin/env bash
# Makes the Mac's installer, one for both kinds of Mac, and the package installed copies update from. app/node_modules has
# to be there.
#
# macOS remembers who may see the screen by the app's signature. So every version is signed with the same certificate of
# our own: MAC_CERTIFICATE (a .p12 in base64) and MAC_CERTIFICATE_PASSWORD. With --unsigned it is ad hoc for trials only: the
# permission would have to be given again after every update.
set -euo pipefail
fail() { echo "::error title=Mac installer::$1"; exit 1; }
# Without this the packing would arrange the disk image's window through Finder, and macOS asks the user to allow that.
export CI=true
name=perecix-capture title="Perecix Capture" both=target/universal-apple-darwin/release
MACOSX_DEPLOYMENT_TARGET=$(jq -r .bundle.macOS.minimumSystemVersion app/src-tauri/tauri.conf.json); export MACOSX_DEPLOYMENT_TARGET
if [ "${1:-}" != --unsigned ]; then
  [ -n "${MAC_CERTIFICATE:-}" ] || fail "MAC_CERTIFICATE is missing"
  known=$(cat .github/mac-certificate.sha1)
else
  # A universal app needs a valid bundle signature even for a test. No certificate or keychain.
  export APPLE_SIGNING_IDENTITY=-
fi

# The verified universal binary already embeds the web UI and extension.
if [ -z "${USE_LOCAL_MAC:-}" ]; then
  if [ "${2:-}" = --web-ready ]; then
    test -s app/dist/index.html && test -s app/extension/dist/manifest.json || fail "Missing local web build"
  else
    (cd app && npm run build)
  fi
fi
# "tauri build" makes the two kinds one after the other. Side by side they take little longer than one: the last step of
# each uses a single processor core.
mkdir -p $both
if [ -n "${USE_LOCAL_MAC:-}" ]; then
  lipo "incoming/$name" -verify_arch arm64 x86_64
  install -m 755 "incoming/$name" "$both/$name"
else
  cargo build --locked --release -p $name --bins --features tauri/custom-protocol --target aarch64-apple-darwin --target x86_64-apple-darwin
  lipo -create -output $both/$name target/{aarch64,x86_64}-apple-darwin/release/$name
fi
for kind in arm64 x86_64; do
  [ "$(otool -arch $kind -l $both/$name | awk '$1 == "minos" || ($1 == "version" && v) {print $2; exit} /LC_VERSION_MIN_MACOSX/ {v=1}')" = "$MACOSX_DEPLOYMENT_TARGET" ] ||
    fail "the $kind part does not start on macOS $MACOSX_DEPLOYMENT_TARGET"
done

if [ -n "${known:-}" ]; then
  # A keychain and a home folder only for this, so the user's own keychains are neither changed nor asked for.
  safe=$(mktemp -d); chain=$safe/signing.keychain-db; pass=$(openssl rand -hex 16)
  trap 'HOME=$safe security delete-keychain "$chain" 2> /dev/null || true; rm -rf "$safe"' EXIT
  mkdir -p "$safe/Library/Preferences"
  base64 -d <<< "$MAC_CERTIFICATE" > "$safe/c.p12"
  HOME=$safe security create-keychain -p "$pass" "$chain"
  HOME=$safe security unlock-keychain -p "$pass" "$chain"
  HOME=$safe security set-keychain-settings "$chain"
  HOME=$safe security import "$safe/c.p12" -k "$chain" -P "${MAC_CERTIFICATE_PASSWORD:-}" -T /usr/bin/codesign > /dev/null
  HOME=$safe security set-key-partition-list -S apple-tool:,apple: -s -k "$pass" "$chain" > /dev/null
  HOME=$safe security list-keychains -d user -s "$chain"
  rm "$safe/c.p12"
  export APPLE_SIGNING_IDENTITY=$known
fi
unset MAC_CERTIFICATE MAC_CERTIFICATE_PASSWORD
# Now and then macOS does not let go of the disk image ("Resource busy"): only the packing is tried again. Only our own
# image is let go, the computer may have others open.
packed=
for _ in 1 2 3; do
  if (cd app && HOME=${safe:-$HOME} npx tauri bundle --target universal-apple-darwin --bundles app,dmg); then packed=yes; break; fi
  hdiutil info | awk -v ours="$PWD/$both/" '/^image-path/ {o = index($0, ours)} o && /^\/dev\/disk[0-9]+[ \t]/ {print $1}' | xargs -n1 hdiutil detach -force || true
  rm -f $both/bundle/macos/rw.*.dmg; sleep 10
done
[ -n "$packed" ] || fail "it could not be packed"
app="$both/bundle/macos/$title.app"
codesign --verify --deep --strict "$app" || fail "its signature is not good"
if [ -n "${known:-}" ]; then
  codesign -d -r- "$app" 2>&1 | grep -qiE "identifier \"hu.perecix.capture\" and certificate (leaf|root) = H\"$known\"" || fail "it is not signed with the known certificate: $(codesign -d -r- "$app" 2>&1 | tail -1)"
fi
COPYFILE_DISABLE=1 tar -czf "target/${title}_universal.app.tar.gz" -C "$both/bundle/macos" "$title.app"
