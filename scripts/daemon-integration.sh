#!/bin/bash
# Optional integration check for `evidra daemon` (not part of npm test).
# Usage: scripts/daemon-integration.sh /path/to/project [--real]
# Default: generate the unit into a temp dir and validate it with systemd-analyze.
# --real : also install under a throwaway unit name, start it, show status, stop and remove it
#          (needs a working `systemctl --user`; starts a real campaign, so use a scratch project).
set -euo pipefail
PROJECT=${1:?project dir}; MODE=${2:-}
EV="node $(cd "$(dirname "$0")/.." && pwd)/dist/cli.js"
OUT=$(mktemp -d)
cd "$PROJECT"
$EV daemon install --out "$OUT" --unit-name evidra-it --budget 5m
systemd-analyze --user verify "$OUT/evidra-it.service" && echo "unit verifies"
cat "$OUT/evidra-it.service"
if [ "$MODE" = "--real" ]; then
  $EV daemon install --unit-name evidra-it --budget 5m --no-enable
  $EV daemon start; sleep 20; $EV daemon status; $EV daemon stop
  systemctl --user disable evidra-it.service 2>/dev/null || true
  rm -f "$HOME/.config/systemd/user/evidra-it.service"; systemctl --user daemon-reload
fi
