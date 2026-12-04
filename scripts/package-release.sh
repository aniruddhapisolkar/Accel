#!/usr/bin/env bash
set -euo pipefail

# Package only committed source, never the working directory or personal data.
if [[ $# -lt 1 || $# -gt 2 ]]; then
  echo 'Usage: bash scripts/package-release.sh /path/to/accel.zip [commit]' >&2
  exit 2
fi
output="$1"
commit="${2:-HEAD}"
if [[ "$(basename "$output")" != accel.zip ]]; then
  echo 'Release archive must be named accel.zip.' >&2
  exit 2
fi
repo_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
if [[ "$output" != /* ]]; then
  output="$PWD/$output"
fi

git -C "$repo_dir" archive --format=zip --prefix=accel/ \
  --output="$output" "$commit"
unzip -tq "$output"

# Abort publication if sensitive or machine-specific files ever become tracked.
unzip -Z1 "$output" | awk '
  !/^accel\// { exit 1 }
  /^accel\/(data|node_modules|\.git)(\/|$)/ { exit 1 }
  /\/\.env(\.|$)/ || /\.learn$/ || /\.DS_Store$/ { exit 1 }
  $0 == "accel/package.json" { manifest = 1 }
  $0 == "accel/package-lock.json" { lock = 1 }
  $0 == "accel/.npmrc" { npmrc = 1 }
  $0 == "accel/server/bootstrap.mjs" { bootstrap = 1 }
  $0 == "accel/web/index.html" { html = 1 }
  END { if (!(manifest && lock && npmrc && bootstrap && html)) exit 1 }
'
echo "Packaged $output"
