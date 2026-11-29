# Installation guide

## Requirements

* Rooted LG webOS TV with the [webOS Homebrew Channel](https://github.com/webosbrew/webos-homebrew-channel)
  (provides SSH and the `/var/lib/webosbrew/init.d` startup hooks). See [cani.rootmy.tv](https://cani.rootmy.tv).
* SSH access as `root`. Set up key authentication; do not leave the default password in place.
* A working broadcast channel list (cable, antenna or satellite): the internet channels are attached to it.
* Free storage: < 1 MB. RAM: about 45 MB while an internet channel plays.

## 1. Check compatibility (read-only)

```sh
cd /tmp
curl -fsSL -o iptv-bridge.tar.gz https://github.com/itsheaven-dev/webos-livetv-iptv/releases/latest/download/webos-livetv-iptv.tar.gz
tar xzf iptv-bridge.tar.gz && cd webos-livetv-iptv
sh diagnose.sh
```

Look at `Support level`:

* `tested`: install normally
* `experimental`: the adapter matches but this firmware was never verified; install with `--experimental` only if
  you are comfortable with `rollback.sh`
* `unsupported`: stop here; please open a **Device report** issue with the report

## 2. Install

```sh
sh install.sh                                    # empty channel list
sh install.sh --channels my-playlist.m3u          # import right away
```

What happens:

1. compatibility check and a dry run of all patches (no changes yet)
2. an existing installation is moved aside as `iptv-bridge.previous-<date>`; channels and settings are carried over
3. files are copied to `/var/lib/webosbrew/iptv-bridge`
4. the current number of broadcast channels is recorded as a baseline
5. the startup hook `/var/lib/webosbrew/init.d/79-iptv-bridge` is created
6. the proxy and the Live TV overlay are started and a health check must pass within 40 s

If any step fails, the installer removes the hook and the overlay and restores the previous installation (or the
stock UI).

## 3. Add channels

```sh
B=/var/lib/webosbrew/iptv-bridge/bin/iptv-bridge
$B import https://example.com/playlist.m3u       # merge
$B import my.m3u --replace --start 900           # replace the list, number from 900
$B list
$B restart
```

Numbers are assigned from `numberingStart` (default 800) and skip every number used by a broadcast channel.
Existing internet channels keep their numbers when you import again.

## Configuration

`/var/lib/webosbrew/iptv-bridge/config.json` (all keys optional):

| Key | Default | Meaning |
|---|---|---|
| `port` | 18090 | local proxy port (127.0.0.1 only) |
| `numberingStart` | 800 | first number for imported channels |
| `maxBandwidth` | 3600000 | highest variant bit rate to pick (720p class); 6600000 ≈ 1080p, more for 4K |
| `cacheMB` | 10 | segment cache limit |
| `rssSoftMB` / `rssHardMB` | 48 / 110 | proxy restarts when idle above the soft limit, at once above the hard limit |
| `window`, `holdback`, `prefetchAhead` | 3, 1, 2 | live window, hidden live-edge segments, segments fetched ahead |
| `hedgeMs` | [] | start a parallel request when a download takes longer than this (number or up to 3 numbers); off by default |
| `paceKbps` | 12000 | per-download rate limit after a 1 MB burst, in kbit/s; 0 = unlimited |
| `maxSockets` | 2 | parallel connections per upstream host |
| `idleSocketMs` | 20000 | close kept-alive connections to hosts that were not used for this long |
| `zapSettleMs` | 8000 | neighbouring channels are warmed up only after the viewer stays on a channel this long |
| `prewarmIntervalMs` | 15000 | start-up variant lookups run one channel per interval, only while nothing plays |
| `debug` | false | enables the test hook used by `test/device/zap-test.sh` |

Invalid values fall back to their defaults and are listed by `iptv-bridge detect`. A channel entry in
`channels.json` may override `maxBandwidth`. Run `iptv-bridge restart` after changes (it restarts the proxy too).

## Updating

```sh
sh /var/lib/webosbrew/iptv-bridge/update.sh https://github.com/itsheaven-dev/webos-livetv-iptv/releases/latest/download/webos-livetv-iptv.tar.gz
```

Downloads must use https and are verified against the published `<url>.sha256` before anything runs. The update
runs the normal installer, keeps `channels.json`, `config.json` and `state/`, and restores the previous version
automatically if the new one does not start.

## Uninstalling

```sh
sh /var/lib/webosbrew/iptv-bridge/uninstall.sh           # keeps a copy of channels.json
sh /var/lib/webosbrew/iptv-bridge/uninstall.sh --purge   # removes everything
```

## Emergency rollback

```sh
sh /var/lib/webosbrew/iptv-bridge/rollback.sh             # stock Live TV now, bridge disabled at boot
sh /var/lib/webosbrew/iptv-bridge/rollback.sh --previous  # go back to the release before the last update
```

`rollback.sh` needs neither node nor a healthy installation. As a last resort, delete
`/var/lib/webosbrew/init.d/79-iptv-bridge` and reboot: nothing of the bridge survives a reboot without that hook.

## After a channel rescan

If the broadcast list shrinks by more than 10 %, the overlay does not start (the tuner may still be rebuilding the
list). When the new list is intended, accept it with `iptv-bridge baseline` and `iptv-bridge restart`.

## On-device test

```sh
echo '{"debug": true}' > /var/lib/webosbrew/iptv-bridge/config.json
/var/lib/webosbrew/iptv-bridge/bin/iptv-bridge restart
# open Live TV, then:
sh /var/lib/webosbrew/iptv-bridge/test/device/zap-test.sh 15
```

Remove `debug` afterwards. (`test/` is not part of the release archive; copy it from the repository.)
