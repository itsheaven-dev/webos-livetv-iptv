# Architecture

```
webos-livetv-iptv/
├── src/
│   ├── core/       detection, patcher, channel model, M3U import, CLI      (ES5, runs on the TV)
│   ├── proxy/      local HLS accelerator                                    (ES5, runs on the TV)
│   └── qml/        IptvBridge.qml, loaded into the Live TV window
├── adapters/       one directory per Live TV implementation (webOS generation)
├── scripts/        busybox sh runtime: start, stop, restart-ui, proxy supervisor, boot hook
├── bin/            iptv-bridge command line
├── install.sh  uninstall.sh  update.sh  rollback.sh  diagnose.sh
├── test/           unit tests (CI) and test/device/ on-TV playback test
└── docs/
```

All JavaScript that runs on the TV is **ES5** because webOS 3/4 ship node 0.12. ESLint enforces it.

## Start-up sequence

```
init.d/79-iptv-bridge ─► scripts/runtime/boot.sh ─► start.sh
   1. stop.sh --keep-proxy --no-restart       remove an old overlay, if any
   2. cli.js prepare <run>/qml                detect, select adapter, verify broadcast list,
                                              validate channels.json, patch stock QML in memory,
                                              write patched files + plan.sh
   3. proxy-run.sh (supervisor) ─► src/proxy/server.js
   4. bind-mount empty dir over the CRIU checkpoint dirs, patched files over the stock ones
   5. restart-ui.sh                           restart the Live TV UI process
   6. health check: MainView pings /health/loaded, IptvBridge.qml reports /health/ready
      failure ─► stop.sh (unmount, stock UI)
```

## Adapters

An adapter describes one Live TV implementation: which files to patch, the anchors and insertions, the UI process,
the CRIU checkpoint directories, how to read broadcast channel numbers, and the stock file hashes of tested
devices. The patcher refuses unless **every** anchor occurs exactly once. See [adapters.md](adapters.md).

## QML integration (webos4-inputcommon)

| Stock file | Insertion | Purpose |
|---|---|---|
| `MainView.qml` | `Loader` for `IptvBridge.qml`, health ping, stop on deactivate | hosts the controller in the Live TV window |
| `Model/ChannelChanger.qml` | early hook before the stock channel change | hands CH+/CH−/number changes to the controller |
| `Model/LiveTVChannelModel.qml` | `addInternetChannels()` | clones a broadcast row per internet channel |

`IptvBridge.qml` keeps the stock UI in charge: it updates `currentChannelValue`, asks the stock channel changer for
the zapping banner, stops the broadcast video, plays the stream with `QtMultimedia.MediaPlayer` (which on webOS
uses the `umedia` plugin → uMediaServer → hardware pipeline) and restores the broadcast channel when you leave the
internet block.

## Proxy

See [proxy.md](proxy.md).

## Files on the TV

| Path | Content |
|---|---|
| `/var/lib/webosbrew/iptv-bridge/` | code, `channels.json`, `config.json`, `state/broadcast-baseline.json` |
| `/var/lib/webosbrew/init.d/79-iptv-bridge` | startup hook |
| `/tmp/iptv-bridge/` | patched QML, `plan.sh`, `mounted.list`, logs (RAM, gone after reboot) |
