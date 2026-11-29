import QtQuick 2.6
import QtMultimedia 5.0

// Internet channel controller loaded into the stock Live TV window (see adapters/*/patches.js).
// It plays HLS through the native media pipeline (QtMultimedia -> uMediaServer) while the
// stock channel banner, channel list and remote handling keep working.
Item {
    id: bridge
    anchors.fill: parent

    readonly property string api: "http://127.0.0.1:@BRIDGE_PORT@"
    property var channels: []
    property bool debug: false
    property int activeIndex: 0
    readonly property var active: channels.length ? channels[activeIndex] : null
    readonly property string channelId: active ? active.id : ""
    property bool playing: false
    property string retainedRfId: ""
    property var retainedRfValue: null
    property int lastPosition: -1
    property bool previousAdConflict: false
    property bool readinessAnnounced: false

    function get(path, onText) {
        var request = new XMLHttpRequest();
        if (onText) {
            request.onreadystatechange = function () {
                if (request.readyState === 4 && request.status === 200)
                    onText(request.responseText);
            };
        }
        request.open("GET", api + path, true);
        request.send();
    }

    function report(value) {
        get("/log?e=" + encodeURIComponent(JSON.stringify(value)));
    }

    function loadChannels() {
        get("/channels", function (text) {
            var data = JSON.parse(text);
            channels = data.channels || [];
            debug = !!data.debug;
            report({event: "channels_loaded", count: channels.length});
        });
    }

    function channelModel() {
        return modelManager.getModel("channelModel");
    }

    function localIndex(id) {
        for (var i = 0; i < channels.length; i++) {
            if (channels[i].id === id)
                return i;
        }
        return -1;
    }

    // First and last broadcast channel of the current list, used to enter/leave the internet block.
    function neighbours() {
        var model = channelModel();
        var field = model.fieldId;
        var rows = [];
        for (var i = 0; i < model.channelList.length; i++) {
            var row = model.channelList[i];
            var mode = row[field.channelModeId];
            if (localIndex(row[field.channelId]) < 0 && (mode === 0 || mode === 1 || mode === 2) &&
                    model.checkValidChannel(row))
                rows.push(row);
        }
        rows.sort(function (a, b) {
            return Number(a[field.channelNumber]) - Number(b[field.channelNumber]);
        });
        return rows.length ? {first: rows[0][field.channelId], last: rows[rows.length - 1][field.channelId]} : null;
    }

    function announceReady() {
        if (readinessAnnounced || !channelId || !channelModel().getChannelInfoWithChannelId(channelId))
            return;
        readinessAnnounced = true;
        get("/health/ready?count=" + channelModel().channelList.length);
    }

    function playLocal(id) {
        var index = id ? localIndex(id) : activeIndex;
        if (index < 0)
            return false;
        if (playing && index === activeIndex)
            return true;
        if (playing)
            stopLocal("", false);
        var dvr = modelManager.getModel("dvrModel");
        if (dvr.recordCount > 0 || dvr.isDelayedPlaying) {
            report({event: "play_blocked_recording"});
            return false;
        }
        activeIndex = index;
        var model = channelModel();
        model.addInternetChannels(channels);
        var row = model.getChannelInfoWithChannelId(channelId);
        if (!row || !neighbours())
            return false;
        retainedRfId = model.currentChannelId;
        retainedRfValue = model.currentChannelValue;
        previousAdConflict = globalVars.displayVideo._isAlertedADconflict;
        globalVars.displayVideo._isAlertedADconflict = true;
        playing = true;
        lastPosition = -1;
        globalVars.displayVideo.stopVideo(true);
        model.currentChannelValue = {
            channel: {
                channelId: active.id,
                channelNumber: active.number,
                channelName: active.name,
                channelModeId: row[model.fieldId.channelModeId],
                channelModeName: ["Terrestrial", "Cable", "Satellite"][row[model.fieldId.channelModeId]] || "Cable",
                channelTypeId: row[model.fieldId.channelTypeId],
                channelTypeName: "Internet TV",
                signalChannelId: active.id,
                physicalNumber: Number(active.number),
                isLocked: false,
                isScrambled: false,
                isDescrambled: true,
                isSkipped: false,
                isInvisible: false,
                favoriteGroup: [],
                dualChannel: {}
            }
        };
        model.setCurrentChannelId(active.id);
        model.currentChannelUpdated();
        modelManager.getModel("channelChanger").requestShowZappingBanner(active.id);
        report({event: "local_selected", channel: active.id});
        startDelay.restart();
        return true;
    }

    function stopLocal(target, resumeRf) {
        if (!playing)
            return;
        startDelay.stop();
        player.stop();
        player.source = "";
        playing = false;
        get("/stop");
        var model = channelModel();
        if (model.currentChannelId === channelId) {
            model.currentChannelValue = retainedRfValue;
            model.setCurrentChannelId(retainedRfId);
            model.currentChannelUpdated();
        }
        globalVars.displayVideo._isAlertedADconflict = previousAdConflict;
        var destination = target || retainedRfId;
        if (resumeRf && destination !== channelId && model.getChannelInfoWithChannelId(destination)) {
            globalVars.displayVideo.startVideo(destination);
            report({event: "rf_resume_requested", channel: destination});
        }
    }

    // Called by the patched ChannelChanger. Returns true when the request was handled here.
    function handle(operation, value, rfCurrent) {
        if (!channels.length)
            return false;
        if (operation === "changeChannel" && localIndex(value) >= 0) {
            playLocal(value);
            return true;
        }
        var adjacent = neighbours();
        if (!adjacent)
            return false;
        if (playing) {
            if (operation === "channelUp" || operation === "channelDown") {
                var next = activeIndex + (operation === "channelUp" ? 1 : -1);
                if (next >= 0 && next < channels.length) {
                    playLocal(channels[next].id);
                    return true;
                }
                stopLocal(operation === "channelUp" ? adjacent.first : adjacent.last, true);
                return true;
            }
            if (operation === "changePrevious") {
                stopLocal(retainedRfId, true);
                return true;
            }
            if (operation === "changeChannel" && typeof value === "string" &&
                    channelModel().getChannelInfoWithChannelId(value)) {
                stopLocal(value, true);
                return true;
            }
            stopLocal(retainedRfId, true);
            return false;
        }
        if ((operation === "channelUp" && rfCurrent === adjacent.last) ||
                (operation === "channelDown" && rfCurrent === adjacent.first)) {
            playLocal(channels[operation === "channelUp" ? 0 : channels.length - 1].id);
            return true;
        }
        return false;
    }

    function pollTestCommand() {
        get("/cmd", function (command) {
            if (command.indexOf("play:") === 0)
                playLocal(command.slice(5));
            else if (command === "stop")
                stopLocal("", true);
        });
    }

    Timer {
        interval: 1000
        running: true
        repeat: true
        onTriggered: {
            if (!bridge.channels.length) {
                bridge.loadChannels();
                return;
            }
            if (bridge.channelModel().addInternetChannels(bridge.channels))
                bridge.channelModel().channelListUpdated();
            bridge.announceReady();
            if (bridge.debug)
                bridge.pollTestCommand();
        }
    }

    Timer {
        id: startDelay
        interval: 700 // lets the broadcast pipeline release the video decoder
        onTriggered: {
            player.source = bridge.active.url;
            player.play();
        }
    }

    MediaPlayer {
        id: player
        autoLoad: true
        onStatusChanged: {
            bridge.report({event: "media_status", status: status});
            if (status === MediaPlayer.Loaded)
                play();
        }
        onPlaybackStateChanged: bridge.report({event: "playback", state: playbackState})
        onError: {
            bridge.report({event: "media_error", code: error, message: errorString});
            bridge.stopLocal("", true);
        }
        onPositionChanged: {
            if (position - bridge.lastPosition >= 2000) {
                bridge.lastPosition = position;
                bridge.report({event: "position", value: position});
            }
        }
    }

    VideoOutput {
        anchors.fill: parent
        source: player
        visible: bridge.playing
    }

    Component.onCompleted: loadChannels()
    Component.onDestruction: {
        startDelay.stop();
        player.stop();
        player.source = "";
    }
}
