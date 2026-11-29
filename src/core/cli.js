'use strict';
// Command line entry point used by the shell scripts (ES5).
//   detect [--json]                         device and compatibility report
//   prepare <outDir> [--experimental]       build patched QML + plan.sh for the runtime
//   baseline                                remember the current broadcast channel count
//   import <file.m3u|http(s) URL> [--replace] [--start N]
//   list | remove <number> | validate
var fs = require('fs'), path = require('path');
var config = require('./config');
var detect = require('./detect');
var patcher = require('./patcher');
var channelsLib = require('./channels');
var m3u = require('./m3u');

var BASELINE_FILE = path.join(config.STATE_DIR, 'broadcast-baseline.json');
var MIN_BROADCAST_RATIO = 0.9;

function fail(msg, code) { process.stderr.write('iptv-bridge: ' + msg + '\n'); process.exit(code || 1); }
function flag(args, name) { var i = args.indexOf(name); if (i < 0) return false; args.splice(i, 1); return true; }
function option(args, name, fallback) {
  var i = args.indexOf(name);
  if (i < 0) return fallback;
  var v = args[i + 1];
  args.splice(i, 2);
  return v;
}
function shellQuote(s) { return "'" + String(s).replace(/'/g, "'\\''") + "'"; }
function loadChannels() { return config.readJson(config.CHANNELS_FILE, []); }

function withAdapter(cb) {
  detect.detect(function (sys) { cb(sys, detect.selectAdapter(sys)); });
}

function cmdDetect(args) {
  var json = flag(args, '--json');
  withAdapter(function (sys, sel) {
    var report = {
      device: { model: sys.model, firmware: sys.firmware, webos: (sys.webosName + ' ' + sys.webosRelease).trim(), api: sys.webosApi,
        arch: sys.arch, kernel: sys.kernel, node: sys.node, memoryMB: sys.memTotalMB, root: sys.root },
      components: sys.files,
      adapter: sel.adapter ? sel.adapter.id : null,
      support: sel.level,
      overlayActive: !!sel.active,
      stockHashes: sel.hashes,
      notes: sel.reasons.concat(config.parseConfig(config.readJson(path.join(config.HOME, 'config.json'), {})).warnings
        .map(function (w) { return 'config.json: ' + w; }))
    };
    if (json) return console.log(JSON.stringify(report, null, 2));
    var d = report.device;
    console.log('Model          ' + (d.model || 'unknown'));
    console.log('Firmware       ' + (d.firmware || 'unknown'));
    console.log('webOS          ' + (d.webos || 'unknown') + (d.api ? ' (API ' + d.api + ')' : ''));
    console.log('CPU / kernel   ' + d.arch + ' / ' + d.kernel);
    console.log('node / RAM     ' + d.node + ' / ' + d.memoryMB + ' MB');
    console.log('root           ' + (d.root ? 'yes' : 'NO'));
    Object.keys(sys.files).forEach(function (p) { console.log((sys.files[p] ? '  [x] ' : '  [ ] ') + p); });
    console.log('Adapter        ' + (report.adapter || 'none') + (report.overlayActive ? ' (overlay active)' : ''));
    console.log('Support level  ' + report.support);
    if (report.stockHashes) Object.keys(report.stockHashes).forEach(function (n) { console.log('  sha256 ' + report.stockHashes[n] + '  ' + n); });
    report.notes.forEach(function (n) { console.log('  - ' + n); });
  });
}

function broadcastChannels(adapter) {
  try { return adapter.readBroadcastChannels(fs); } catch (e) { return null; }
}

function generationAdapter(cb) {
  detect.detect(function (sys) {
    var adapter = detect.adapterFor(sys);
    if (!adapter) fail('no adapter for this webOS release', 3);
    cb(adapter);
  });
}

function cmdBaseline() {
  generationAdapter(function (adapter) {
    var list = broadcastChannels(adapter);
    if (!list) fail('broadcast channel list is not readable', 4);
    try { fs.mkdirSync(config.STATE_DIR); } catch (e) { /* exists */ }
    config.writeJsonAtomic(BASELINE_FILE, { count: list.length, at: new Date().toISOString() });
    console.log('broadcast baseline: ' + list.length + ' channels');
  });
}

function cmdPrepare(args) {
  var experimental = flag(args, '--experimental'), out = args[0];
  if (!out) fail('usage: prepare <outDir> [--experimental]');
  var cfg = config.loadConfig();
  withAdapter(function (sys, sel) {
    if (!sys.root) fail('root access is required', 2);
    if (sel.active) fail('the overlay is active; stop it before preparing', 3);
    if (!sel.adapter) fail('this firmware is not supported: ' + sel.reasons.join('; '), 3);
    if (sel.level !== 'tested' && !experimental) {
      fail('stock Live TV files differ from every tested device (' + sel.adapter.id + ' anchors match). ' +
        'Re-run with --experimental to try it; see docs/compatibility.md', 3);
    }
    var broadcast = broadcastChannels(sel.adapter);
    if (!broadcast || !broadcast.length) fail('broadcast channel list is empty or unreadable, not starting', 4);
    var baseline = config.readJson(BASELINE_FILE, null);
    if (baseline && broadcast.length < Math.floor(baseline.count * MIN_BROADCAST_RATIO)) {
      fail('broadcast list shrank from ' + baseline.count + ' to ' + broadcast.length +
        ' channels (rescan in progress?); not starting. Run "iptv-bridge baseline" if this is intended.', 4);
    }
    var list = loadChannels(), errors = channelsLib.validate(list);
    if (errors.length) fail('channels.json: ' + errors.join('; '), 5);
    var taken = {};
    broadcast.forEach(function (c) { taken[c.number] = true; });
    var clash = list.filter(function (c) { return taken[c.number]; }).map(function (c) { return c.number; });
    if (clash.length) fail('channel numbers already used by broadcast channels: ' + clash.join(', '), 5);

    var qmlPath = path.join(out, 'IptvBridge.qml');
    var values = { PORT: cfg.port, QML: qmlPath };
    var result = patcher.applyPatches(sel.stock, sel.adapter.patches, values);
    if (!result.ok) fail('patching failed: ' + result.errors.join('; '), 3);
    try { fs.mkdirSync(out); } catch (e) { /* exists */ }
    var bridgeQml = fs.readFileSync(path.join(config.HOME, 'src', 'qml', 'IptvBridge.qml'), 'utf8');
    fs.writeFileSync(qmlPath, patcher.fill(bridgeQml, values));
    var mounts = [];
    Object.keys(result.files).forEach(function (name) {
      var file = path.join(out, name);
      fs.writeFileSync(file, result.files[name]);
      mounts.push(file + ':' + sel.adapter.targets[name]);
    });
    fs.writeFileSync(path.join(out, 'plan.sh'), [
      'ADAPTER=' + shellQuote(sel.adapter.id),
      'SUPPORT=' + shellQuote(sel.level),
      'LIVETV_APP=' + shellQuote(sel.adapter.liveTvAppId),
      'UI_EXE=' + shellQuote(sel.adapter.uiExecutable),
      'CHECKPOINT_DIRS=' + shellQuote(sel.adapter.checkpointDirs.join(' ')),
      'FILE_MOUNTS=' + shellQuote(mounts.join(' ')),
      'EXPECTED_COUNT=' + (broadcast.length + list.length),
      'PORT=' + cfg.port
    ].join('\n') + '\n');
    fs.writeFileSync(path.join(out, 'plan.json'), JSON.stringify({ adapter: sel.adapter.id, level: sel.level, hashes: sel.hashes }));
    console.log('prepared ' + sel.adapter.id + ' (' + sel.level + '), ' + list.length + ' internet channels');
  });
}

function readSource(src, cb) {
  if (!/^https?:\/\//i.test(src)) {
    try { return cb(null, fs.readFileSync(src, 'utf8')); } catch (e) { return cb(e); }
  }
  require('../proxy/http-client').installSystemCa();
  require('../proxy/http-client').createClient({ userAgent: 'iptv-bridge' }).fetch(src, function (err, buf) {
    cb(err, buf && buf.toString('utf8'));
  });
}

function cmdImport(args) {
  var replace = flag(args, '--replace');
  var cfg = config.loadConfig();
  var start = +option(args, '--start', cfg.numberingStart);
  var src = args[0];
  if (!src) fail('usage: import <file.m3u|URL> [--replace] [--start N]');
  if (!(start >= 1 && start <= 9999 && start % 1 === 0)) fail('--start must be a channel number between 1 and 9999');
  readSource(src, function (err, text) {
    if (err) fail('cannot read ' + src + ': ' + err.message);
    var entries = m3u.parseM3U(text);
    if (!entries.length) fail('no channels found in ' + src);
    generationAdapter(function (adapter) {
      var broadcast = broadcastChannels(adapter);
      if (!broadcast) fail('cannot read the broadcast channel list, numbering would be unsafe', 4);
      var merged = channelsLib.mergeImport(loadChannels(), entries, {
        replace: replace, start: start, reserved: broadcast.map(function (c) { return c.number; })
      });
      var errors = channelsLib.validate(merged);
      if (errors.length) fail(errors.join('; '), 5);
      config.writeJsonAtomic(config.CHANNELS_FILE, merged);
      console.log('imported ' + entries.length + ' entries, ' + merged.length + ' internet channels in total');
    });
  });
}

function cmdList() {
  loadChannels().forEach(function (c) { console.log(c.number + '\t' + c.name + (c.group ? '\t[' + c.group + ']' : '')); });
}

function cmdRemove(args) {
  var number = args[0], list = loadChannels();
  var next = list.filter(function (c) { return c.number !== number; });
  if (next.length === list.length) fail('no internet channel with number ' + number);
  config.writeJsonAtomic(config.CHANNELS_FILE, next);
  console.log('removed ' + number);
}

function cmdValidate() {
  var errors = channelsLib.validate(loadChannels());
  if (errors.length) fail(errors.join('\n'), 5);
  console.log('channels.json is valid');
}

var args = process.argv.slice(2), cmd = args.shift();
var commands = { detect: cmdDetect, prepare: cmdPrepare, baseline: cmdBaseline, 'import': cmdImport, list: cmdList, remove: cmdRemove, validate: cmdValidate };
if (!commands[cmd]) fail('unknown command "' + (cmd || '') + '"; use one of: ' + Object.keys(commands).join(', '));
commands[cmd](args);
