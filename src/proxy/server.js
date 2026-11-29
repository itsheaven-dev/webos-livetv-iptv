'use strict';
// Local HLS proxy for the LG Live TV player (ES5, node 0.12+). See docs/proxy.md.
// Player -> http://127.0.0.1:<port>/c/<key>/index.m3u8 -> upstream
var http = require('http'), url = require('url'), fs = require('fs'), path = require('path');
var config = require('../core/config');
var playlist = require('./playlist');
var ts = require('./ts');
var httpClient = require('./http-client');
var segmentCache = require('./segment-cache');

var parsedConfig = config.parseConfig(config.readJson(path.join(config.HOME, 'config.json'), {}));
var cfg = parsedConfig.config;
var RUN = config.RUN_DIR;
var LOG_FILE = path.join(RUN, 'proxy.log'), PLAYER_LOG = path.join(RUN, 'player.log');
var LOG_MAX = 512 * 1024;
var USER_AGENT = 'Mozilla/5.0 (Web0S; Linux/SmartTV) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/79.0 Safari/537.36';
var VARIANT_TTL = 600000, WARM_AGE = 4000, ACTIVE_IDLE = 20000, ISSUED_TTL = 600000;
var SLOW_RATIO = 1.3, SLOW_STREAK = 3; // download speed / real time below which a channel is stepped down

try { fs.mkdirSync(RUN); } catch (e) { /* exists */ }

function appendCapped(file, line) {
  try {
    var st = fs.statSync(file);
    if (st.size > LOG_MAX) fs.renameSync(file, file + '.1');
  } catch (e) { /* first write */ }
  try { fs.appendFileSync(file, line + '\n'); } catch (e) { /* logging must never break playback */ }
}
function log(o) { o.t = Date.now(); appendCapped(LOG_FILE, JSON.stringify(o)); }

var caCount = httpClient.installSystemCa();
var client = httpClient.createClient({ userAgent: USER_AGENT, log: log, maxSockets: cfg.maxSockets, paceBps: cfg.paceKbps * 125 });

// Lookup tables keyed by request data never inherit from Object.prototype ("constructor", "__proto__").
function dict() { return Object.create(null); }

// ---- channels ----
var channels = dict(), order = [];
function loadChannels() {
  var list = config.readJson(config.CHANNELS_FILE, []), next = dict(), nextOrder = [];
  if (Array.isArray(list)) list.forEach(function (c) { if (c && c.key && c.upstream) { next[c.key] = c; nextOrder.push(c.key); } });
  channels = next;
  order = nextOrder;
}
loadChannels();

// ---- state ----
var activeKey = null, activeAt = 0, zapAt = 0;
var variants = dict();      // key -> { list, chosen, at, cap }
var stepDown = dict();      // key -> bandwidth cap learned from slow downloads (applied at the next tune)
var slowStreak = dict();
var warm = dict();          // key -> { at, text, url }
var warming = dict();       // key -> true while a neighbour refresh is in flight
var playlistCache = dict(); // key -> { at, body }
var issued = dict();        // upstream URL -> time it was handed to the player (only these are proxied)
var segmentInfo = dict();   // upstream URL -> { duration, key, encrypted }
var served = dict();        // upstream URL -> time served to the player
var health = { loaded: false, ready: false, count: 0 };
var restartPending = false, gcPending = false, pendingCmd = null;

var cache = segmentCache.createSegmentCache({
  limitBytes: cfg.cacheMB * 1024 * 1024,
  ttlMs: 60000,
  concurrency: 1,
  download: function (u, cb) { return client.hedgedFetch(u, cfg.hedgeMs, cb); },
  transform: function (buf, u) { var info = segmentInfo[u]; return info && info.encrypted ? buf : ts.normalizeSegment(buf); },
  onStored: function (u, entry) { observeSpeed(u, entry); }
});

function gcSoon() {
  if (!global.gc || gcPending) return;
  gcPending = true;
  setTimeout(function () { gcPending = false; global.gc(); }, 2000);
}

function observeSpeed(u, entry) {
  var info = segmentInfo[u];
  if (!info || !info.duration || !entry.downloadMs || entry.buf.length < 4096) return;
  var key = info.key, ratio = info.duration * 1000 / entry.downloadMs;
  slowStreak[key] = ratio < SLOW_RATIO ? (slowStreak[key] || 0) + 1 : 0;
  var v = variants[key];
  if (slowStreak[key] >= SLOW_STREAK && v && v.chosen) {
    var lower = playlist.lowerVariant(v.list, v.chosen.bandwidth);
    if (lower && (!stepDown[key] || lower.bandwidth < stepDown[key])) {
      stepDown[key] = lower.bandwidth;
      log({ ev: 'step_down', key: key, to: lower.bandwidth });
    }
    slowStreak[key] = 0;
  }
}

function toLocal(abs) {
  issued[abs] = Date.now();
  return '/s?u=' + encodeURIComponent(abs);
}

function resolveVariant(key, cb) {
  var ch = channels[key], v = variants[key];
  var cap = Math.min(ch.maxBandwidth || cfg.maxBandwidth, stepDown[key] || Infinity);
  if (v && Date.now() - v.at < VARIANT_TTL && v.cap === cap) return cb(null, v.chosen.url);
  client.fetch(ch.upstream, function (err, buf, finalUrl) {
    if (err) return cb(err);
    var text = buf.toString('utf8');
    if (playlist.isMediaPlaylist(text)) {
      variants[key] = { list: [], chosen: { url: finalUrl, bandwidth: 0 }, at: Date.now(), cap: cap };
      return cb(null, finalUrl);
    }
    var list = playlist.parseVariants(text, finalUrl), chosen = playlist.pickVariant(list, cap);
    if (!chosen) return cb(new Error('no playable variant'));
    variants[key] = { list: list, chosen: chosen, at: Date.now(), cap: cap };
    log({ ev: 'variant', key: key, bw: chosen.bandwidth, h: chosen.height });
    cb(null, chosen.url);
  });
}

function refreshPlaylist(key, cb) {
  resolveVariant(key, function (err, vurl) {
    if (err) return cb(err);
    client.fetch(vurl, function (err2, buf, finalUrl) {
      if (err2) { delete variants[key]; return cb(err2); }
      warm[key] = { at: Date.now(), text: buf.toString('utf8'), url: finalUrl };
      cb(null, warm[key]);
    });
  });
}

function release(reason) {
  cache.dropExcept(null, reason);
  activeKey = null;
  gcSoon();
}

function servePlaylist(key, res) {
  var t0 = Date.now();
  var zapping = activeKey !== key || t0 - activeAt > ACTIVE_IDLE;
  if (zapping) { log({ ev: 'zap', key: key, from: activeKey }); cache.dropExcept(key, 'zap'); gcSoon(); zapAt = t0; }
  activeKey = key;
  activeAt = t0;

  var pc = playlistCache[key];
  if (!zapping && pc && t0 - pc.at < 1000) return send(res, 200, 'application/vnd.apple.mpegurl', pc.body);

  function respond(raw, how) {
    var r = playlist.rewritePlaylist(raw.text, raw.url, { window: cfg.window, holdback: cfg.holdback, toLocal: toLocal });
    r.segments.concat(r.held).forEach(function (s) { segmentInfo[s.url] = { duration: s.duration, key: key, encrypted: s.encrypted }; });
    var upcoming = r.segments.concat(r.held).filter(function (s) { return !served[s.url]; }).slice(0, cfg.prefetchAhead);
    var fetchList = r.keys.concat(upcoming.map(function (s) { return s.url; }));
    if (fetchList.length) {
      cache.get(fetchList[0], key, function () {
        fetchList.slice(1).forEach(function (u) { if (activeKey === key) cache.get(u, key, null, false); });
      }, true);
    }
    playlistCache[key] = { at: Date.now(), body: r.text };
    send(res, 200, 'application/vnd.apple.mpegurl', r.text);
    log({ ev: 'pl', key: key, how: how, segs: r.segments.length, ms: Date.now() - t0 });
  }

  var w = warm[key];
  if (zapping && w && t0 - w.at < WARM_AGE) return respond(w, 'warm');
  refreshPlaylist(key, function (err, raw) {
    if (err) { log({ ev: 'pl_err', key: key, err: String(err.message || err) }); return send(res, 502, 'text/plain', 'upstream error'); }
    respond(raw, 'miss');
  });
}

function serveSegment(u, res) {
  if (!issued[u]) return send(res, 403, 'text/plain', 'not issued');
  var owner = segmentInfo[u] ? segmentInfo[u].key : activeKey;
  cache.get(u, owner, function (err, entry) {
    if (err) return send(res, 502, 'text/plain', 'upstream error');
    send(res, 200, entry.contentType || 'video/mp2t', entry.buf);
    if (entry.buf.length < 4096) return; // keys/init sections stay cached
    served[u] = Date.now();
    // The LG pipeline asks for each segment twice in quick succession: free it a little later.
    setTimeout(function () {
      if (Date.now() - served[u] >= cfg.servedKeepMs - 50) { cache.drop(u, 'served'); gcSoon(); }
    }, cfg.servedKeepMs);
  }, true);
}

// node 4.0-4.4 exposes the TypedArray Buffer.from, node 0.12 has none: fall back to the old constructor.
function textBuffer(s) {
  return Buffer.from && Buffer.from !== Uint8Array.from ? Buffer.from(s, 'utf8') : new Buffer(s, 'utf8');
}

function send(res, code, type, body) {
  var b = Buffer.isBuffer(body) ? body : textBuffer(String(body));
  res.writeHead(code, { 'Content-Type': type, 'Content-Length': b.length, 'Cache-Control': 'no-cache' });
  res.end(b);
}

function sendJson(res, value) { send(res, 200, 'application/json', JSON.stringify(value)); }

function channelsForPlayer() {
  return order.map(function (k) {
    var c = channels[k];
    return { id: c.id, number: c.number, name: c.name, logo: c.logo || '', url: 'http://127.0.0.1:' + cfg.port + '/c/' + k + '/index.m3u8' };
  });
}

var server = http.createServer(function (req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'text/plain', 'method not allowed');
  // rejects DNS-rebinding style requests from web content (their Host is the attacker's domain)
  var host = String(req.headers.host || '').toLowerCase().replace(/:\d+$/, '');
  if (host !== '127.0.0.1' && host !== 'localhost') return send(res, 403, 'text/plain', 'forbidden');
  var p = url.parse(req.url, true), q = p.query;
  var m = /^\/c\/([a-z0-9_]{1,40})\/index\.m3u8$/.exec(p.pathname);
  if (m) {
    if (!channels[m[1]]) loadChannels();
    return channels[m[1]] ? servePlaylist(m[1], res) : send(res, 404, 'text/plain', 'unknown channel');
  }
  switch (p.pathname) {
    case '/s': return typeof q.u === 'string' ? serveSegment(q.u, res) : send(res, 400, 'text/plain', 'bad request');
    case '/stop':
      log({ ev: 'stop', key: activeKey });
      release('stop');
      return send(res, 200, 'text/plain', 'ok');
    case '/channels':
      loadChannels();
      return sendJson(res, { debug: !!cfg.debug, channels: channelsForPlayer() });
    case '/health/loaded':
      health.loaded = true;
      return sendJson(res, health);
    case '/health/ready':
      health.ready = true;
      health.count = +q.count || 0;
      return sendJson(res, health);
    case '/health':
      return sendJson(res, health);
    case '/health/reset':
      health = { loaded: false, ready: false, count: 0 };
      return sendJson(res, health);
    case '/log':
      if (typeof q.e === 'string') appendCapped(PLAYER_LOG, Date.now() + ' ' + q.e.slice(0, 2000));
      return send(res, 200, 'text/plain', 'ok');
    case '/status':
      var mu = process.memoryUsage(), st = cache.stats();
      return sendJson(res, { rss: mu.rss, heapUsed: mu.heapUsed, cacheBytes: st.bytes, entries: st.entries, queued: st.queued,
        active: st.active, activeKey: activeKey, channels: order.length, caCerts: caCount, uptime: Math.round(process.uptime()) });
    case '/cmd':
      // Test hook used by test/device/zap-test.sh; only active with "debug": true in config.json.
      if (!cfg.debug) return send(res, 404, 'text/plain', 'not found');
      if (typeof q.set === 'string') { pendingCmd = { c: q.set, at: Date.now() }; return send(res, 200, 'text/plain', 'queued'); }
      var c = pendingCmd && Date.now() - pendingCmd.at < 5000 ? pendingCmd.c : '';
      pendingCmd = null;
      return send(res, 200, 'text/plain', c);
  }
  send(res, 404, 'text/plain', 'not found');
});

server.on('error', function (e) { log({ ev: 'listen_error', err: String(e.message || e) }); process.exit(2); });
server.listen(cfg.port, '127.0.0.1', function () {
  log({ ev: 'ready', port: cfg.port, channels: order.length, ca: caCount, configWarnings: parsedConfig.warnings });
  // Resolve variants (master playlists only) in the background so a zap needs a single playlist round trip.
  // Slowly and only while nothing plays: a burst of connections to dozens of hosts can knock some routers' Wi-Fi out.
  var i = 0;
  (function next() {
    if (i >= order.length) return;
    if (activeKey) return setTimeout(next, cfg.prewarmIntervalMs);
    resolveVariant(order[i++], function () { setTimeout(next, cfg.prewarmIntervalMs); });
  })();
});

// ---- housekeeping ----
// Neighbour warm-up only once the viewer has settled on a channel (not while flipping through channels), while the
// playing channel has nothing to download, one request per channel at a time.
setInterval(function () {
  var now = Date.now();
  if (!activeKey || now - activeAt > ACTIVE_IDLE || now - zapAt < cfg.zapSettleMs || cache.stats().active) return;
  var i = order.indexOf(activeKey);
  [order[i + 1], order[i - 1]].forEach(function (k) {
    if (!k || !channels[k] || warming[k]) return;
    warming[k] = true;
    refreshPlaylist(k, function () { delete warming[k]; });
  });
}, 3000);

setInterval(function () {
  var now = Date.now();
  if (activeKey && now - activeAt > ACTIVE_IDLE) { log({ ev: 'idle', key: activeKey }); release('idle'); }
  cache.expire();
  client.closeIdle(cfg.idleSocketMs);
  [issued, served].forEach(function (map) {
    Object.keys(map).forEach(function (k) { if (now - map[k] > ISSUED_TTL) delete map[k]; });
  });
  Object.keys(segmentInfo).forEach(function (k) { if (!issued[k]) delete segmentInfo[k]; });
  var rss = process.memoryUsage().rss;
  if (rss > cfg.rssHardMB * 1048576) { log({ ev: 'rss_hard_exit', rss: rss }); process.exit(3); }
  if (rss > cfg.rssSoftMB * 1048576) restartPending = true;
  // only after the player has been quiet for a while: an internet-to-internet zap briefly has no active channel
  if (restartPending && !activeKey && now - activeAt > ACTIVE_IDLE) { log({ ev: 'rss_soft_exit', rss: rss }); process.exit(3); }
}, 5000);

if (global.gc) setInterval(function () { global.gc(); }, 10000);

process.on('uncaughtException', function (e) {
  log({ ev: 'crash', err: String(e && e.stack || e) });
  process.exit(1); // the supervisor restarts the proxy in a clean state
});
