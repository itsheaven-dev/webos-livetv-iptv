# Contributing

Thanks for helping! The most valuable contributions are **device reports** and **adapters** for other webOS
generations.

## Ground rules

* Never commit LG firmware files (QML, binaries, channel lists). Adapters contain only anchors and our own insertions.
* No credentials, personal data, IP addresses or channel URLs from paid/pirated services. Example playlists may only
  contain streams published for free by the broadcaster itself.
* Do not claim compatibility you have not verified. New hardware starts as **experimental**.
* Code that runs on the TV (`src/`, `adapters/`) must stay **ES5** (node 0.12). Shell scripts must run in **busybox sh**.

## Development

```sh
npm install
npm run check        # eslint + unit tests
sh tools/package.sh v0.0.0-dev
```

Run on a TV:

```sh
scp dist/webos-livetv-iptv.tar.gz root@<tv>:/tmp/
ssh root@<tv> 'cd /tmp && tar xzf webos-livetv-iptv.tar.gz && cd webos-livetv-iptv && sh diagnose.sh'
```

## Pull requests

* one topic per PR, with a short description of what was tested and on which TV
* add or update unit tests for proxy, patcher, numbering or parser changes
* update `CHANGELOG.md` under "Unreleased"

## Device reports

Use the **Device report** issue template and attach the output of `sh diagnose.sh` (stream URLs are masked; still
review it before posting).

## Roadmap

* adapters for webOS 3.x, 5.x/6.x and webOS 22+
* EPG from XMLTV (needs a way to feed the Live TV programme guide)
* verified number entry and Magic Remote paths
* optional per-channel quality profiles based on measured throughput
