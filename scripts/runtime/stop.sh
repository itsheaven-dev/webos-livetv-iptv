#!/bin/sh
# Removes the overlay (bind mounts made by start.sh only) and restarts the stock Live TV UI.
# usage: stop.sh [--keep-proxy] [--no-restart]
. "$(dirname "$0")/../lib/common.sh"
RUNTIME=$(dirname "$0")

keep_proxy=
restart=1
for arg in "$@"; do
    case "$arg" in
        --keep-proxy) keep_proxy=1 ;;
        --no-restart) restart= ;;
    esac
done

require_root
plan=$RUN_DIR/qml/plan.sh
# shellcheck source=/dev/null
[ -f "$plan" ] && . "$plan"

unmounted=
if [ -f "$RUN_DIR/mounted.list" ]; then
    # reverse order: files first, then checkpoint directories
    sed '1!G;h;$!d' "$RUN_DIR/mounted.list" > "$RUN_DIR/unmount.list"
    while IFS= read -r target; do
        [ -n "$target" ] || continue
        if grep -q " $target " /proc/mounts; then
            umount "$target" 2> /dev/null || umount -l "$target"
            unmounted=1
        fi
    done < "$RUN_DIR/unmount.list"
    rm -f "$RUN_DIR/mounted.list" "$RUN_DIR/unmount.list" "$RUN_DIR/active"
fi

if [ -z "$keep_proxy" ]; then
    api /stop > /dev/null 2>&1
    pkill -f "$BRIDGE_HOME/scripts/runtime/proxy-run.sh" 2> /dev/null
    pkill -f "$BRIDGE_HOME/src/proxy/server.js" 2> /dev/null
    rmdir "$RUN_DIR/proxy.lock" 2> /dev/null
fi

if [ -n "$restart" ] && [ -n "$unmounted" ] && [ -n "$LIVETV_APP" ]; then
    sh "$RUNTIME/restart-ui.sh" "$LIVETV_APP" "$UI_EXE"
fi
say "overlay stopped${keep_proxy:+ (proxy kept)}"
