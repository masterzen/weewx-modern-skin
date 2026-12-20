#!/usr/bin/env bash
# Copy the skin to a weewx host and render it once into a scratch directory,
# using that host's database and configuration (read-only), then fetch the
# output into dev/out/ for a local preview (dev/serve.sh).
#
#   dev/try-on-server.sh root@weewx-host      (or set WEEWX_HOST)
#
# Assumes a NixOS-style weewx: weewxd from the weewx.service unit and its
# configuration from its --config argument.
set -euo pipefail

host=${1:-${WEEWX_HOST:?usage: $0 user@weewx-host (or set WEEWX_HOST)}}
here=$(cd "$(dirname "$0")" && pwd)
dev=/var/lib/weewx/dev

ssh "$host" mkdir -p "$dev"
rsync -a --delete "$here/../skins/modern/" "$host:$dev/modern/"
rsync -a "$here/run-report.py" "$host:$dev/run-report.py"

ssh "$host" bash -s -- "$dev" <<'EOF'
set -euo pipefail
dev=$1
exec_start=$(systemctl show -p ExecStart --value weewx.service)
weewxd=$(grep -o '/nix/store/[^ ;]*/bin/weewxd' <<<"$exec_start" | head -1)
config=$(grep -o -- '--config=[^ ;]*' <<<"$exec_start" | head -1 | cut -d= -f2)
wrapped=$(dirname "$weewxd")/.weewxd-wrapped
python=$(head -1 "$wrapped" | cut -c3-)
# The wrapper's third line puts weewx and its dependencies on sys.path.
{ sed -n 3p "$wrapped"; cat "$dev/run-report.py"; } > "$dev/run.py"
mkdir -p "$dev/out"
chown -R weewx:weewx "$dev"
cd "$dev"
runuser -u weewx -- "$python" "$dev/run.py" "$config" "$dev/modern" "$dev/out"
EOF

mkdir -p "$here/out"
rsync -a --delete "$host:$dev/out/" "$here/out/"
