#!/bin/sh
# Emergency rollback. Works without node and without a healthy installation.
#   sh rollback.sh             stock Live TV now, bridge disabled at boot (files kept)
#   sh rollback.sh --previous  switch back to the installation kept by the last update
. "$(dirname "$0")/scripts/lib/common.sh"
require_root

# 1. remove every bind mount the bridge made
if [ -f "$RUN_DIR/mounted.list" ]; then
    sed '1!G;h;$!d' "$RUN_DIR/mounted.list" | while IFS= read -r target; do
        [ -n "$target" ] && grep -q " $target " /proc/mounts && { umount "$target" 2> /dev/null || umount -l "$target"; }
    done
    rm -f "$RUN_DIR/mounted.list" "$RUN_DIR/active"
fi

# 2. stop the proxy and keep it from starting again
mkdir -p "$BRIDGE_HOME" && touch "$BRIDGE_HOME/DISABLED"
pkill -f "$BRIDGE_HOME/scripts/runtime/proxy-run.sh" 2> /dev/null
pkill -f "$BRIDGE_HOME/src/proxy/server.js" 2> /dev/null
rmdir "$RUN_DIR/proxy.lock" "$RUN_DIR/start.lock" 2> /dev/null

# 3. optionally return to the previous installation
if [ "${1:-}" = "--previous" ]; then
    last=$(find "$(dirname "$BRIDGE_HOME")" -maxdepth 1 -name "$(basename "$BRIDGE_HOME").previous-*" 2> /dev/null | sort | tail -n 1)
    [ -n "$last" ] || die "no previous installation found"
    rm -rf "$BRIDGE_HOME.rolled-back"
    mv "$BRIDGE_HOME" "$BRIDGE_HOME.rolled-back" && mv "$last" "$BRIDGE_HOME"
    rm -f "$BRIDGE_HOME/DISABLED"
    ln -sf "$BRIDGE_HOME/scripts/runtime/boot.sh" "$INIT_LINK"
    sh "$BRIDGE_HOME/scripts/runtime/start.sh"
    exit $?
fi

# 4. reload the stock UI
plan=$RUN_DIR/qml/plan.sh
if [ -f "$plan" ]; then
    # shellcheck source=/dev/null
    . "$plan"
    sh "$(dirname "$0")/scripts/runtime/restart-ui.sh" "$LIVETV_APP" "$UI_EXE"
fi
say "rolled back: stock Live TV is active and the bridge stays disabled"
say "re-enable with: rm $BRIDGE_HOME/DISABLED && sh $BRIDGE_HOME/scripts/runtime/start.sh"
