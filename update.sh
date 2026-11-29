#!/bin/sh
# Updates to another release, keeping channels and settings. Rolls back automatically on failure.
#   sh update.sh https://.../webos-livetv-iptv.tar.gz [--experimental]   verifies <url>.sha256
#   sh update.sh ./webos-livetv-iptv.tar.gz [--experimental]             local file you checked yourself
. "$(dirname "$0")/scripts/lib/common.sh"
require_root

source=${1:-}
[ -n "$source" ] || die "usage: update.sh <release.tar.gz | https URL> [--experimental]"
shift

work=$RUN_DIR/update
rm -rf "$work"
mkdir -p "$work"
case "$source" in
    https://*)
        curl -fsSL -o "$work/release.tar.gz" "$source" || die "download failed: $source"
        curl -fsSL -o "$work/release.sha256" "$source.sha256" || die "checksum file $source.sha256 not found"
        expected=$(cut -d' ' -f1 "$work/release.sha256")
        actual=$(sha256sum "$work/release.tar.gz" | cut -d' ' -f1)
        [ -n "$expected" ] && [ "$expected" = "$actual" ] || die "checksum mismatch, not installing"
        source=$work/release.tar.gz ;;
    http://*) die "refusing to install over plain http" ;;
esac
[ -f "$source" ] || die "no such file: $source"
tar -xzf "$source" -C "$work" || die "cannot extract $source"
installer=$(find "$work" -maxdepth 2 -name install.sh | head -n 1)
[ -n "$installer" ] || die "install.sh not found in $source"
sh "$installer" "$@"
status=$?
rm -rf "$work"
exit $status
