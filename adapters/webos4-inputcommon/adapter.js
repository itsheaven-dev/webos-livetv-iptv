'use strict';
// Adapter: webOS 4.x Live TV implemented by com.webos.app.inputcommon (QML).
// Verified on LG 49LK5730PVC, webOS TV Lite 4.4.3, firmware 05.50.70 (see docs/compatibility.md).
var QML = '/usr/palm/applications/com.webos.app.inputcommon/qml';

module.exports = {
  id: 'webos4-inputcommon',
  description: 'webOS 4.x Live TV (com.webos.app.inputcommon QML UI)',

  // Coarse pre-filter; the decisive check is that every patch anchor matches exactly once.
  matches: function (sys) {
    return /^4\./.test(sys.webosRelease || '') && sys.files[QML + '/MainView.qml'] === true;
  },

  liveTvAppId: 'com.webos.app.livetv',
  uiExecutable: '/usr/bin/com.webos.app.inputcommon',

  // Broadcast channels as exported by tvservice for the Live TV UI. Read-only: never written.
  readBroadcastChannels: function (fs) {
    var data = JSON.parse(fs.readFileSync('/mnt/lg/cmn_data/simplified_chlist.json', 'utf8'));
    var f = data.names;
    return data.values.map(function (row) { return { id: String(row[f.channelId]), number: String(row[f.channelNumber]) }; });
  },

  // Live TV is restored from a CRIU snapshot at boot; empty bind-mounted checkpoint directories force a
  // fresh start so the patched QML is actually loaded.
  checkpointDirs: ['/tmp/checkpoint/com.webos.app.inputcommon', '/mnt/lg/cmn_data/checkpoint/com.webos.app.inputcommon'],

  targets: {
    'MainView.qml': QML + '/MainView.qml',
    'ChannelChanger.qml': QML + '/Model/ChannelChanger.qml',
    'LiveTVChannelModel.qml': QML + '/Model/LiveTVChannelModel.qml'
  },

  // sha256 of stock files on devices where this adapter was tested end to end.
  testedStock: [
    {
      device: 'LG 49LK5730PVC, webOS TV Lite 4.4.3, firmware 05.50.70',
      files: {
        'MainView.qml': '60d320d2941f3270058f09113f463bd9240c1c9849d2875269dc8977232b7d65',
        'ChannelChanger.qml': '1d3f76734df647e1a4a75b571e43d3999331a866dd3b645f3d7ea3fb1613db9f',
        'LiveTVChannelModel.qml': '634626b2350c75e2338e4083e34d96075e50e1186accc48cb354bd0da6b908fa'
      }
    }
  ],

  patches: require('./patches')
};
