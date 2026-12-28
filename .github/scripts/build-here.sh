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
shell=$BASH
if [ "$os" = windows ]; then shell=$(cygpath -m /bin/bash.exe); fi
"$py" -u .github/scripts/local-tests.py "$os" "$rev" "$key" "$out" "$mode" "$shell"
