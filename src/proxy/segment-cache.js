'use strict';
// Bounded in-memory segment cache with an ordered download queue (ES5).
//  - entries belong to one channel; dropping a channel aborts its downloads and frees its buffers
//  - total cached bytes never exceed `limitBytes`; entries also expire after `ttlMs`
//  - `download(url, cb)` must return { abort() }

function createSegmentCache(opts) {
  var limit = opts.limitBytes, ttl = opts.ttlMs, concurrency = opts.concurrency || 1;
  var download = opts.download, transform = opts.transform || function (b) { return b; };
  var entries = Object.create(null), stored = [], queue = [], active = 0, bytes = 0;

  function drop(key, reason) {
    var e = entries[key];
    if (!e) return;
    delete entries[key];
    if (e.handle) { e.handle.abort(); active--; }
    if (e.buf) bytes -= e.buf.length;
    var i = stored.indexOf(key);
    if (i >= 0) stored.splice(i, 1);
    i = queue.indexOf(key);
    if (i >= 0) queue.splice(i, 1);
    var waiters = e.waiters;
    e.waiters = [];
    waiters.forEach(function (w) { w(new Error('dropped: ' + reason)); });
  }

  function enforceLimit() {
    while (bytes > limit && stored.length) drop(stored[0], 'limit');
  }

  function pump() {
    while (active < concurrency && queue.length) {
      var key = queue.shift(), e = entries[key];
      if (!e || e.handle || e.buf) continue;
      active++;
      start(key, e);
    }
  }

  function start(key, e) {
    var t0 = Date.now();
    e.handle = download(key, function (err, buf, finalUrl, contentType) {
      if (entries[key] !== e) return;
      e.handle = null;
      active--;
      var waiters = e.waiters;
      e.waiters = [];
      if (err) {
        delete entries[key];
        waiters.forEach(function (w) { w(err); });
      } else {
        e.buf = transform(buf, key);
        e.contentType = contentType;
        e.at = Date.now();
        e.downloadMs = e.at - t0;
        bytes += e.buf.length;
        stored.push(key);
        if (opts.onStored) opts.onStored(key, e);
        waiters.forEach(function (w) { w(null, e); });
        enforceLimit();
      }
      pump();
    });
  }

  // cb(err, entry, how) where how is 'hit' | 'inflight' | 'queued' | 'miss'
  function get(key, owner, cb, urgent) {
    var e = entries[key];
    if (e && e.buf) { e.at = Date.now(); if (cb) cb(null, e, 'hit'); return; }
    var how = !e ? 'miss' : (e.handle ? 'inflight' : 'queued');
    if (!e) {
      e = entries[key] = { owner: owner, waiters: [], handle: null, buf: null };
      if (urgent) queue.unshift(key); else queue.push(key);
    } else if (urgent && !e.handle) {
      var i = queue.indexOf(key);
      if (i > 0) { queue.splice(i, 1); queue.unshift(key); }
    }
    if (cb) e.waiters.push(function (err, entry) { cb(err, entry, how); });
    pump();
  }

  function has(key) { return !!entries[key]; }

  function dropExcept(owner, reason) {
    Object.keys(entries).forEach(function (k) { if (entries[k] && entries[k].owner !== owner) drop(k, reason); });
    pump();
  }

  function expire() {
    var now = Date.now();
    stored.slice().forEach(function (k) { var e = entries[k]; if (e && now - e.at > ttl) drop(k, 'ttl'); });
  }

  function stats() {
    return { bytes: bytes, entries: Object.keys(entries).length, queued: queue.length, active: active };
  }

  return { get: get, has: has, drop: drop, dropExcept: dropExcept, expire: expire, stats: stats };
}

module.exports = { createSegmentCache: createSegmentCache };
