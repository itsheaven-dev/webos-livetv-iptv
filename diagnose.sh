#!/bin/sh
# Read-only compatibility check and log collection. Changes nothing on the TV.
# usage: sh diagnose.sh [--out report.txt]
. "$(dirname "$0")/scripts/lib/common.sh"
here=$(cd "$(dirname "$0")" && pwd)

out=${RUN_DIR}/diagnose-$(date +%Y%m%d-%H%M%S).txt
[ "${1:-}" = "--out" ] && [ -n "${2:-}" ] && out=$2
mkdir -p "$(dirname "$out")"

section() { printf '\n===== %s =====\n' "$1"; }
{
    section "compatibility"
    IPTV_BRIDGE_HOME=$here node "$here/src/core/cli.js" detect 2>&1
    section "installation"
    if [ -d "$BRIDGE_HOME" ]; then
        echo "home: $BRIDGE_HOME"
        [ -e "$BRIDGE_HOME/DISABLED" ] && echo "state: DISABLED"
        [ -e "$INIT_LINK" ] && echo "autostart: $INIT_LINK" || echo "autostart: none"
        echo "internet channels: $(node -e 'try{console.log(JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")).length)}catch(e){console.log("unreadable")}' "$BRIDGE_HOME/channels.json")"
    else
        echo "not installed"
    fi
    section "runtime"
    [ -f "$RUN_DIR/active" ] && echo "overlay: active" || echo "overlay: inactive"
    echo "proxy: $(api /status 2> /dev/null || echo 'not running')"
    echo "health: $(api /health 2> /dev/null || echo '-')"
    section "bind mounts"
    grep -E 'inputcommon|livetv' /proc/mounts | cut -d' ' -f2
    section "memory"
    grep -E 'MemTotal|MemAvailable|SwapTotal|SwapFree' /proc/meminfo
    section "startup log"
    tail -n 30 "$RUN_DIR/startup.log" 2> /dev/null
    section "proxy log (events only)"
    tail -n 40 "$RUN_DIR/proxy.log" 2> /dev/null | sed -e 's/"u":"[^"]*"/"u":"<url>"/g' -e 's#https\{0,1\}://[^" ]*#<url>#g'
    section "player log"
    tail -n 40 "$RUN_DIR/player.log" 2> /dev/null | sed 's#https\{0,1\}://[^" ]*#<url>#g'
} > "$out" 2>&1

cat "$out"
say "report saved to $out (stream URLs are masked; review before sharing)"
