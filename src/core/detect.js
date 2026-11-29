'use strict';
// Read-only device detection and adapter selection (ES5).
var fs = require('fs'), os = require('os'), path = require('path'), childProcess = require('child_process');
var adapters = require('../../adapters');
var patcher = require('./patcher');
var config = require('./config');

var PROBE_FILES = [
  '/usr/palm/applications/com.webos.app.inputcommon/qml/MainView.qml',
  '/usr/palm/applications/com.webos.app.livetv/appinfo.json',
  '/usr/lib/qt5/plugins/mediaservice/libqtmultimedia_umedia.so',
  '/usr/sbin/umediaserver',
  '/usr/sbin/starfish-media-pipeline',
  '/var/lib/webosbrew/init.d',
  '/etc/ssl/certs/ca-certificates.crt'
];

function exists(p) { try { fs.statSync(p); return true; } catch (e) { return false; } }

function lunaSystemInfo(cb) {
  var cmd = 'luna-send -n 1 luna://com.webos.service.tv.systemproperty/getSystemInfo ' +
    '\'{"keys":["modelName","firmwareVersion","sdkVersion"]}\'';
  childProcess.exec(cmd, { timeout: 6000 }, function (err, stdout) {
    var info = null;
    try { info = JSON.parse(String(stdout)); } catch (e) { info = null; }
    cb(info && info.returnValue !== false ? info : {});
  });
}

function mountPoints() {
  try {
    return fs.readFileSync('/proc/mounts', 'utf8').split('\n').map(function (l) { return l.split(' ')[1]; });
  } catch (e) { return []; }
}

function ownMounts() {
  try {
    return fs.readFileSync(path.join(config.RUN_DIR, 'mounted.list'), 'utf8').split('\n').filter(Boolean);
  } catch (e) { return []; }
}

function detect(cb) {
  var osInfo = config.readJson('/var/run/nyx/os_info.json', {}) || {};
  lunaSystemInfo(function (lg) {
    var files = {};
    PROBE_FILES.forEach(function (p) { files[p] = exists(p); });
    cb({
      model: lg.modelName || '',
      firmware: lg.firmwareVersion || osInfo.webos_manufacturing_version || '',
      sdkVersion: lg.sdkVersion || '',
      webosName: osInfo.webos_name || '',
      webosRelease: osInfo.webos_release || '',
      webosApi: osInfo.webos_api_version || '',
      arch: os.arch(),
      kernel: os.release(),
      root: typeof process.getuid === 'function' && process.getuid() === 0,
      node: process.version,
      memTotalMB: Math.round(os.totalmem() / 1048576),
      files: files
    });
  });
}

// First adapter for this webOS generation, without inspecting stock files (enough to read channel numbers).
function adapterFor(sys) {
  for (var i = 0; i < adapters.length; i++) if (adapters[i].matches(sys)) return adapters[i];
  return null;
}

// Verifies an adapter against this device's stock files: every patch anchor must occur exactly once.
// When the bridge's own overlay covers the files, the verdict recorded by the last start is returned.
// Returns { adapter, level: 'tested'|'experimental'|'unsupported', active, stock, hashes, reasons }
function selectAdapter(sys) {
  var reasons = [], mounted = mountPoints(), own = ownMounts();
  for (var i = 0; i < adapters.length; i++) {
    var a = adapters[i];
    if (!a.matches(sys)) { reasons.push(a.id + ': not applicable to this webOS release'); continue; }
    var targets = Object.keys(a.targets).map(function (k) { return a.targets[k]; });
    var covered = targets.concat(a.checkpointDirs).filter(function (p) { return mounted.indexOf(p) >= 0; });
    var foreign = covered.filter(function (p) { return own.indexOf(p) < 0; });
    if (foreign.length) { reasons.push(a.id + ': another overlay is mounted on ' + foreign.join(', ')); continue; }
    if (covered.length) {
      var plan = config.readJson(path.join(config.RUN_DIR, 'qml', 'plan.json'), {});
      return { adapter: a, level: plan.level || 'unknown', active: true, stock: null, hashes: plan.hashes || null, reasons: ['overlay active'] };
    }
    var stock = {}, hashes = {}, missing = [];
    Object.keys(a.targets).forEach(function (name) {
      try {
        var raw = fs.readFileSync(a.targets[name]);
        hashes[name] = patcher.sha256(raw);
        stock[name] = raw.toString('utf8');
      } catch (e) { missing.push(a.targets[name]); }
    });
    if (missing.length) { reasons.push(a.id + ': missing ' + missing.join(', ')); continue; }
    var dry = patcher.applyPatches(stock, a.patches, { PORT: 1, QML: '/dev/null' });
    if (!dry.ok) { reasons.push(a.id + ': ' + dry.errors.join('; ')); continue; }
    return { adapter: a, level: patcher.supportLevel(a, hashes), active: false, stock: stock, hashes: hashes, reasons: reasons };
  }
  return { adapter: null, level: 'unsupported', active: false, stock: null, hashes: null, reasons: reasons };
}

module.exports = { detect: detect, adapterFor: adapterFor, selectAdapter: selectAdapter };
