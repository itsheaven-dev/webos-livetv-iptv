# Troubleshooting

Always start with `sh /var/lib/webosbrew/iptv-bridge/diagnose.sh`.

| Symptom | Check / fix |
|---|---|
| Internet channels missing after boot | `cat /tmp/iptv-bridge/startup.log`. "broadcast list shrank": run `iptv-bridge baseline` after a rescan. "not supported": firmware changed, see compatibility. |
| `CH+` from the last broadcast channel does nothing | `iptv-bridge list` must not be empty; `iptv-bridge status` must show the proxy. |
| A channel never starts | `tail /tmp/iptv-bridge/proxy.log`: `pl_err` = source down or geo-blocked; no `/s` requests = the pipeline rejected the stream (separate audio renditions, unusual TS). |
| Stutter | lower `maxBandwidth` in `config.json`, or per channel in `channels.json`; check Wi-Fi. |
| Wi-Fi drops for every device in the home while watching | the router cannot cope with bursts of new connections. Keep the 0.1.1 defaults (see [proxy.md](proxy.md#connections-and-the-home-router)), raise `zapSettleMs`, or use a network cable. `dmesg \| grep -i "beacon lost"` on the TV confirms it. |
| A channel plays a "not available in your country" slate | the source is geo-blocked for your IP (for example Pluto TV outside its markets). The proxy cannot tell a slate from a programme; replace the channel with another source. |
| TV low on memory | `iptv-bridge status`; LG preloads apps such as video services in the background, which costs far more RAM than the bridge. |
| Live TV UI broken | `sh /var/lib/webosbrew/iptv-bridge/rollback.sh`, then report with `diagnose.sh`. |
