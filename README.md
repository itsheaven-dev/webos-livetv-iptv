# webOS Live TV IPTV

<p align="center">
  <img src="docs/assets/banner.svg" alt="Internet channels listed next to broadcast channels in the LG Live TV app (illustration)" width="100%">
</p>

<p align="center">
  <a href="https://github.com/itsheaven-dev/webos-livetv-iptv/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/itsheaven-dev/webos-livetv-iptv/actions/workflows/ci.yml/badge.svg"></a>
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-blue.svg"></a>
  <a href="https://github.com/itsheaven-dev/webos-livetv-iptv/releases/latest"><img alt="Release" src="https://img.shields.io/github/v/release/itsheaven-dev/webos-livetv-iptv"></a>
</p>

Adds HLS internet channels to the built-in Live TV app on rooted LG webOS TVs. They sit after your cable,
antenna or satellite channels, you switch to them with CH+/CH−, the normal channel banner shows up, and the TV's
own hardware decoder plays them.

> [!IMPORTANT]
> Needs root and the [webOS Homebrew Channel](https://github.com/webosbrew/webos-homebrew-channel).
> Only one TV model has been verified so far, see [compatibility](docs/compatibility.md).

## Features

* Internet channels in the stock Live TV app instead of a separate player
  * CH+ on the last broadcast channel goes to the first internet channel, and back out the same way
  * leaving the internet block brings back the broadcast channel you came from
* M3U/M3U8 import with automatic numbering that never reuses a broadcast channel number
  * `tvg-chno` is used when that number is free, `tvg-logo` and `group-title` are kept
* Playback through QtMultimedia → uMediaServer → LG media pipeline (hardware decoding)
* A small HLS proxy on 127.0.0.1 that works around the slow network stack of older webOS
  * keep-alive HTTPS with the system CA bundle, a second request when a download stalls
  * one fixed variant per channel, the newest segment held back and fetched ahead
  * drops to a lower variant on the next tune if a source can't keep up
  * refreshes only the playlists of neighbouring channels, never their video
  * fixed memory budget, restarts itself when idle if it grows past it
* Nothing permanent is changed on the TV
  * no writes to firmware partitions or the TV's channel database
  * the stock Live TV files are patched in RAM and bind-mounted, a reboot without the startup hook is stock
  * unknown firmware is refused, a failed start-up check rolls back on its own

## How it works

<p align="center"><img src="docs/assets/architecture.svg" alt="Architecture diagram" width="100%"></p>

1. On boot the Homebrew Channel runs `init.d/79-iptv-bridge`.
2. The runtime looks at the TV, picks an adapter for its webOS generation and inserts a few lines into the stock
   Live TV QML. Each insertion point has to be found exactly once, otherwise nothing is patched.
3. The patched files are bind-mounted over the originals and the Live TV UI is restarted.
4. `IptvBridge.qml` adds the internet channels to the Live TV channel model and plays them from the local proxy:

More: [architecture](docs/architecture.md), [proxy and HTTP API](docs/proxy.md).

## Compatibility

| Status | Devices |
|---|---|
| Tested | LG 49LK5730PVC (2018), webOS TV Lite 4.4.3, firmware 05.50.70, DVB-C |
| Experimental | other webOS 4.x TVs where the `webos4-inputcommon` insertion points match (`--experimental`) |
| Untested | webOS 1.x–3.x, 5.x, 6.x, webOS 22 and newer: no adapter yet |
| Unsupported | TVs without root, or firmware no adapter matches (the installer exits without changes) |

Details and how to report your TV: [docs/compatibility.md](docs/compatibility.md)

## Installation

SSH into the TV as root (Homebrew Channel → Settings → SSH):

```sh
cd /tmp
curl -fsSL -o iptv-bridge.tar.gz https://github.com/itsheaven-dev/webos-livetv-iptv/releases/latest/download/webos-livetv-iptv.tar.gz
tar xzf iptv-bridge.tar.gz && cd webos-livetv-iptv
sh diagnose.sh                                    # read-only check
sh install.sh --channels examples/official-news.m3u
```

Or download the archive from [Releases](https://github.com/itsheaven-dev/webos-livetv-iptv/releases/latest),
copy it with `scp` and run `sh install.sh` on the TV. The installer does nothing until the compatibility check
passes. Full guide: [docs/installation.md](docs/installation.md)

## Usage

```sh
B=/var/lib/webosbrew/iptv-bridge/bin/iptv-bridge
$B import https://example.com/playlist.m3u   # or a file; --replace, --start 900
$B list
$B remove 803
$B restart                                   # apply changes
$B status
```

Open Live TV, go to your last broadcast channel and press CH+.

> [!NOTE]
> Use your own legal sources. The only list included is a short example of free streams published by the
> broadcasters themselves.

## Update, remove, roll back

| Task | Command |
|---|---|
| Update (keeps channels and settings) | `sh update.sh <release URL or .tar.gz>` |
| Uninstall (keeps a copy of the channel list unless `--purge`) | `sh /var/lib/webosbrew/iptv-bridge/uninstall.sh` |
| Emergency rollback, works without node | `sh /var/lib/webosbrew/iptv-bridge/rollback.sh` |
| Previous release | `sh /var/lib/webosbrew/iptv-bridge/rollback.sh --previous` |
| Diagnostics report (URLs masked) | `sh /var/lib/webosbrew/iptv-bridge/diagnose.sh` |

## Feature status

| Feature | Status |
|---|---|
| CH+/CH− between broadcast and internet channels | ✅ verified |
| Back to the broadcast channel when leaving the internet block | ✅ verified |
| M3U import, conflict-free numbering | ✅ unit tests, reads the TV's channel numbers |
| Number entry, Magic Remote | ⚠️ same code path as CH+/CH−, not verified yet |
| Channel logos | ⚠️ passed to the Live TV channel row, not verified on screen |
| Antenna / satellite line-ups | ⚠️ supported in code, verified with cable only |
| 1080p / 4K | ⚠️ set `maxBandwidth`; 720p is the tested default |
| EPG / XMLTV | ❌ not implemented ([roadmap](CONTRIBUTING.md#roadmap)) |
| Separate audio renditions (`EXT-X-MEDIA TYPE=AUDIO`) | ❌ did not play on the webOS 4 pipeline in our tests |

## Numbers from the tested TV

| | Stream URL given to the player directly | Through the proxy |
|---|---|---|
| CH+ to playback (720p) | 17–35 s | 2.5–6 s |
| 1080p test channel | 26 s, 7.7 s stall | 3.2 s, no stall in 40 s |
| Proxy memory while playing | n/a | 30–45 MB RSS |

The slow start was not a decoding problem. One kept-alive connection did 10–12 Mbit/s, but about one in three
new HTTPS connections lost 2–7 s. How this was measured: [docs/compatibility.md](docs/compatibility.md#measurements).

## Contributing

Adapters for other webOS versions help the most, see [docs/adapters.md](docs/adapters.md) and
[CONTRIBUTING.md](CONTRIBUTING.md). Security reports: [SECURITY.md](SECURITY.md).

## License

MIT. The repository contains no LG firmware files; the stock Live TV QML is patched on the TV at run time.
LG, webOS and Magic Remote are trademarks of LG Electronics. This project is not affiliated with LG.
