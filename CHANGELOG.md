# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [Semantic Versioning](https://semver.org/).

## [0.1.1] - 2026-11-29

### Fixed
- Wi-Fi of the whole home network dropping for about a minute while watching. The cause was bursts of new
  connections to many hosts, which some routers do not survive: variant lookups for every channel right after the
  proxy started, and neighbour warm-ups while flipping through channels.

### Changed
- Start-up variant lookups run one channel every 15 s and only while nothing plays (`prewarmIntervalMs`).
- Neighbour warm-up waits until the viewer stays on a channel for 8 s (`zapSettleMs`).
- At most 2 connections per host (`maxSockets`); idle kept-alive connections are closed after 20 s (`idleSocketMs`).
- Parallel duplicate downloads are off by default (`hedgeMs: []`); a failed download is still retried once.
- Segment downloads are paced to 12 Mbit/s after the first megabyte (`paceKbps`, 0 = off).

### Docs
- Troubleshooting entries for router Wi-Fi drops and geo-blocked sources that play a slate.

## [0.1.0] - 2026-11-29

First public release.

### Added
- Internet (HLS) channels inside the stock Live TV app via run-time patching of the Live TV QML (bind mounts, no
  firmware or channel database writes).
- Adapter `webos4-inputcommon` for webOS 4.x Live TV; tested on LG 49LK5730PVC, webOS TV Lite 4.4.3, firmware 05.50.70.
- Device detection (model, firmware, webOS release and API, CPU, root, Live TV structure, media stack) with
  tested / experimental / unsupported verdicts.
- Local HLS proxy: kept-alive HTTPS with the system CA bundle, hedged requests, fixed variant selection with
  step-down, live-edge hold-back, bounded prefetch cache, neighbour playlist warm-up, MPEG-TS clean-up for the LG
  demuxer, memory watchdog.
- M3U/M3U8 import with conflict-free numbering, logos and groups.
- `install.sh`, `update.sh`, `uninstall.sh`, `rollback.sh`, `diagnose.sh` and the `iptv-bridge` CLI.
- Unit tests, on-device zap test, CI (lint, tests on node 20/22/24, shellcheck, busybox syntax check).
- Release archives with a published sha256; `update.sh` verifies it and refuses plain http.

### Security
- Proxy accepts only `127.0.0.1`/`localhost` Host headers, proxies only URLs it issued itself and uses
  prototype-free lookup tables; the test hook is off unless `"debug": true`.

### Known limitations
- Only one TV model verified; other webOS generations have no adapter yet.
- No EPG; HLS with separate audio renditions did not play on the webOS 4 pipeline in our tests.
