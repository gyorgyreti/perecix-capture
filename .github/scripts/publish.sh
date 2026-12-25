#!/usr/bin/env bash
# Puts out/ on the tag's GitHub release, then looks at it as installed copies do: publish.sh <title> <file of the notes>
set -euo pipefail
gh release create "$GITHUB_REF_NAME" out/* --verify-tag --title "$1" --notes-file "$2"

# What do they see from now on? The new version, and the very files that were tried.
at="https://github.com/$GITHUB_REPOSITORY/releases/latest/download/latest.json"
for i in $(seq 12); do
  if curl -sfL "$at" -o offered.json && cmp -s offered.json out/latest.json; then break; fi
  sleep 5
done
cmp offered.json out/latest.json || { echo "::error::$at does not offer the new files"; exit 1; }
for url in $(jq -r '.platforms[].url' offered.json | sort -u); do curl -sfL "$url" | cmp - "out/${url##*/}"; done
echo "::notice title=Offered::$GITHUB_REF_NAME for $(jq -r '.platforms | keys | join(", ")' offered.json)"
