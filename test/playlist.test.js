'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const playlist = require('../src/proxy/playlist');

const toLocal = (u) => '/s?u=' + encodeURIComponent(u);

function media(count, opts = {}) {
  const lines = ['#EXTM3U', '#EXT-X-VERSION:3', '#EXT-X-TARGETDURATION:6', '#EXT-X-MEDIA-SEQUENCE:100'];
  if (opts.discSeq !== undefined) lines.push('#EXT-X-DISCONTINUITY-SEQUENCE:' + opts.discSeq);
  for (let i = 0; i < count; i++) {
    if (opts.keyAt === i) lines.push('#EXT-X-KEY:METHOD=AES-128,URI="key' + i + '.bin"');
    else if (opts.clearAt === i) lines.push('#EXT-X-KEY:METHOD=NONE');
    else if (opts.keyAt === undefined || i < opts.keyAt) lines.push('#EXT-X-KEY:METHOD=NONE'); // redundant repeats
    if (opts.discAt === i) lines.push('#EXT-X-DISCONTINUITY');
    lines.push('#EXTINF:6.006,epid=1:tag=content:td=99');
    lines.push('seg' + i + '.ts');
  }
  if (opts.ended) lines.push('#EXT-X-ENDLIST');
  return lines.join('\n');
}

test('parses and picks variants under the bandwidth cap', () => {
  const master = [
    '#EXTM3U',
    '#EXT-X-STREAM-INF:BANDWIDTH=6000000,RESOLUTION=1920x1080',
    'hi.m3u8',
    '#EXT-X-STREAM-INF:PROGRAM-ID=1,BANDWIDTH=3000000,RESOLUTION=1280x720',
    'mid.m3u8',
    '#EXT-X-STREAM-INF:BANDWIDTH=800000',
    'lo.m3u8'
  ].join('\n');
  const variants = playlist.parseVariants(master, 'https://cdn.example/live/master.m3u8');
  assert.equal(variants.length, 3);
  assert.equal(variants[1].url, 'https://cdn.example/live/mid.m3u8');
  assert.equal(variants[1].height, 720);
  assert.equal(playlist.pickVariant(variants, 3600000).url, 'https://cdn.example/live/mid.m3u8');
  assert.equal(playlist.pickVariant(variants, 100000).url, 'https://cdn.example/live/lo.m3u8');
  assert.equal(playlist.lowerVariant(variants, 3000000).url, 'https://cdn.example/live/lo.m3u8');
  assert.equal(playlist.lowerVariant(variants, 800000), null);
});

test('keeps a window, holds back the live edge and fixes the media sequence', () => {
  const r = playlist.rewritePlaylist(media(8), 'https://cdn.example/a/index.m3u8', { window: 3, holdback: 1, toLocal });
  assert.deepEqual(r.segments.map((s) => s.url.split('/').pop()), ['seg4.ts', 'seg5.ts', 'seg6.ts']);
  assert.deepEqual(r.held.map((s) => s.url.split('/').pop()), ['seg7.ts']);
  assert.match(r.text, /#EXT-X-MEDIA-SEQUENCE:104\n/);
  assert.equal(r.segments[0].duration, 6.006);
  assert.doesNotMatch(r.text, /METHOD=NONE/);
  assert.doesNotMatch(r.text, /epid=/);
  assert.match(r.text, /\/s\?u=https%3A%2F%2Fcdn\.example%2Fa%2Fseg4\.ts/);
});

test('carries the active key and counts dropped discontinuities', () => {
  const r = playlist.rewritePlaylist(media(8, { keyAt: 1, discAt: 2, discSeq: 5 }), 'https://cdn.example/a/index.m3u8',
    { window: 3, holdback: 1, toLocal });
  const lines = r.text.split('\n');
  const firstSegment = lines.findIndex((l) => l.startsWith('/s?u='));
  assert.ok(lines.slice(0, firstSegment).some((l) => l.startsWith('#EXT-X-KEY:METHOD=AES-128') && l.includes(encodeURIComponent('https://cdn.example/a/key1.bin'))));
  assert.match(r.text, /#EXT-X-DISCONTINUITY-SEQUENCE:6\n/);
  assert.deepEqual(r.keys, ['https://cdn.example/a/key1.bin']);
});

test('keeps METHOD=NONE when it ends an encrypted run', () => {
  const r = playlist.rewritePlaylist(media(8, { keyAt: 3, clearAt: 6 }), 'https://cdn.example/a/index.m3u8',
    { window: 3, holdback: 1, toLocal });
  assert.deepEqual(r.segments.map((s) => s.encrypted), [true, true, false]);
  assert.match(r.text.split('\n')[4], /METHOD=AES-128/); // key carried to the first kept segment
  assert.match(r.text, /#EXT-X-KEY:METHOD=NONE/);
  assert.equal(r.held[0].encrypted, false);
});

test('adds a media sequence when the source has none and segments are trimmed', () => {
  const text = ['#EXTM3U', '#EXT-X-TARGETDURATION:6'].concat(...[0, 1, 2, 3, 4, 5].map((i) => ['#EXTINF:6,', 's' + i + '.ts'])).join('\n');
  const r = playlist.rewritePlaylist(text, 'https://h/a.m3u8', { window: 3, holdback: 1, toLocal });
  assert.match(r.text, /#EXT-X-MEDIA-SEQUENCE:2\n/);
});

test('does not hold back segments of a finished playlist', () => {
  const r = playlist.rewritePlaylist(media(4, { ended: true }), 'https://cdn.example/v/index.m3u8', { window: 2, holdback: 1, toLocal });
  assert.equal(r.held.length, 0);
  assert.equal(r.segments.length, 4);
  assert.match(r.text, /#EXT-X-ENDLIST\n$/);
});

test('recognises media playlists', () => {
  assert.equal(playlist.isMediaPlaylist(media(1)), true);
  assert.equal(playlist.isMediaPlaylist('#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1\na.m3u8'), false);
});
