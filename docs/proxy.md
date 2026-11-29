# Local HLS proxy

`src/proxy/server.js` listens on `127.0.0.1` only. The Live TV player gets
`http://127.0.0.1:<port>/c/<key>/index.m3u8` instead of the upstream URL.

## Why

On the tested webOS 4 TV the LG HLS client opened many new HTTPS connections, and new connections were the weak
spot of the network path (lost SYNs, slow TLS on the ARM CPU, occasional stalled transfers). The proxy turns that
into a few kept-alive connections and gives the player a buffer of already downloaded segments.

## Pipeline per channel

1. **Variant**: the master playlist is fetched once (cached 10 min); the highest variant not above `maxBandwidth`
   is used for the whole session. If segment downloads stay below 1.3× real time for three segments, the next tune
   uses the next lower variant.
2. **Media playlist**: rewritten for the player
   * only the last `window` segments are exposed; the newest `holdback` segment is hidden and prefetched
   * `EXT-X-MEDIA-SEQUENCE` / `EXT-X-DISCONTINUITY-SEQUENCE` are adjusted; the active `EXT-X-KEY`/`EXT-X-MAP` is kept
   * redundant `#EXT-X-KEY:METHOD=NONE` lines and long `EXTINF` titles are removed
   * segment and key URIs are rewritten to `/s?u=…`; only URIs issued this way are proxied
3. **Segments**: one download at a time into a bounded cache, paced to `paceKbps` after the first megabyte; a failed
   download is retried once, and with `hedgeMs` set a slow one also gets a parallel attempt (first success wins).
   MPEG-TS segments are normalised (DVB SI tables removed, PAT/PMT first).
   A served segment is kept for `servedKeepMs` (the LG pipeline asks twice), then freed.
4. **Zapping**: switching channels or `/stop` aborts every download of the previous channel and frees its cache.
   Neighbouring channels (`CH+`/`CH−`) only get their playlists refreshed every 3 s.

## Connections and the home router

Some consumer routers drop Wi-Fi for every client for about a minute when one device opens many new connections to
many different hosts in a short time. A steady 40 Mbit/s download did not trigger it on the tested network; the
bridge's own bursts did: start-up variant lookups for all channels, and neighbour warm-ups while flipping through
channels. So by default:

* start-up variant lookups run one channel every `prewarmIntervalMs` (15 s), and only while nothing plays
* neighbours are warmed up only after the viewer has stayed `zapSettleMs` (8 s) on a channel
* at most `maxSockets` (2) connections per host; kept-alive connections to hosts unused for `idleSocketMs` are closed
* no parallel duplicate downloads unless `hedgeMs` is set, and downloads are paced to `paceKbps`

On a router without this problem, `"zapSettleMs": 0, "prewarmIntervalMs": 200, "hedgeMs": [2500], "paceKbps": 0`
restores the more aggressive 0.1.0 behaviour (slightly faster first zaps).

## Memory

* no chunk list + concat copy: bodies are written into one buffer of `Content-Length`
* one shared TLS context with the system CA bundle (node 0.12 would otherwise build a new X509 store per connection)
* `MALLOC_MMAP_THRESHOLD_` keeps segment buffers on `mmap`, so freed memory returns to the system immediately
* explicit GC after zaps; watchdog: restart when idle above `rssSoftMB`, at once above `rssHardMB`

## HTTP API (127.0.0.1)

| Path | Use |
|---|---|
| `GET /c/<key>/index.m3u8` | media playlist for the player |
| `GET /s?u=<url>` | segment or key previously issued in a playlist |
| `GET /channels` | channel list for `IptvBridge.qml` (`{debug, channels[]}`) |
| `GET /stop` | player left the internet block: abort downloads, free memory |
| `GET /health`, `/health/loaded`, `/health/ready?count=N`, `/health/reset` | start-up health check |
| `GET /log?e=<json>` | player event log (`/tmp/iptv-bridge/player.log`, size-capped) |
| `GET /status` | memory, cache and connection statistics |
| `GET /cmd` | test hook, only with `"debug": true` |

## Logs

`/tmp/iptv-bridge/proxy.log` (JSON lines, 512 KB rotation), `player.log`, `proxy.out` (supervisor),
`startup.log` (boot).
