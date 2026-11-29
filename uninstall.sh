#!/bin/sh
# Removes webOS Live TV IPTV completely and restores the stock Live TV UI.
# usage: sh uninstall.sh [--purge]    (--purge also deletes your channel list backup)
. "$(dirname "$0")/scripts/lib/common.sh"
require_root

purge=
[ "${1:-}" = "--purge" ] && purge=1

if [ -d "$BRIDGE_HOME" ]; then
    sh "$BRIDGE_HOME/scripts/runtime/stop.sh"
    if [ -z "$purge" ] && [ -s "$BRIDGE_HOME/channels.json" ]; then
        cp "$BRIDGE_HOME/channels.json" "$HBCHANNEL_DIR/iptv-bridge-channels.backup.json"
        say "channel list saved to $HBCHANNEL_DIR/iptv-bridge-channels.backup.json"
    fi
    # directories the bridge had to create for its bind mounts (removed only if empty)
    if [ -f "$BRIDGE_HOME/state/created-dirs" ]; then
        sort -u "$BRIDGE_HOME/state/created-dirs" | while IFS= read -r dir; do rmdir "$dir" 2> /dev/null; done
    fi
fi
rm -f "$INIT_LINK"
rm -rf "$BRIDGE_HOME" "$BRIDGE_HOME".previous-* "$RUN_DIR"
[ -n "$purge" ] && rm -f "$HBCHANNEL_DIR/iptv-bridge-channels.backup.json"
say "uninstalled; the stock Live TV UI is active"
