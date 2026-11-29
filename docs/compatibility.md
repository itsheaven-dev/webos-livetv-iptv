# Compatibility

The bridge only claims what has been run on real hardware. Everything else is labelled accordingly.

| Status | Meaning |
|---|---|
| **Tested** | Installed and used on a real TV; stock Live TV file hashes are recorded in the adapter (`testedStock`). |
| **Experimental** | An adapter's anchors match the stock files, but the exact firmware was never verified. Needs `--experimental`. |
| **Untested** | No adapter exists for this generation yet. The installer exits without changes. |
| **Unsupported** | Known not to work (for example: no root access). |

## Device matrix

| webOS | Years | Live TV UI | Status | Notes |
|---|---|---|---|---|
| 1.x – 3.x | 2014 – 2017 | unknown | Untested | No adapter. Reports from `diagnose.sh` welcome. |
| 4.x (incl. "webOS TV Lite" 4.4) | 2018 – 2019 | `com.webos.app.inputcommon` QML | **Tested** on one model, Experimental elsewhere | Adapter `webos4-inputcommon`. |
| 5.x – 6.x | 2020 – 2021 | unknown | Untested | No adapter. |
| webOS 22 – 26 | 2022 – 2026 | unknown | Untested | No adapter; root depends on available exploits. |
| any | | | Unsupported | Without root / Homebrew Channel. |

### Tested devices

| Model | webOS | Firmware | CPU | Broadcast | Result |
|---|---|---|---|---|---|
| LG 49LK5730PVC | webOS TV Lite 4.4.3 (API 4.1.0) | 05.50.70 | armv7, 4 cores, 650 MB RAM | DVB-C | CH+/CH− zapping across 36 channels, playback, return to cable, survives reboot (pre-release build with identical patches and proxy design). v0.1.0: detection, patching of the real stock files, node 0.12 run and proxy verified on the TV. |

Use `sh diagnose.sh` and the **Device report** issue template to add a device. Please include the
`Support level` line and the stock file hashes printed by the installer.

## What the installer checks

`src/core/detect.js` collects, without changing anything:

* model, firmware, SDK version (`luna://com.webos.service.tv.systemproperty/getSystemInfo`)
* webOS name, release and API version (`/var/run/nyx/os_info.json`)
* CPU architecture, kernel, node version, total RAM, root
* presence of the Live TV QML, the QtMultimedia umedia plugin, uMediaServer, the media pipeline,
  the Homebrew Channel hook directory and the system CA bundle
* for each adapter: whether every patch anchor occurs exactly once in the stock files and whether the stock
  files are already covered by somebody else's bind mount

The result is **tested** only when the stock file hashes match a tested device.

## Known limitations

* HLS with separate audio renditions (`#EXT-X-MEDIA:TYPE=AUDIO`) did not start in the webOS 4 pipeline in our
  tests. Use streams with muxed audio.
* Some sources are flaky on the LG demuxer even after the TS clean-up (one FAST channel started only in about
  half of the attempts). The proxy cannot fix the source.
* Channels are not part of the TV's own channel database, so the stock channel editor, favourites, recording and
  EPG do not know them.

## Measurements

All numbers come from the tested TV on Wi-Fi (2.4 GHz, −39 dBm), with the player log written by `IptvBridge.qml`
and the proxy log:

* **Network**: RTT to the CDN edge 88 ms; one kept-alive HTTPS connection 10–12 Mbit/s; 4 of 12 new connections to
  one CDN host needed 2–3 s extra (lost SYN / slow TLS), single segments occasionally took 20–100 s on a fresh
  connection.
* **Decoding**: the CPU stayed ~85 % idle during playback; QtMultimedia uses the `umedia` plugin, i.e. the
  hardware pipeline.
* **Before** (stream URL given directly to the player): 17–35 s from zap to playback, stalls of 2–8 s.
* **After** (through the proxy, 720p): 2.5–6 s typical, 23 of 26 test channels without a single stall in the
  observation window.
* **Memory**: proxy RSS 30–45 MB while playing. Two leaks found during development and fixed: a per-connection
  X509 store in node 0.12 and fragmenting segment buffers in glibc.

Reproduce with `test/device/zap-test.sh` (see [installation.md](installation.md#on-device-test)).
