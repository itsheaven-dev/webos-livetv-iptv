# Shared helpers for busybox sh. Sourced, not executed.
# shellcheck shell=sh

BRIDGE_HOME=${IPTV_BRIDGE_HOME:-/var/lib/webosbrew/iptv-bridge}
RUN_DIR=${IPTV_BRIDGE_RUN:-/tmp/iptv-bridge}
HBCHANNEL_DIR=/var/lib/webosbrew
# shellcheck disable=SC2034 # used by the scripts that source this file
INIT_LINK=$HBCHANNEL_DIR/init.d/79-iptv-bridge
export IPTV_BRIDGE_HOME="$BRIDGE_HOME" IPTV_BRIDGE_RUN="$RUN_DIR"

say() { printf 'iptv-bridge: %s\n' "$*"; }
die() { printf 'iptv-bridge: error: %s\n' "$1" >&2; exit "${2:-1}"; }

require_root() {
    [ "$(id -u)" = 0 ] || die "this must run as root (SSH into the TV as root)"
}

require_homebrew() {
    [ -d "$HBCHANNEL_DIR/init.d" ] || die "webOS Homebrew Channel with root (/var/lib/webosbrew/init.d) is required"
    command -v node > /dev/null 2>&1 || die "node is not available on this firmware"
}

cli() { node "$BRIDGE_HOME/src/core/cli.js" "$@"; }

port() {
    node -e 'try{process.stdout.write(String(JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")).port||18090))}catch(e){process.stdout.write("18090")}' \
        "$BRIDGE_HOME/config.json"
}

api() {
    [ -n "${PORT:-}" ] || PORT=$(port)
    curl -s -m "${2:-3}" "http://127.0.0.1:$PORT$1"
}

# busybox timeout takes -t on older releases
with_timeout() {
    secs=$1; shift
    if timeout -t 1 true > /dev/null 2>&1; then timeout -t "$secs" "$@"; else timeout "$secs" "$@"; fi
}

foreground_app() {
    with_timeout 4 luna-send -n 1 luna://com.webos.applicationManager/getForegroundAppInfo '{}' 2> /dev/null |
        sed -n 's/.*"appId":"\([^"]*\)".*/\1/p'
}
