'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const patcher = require('../src/core/patcher');
const adapters = require('../adapters');

// Synthetic stand-ins containing only the anchor lines: stock LG files are never part of this repository.
function syntheticStock(adapter, crlf) {
  const files = {};
  Object.keys(adapter.targets).forEach((name) => { files[name] = 'import QtQuick 2.6\n// start\n'; });
  adapter.patches.forEach((p) => { files[p.file] += '\n' + p.anchor + '\n// after ' + p.file + '\n'; });
  if (crlf) Object.keys(files).forEach((k) => { files[k] = files[k].replace(/\n/g, '\r\n'); });
  return files;
}

test('every adapter patches its synthetic stock files and fills placeholders', () => {
  adapters.forEach((adapter) => {
    const result = patcher.applyPatches(syntheticStock(adapter, false), adapter.patches, { PORT: 18090, QML: '/tmp/x/IptvBridge.qml' });
    assert.deepEqual(result.errors, [], adapter.id);
    Object.values(result.files).forEach((text) => assert.doesNotMatch(text, /@BRIDGE_/));
    assert.ok(Object.values(result.files).join('').includes('file:///tmp/x/IptvBridge.qml'));
  });
});

test('preserves CRLF line endings', () => {
  const adapter = adapters[0];
  const result = patcher.applyPatches(syntheticStock(adapter, true), adapter.patches, { PORT: 1, QML: '/q' });
  assert.ok(result.ok);
  Object.values(result.files).forEach((text) => assert.doesNotMatch(text, /[^\r]\n/));
});

test('refuses when an anchor is missing or ambiguous', () => {
  const adapter = adapters[0];
  const missing = syntheticStock(adapter, false);
  missing['ChannelChanger.qml'] = 'import QtQuick 2.6\n';
  assert.equal(patcher.applyPatches(missing, adapter.patches, { PORT: 1, QML: '/q' }).ok, false);

  const twice = syntheticStock(adapter, false);
  const p = adapter.patches.find((x) => x.file === 'LiveTVChannelModel.qml');
  twice['LiveTVChannelModel.qml'] += p.anchor + '\n';
  const result = patcher.applyPatches(twice, adapter.patches, { PORT: 1, QML: '/q' });
  assert.equal(result.ok, false);
  assert.match(result.errors.join(), /found 2 times/);
});

test('support level is tested only for known stock hashes', () => {
  const adapter = adapters[0];
  const known = adapter.testedStock[0].files;
  assert.equal(patcher.supportLevel(adapter, Object.assign({}, known)), 'tested');
  assert.equal(patcher.supportLevel(adapter, Object.assign({}, known, { 'MainView.qml': 'x' })), 'experimental');
});

test('unknown placeholders are an error', () => {
  assert.throws(() => patcher.fill('@BRIDGE_NOPE@', {}), /no value/);
});
