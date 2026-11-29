'use strict';
// Minimal extended-M3U parser for IPTV playlists (ES5).

function parseAttributes(s) {
  var attrs = {}, re = /([A-Za-z0-9_-]+)="([^"]*)"/g, m;
  while ((m = re.exec(s))) attrs[m[1].toLowerCase()] = m[2];
  return attrs;
}

// Returns [{ name, url, logo, group, tvgId, tvgChno }]
function parseM3U(text) {
  var lines = String(text).replace(/^\uFEFF/, '').split(/\r?\n/), out = [], pending = null;
  for (var i = 0; i < lines.length; i++) {
    var line = lines[i].trim();
    if (!line) continue;
    if (line.indexOf('#EXTINF') === 0) {
      var comma = findTitleComma(line);
      var attrs = parseAttributes(comma >= 0 ? line.slice(0, comma) : line);
      pending = {
        name: comma >= 0 ? line.slice(comma + 1).trim() : '',
        logo: attrs['tvg-logo'] || '',
        group: attrs['group-title'] || '',
        tvgId: attrs['tvg-id'] || '',
        tvgChno: attrs['tvg-chno'] || ''
      };
    } else if (line.charAt(0) === '#') {
      if (pending && line.indexOf('#EXTGRP:') === 0 && !pending.group) pending.group = line.slice(8).trim();
    } else if (pending) {
      if (/^https?:\/\//i.test(line)) {
        pending.url = line;
        if (!pending.name) pending.name = pending.tvgId || line;
        out.push(pending);
      }
      pending = null;
    }
  }
  return out;
}

// The title starts after the first comma that is not inside a quoted attribute value.
function findTitleComma(line) {
  var quoted = false;
  for (var i = 0; i < line.length; i++) {
    var c = line.charAt(i);
    if (c === '"') quoted = !quoted;
    else if (c === ',' && !quoted) return i;
  }
  return -1;
}

module.exports = { parseM3U: parseM3U };
