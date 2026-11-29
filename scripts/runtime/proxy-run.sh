#!/bin/sh
# Supervisor: keeps exactly one proxy running and restarts it when it exits (memory watchdog, crash).
. "$(dirname "$0")/../lib/common.sh"

mkdir -p "$RUN_DIR"
mkdir "$RUN_DIR/proxy.lock" 2> /dev/null || exit 0
trap 'rmdir "$RUN_DIR/proxy.lock" 2> /dev/null' EXIT
trap 'exit 143' INT TERM

while [ ! -e "$BRIDGE_HOME/DISABLED" ]; do
    # glibc: serve large segment buffers from mmap so freed memory goes back to the system at once
    MALLOC_MMAP_THRESHOLD_=131072 MALLOC_TRIM_THRESHOLD_=262144 MALLOC_ARENA_MAX=2 \
        node --expose-gc --max_old_space_size=48 "$BRIDGE_HOME/src/proxy/server.js" >> "$RUN_DIR/proxy.out" 2>&1
    echo "$(date) proxy exited rc=$?" >> "$RUN_DIR/proxy.out"
    tail -n 100 "$RUN_DIR/proxy.out" > "$RUN_DIR/proxy.out.tmp" && mv "$RUN_DIR/proxy.out.tmp" "$RUN_DIR/proxy.out"
    sleep 2
done
