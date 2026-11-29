'use strict';
// Insertions applied to the stock QML on the device at start-up. Each anchor must occur exactly once in
// the stock file, otherwise nothing is patched. @BRIDGE_PORT@ and @BRIDGE_QML@ are filled in by the patcher.

var MAIN_VIEW_LOADER = [
  '',
  '    Timer {',
  '        interval: 400',
  '        running: true',
  '        onTriggered: {',
  '            var request = new XMLHttpRequest();',
  '            request.open("GET", "http://127.0.0.1:@BRIDGE_PORT@/health/loaded", true);',
  '            request.send();',
  '        }',
  '    }',
  '',
  '    property var localIptv: iptvBridgeLoader.item',
  '    Loader {',
  '        id: iptvBridgeLoader',
  '        anchors.fill: parent',
  '        z: -1',
  '        active: mainRoot.isActivate && globalVars.appId === "com.webos.app.livetv"',
  '        source: "file://@BRIDGE_QML@"',
  '    }',
  ''
].join('\n');

var MAIN_VIEW_DEACTIVATE = [
  '        if (localIptv)',
  '            localIptv.stopLocal("", false);'
].join('\n');

var CHANNEL_CHANGER_HOOK = [
  '        if (activate && globalVars.appId === "com.webos.app.livetv" &&',
  '                globalVars.inputType === "TV" && pipelineId &&',
  '                mainViewRoot.localIptv &&',
  '                mainViewRoot.localIptv.handle(changeOperation, _channelChangeValue, _currentChannelId)) {',
  '            _channelChangeFunction = null;',
  '            _channelChangeValue = null;',
  '            _isChannelChanging = false;',
  '            return true;',
  '        }',
  ''
].join('\n');

// Adds internet channels as extra rows of the Live TV channel model, cloned from a broadcast row.
// Rows whose number is already taken by a broadcast channel are skipped.
var CHANNEL_MODEL_FUNCTION = [
  '    function addInternetChannels(configured) {',
  '        if (globalVars.appId !== "com.webos.app.livetv" || globalVars.inputType !== "TV" || !configured)',
  '            return false;',
  '        var byId = {};',
  '        var byNumber = {};',
  '        var template = null;',
  '        var fallback = null;',
  '        for (var index = 0; index < channelList.length; index++) {',
  '            var existing = channelList[index];',
  '            var existingId = String(existing[fieldId.channelId]);',
  '            byId[existingId] = index;',
  '            byNumber[String(existing[fieldId.channelNumber])] = existingId;',
  '            if (existingId.indexOf("iptv_bridge_") === 0)',
  '                continue;',
  '            var mode = existing[fieldId.channelModeId];',
  '            if (!template && mode === 1 && existing[fieldId.channelTypeId] === 4)',
  '                template = existing;',
  '            if (!fallback && (mode === 0 || mode === 1 || mode === 2))',
  '                fallback = existing;',
  '        }',
  '        template = template || fallback;',
  '        if (!template)',
  '            return false;',
  '        var list = channelList.slice(0);',
  '        var added = false;',
  '        for (var i = 0; i < configured.length; i++) {',
  '            var channel = configured[i];',
  '            if (byId[channel.id] !== undefined) {',
  '                channelIdIndex[channel.id] = byId[channel.id];',
  '                continue;',
  '            }',
  '            if (byNumber[channel.number] !== undefined)',
  '                continue;',
  '            var row = template.slice(0);',
  '            row[fieldId.channelId] = channel.id;',
  '            row[fieldId.signalChannelId] = channel.id;',
  '            row[fieldId.chanCode] = channel.id;',
  '            row[fieldId.programId] = 0;',
  '            row[fieldId.channelNumber] = channel.number;',
  '            row[fieldId.channelName] = channel.name;',
  '            row[fieldId.skipped] = false;',
  '            row[fieldId.locked] = false;',
  '            row[fieldId.scrambled] = false;',
  '            row[fieldId.descrambled] = true;',
  '            row[fieldId.Invisible] = false;',
  '            row[fieldId.favoriteGroup] = [];',
  '            row[fieldId.groupIdList] = [0, 1];',
  '            row[fieldId.imgUrl] = channel.logo || "";',
  '            row[fieldId.ipChanServerUrl] = channel.url;',
  '            row[fieldId.IPChannelCode] = "";',
  '            row[fieldId.ipChanInteractive] = false;',
  '            channelIdIndex[channel.id] = list.length;',
  '            signalIdIndex[list.length] = channel.id;',
  '            list.push(row);',
  '            added = true;',
  '        }',
  '        if (added)',
  '            channelList = list;',
  '        return added;',
  '    }',
  '',
  ''
].join('\n');

module.exports = [
  { file: 'MainView.qml', anchor: '    anchors.fill: parent\n    focus: true\n', position: 'after', text: MAIN_VIEW_LOADER },
  { file: 'MainView.qml', anchor: '    onDeactivate: {\n', position: 'after', text: MAIN_VIEW_DEACTIVATE + '\n' },
  {
    file: 'ChannelChanger.qml',
    anchor: '        if (globalVars.interactiveAppModel && !globalVars.interactiveAppModel.isPipelineChanging()) {',
    position: 'before',
    text: CHANNEL_CHANGER_HOOK
  },
  { file: 'LiveTVChannelModel.qml', anchor: '    function getSimplifiedChannelList() {', position: 'before', text: CHANNEL_MODEL_FUNCTION }
];
