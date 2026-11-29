#!/bin/sh
# On-device playback test: drives the real Live TV player through internet channels and reports
# time-to-playback and stalls from the player log. Requires "debug": true in config.json and the
# Live TV app in front. Switches channels on screen.
# usage: sh test/device/zap-test.sh [seconds-per-channel] [number ...]
. "$(dirname "$0")/../../scripts/lib/common.sh"
dwell=${1:-15}
[ $# -gt 0 ] && shift

case "$(api /channels)" in *'"debug":true'*) ;; *) die "set \"debug\": true in $BRIDGE_HOME/config.json and restart" ;; esac

ids=
if [ $# -gt 0 ]; then
    for n in "$@"; do ids="$ids iptv_bridge_$n"; done
else
    ids=$(node -e 'JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")).forEach(function(c){console.log(c.id)})' "$BRIDGE_HOME/channels.json")
fi

for id in $ids; do
    available=$(sed -n 's/^MemAvailable: *\([0-9]*\).*/\1/p' /proc/meminfo)
    [ "$available" -lt 90000 ] && { say "stopping: only ${available} kB RAM available"; break; }
    t0=$(node -e 'console.log(Date.now())')
    api "/cmd?set=play:$id" > /dev/null
    sleep "$dwell"
    node -e '
      var t0 = +process.argv[1], id = process.argv[2], sel = 0, play = 0, last = null, stalls = 0, error = "";
      require("fs").readFileSync(process.argv[3], "utf8").split("\n").forEach(function (l) {
        var i = l.indexOf(" "), ts = +l.slice(0, i), e;
        if (ts < t0) return;
        try { e = JSON.parse(l.slice(i + 1)); } catch (x) { return; }
        if (e.event === "local_selected" && e.channel === id && !sel) sel = ts;
        if (!sel) return;
        if (e.event === "playback" && e.state === 1 && !play) play = ts;
        if (e.event === "media_error") error = e.message || String(e.code);
        if (e.event === "position") { if (last && (ts - last.ts) - (e.value - last.pos) > 1000) stalls++; last = { ts: ts, pos: e.value }; }
      });
      console.log(id + "  start=" + (play ? ((play - sel) / 1000).toFixed(1) + "s" : "NONE") + "  stalls=" + stalls + (error ? "  error=" + error : ""));
    ' "$t0" "$id" "$RUN_DIR/player.log"
done
api "/cmd?set=stop" > /dev/null
