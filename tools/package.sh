#!/bin/sh
# Builds dist/webos-livetv-iptv.tar.gz (what gets copied to the TV) and release notes for a tag.
# usage: tools/package.sh v0.1.0
set -eu
cd "$(dirname "$0")/.."
tag=${1:?usage: tools/package.sh <tag>}
version=${tag#v}
name=webos-livetv-iptv

rm -rf dist
mkdir -p "dist/$name"
cp -R src adapters scripts bin examples install.sh uninstall.sh update.sh rollback.sh diagnose.sh \
    LICENSE README.md CHANGELOG.md "dist/$name/"
chmod 755 "dist/$name"/*.sh "dist/$name/bin/iptv-bridge" "dist/$name"/scripts/runtime/*.sh
tar -C dist -czf "dist/$name.tar.gz" "$name"
(cd dist && sha256sum "$name.tar.gz" > "$name.tar.gz.sha256")

awk -v v="$version" '
    $0 ~ "^## \\[" v "\\]" { on = 1; next }
    on && /^## \[/ { exit }
    on { print }
' CHANGELOG.md > dist/RELEASE_NOTES.md
echo "built dist/$name.tar.gz"
