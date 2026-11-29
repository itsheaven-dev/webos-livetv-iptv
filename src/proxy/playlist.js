'use strict';
// HLS playlist handling: variant selection and live media playlist rewriting.
// ES5 only: runs on the node 0.12 shipped with older webOS releases.
var url = require('url');

var HEADER_TAGS = /^#EXT(M3U|-X-VERSION|-X-TARGETDURATION|-X-MEDIA-SEQUENCE|-X-DISCONTINUITY-SEQUENCE|-X-PLAYLIST-TYPE|-X-INDEPENDENT-SEGMENTS|-X-START|-X-ALLOW-CACHE)/;

function isMediaPlaylist(text) {
  return text.indexOf('#EXTINF') >= 0;
}

function parseVariants(text, baseUrl) {
  var lines = text.split(/\r?\n/), out = [];
  for (var i = 0; i < lines.length; i++) {
    var m = /^#EXT-X-STREAM-INF:(?:.*,)?BANDWIDTH=(\d+)/.exec(lines[i]);
    if (!m) continue;
    var uri = (lines[i + 1] || '').trim();
    if (!uri || uri.charAt(0) === '#') continue;
    var res = /RESOLUTION=(\d+)x(\d+)/.exec(lines[i]);
    out.push({ bandwidth: +m[1], height: res ? +res[2] : 0, url: url.resolve(baseUrl, uri) });
  }
  return out;
}

// Highest bandwidth not above the cap; the lowest one if every variant is above it.
function pickVariant(variants, cap) {
  var best = null;
  variants.forEach(function (v) { if (v.bandwidth <= cap && (!best || v.bandwidth > best.bandwidth)) best = v; });
  if (!best) variants.forEach(function (v) { if (!best || v.bandwidth < best.bandwidth) best = v; });
  return best;
}

// Next variant strictly below `bandwidth`, or null.
function lowerVariant(variants, bandwidth) {
  var best = null;
  variants.forEach(function (v) { if (v.bandwidth < bandwidth && (!best || v.bandwidth > best.bandwidth)) best = v; });
  return best;
}

// Rewrites a live media playlist for the local player:
//  - segment/key URIs point back to the proxy (toLocal)
//  - only the last `window` segments are exposed, the newest `holdback` ones are hidden (prefetched instead)
//  - media/discontinuity sequence numbers and the active key/map are kept consistent
//  - redundant tags that some players choke on are dropped
function rewritePlaylist(text, baseUrl, opts) {
  var windowSize = opts.window, holdback = opts.holdback, absOf = {};
  var toLocal = function (abs) { var local = opts.toLocal(abs); absOf[local] = abs; return local; };
  var lines = text.split(/\r?\n/), header = [], blocks = [], cur = [], seenSegment = false, duration = 0;
  var encrypted = false;

  for (var i = 0; i < lines.length; i++) {
    var l = lines[i].trim();
    if (!l) continue;
    if (l.charAt(0) === '#') {
      if (/^#EXT-X-KEY:/.test(l)) {
        var none = /METHOD=NONE/.test(l);
        if (none && !encrypted) continue; // redundant: some encoders repeat it before every segment
        encrypted = !none;
      }
      if (/^#EXTINF:/.test(l)) {
        duration = parseFloat(l.slice(8)) || 0;
        l = l.replace(/^(#EXTINF:[\d.]+),.*$/, '$1,');
      }
      if (!seenSegment && cur.length === 0 && HEADER_TAGS.test(l)) { header.push(l); continue; }
      if (/^#EXT-X-(KEY|MAP):/.test(l)) {
        l = l.replace(/URI="([^"]+)"/, function (_, u) { return 'URI="' + toLocal(url.resolve(baseUrl, u)) + '"'; });
      }
      cur.push(l);
    } else {
      seenSegment = true;
      var abs = url.resolve(baseUrl, l);
      cur.push(toLocal(abs));
      blocks.push({ lines: cur, url: abs, duration: duration, encrypted: encrypted });
      cur = []; duration = 0;
    }
  }

  var tail = cur;
  var live = tail.indexOf('#EXT-X-ENDLIST') < 0;
  var held = live && blocks.length > holdback + 1 ? blocks.splice(blocks.length - holdback, holdback) : [];
  var drop = live ? Math.max(0, blocks.length - windowSize) : 0, discDropped = 0, lastKey = null, lastMap = null;
  for (var d = 0; d < drop; d++) {
    blocks[d].lines.forEach(function (t) {
      if (t === '#EXT-X-DISCONTINUITY') discDropped++;
      else if (t.indexOf('#EXT-X-KEY:') === 0) lastKey = t;
      else if (t.indexOf('#EXT-X-MAP:') === 0) lastMap = t;
    });
  }
  var kept = blocks.slice(drop);
  if (kept.length) {
    var first = kept[0].lines;
    var has = function (prefix) { return first.some(function (t) { return t.indexOf(prefix) === 0; }); };
    if (lastKey && !has('#EXT-X-KEY:')) first.unshift(lastKey);
    if (lastMap && !has('#EXT-X-MAP:')) first.unshift(lastMap);
  }

  var hasMediaSeq = false, hasDiscSeq = false;
  header = header.map(function (h) {
    var m = /^#EXT-X-MEDIA-SEQUENCE:(\d+)/.exec(h);
    if (m) { hasMediaSeq = true; return '#EXT-X-MEDIA-SEQUENCE:' + (+m[1] + drop); }
    m = /^#EXT-X-DISCONTINUITY-SEQUENCE:(\d+)/.exec(h);
    if (m) { hasDiscSeq = true; return '#EXT-X-DISCONTINUITY-SEQUENCE:' + (+m[1] + discDropped); }
    return h;
  });
  if (!hasMediaSeq && drop) header.push('#EXT-X-MEDIA-SEQUENCE:' + drop);
  if (!hasDiscSeq && discDropped) header.push('#EXT-X-DISCONTINUITY-SEQUENCE:' + discDropped);

  var out = header.slice();
  kept.forEach(function (b) { out = out.concat(b.lines); });
  out = out.concat(tail);

  var keys = [];
  kept.concat(held).forEach(function (b) {
    b.lines.forEach(function (t) {
      var m = /^#EXT-X-(?:KEY|MAP):.*URI="([^"]+)"/.exec(t);
      var abs = m && absOf[m[1]];
      if (abs && keys.indexOf(abs) < 0) keys.push(abs);
    });
  });

  function info(b) { return { url: b.url, duration: b.duration, encrypted: b.encrypted }; }
  return { text: out.join('\n') + '\n', segments: kept.map(info), held: held.map(info), keys: keys };
}

module.exports = {
  isMediaPlaylist: isMediaPlaylist,
  parseVariants: parseVariants,
  pickVariant: pickVariant,
  lowerVariant: lowerVariant,
  rewritePlaylist: rewritePlaylist
};
