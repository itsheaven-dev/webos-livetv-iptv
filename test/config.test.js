'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { parseConfig } = require('../src/core/config');

test('defaults', () => {
  const { config, warnings } = parseConfig({});
  assert.equal(config.port, 18090);
  assert.deepEqual(config.hedgeMs, []);
  assert.equal(config.debug, false);
  assert.deepEqual(warnings, []);
});

test('router-friendly connection defaults', () => {
  const { config } = parseConfig({});
  assert.equal(config.maxSockets, 2);
  assert.equal(config.idleSocketMs, 20000);
  assert.equal(config.zapSettleMs, 8000);
  assert.equal(config.prewarmIntervalMs, 15000);
  assert.equal(config.paceKbps, 12000);
});

test('pacing and hedging can be switched', () => {
  const { config, warnings } = parseConfig({ paceKbps: 0, hedgeMs: [2500], zapSettleMs: 0 });
  assert.equal(config.paceKbps, 0);
  assert.deepEqual(config.hedgeMs, [2500]);
  assert.equal(config.zapSettleMs, 0);
  assert.deepEqual(warnings, []);
});

test('accepts valid values and a single hedge number', () => {
  const { config, warnings } = parseConfig({ port: 19000, maxBandwidth: 6600000, hedgeMs: 3000, debug: true });
  assert.equal(config.port, 19000);
  assert.equal(config.maxBandwidth, 6600000);
  assert.deepEqual(config.hedgeMs, [3000]);
  assert.equal(config.debug, true);
  assert.deepEqual(warnings, []);
});

test('rejects invalid values with warnings', () => {
  const { config, warnings } = parseConfig({ port: '1; rm -rf /', cacheMB: 0.5, hedgeMs: ['x'], rssSoftMB: 100, rssHardMB: 60, debug: 'yes' });
  assert.equal(config.port, 18090);
  assert.equal(config.cacheMB, 10);
  assert.deepEqual(config.hedgeMs, []);
  assert.ok(config.rssHardMB > config.rssSoftMB);
  assert.equal(config.debug, false);
  assert.equal(warnings.length, 4);
});

test('tolerates non-object input', () => {
  assert.equal(parseConfig(null).config.port, 18090);
  assert.equal(parseConfig([1, 2]).config.port, 18090);
});
