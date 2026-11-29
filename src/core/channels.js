'use strict';
// Channel list model: validation, stable keys and conflict-free numbering (ES5).
var crypto = require('crypto');

var ID_PREFIX = 'iptv_bridge_';
var MAX_NUMBER = 9999;

function slug(s) {
  return String(s).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 24) || 'ch';
}

function keyFor(name, upstream) {
  return slug(name) + '_' + crypto.createHash('sha1').update(upstream).digest('hex').slice(0, 6);
}

// Assigns numbers that collide neither with each other nor with `reserved` (broadcast channel numbers).
// Existing channels keep their numbers; a valid free tvg-chno is honoured; the rest get the next free
// number from `start`.
function assignNumbers(entries, opts) {
  var reserved = {}, used = {}, next = +opts.start;
  if (!(next >= 1 && next <= MAX_NUMBER)) throw new Error('invalid start number ' + opts.start);
  (opts.reserved || []).forEach(function (n) { reserved[String(n)] = true; });
  function free(n) { return n >= 1 && n <= MAX_NUMBER && !reserved[String(n)] && !used[String(n)]; }
  function take(n) { used[String(n)] = true; return String(n); }
  var preferred = entries.map(function (e) {
    var keep = e.number && free(+e.number) ? +e.number : 0;
    if (keep) { take(keep); return keep; }
    return 0;
  });
  return entries.map(function (e, i) {
    if (preferred[i]) return String(preferred[i]);
    var wish = +e.tvgChno;
    if (wish && free(wish)) return take(wish);
    while (!free(next)) {
      next++;
      if (next > MAX_NUMBER) throw new Error('no free channel numbers left');
    }
    return take(next);
  });
}

function validate(list) {
  var errors = [], ids = {}, keys = {}, nums = {};
  if (!Array.isArray(list)) return ['channel list must be an array'];
  list.forEach(function (c, i) {
    var where = 'channel ' + (i + 1) + ' (' + (c && c.name) + ')';
    if (!c || typeof c !== 'object') { errors.push(where + ': not an object'); return; }
    if (!c.name) errors.push(where + ': missing name');
    if (!/^https?:\/\//i.test(c.upstream || '')) errors.push(where + ': upstream must be an http(s) URL');
    if (!/^[a-z0-9_]{1,40}$/.test(c.key || '')) errors.push(where + ': invalid key');
    if (!/^\d{1,4}$/.test(c.number || '')) errors.push(where + ': invalid number');
    if (c.id !== ID_PREFIX + c.number) errors.push(where + ': id must be ' + ID_PREFIX + c.number);
    if (ids[c.id]) errors.push(where + ': duplicate id ' + c.id);
    if (keys[c.key]) errors.push(where + ': duplicate key ' + c.key);
    if (nums[c.number]) errors.push(where + ': duplicate number ' + c.number);
    ids[c.id] = keys[c.key] = nums[c.number] = true;
  });
  return errors;
}

// Merges imported playlist entries into the current list. Entries already present (same upstream URL)
// keep their number and key.
function mergeImport(current, imported, opts) {
  var byUrl = {};
  current.forEach(function (c) { byUrl[c.upstream] = c; });
  var base = opts.replace ? [] : current.slice();
  var seen = {};
  base.forEach(function (c) { seen[c.upstream] = true; });
  imported.forEach(function (e) {
    if (seen[e.url]) return;
    seen[e.url] = true;
    var prev = byUrl[e.url];
    base.push({
      name: e.name, upstream: e.url, logo: e.logo || '', group: e.group || '', tvgChno: e.tvgChno,
      number: prev ? prev.number : '', key: prev ? prev.key : ''
    });
  });
  var numbers = assignNumbers(base, { start: opts.start, reserved: opts.reserved });
  var usedKeys = {};
  return base.map(function (c, i) {
    var key = c.key || keyFor(c.name, c.upstream);
    while (usedKeys[key]) key = key + '_';
    usedKeys[key] = true;
    var out = { id: ID_PREFIX + numbers[i], number: numbers[i], name: c.name, key: key, upstream: c.upstream };
    if (c.logo) out.logo = c.logo;
    if (c.group) out.group = c.group;
    if (c.maxBandwidth) out.maxBandwidth = c.maxBandwidth;
    return out;
  });
}

module.exports = { ID_PREFIX: ID_PREFIX, assignNumbers: assignNumbers, validate: validate, mergeImport: mergeImport, keyFor: keyFor };
