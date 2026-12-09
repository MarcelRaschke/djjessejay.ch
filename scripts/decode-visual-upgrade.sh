#!/usr/bin/env sh
# Dekodiert alle *.b64.txt-Assets in img/visual-upgrade/ zu ihren Binärdateien.
# Grund: Binär-Pushes über die GitHub-MCP sind nachweislich bytestream-zerstörend;
# Assets werden deshalb als base64-Text committet.
set -eu
cd "$(dirname "$0")/.."
for f in img/visual-upgrade/*.b64.txt; do
  [ -e "$f" ] || continue
  out="${f%.b64.txt}"
  base64 -d "$f" > "$out"
  echo "decoded: $out"
done
