'use strict';
// Configuration and data locations (ES5). Everything lives under one home directory so the bridge can be
// removed without leaving files elsewhere.
var fs = require('fs'), path = require('path');

var HOME = process.env.IPTV_BRIDGE_HOME || path.resolve(__dirname, '..', '..');
var RUN_DIR = process.env.IPTV_BRIDGE_RUN || '/tmp/iptv-bridge';

// name: [default, min, max] for integers; booleans and lists handled below
var INTEGERS = {
  port: [18090, 1024, 65535],
  numberingStart: [800, 1, 9999],     // first number considered for imported channels
  maxBandwidth: [3600000, 100000, 100000000], // variant cap in bit/s (720p class); raise for 1080p/4K
  cacheMB: [10, 4, 64],
  rssSoftMB: [48, 24, 256],           // restart the proxy when idle above this
  rssHardMB: [110, 48, 512],          // restart immediately above this
  window: [3, 2, 10],                 // live segments exposed to the player
  holdback: [1, 0, 3],                // newest segments hidden from the player and prefetched instead
  prefetchAhead: [2, 1, 6],
  servedKeepMs: [8000, 1000, 60000],  // the LG pipeline requests every segment twice
  // Connection hygiene. Some home routers drop Wi-Fi for every client when one device opens many new
  // connections to many hosts in a short time, so the proxy keeps its footprint small by default.
  maxSockets: [2, 1, 8],              // parallel connections per upstream host
  idleSocketMs: [20000, 2000, 120000], // close kept-alive connections to hosts unused for this long
  zapSettleMs: [8000, 0, 60000],      // neighbour warm-up starts only after the viewer stays this long on a channel
  prewarmIntervalMs: [15000, 200, 600000], // background variant lookups at start-up, one per interval, only while idle
  paceKbps: [12000, 0, 1000000]       // per-download rate limit after a 1 MB burst; 0 disables pacing
};
var DEFAULT_HEDGE = [];               // parallel duplicate downloads are off by default; e.g. [2500] enables one

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return fallback; }
}

function writeJsonAtomic(file, value) {
  var tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2) + '\n');
  fs.renameSync(tmp, file);
}

function validInt(v, range) {
  return typeof v === 'number' && v % 1 === 0 && v >= range[1] && v <= range[2];
}

// Returns { config, warnings }. Invalid values fall back to their defaults.
function parseConfig(user) {
  var cfg = {}, warnings = [];
  user = user && typeof user === 'object' ? user : {};
  Object.keys(INTEGERS).forEach(function (k) {
    var range = INTEGERS[k];
    if (user[k] === undefined) cfg[k] = range[0];
    else if (validInt(user[k], range)) cfg[k] = user[k];
    else { cfg[k] = range[0]; warnings.push(k + ' must be an integer between ' + range[1] + ' and ' + range[2]); }
  });
  var hedge = user.hedgeMs === undefined ? DEFAULT_HEDGE : (typeof user.hedgeMs === 'number' ? [user.hedgeMs] : user.hedgeMs);
  if (Array.isArray(hedge) && hedge.length <= 3 && hedge.every(function (x) { return validInt(x, [0, 200, 30000]); })) cfg.hedgeMs = hedge;
  else { cfg.hedgeMs = DEFAULT_HEDGE; warnings.push('hedgeMs must be a list of up to three integers between 200 and 30000'); }
  if (cfg.rssHardMB <= cfg.rssSoftMB) { cfg.rssHardMB = cfg.rssSoftMB * 2; warnings.push('rssHardMB must be above rssSoftMB'); }
  cfg.debug = user.debug === true;
  return { config: cfg, warnings: warnings };
}

function loadConfig() {
  return parseConfig(readJson(path.join(HOME, 'config.json'), {})).config;
}

module.exports = {
  HOME: HOME,
  RUN_DIR: RUN_DIR,
  CHANNELS_FILE: path.join(HOME, 'channels.json'),
  STATE_DIR: path.join(HOME, 'state'),
  parseConfig: parseConfig,
  loadConfig: loadConfig,
  readJson: readJson,
  writeJsonAtomic: writeJsonAtomic
};
