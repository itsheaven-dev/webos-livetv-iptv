'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const ts = require('../src/proxy/ts');

function packet(pid, unitStart, payload = []) {
  const p = Buffer.alloc(188, 0xff);
  p[0] = 0x47;
  p[1] = (unitStart ? 0x40 : 0) | ((pid >> 8) & 0x1f);
  p[2] = pid & 0xff;
  p[3] = 0x10; // payload only
  Buffer.from(payload).copy(p, 4);
  return p;
}

// PAT pointing to program map PID 0x1e0
const PAT = packet(0, true, [0x00, 0x00, 0xb0, 0x0d, 0x00, 0x01, 0xc1, 0x00, 0x00, 0x00, 0x01, 0xe1, 0xe0]);
const PMT = packet(0x1e0, true, [0x00, 0x02]);
const SDT = packet(0x11, true);
const VIDEO = packet(0x1e1, false);

test('strips DVB service information packets', () => {
  const out = ts.stripDvbSi(Buffer.concat([SDT, PAT, PMT, VIDEO, VIDEO]));
  assert.equal(out.length, 4 * 188);
  assert.equal(out[2], 0x00); // first packet is now the PAT
});

test('leaves segments without SI untouched', () => {
  const input = Buffer.concat([PAT, PMT, VIDEO, VIDEO]);
  assert.equal(ts.stripDvbSi(input), input);
  assert.equal(ts.ensurePatFirst(input), input);
});

test('prepends PAT and PMT when a segment starts with another packet', () => {
  const out = ts.ensurePatFirst(Buffer.concat([VIDEO, VIDEO, PAT, PMT, VIDEO]));
  assert.equal(out.length, 7 * 188);
  assert.deepEqual(out.subarray(0, 188), PAT);
  assert.deepEqual(out.subarray(188, 376), PMT);
});

test('passes encrypted or non-TS payloads through', () => {
  const encrypted = Buffer.alloc(188 * 10, 0x5a);
  assert.equal(ts.normalizeSegment(encrypted), encrypted);
  assert.equal(ts.normalizeSegment(Buffer.alloc(10)).length, 10);
});
