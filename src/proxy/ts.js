'use strict';
// MPEG-TS clean-up for the LG media pipeline (ES5). Only for clear (unencrypted) TS segments.
var PACKET = 188;

function pidAt(b, offset) {
  return ((b[offset + 1] & 0x1f) << 8) | b[offset + 2];
}

function isDvbSiPid(pid) {
  return pid >= 0x10 && pid <= 0x14; // NIT, SDT, EIT, RST, TDT/TOT
}

// True when the buffer is a whole number of packets that all carry the sync byte.
function isTransportStream(b) {
  if (!b || b.length < PACKET || b.length % PACKET) return false;
  for (var o = 0; o < b.length; o += PACKET) if (b[o] !== 0x47) return false;
  return true;
}

// PMT PIDs announced by the first PAT (a non-DVB encoder may use a PID in the SI range).
function programMapPids(b) {
  var pids = {};
  for (var o = 0; o < b.length; o += PACKET) {
    if (pidAt(b, o) !== 0 || !(b[o + 1] & 0x40)) continue;
    var p = o + 4;
    if (((b[o + 3] >> 4) & 3) === 3) p += 1 + b[p];
    p += 1 + b[p];
    var sectionEnd = Math.min(p + 3 + (((b[p + 1] & 0x0f) << 8) | b[p + 2]) - 4, o + PACKET);
    for (var q = p + 8; q + 4 <= sectionEnd; q += 4) {
      if (((b[q] << 8) | b[q + 1]) !== 0) pids[((b[q + 2] & 0x1f) << 8) | b[q + 3]] = true;
    }
    return pids;
  }
  return pids;
}

// DVB service tables are meaningless inside HLS. Some encoders put an SDT packet first in every segment,
// which can keep the LG pipeline from starting right after the broadcast tuner was in use.
function stripDvbSi(b) {
  if (!isTransportStream(b)) return b;
  var keep = programMapPids(b), n = b.length / PACKET, drop = 0, i, pid;
  for (i = 0; i < n; i++) { pid = pidAt(b, i * PACKET); if (isDvbSiPid(pid) && !keep[pid]) drop++; }
  if (!drop) return b;
  var size = (n - drop) * PACKET, w = 0;
  var out = Buffer.allocUnsafe ? Buffer.allocUnsafe(size) : new Buffer(size);
  for (i = 0; i < n; i++) {
    var o = i * PACKET;
    pid = pidAt(b, o);
    if (isDvbSiPid(pid) && !keep[pid]) continue;
    b.copy(out, w, o, o + PACKET);
    w += PACKET;
  }
  return out;
}

// Makes sure a segment starts with PAT + PMT by prepending copies of the first ones it contains
// (duplicate TS packets are permitted by ISO/IEC 13818-1).
function ensurePatFirst(b) {
  if (!isTransportStream(b) || b.length < PACKET * 4 || pidAt(b, 0) === 0) return b;
  var n = Math.min(b.length / PACKET, 2000), pat = -1, pmt = -1, pmtPids = null;
  for (var i = 0; i < n; i++) {
    var o = i * PACKET, pid = pidAt(b, o), unitStart = b[o + 1] & 0x40;
    if (pid === 0 && pat < 0 && unitStart) {
      pat = o;
      pmtPids = programMapPids(b.slice(o, o + PACKET));
    } else if (pat >= 0 && pmtPids[pid] && unitStart) {
      pmt = o;
      break;
    }
  }
  if (pat < 0 || pmt < 0) return b;
  return Buffer.concat([b.slice(pat, pat + PACKET), b.slice(pmt, pmt + PACKET), b], b.length + 2 * PACKET);
}

function normalizeSegment(b) {
  return ensurePatFirst(stripDvbSi(b));
}

module.exports = { stripDvbSi: stripDvbSi, ensurePatFirst: ensurePatFirst, normalizeSegment: normalizeSegment };
