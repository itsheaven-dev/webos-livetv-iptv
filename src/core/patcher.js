'use strict';
// Applies adapter patches to stock QML text in memory. Nothing on the device is modified here; the
// runtime bind-mounts the produced files over the originals (ES5).
var crypto = require('crypto');

function sha256(text) {
  return crypto.createHash('sha256').update(text).digest('hex');
}

function countOccurrences(haystack, needle) {
  var n = 0, i = haystack.indexOf(needle);
  while (i >= 0) { n++; i = haystack.indexOf(needle, i + needle.length); }
  return n;
}

function fill(text, values) {
  return text.replace(/@BRIDGE_([A-Z]+)@/g, function (m, name) {
    if (values[name] === undefined) throw new Error('no value for ' + m);
    return String(values[name]);
  });
}

// files: { name: stockText }. Returns { ok, errors, files: { name: patchedText } }.
// Line endings of each stock file are preserved.
function applyPatches(files, patches, values) {
  var errors = [], normalized = {}, crlf = {};
  Object.keys(files).forEach(function (name) {
    crlf[name] = files[name].indexOf('\r\n') >= 0;
    normalized[name] = files[name].replace(/\r\n/g, '\n');
  });
  patches.forEach(function (p, i) {
    var text = normalized[p.file];
    if (text === undefined) { errors.push('patch ' + (i + 1) + ': missing file ' + p.file); return; }
    var count = countOccurrences(text, p.anchor);
    if (count !== 1) { errors.push('patch ' + (i + 1) + ' (' + p.file + '): anchor found ' + count + ' times, expected 1'); return; }
    var at = text.indexOf(p.anchor), insert = fill(p.text, values);
    normalized[p.file] = p.position === 'before'
      ? text.slice(0, at) + insert + text.slice(at)
      : text.slice(0, at + p.anchor.length) + insert + text.slice(at + p.anchor.length);
  });
  var out = {};
  Object.keys(normalized).forEach(function (name) {
    out[name] = crlf[name] ? normalized[name].replace(/\n/g, '\r\n') : normalized[name];
  });
  return { ok: errors.length === 0, errors: errors, files: out };
}

// 'tested' when every stock file hash matches a tested device, 'experimental' when only anchors match.
function supportLevel(adapter, stockHashes) {
  var tested = adapter.testedStock.some(function (set) {
    return Object.keys(set.files).every(function (name) { return stockHashes[name] === set.files[name]; });
  });
  return tested ? 'tested' : 'experimental';
}

module.exports = { sha256: sha256, applyPatches: applyPatches, supportLevel: supportLevel, fill: fill };
