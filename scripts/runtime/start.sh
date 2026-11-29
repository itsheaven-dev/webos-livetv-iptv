#!/bin/sh
# Starts the bridge: proxy, then the patched Live TV overlay. Any failure leaves the stock UI running.
# usage: start.sh [--experimental]
. "$(dirname "$0")/../lib/common.sh"
RUNTIME=$(dirname "$0")
HEALTH_TIMEOUT=40

require_root
[ -e "$BRIDGE_HOME/DISABLED" ] && { say "disabled (remove $BRIDGE_HOME/DISABLED to enable)"; exit 0; }
[ -e "$BRIDGE_HOME/EXPERIMENTAL" ] && set -- --experimental

mkdir -p "$RUN_DIR"
mkdir "$RUN_DIR/start.lock" 2> /dev/null || die "another start is in progress"
trap 'rmdir "$RUN_DIR/start.lock" 2> /dev/null' EXIT
trap 'exit 143' INT TERM

# Clean slate: a previous overlay must be gone before the stock files are checked. If the check then
# fails, the UI still runs the old patched QML in memory, so it is restarted with the last plan.
was_active=
if [ -f "$RUN_DIR/mounted.list" ]; then
    was_active=1
    cp "$RUN_DIR/qml/plan.sh" "$RUN_DIR/last-plan.sh" 2> /dev/null
    sh "$RUNTIME/stop.sh" --keep-proxy --no-restart > /dev/null 2>&1
fi

rm -rf "$RUN_DIR/qml"
cli prepare "$RUN_DIR/qml" "$@"
status=$?
if [ "$status" -ne 0 ]; then
    if [ -n "$was_active" ] && [ -f "$RUN_DIR/last-plan.sh" ]; then
        # shellcheck source=/dev/null
        . "$RUN_DIR/last-plan.sh"
        sh "$RUNTIME/restart-ui.sh" "$LIVETV_APP" "$UI_EXE"
    fi
    exit "$status"
fi
# shellcheck source=/dev/null
. "$RUN_DIR/qml/plan.sh"

if ! api /status > /dev/null; then
    nohup sh "$RUNTIME/proxy-run.sh" > /dev/null 2>&1 < /dev/null &
    i=0
    until api /status > /dev/null; do
        i=$((i + 1))
        [ "$i" -ge 20 ] && die "proxy did not start, see $RUN_DIR/proxy.out" 6
        sleep 1
    done
fi
api /health/reset > /dev/null

fail() {
    say "$1; restoring the stock Live TV UI"
    sh "$RUNTIME/stop.sh" --keep-proxy
    exit "$2"
}

: > "$RUN_DIR/mounted.list"
n=0
for dir in $CHECKPOINT_DIRS; do
    n=$((n + 1))
    empty=$RUN_DIR/empty-checkpoint-$n
    rm -rf "$empty" && mkdir -p "$empty"
    if [ ! -d "$dir" ]; then
        mkdir -p "$dir" && echo "$dir" >> "$BRIDGE_HOME/state/created-dirs"
    fi
    mount -o bind "$empty" "$dir" || fail "cannot bind-mount $dir" 6
    echo "$dir" >> "$RUN_DIR/mounted.list"
done
for pair in $FILE_MOUNTS; do
    src=${pair%%:*}
    dst=${pair#*:}
    mount -o bind "$src" "$dst" || fail "cannot bind-mount $dst" 6
    echo "$dst" >> "$RUN_DIR/mounted.list"
done

sh "$RUNTIME/restart-ui.sh" "$LIVETV_APP" "$UI_EXE"

need_ready=
[ "$(foreground_app)" = "$LIVETV_APP" ] && need_ready=1
i=0
while :; do
    health=$(api /health)
    case "$health" in *'"loaded":true'*)
        if [ -z "$need_ready" ]; then break; fi
        case "$health" in *'"ready":true'*) break ;; esac
    esac
    i=$((i + 1))
    [ "$i" -ge "$HEALTH_TIMEOUT" ] && fail "the patched Live TV UI did not come up within ${HEALTH_TIMEOUT}s" 7
    sleep 1
done

case "$health" in
    *'"ready":false'*|*"\"count\":$EXPECTED_COUNT}"*) ;;
    *) say "warning: Live TV reports a different channel count than expected ($EXPECTED_COUNT): $health" ;;
esac
touch "$RUN_DIR/active"
say "active: adapter $ADAPTER ($SUPPORT)"
