# Security policy

## Reporting

Please report vulnerabilities privately through **GitHub Security Advisories** ("Report a vulnerability" on the
Security tab). Do not open public issues for security problems. Expect a first answer within a week.

## Scope and design

* The proxy binds to `127.0.0.1` only, rejects requests whose `Host` is not `127.0.0.1`/`localhost`
  (DNS rebinding) and proxies only URLs it has itself issued in a rewritten playlist.
* `update.sh` downloads over https only and verifies the release's published sha256 before running anything.
* The test hook `/cmd` is disabled unless `"debug": true` is set.
* The bridge runs as root because the Homebrew Channel hooks do; it writes only below
  `/var/lib/webosbrew/iptv-bridge`, `/var/lib/webosbrew/init.d/79-iptv-bridge` and `/tmp/iptv-bridge`, and
  bind-mounts files over the stock Live TV QML.
* Upstream TLS is verified against the TV's system CA bundle.
* Rooted TVs expose SSH/telnet: use key-based SSH and keep the TV on a trusted network.

## Supported versions

Only the latest release receives fixes.
