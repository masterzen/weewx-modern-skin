#!/usr/bin/env bash
# Preview the app with the data fetched by dev/try-on-server.sh: the static
# files come straight from skins/modern, so edits show on reload.
#
#   dev/serve.sh [port]
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
port=${1:-8642}
site=$here/site
rm -rf "$site"
mkdir -p "$site"
for f in index.html app.js app.css favicon.svg vendor; do ln -s "$here/../skins/modern/$f" "$site/$f"; done
ln -s "$here/out/data" "$site/data"
ln -s "$here/out/NOAA" "$site/NOAA"
echo "http://127.0.0.1:$port/"
exec python3 -m http.server --bind 127.0.0.1 --directory "$site" "$port"
