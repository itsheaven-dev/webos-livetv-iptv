'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { parseM3U } = require('../src/core/m3u');
const channels = require('../src/core/channels');

const M3U = [
  '\uFEFF#EXTM3U',
  '#EXTINF:-1 tvg-id="a.us" tvg-chno="5" tvg-logo="https://img.example/a.png" group-title="News, World",Alpha News',
  'https://a.example/live.m3u8',
  '#EXTINF:-1,Beta',
  '#EXTGRP:Movies',
  'https://b.example/live.m3u8',
  '#EXTINF:-1,Not a stream',
  'rtmp://c.example/live',
  '#EXTINF:-1 tvg-chno="801",Gamma',
  'https://c.example/live.m3u8'
].join('\r\n');

test('parses extended M3U attributes, titles with commas in attributes and #EXTGRP', () => {
  const list = parseM3U(M3U);
  assert.equal(list.length, 3);
  assert.deepEqual(list[0], { name: 'Alpha News', url: 'https://a.example/live.m3u8', logo: 'https://img.example/a.png', group: 'News, World', tvgId: 'a.us', tvgChno: '5' });
  assert.equal(list[1].group, 'Movies');
  assert.equal(list[2].name, 'Gamma');
});

test('numbers avoid broadcast channels, honour free tvg-chno and keep existing numbers', () => {
  const numbers = channels.assignNumbers(
    [{ number: '', tvgChno: '5' }, { number: '802' }, { number: '', tvgChno: '801' }, { number: '' }],
    { start: 800, reserved: ['5', '800'] }
  );
  assert.deepEqual(numbers, ['801', '802', '803', '804']);
  assert.deepEqual(channels.assignNumbers([{ tvgChno: '950' }, {}], { start: 800, reserved: [] }), ['950', '800']);
});

test('merge keeps numbers and keys of known streams and validates', () => {
  const first = channels.mergeImport([], parseM3U(M3U), { start: 800, reserved: ['800'] });
  assert.deepEqual(channels.validate(first), []);
  const again = channels.mergeImport(first, parseM3U(M3U), { start: 800, reserved: ['800'] });
  assert.deepEqual(again, first);
  const replaced = channels.mergeImport(first, parseM3U(M3U).slice(0, 1), { start: 800, reserved: ['800'], replace: true });
  assert.equal(replaced.length, 1);
  assert.equal(replaced[0].number, first[0].number);
  assert.equal(replaced[0].key, first[0].key);
});

test('validate reports duplicates and bad fields', () => {
  const errors = channels.validate([
    { id: 'iptv_bridge_801', number: '801', name: 'A', key: 'a', upstream: 'https://x/a.m3u8' },
    { id: 'iptv_bridge_801', number: '801', name: 'B', key: 'a', upstream: 'ftp://x' }
  ]);
  assert.ok(errors.some((e) => e.includes('duplicate number')));
  assert.ok(errors.some((e) => e.includes('duplicate key')));
  assert.ok(errors.some((e) => e.includes('http(s)')));
});
