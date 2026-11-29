'use strict';
// Upstream HTTP(S) client: kept-alive connections, one shared TLS context, hedged requests (ES5).
var http = require('http'), https = require('https'), tls = require('tls'), url = require('url'), fs = require('fs');

var CA_BUNDLE = '/etc/ssl/certs/ca-certificates.crt';
var MAX_BODY = 32 * 1024 * 1024;
var MAX_REDIRECTS = 5;

function allocBuffer(n) { return Buffer.allocUnsafe ? Buffer.allocUnsafe(n) : new Buffer(n); }

// Older node releases (0.12 on webOS 3/4) ship an outdated root store and ignore `secureContext` on
// https requests; a per-request `ca` would rebuild a full X509 store for every connection. So when the
// system bundle exists, contexts requested without key material get one shared context built from it.
function installSystemCa(bundlePath) {
  var pem;
  try { pem = fs.readFileSync(bundlePath || CA_BUNDLE, 'utf8'); } catch (e) { return 0; }
  var certs = pem.split(/(?=-----BEGIN CERTIFICATE-----)/).filter(function (c) { return c.indexOf('-----END CERTIFICATE-----') > 0; });
  if (!certs.length) return 0;
  var original = tls.createSecureContext, shared = original.call(tls, { ca: certs });
  tls.createSecureContext = function (opts) {
    if (!opts || (!opts.ca && !opts.key && !opts.cert && !opts.pfx)) return shared;
    return original.apply(tls, arguments);
  };
  return certs.length;
}

// options: userAgent, log, timeoutMs, maxSockets (per host, default 2),
//          paceBps (bytes/s per download after paceBurst bytes, 0 = off), paceBurst (default 1 MB)
function createClient(options) {
  var log = options.log || function () {};
  var agentOpts = { keepAlive: true, keepAliveMsecs: 15000, maxSockets: options.maxSockets || 2, maxFreeSockets: 1 };
  var agents = { 'http:': new http.Agent(agentOpts), 'https:': new https.Agent(agentOpts) };
  var timeoutMs = options.timeoutMs || 12000;
  var paceBps = options.paceBps || 0, paceBurst = options.paceBurst === undefined ? 1048576 : options.paceBurst;
  var hostUse = Object.create(null); // hostname -> last request time

  // node 0.12 never times out idle kept-alive sockets: close the ones to hosts not used for `idleMs`.
  function closeIdle(idleMs) {
    var now = Date.now(), closed = 0;
    Object.keys(agents).forEach(function (k) {
      var free = agents[k].freeSockets || {};
      Object.keys(free).forEach(function (name) {
        if (now - (hostUse[name.split(':')[0]] || 0) <= idleMs) return;
        (free[name] || []).slice().forEach(function (s) { s.destroy(); closed++; });
      });
    });
    return closed;
  }

  // GET into a single buffer of the announced size (no chunk list + concat copy).
  // A hard deadline covers the whole request: node 0.12 never arms req.setTimeout on reused sockets.
  function fetch(u, cb, depth) {
    var p = url.parse(u), done = false, inner = null, t0 = Date.now(), deadline = null, req = null;
    if (p.protocol !== 'http:' && p.protocol !== 'https:') { process.nextTick(function () { cb(new Error('unsupported URL')); }); return { abort: function () {} }; }
    function finish(err, a, b, c) {
      if (done) return;
      done = true;
      clearTimeout(deadline);
      if (err) {
        log({ ev: 'up_err', u: u.slice(0, 120), err: String(err.message || err), ms: Date.now() - t0 });
        if (req) req.abort();
      }
      cb(err, a, b, c);
    }
    deadline = setTimeout(function () { finish(new Error('timeout')); }, timeoutMs);
    hostUse[p.hostname] = t0;
    req = (p.protocol === 'https:' ? https : http).request({
      hostname: p.hostname, port: p.port, path: p.path, method: 'GET', agent: agents[p.protocol],
      headers: { 'User-Agent': options.userAgent, 'Accept': '*/*' }
    }, function (res) {
      var location = res.headers.location;
      if (res.statusCode >= 300 && res.statusCode < 400 && location && (depth || 0) < MAX_REDIRECTS) {
        res.resume();
        if (done) return;
        done = true;
        clearTimeout(deadline);
        inner = fetch(url.resolve(u, location), cb, (depth || 0) + 1);
        return;
      }
      var len = +res.headers['content-length'] || 0;
      var body = len > 0 && len <= MAX_BODY ? allocBuffer(len) : null, chunks = [], n = 0, tBody = Date.now();
      res.on('data', function (c) {
        if (done) return;
        if (body && n + c.length <= len) c.copy(body, n);
        else { if (body) { chunks.push(body.slice(0, n)); body = null; } chunks.push(c); }
        n += c.length;
        if (n > MAX_BODY) return finish(new Error('response too large'));
        // Pacing: when ahead of paceBps, stop reading for a moment; TCP flow control slows the sender, which
        // turns full-speed bursts into a steady stream that weak Wi-Fi routers cope with better.
        if (paceBps) {
          var ahead = n - paceBurst - paceBps * (Date.now() - tBody) / 1000;
          if (ahead > 0) {
            res.pause();
            setTimeout(function () { if (!done) res.resume(); }, Math.min(1000, Math.ceil(ahead * 1000 / paceBps)));
          }
        }
      });
      // node 0.12 ends the response normally when the connection drops mid-body: check the length
      res.on('aborted', function () { finish(new Error('connection lost')); });
      res.on('end', function () {
        if (done) return;
        if (res.statusCode !== 200) return finish(new Error('HTTP ' + res.statusCode));
        if (len > 0 && n !== len) return finish(new Error('truncated body ' + n + '/' + len));
        log({ ev: 'up', u: u.slice(0, 120), ms: Date.now() - t0, b: n });
        finish(null, body ? body : Buffer.concat(chunks, n), u, res.headers['content-type']);
      });
      res.on('error', function (e) { finish(e); });
    });
    req.on('error', function (e) { finish(e); });
    req.end();
    return {
      abort: function () {
        if (inner) inner.abort();
        if (!done) { done = true; clearTimeout(deadline); req.abort(); }
      }
    };
  }

  // Races one extra attempt per entry of `hedgeAt` (ms) when the first is slow; first success wins.
  // A failed attempt is retried once even with an empty `hedgeAt`.
  function hedgedFetch(u, hedgeAt, cb) {
    var finished = false, attempts = [], failed = 0, timers = [];
    function finish() { finished = true; timers.forEach(clearTimeout); }
    function start(tag) {
      var a = fetch(u, function (err, buf, finalUrl, ctype) {
        if (finished) return;
        if (err) {
          failed++;
          if (attempts.length <= Math.max(1, hedgeAt.length)) return start('retry');
          if (failed >= attempts.length) { finish(); cb(err); }
          return;
        }
        finish();
        attempts.forEach(function (x) { if (x !== a) x.abort(); });
        if (tag !== 'first') log({ ev: 'hedge_won', tag: tag });
        cb(null, buf, finalUrl, ctype);
      });
      attempts.push(a);
    }
    start('first');
    hedgeAt.forEach(function (ms) {
      timers.push(setTimeout(function () {
        if (!finished && attempts.length <= hedgeAt.length) start('hedge');
      }, ms));
    });
    return { abort: function () { if (!finished) { finish(); attempts.forEach(function (x) { x.abort(); }); } } };
  }

  return { fetch: fetch, hedgedFetch: hedgedFetch, closeIdle: closeIdle };
}

module.exports = { createClient: createClient, installSystemCa: installSystemCa };
