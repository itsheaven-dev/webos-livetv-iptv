'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createSegmentCache } = require('../src/proxy/segment-cache');

function fakeDownloads() {
  const pending = {};
  const aborted = [];
  return {
    pending, aborted,
    download(url, cb) { pending[url] = cb; return { abort() { aborted.push(url); delete pending[url]; } }; },
    finish(url, size = 10) { const cb = pending[url]; delete pending[url]; cb(null, Buffer.alloc(size), url, 'video/mp2t'); }
  };
}

test('one download at a time, waiters share it, hit afterwards', () => {
  const d = fakeDownloads();
  const cache = createSegmentCache({ limitBytes: 1000, ttlMs: 60000, concurrency: 1, download: d.download });
  const results = [];
  cache.get('a', 'ch1', (err, e, how) => results.push(['a1', how]), true);
  cache.get('a', 'ch1', (err, e, how) => results.push(['a2', how]), true);
  cache.get('b', 'ch1', (err, e, how) => results.push(['b', how]), false);
  assert.deepEqual(Object.keys(d.pending), ['a']);
  d.finish('a');
  assert.deepEqual(Object.keys(d.pending), ['b']);
  d.finish('b');
  cache.get('a', 'ch1', (err, e, how) => results.push(['a3', how]));
  assert.deepEqual(results, [['a1', 'miss'], ['a2', 'inflight'], ['b', 'miss'], ['a3', 'hit']]);
});

test('zapping drops and aborts the other channel', () => {
  const d = fakeDownloads();
  const cache = createSegmentCache({ limitBytes: 1000, ttlMs: 60000, concurrency: 1, download: d.download });
  let error = null;
  cache.get('old', 'ch1', (err) => { error = err; }, true);
  cache.dropExcept('ch2', 'zap');
  assert.deepEqual(d.aborted, ['old']);
  assert.match(String(error), /dropped: zap/);
  assert.equal(cache.stats().entries, 0);
  assert.equal(cache.stats().active, 0);
});

test('byte limit evicts the oldest stored segments', () => {
  const d = fakeDownloads();
  const cache = createSegmentCache({ limitBytes: 25, ttlMs: 60000, concurrency: 2, download: d.download });
  ['s1', 's2', 's3'].forEach((k) => cache.get(k, 'ch', null, false));
  d.finish('s1');
  d.finish('s2');
  d.finish('s3');
  assert.equal(cache.stats().bytes, 20);
  assert.equal(cache.has('s1'), false);
  assert.equal(cache.has('s3'), true);
});

test('errors reach waiters and the entry can be retried', () => {
  const d = fakeDownloads();
  const cache = createSegmentCache({ limitBytes: 100, ttlMs: 60000, download: d.download });
  let error = null;
  cache.get('x', 'ch', (err) => { error = err; }, true);
  d.pending.x(new Error('HTTP 503'));
  assert.match(String(error), /503/);
  assert.equal(cache.has('x'), false);
});
