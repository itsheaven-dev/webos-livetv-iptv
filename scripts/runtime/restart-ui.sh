#!/bin/sh
# Restarts the Live TV UI process so it reloads its QML; relaunches Live TV if it was in front.
# usage: restart-ui.sh <liveTvAppId> <uiExecutable>
. "$(dirname "$0")/../lib/common.sh"

app=$1
exe=$2
[ -n "$app" ] && [ -n "$exe" ] || die "usage: restart-ui.sh <liveTvAppId> <uiExecutable>"

relaunch=
[ "$(foreground_app)" = "$app" ] && relaunch=1
[ -n "$relaunch" ] && with_timeout 4 luna-send -n 1 luna://com.webos.applicationManager/closeByAppId "{\"id\":\"$app\"}" > /dev/null 2>&1
sleep 1
for proc in /proc/[0-9]*; do
    if [ "$(readlink "$proc/exe" 2> /dev/null)" = "$exe" ]; then
        kill -TERM "${proc#/proc/}" 2> /dev/null
    fi
done
sleep 2
[ -n "$relaunch" ] && with_timeout 4 luna-send -n 1 luna://com.webos.applicationManager/launch "{\"id\":\"$app\"}" > /dev/null 2>&1
exit 0
