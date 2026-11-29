#!/bin/sh
# Homebrew Channel startup hook (linked as /var/lib/webosbrew/init.d/79-iptv-bridge).
. "$(dirname "$(readlink -f "$0")")/../lib/common.sh"
[ -e "$BRIDGE_HOME/DISABLED" ] && exit 0
mkdir -p "$RUN_DIR"
nohup sh "$BRIDGE_HOME/scripts/runtime/start.sh" >> "$RUN_DIR/startup.log" 2>&1 < /dev/null &
exit 0
