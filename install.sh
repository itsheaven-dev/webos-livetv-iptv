#!/bin/sh
# Installs (or updates) webOS Live TV IPTV from this directory.
# usage: sh install.sh [--experimental] [--channels playlist.m3u]
#
# Nothing on the TV is changed until the compatibility check has passed. Firmware partitions and the
# broadcast channel database are never written: the stock Live TV files are patched in RAM and
# bind-mounted, so a reboot without the startup hook always brings back the stock UI.
set -u
SRC=$(cd "$(dirname "$0")" && pwd)
. "$SRC/scripts/lib/common.sh"

experimental=
playlist=
while [ $# -gt 0 ]; do
    case "$1" in
        --experimental) experimental=--experimental ;;
        --channels) shift; playlist=${1:-} ;;
        -h|--help) sed -n '2,8p' "$0"; exit 0 ;;
        *) die "unknown option $1" ;;
    esac
    shift
done

require_root
require_homebrew
[ "$SRC" != "$BRIDGE_HOME" ] || die "run install.sh from the extracted release, not from $BRIDGE_HOME"

say "checking compatibility (read-only)"
IPTV_BRIDGE_HOME=$SRC node "$SRC/src/core/cli.js" detect || die "detection failed"
probe=$RUN_DIR/install-probe
rm -rf "$probe"
mkdir -p "$RUN_DIR"
# the stock files can only be checked while a running bridge overlay is off
was_active=
if [ -f "$RUN_DIR/mounted.list" ] && [ -d "$BRIDGE_HOME" ]; then
    was_active=1
    sh "$BRIDGE_HOME/scripts/runtime/stop.sh" --keep-proxy --no-restart > /dev/null 2>&1
fi
if ! IPTV_BRIDGE_HOME=$SRC node "$SRC/src/core/cli.js" prepare "$probe" $experimental; then
    rm -rf "$probe"
    [ -n "$was_active" ] && sh "$BRIDGE_HOME/scripts/runtime/start.sh" > /dev/null 2>&1
    die "this TV is not compatible with this release; the current setup was left as it was" 3
fi
rm -rf "$probe"

stamp=$(date +%Y%m%d-%H%M%S)
previous=
if [ -d "$BRIDGE_HOME" ]; then
    previous=$BRIDGE_HOME.previous-$stamp
    say "keeping the current installation as $previous"
    sh "$BRIDGE_HOME/scripts/runtime/stop.sh" > /dev/null 2>&1
    mv "$BRIDGE_HOME" "$previous" || die "cannot move the current installation aside"
fi

restore() {
    say "installation failed: $1"
    sh "$BRIDGE_HOME/scripts/runtime/stop.sh" > /dev/null 2>&1
    rm -f "$INIT_LINK"
    rm -rf "$BRIDGE_HOME"
    if [ -n "$previous" ]; then
        mv "$previous" "$BRIDGE_HOME" && ln -sf "$BRIDGE_HOME/scripts/runtime/boot.sh" "$INIT_LINK"
        sh "$BRIDGE_HOME/scripts/runtime/start.sh" > /dev/null 2>&1
        say "previous installation restored"
    else
        say "stock Live TV restored"
    fi
    exit 1
}

mkdir -p "$BRIDGE_HOME/state" || restore "cannot create $BRIDGE_HOME"
for item in src adapters scripts bin examples uninstall.sh update.sh rollback.sh diagnose.sh LICENSE README.md CHANGELOG.md; do
    cp -R "$SRC/$item" "$BRIDGE_HOME/" || restore "copy of $item failed"
done
chmod 755 "$BRIDGE_HOME/bin/iptv-bridge" "$BRIDGE_HOME"/scripts/runtime/*.sh
for keep in channels.json config.json state; do
    [ -n "$previous" ] && [ -e "$previous/$keep" ] && cp -R "$previous/$keep" "$BRIDGE_HOME/"
done
[ -f "$BRIDGE_HOME/channels.json" ] || echo '[]' > "$BRIDGE_HOME/channels.json"
[ -n "$experimental" ] && touch "$BRIDGE_HOME/EXPERIMENTAL"

cli baseline || restore "cannot read the broadcast channel list"
if [ -n "$playlist" ]; then
    cli import "$playlist" || restore "playlist import failed"
fi

ln -sf "$BRIDGE_HOME/scripts/runtime/boot.sh" "$INIT_LINK" || restore "cannot create $INIT_LINK"
sh "$BRIDGE_HOME/scripts/runtime/start.sh" || restore "start-up check failed"

say "installed to $BRIDGE_HOME"
say "add channels with: $BRIDGE_HOME/bin/iptv-bridge import <playlist.m3u|URL> && $BRIDGE_HOME/bin/iptv-bridge restart"
