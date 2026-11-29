# Writing an adapter

An adapter teaches the bridge one Live TV implementation. Different webOS generations ship different Live TV
code, so patches are **never** applied blindly: each adapter lists exact anchors and the patcher refuses unless every
anchor occurs exactly once in the device's stock file.

## Layout

```
adapters/<id>/adapter.js    description, paths, detection, tested stock hashes
adapters/<id>/patches.js    list of { file, anchor, position: 'before'|'after', text }
adapters/index.js           registry (order matters: first match wins)
```

## Fields

| Field | Description |
|---|---|
| `id`, `description` | identifier and human-readable name |
| `matches(sys)` | cheap pre-filter on the detection result (`webosRelease`, probed files) |
| `targets` | `{ name: absolutePath }` of stock files to patch |
| `patches` | insertions; `@BRIDGE_PORT@` and `@BRIDGE_QML@` are filled in at run time |
| `liveTvAppId`, `uiExecutable` | app to relaunch and process to restart after mounting |
| `checkpointDirs` | snapshot/CRIU directories to hide so the UI starts from the patched QML |
| `readBroadcastChannels(fs)` | read-only list of `{ id, number }` of broadcast channels |
| `testedStock` | sha256 of stock files on devices that were verified end to end |

## Porting to a new generation

1. Collect the Live TV QML/JS of your firmware **on your TV** (do not publish LG files).
2. Find equivalents of the three integration points: hosting a QML component in the Live TV window, the place
   where a channel change request is dispatched, and the channel list model.
3. Write the smallest possible insertions, reusing `src/qml/IptvBridge.qml`. If its assumptions do not hold
   (model API, banner, video stop/start), add a generation-specific QML file instead of branching inside it.
4. Add synthetic anchor tests: `test/patcher.test.js` already runs every registered adapter.
5. Run `sh diagnose.sh`, `sh install.sh --experimental`, then `test/device/zap-test.sh` on the TV.
6. Open a pull request with the device report. Add your stock hashes to `testedStock` only after the full test.
