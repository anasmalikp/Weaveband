# Android health sync

## Inspected integration and SDK

The Android bridge uses the shipped `vpprotocol-2.3.95.15.aar` and `vpbluetooth-1.20.aar`, without replacing vendor binaries. Protocol AAR SHA-256: `9B8D808F92DB41C6BF0D361B961138484F8811DE2D2E96D7A17EB539BD222C99`.

Inspection included the actual AAR's public signatures and method bytecode, the local vendor API reference under `Android_Ble_SDK/android_sdk_source/apidoc`, `OperaterActivity.java`, and the newer `v2/health/HealthDataReadActivity.java` demo. The latter demonstrates selected-day origin reads. The shipped implementation of `readOriginDataSingleDay` constructs `ReadOriginSetting(day, position, true, watchDay)`, confirming selection semantics despite the older constructor documentation loosely describing the boolean as “today only.”

The paired hardware reported vendor device number **1216**, firmware **00.16.03** during testing on 10 December 2026. A mapping from that number to a retail model name is not supplied; the app uses the authenticated device's capability report and origin protocol rather than a guessed product name.

There is no iOS app target, native BLE bridge, vendor framework, or iOS demo/reference in this workspace. No iOS SDK calls or background modes were invented. iOS implementation and locked-phone testing require those inputs and iOS hardware.

## SDK methods and completion conditions

| Purpose | Actual Android SDK API / signal |
| --- | --- |
| Scan and connect | `startScanDevice`, `registerConnectStatusListener`, `connectDevice` |
| Ready for commands | Successful notification setup, then `confirmDevicePwd`; both successful `IPwdDataListener.onPwdDataChange` and `IDeviceFuctionDataListener.onFunctionSupportDataChange` must arrive before the bridge emits `connected` or resolves connect |
| Battery / current activity totals | `readBattery`, `readSportStep` |
| Origin history | `readOriginDataBySetting`, `ReadOriginSetting(day, 1, onlyOneDay, watchDay)`; `IOriginData3Listener` for protocols 3/5, `IOriginDataListener` otherwise; completion is `onReadOriginComplete` |
| Sleep | `readSleepDataBySetting`, `ReadSleepSetting(day, onlyOneDay, watchDataDay)`; completion is `onReadSleepComplete` |
| Separate legacy history streams | `readHRVOriginBySetting`, `readSpo2hOriginBySetting`, `readTemptureDataBySetting`, with their actual listener interfaces and completion callbacks |
| On-band manual records | `readDeviceManualData`, `DeviceManualDataType.ALL`, `IDeviceManualDetectDataListener.onReadComplete`; `onReadFail` rejects |

`getFeatures`, `deviceCommand`, `readSleepDay`, `getHealthCache`, and `saveHealthCache` are this project's React Native bridge methods, not claimed vendor SDK APIs.

## Metrics and capability boundaries

Origin adapters preserve valid pulse, blood pressure, body/surface temperature, steps, distance and energy fields. `OriginData3` additionally exposes oxygen arrays, glucose, stress and blood-component snapshots. Origin callbacks can include HRV and oxygen lists. UI pulse points use actual SDK record times; packet arrays are not assigned invented sub-sample timestamps.

Protocols 3/5 use the bundled origin transfer, avoiding competing duplicate reads. Other protocols request separate streams only when the corresponding SDK history capability is present: `isSupportAllDayHRV`, `supportSpo2hAllDay`, or `isSupportReadTempture`. General live-sensor support alone does not prove history support. This distinction matters: an initial hardware trial stalled on a separate oxygen command after the bundled history had already saved successfully.

Manual records are included only when `isSupportReadDeviceManual` is true. The SDK declares pulse, BP, oxygen, temperature, HRV, glucose, stress and blood-component manual callbacks, plus other vendor record types. Records retain their native type and timestamp; normalized values feed existing metric tiles where available. A declared callback does not establish that this firmware records that metric or has any samples.

ECG waveforms, body-composition history and workout-specific archives keep their dedicated flows. They are not inferred from general origin support. The subsequent capability-aware wellness change adds authenticated normalized uploads to the sibling Express/Mongoose backend; see [WELLNESS_ENGINE.md](WELLNESS_ENGINE.md) for its protocol, durable outbox and sensor limits. Attendance and gateway collection remain outside this change.

## Sync ownership, storage and checkpoints

`healthSync.ts` owns one active flight for the paired band. App-open, active foreground, native-ready reconnect and dashboard pull all use it. The complete flight occupies the existing BLE command queue, so user commands wait instead of competing with a transfer. Active ECG, manual measurement or workout recording prevents a history flight. Page rendering consumes committed history instead of issuing another history transfer.

On launch, encrypted cached data is restored before reconnect. Offline, missing-permission and Bluetooth failures preserve visible readings. Connection loss cancels the current sync generation, clears pull indicators, and leaves committed data intact. A cancelled generation cannot publish late results into another band/session. Changing the paired band selects a separate cache.

History and checkpoints are one versioned JSON snapshot per band, encrypted with the existing Android Keystore AES-GCM key and stored using a checked synchronous `SharedPreferences.commit` on a single storage executor. This reuses the project's persistence primitives; SDK calls remain on the main looper. Only successful storage commits publish data or advance batch checkpoints. A fully completed flow commits `lastSuccessAt` separately; partial success never relabels the previous full-sync time. Do not clear data in response to decryption or storage errors.

The cache stores overlapping batches as upserts by native kind/date/clock, or manual kind/timestamp. Clock seconds are normalized. Sleep identity uses date and session start, so a growing end time or changing relative day offset updates the same session. Cached day offsets are recalculated on display. SDK dates/times are retained; records without usable identity fail the batch rather than receiving fabricated recording times.

Checkpoints are completed-batch times, **not** undocumented device cursors. First sync and gaps covering the retained window read full batches. Otherwise selected-day reads cover today through the checkpoint day plus one earlier overlap day, catching late/updated sleep and readings. Manual history uses full-batch upserts because no durable incremental contract was verified. The app currently bounds advertised history capacity to seven days and uses a three-day fallback if not reported; older records already saved locally remain available.

Individual bridge requests have native deadlines (60 seconds for extended history; 30 seconds for sleep). The coordinator stops starting further datasets after its three-minute budget. A native timeout resets the connection, preventing late packets from contaminating the next request. There is a 20,000-row transfer safety limit; overflow fails without advancing that batch checkpoint. Truncated sleep reports likewise cannot complete sync.

## Background behavior

The existing vendor Bluetooth service remains in the manifest. The connection is kept across an ordinary pause, and live measurements stop as before. Unexpected disconnects schedule serial reconnect attempts with capped backoff (2s, 6s, 15s, 60s, then 5min). Explicit disconnect disables automatic reconnect. Authentication readiness triggers the same sync; foreground resume retries when needed.

This is best effort while Android keeps the app process and React Native runtime executing. There is no new foreground connected-device service, Companion Device association, background location grant, or cold-start receiver. It does not promise reconnection after process death, force-stop, Doze suspension, or OEM task termination. Locked-phone reconnect must be tested separately from keeping an existing connection alive. iOS background behavior remains unimplemented, not assumed equivalent.

## Verification

Automated tests cover overlapping triggers, cache-first offline launch, foreground resume, ready reconnect, pull failure/indicator cleanup, interrupted transfers, stale generations, disk failure, repeat upserts, changing sleep offsets, incremental day overlap, full fallback after long gaps, and the bundled-versus-dedicated history distinction. TypeScript, lint and the Android release build are checked. APK verification preserves the ECG native library in every published phone architecture.

Hardware findings and remaining tests are recorded below; a passing mocked test is not a physical radio or locked-phone test.

- Samsung SM-S911B: wireless installation and authenticated band readiness observed; device 1216 / firmware 00.16.03.
- Initial completed origin and sleep batches committed 912 origin records and two sleep sessions. These are dataset counts, not a claim that every declared metric was measured.
- Final-build repeated-transfer, relaunch, foreground and locked-phone hardware checks remain unconfirmed. The final runtime-log/UI inspection request was declined, so device inspection stopped. Version 1.1.19 (21) was installed. The final 1.1.20 (22) release includes additional storage-cancellation fixes and passes all 152 tests, TypeScript, lint, release-build, signature and native-library checks. Its wireless installation timed out because the phone stopped responding at the saved address; the signed APK remains available in `artifacts/`.
- Still requires physical manipulation: wear band and record with phone disconnected, return from genuine radio range loss, and compare the new record's timestamp after reconnect. No simulated health records are inserted for these tests.

For a manual acceptance pass: note the last successful sync, disconnect the phone from the band without disabling auto-reconnect, record on the band, reconnect and verify the new record; repeat pull and check record counts do not grow from replay; interrupt a transfer and verify the previous cache after relaunch. Lock the Android phone while a real disconnect/reconnect occurs and check persistence after unlock. Repeat independently on iOS once its integration exists.
