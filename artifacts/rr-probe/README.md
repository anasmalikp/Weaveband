# RR history hardware check

The bundled protocol 2.3.95.15 binary exposes `readRRIntervalByDay`. Its actual callback model is `RRIntervalData.getData(): int[]`. This establishes SDK availability, not firmware support or measurement accuracy.

## Battery limits

- Explicit invocation only; normal sync never calls this API.
- Reads stored history without changing heart-rate, HRV, PPG or ECG monitoring settings.
- One selected day, no automatic next-day traversal or repeated BLE requests.
- A maximum 20-second transfer, 1,440 blocks and 86,400 raw integer values.
- A 30-second cooldown between accepted requests; requires the app in the foreground.
- A capped/timed-out transfer returns a partial result and resets the connection to stop late vendor packets. Ordinary app reconnection may then resume.
- No measured battery-consumption claim is made from such a short test.

## Separate hardware-test APK

`WeaveBand-rr-history.apk` is app 1.1.1000105. `WeaveBand-rr-history-test.apk` is a separate same-signature instrumentation package. The test does not add a Labs page, test button or broadcast receiver to the normal app. Remove `com.weaveband.test` when physical testing finishes.

Connect a band in our app, keep it open, and invoke:

```powershell
& .tooling/android-sdk/platform-tools/adb.exe -s <serial> shell am instrument -w -e day 0 -e position 1 com.weaveband.test/com.pulseband.RrHistoryInstrumentation
```

Day 0 is today, 1 yesterday, 2 the day before. The SDK binary clamps position 0 to 1, so retrying position 0 adds no distinct test. Each invocation waits up to 90 seconds for the normal connection, then makes at most one accepted RR request. A long normal sync may extend that wait by the request queue timeout. No automatic sensor activation or retry after a transfer failure occurs.

The instrumentation result names an app-specific JSON file, e.g. `/storage/emulated/0/Android/data/com.weaveband/files/rr-history-day0-p1.json`. Pull only that generated file into this directory, then run:

```powershell
node scripts/analyze-rr-history.mjs artifacts/rr-probe/<raw-file>.json artifacts/rr-probe/<summary-file>.json
node --test scripts/analyze-rr-history.test.mjs
```

Raw health samples are excluded from logcat and instrumentation result messages. They are not uploaded to the backend or incorporated into existing recovery/HRV scores.

## Physical results — 2026-12-17

App 1.1.1000105 was installed on the phone. The initial run returned `DISCONNECTED` before reaching the band; the user then connected each test band. Four subsequent SDK reads ran to their 20-second limit:

| User-confirmed band | Device number | Firmware | Requested history | Returned blocks / intervals | Transfer completion |
| --- | --- | --- | --- | --- | --- |
| Vigor | 1216 | 00.16.02 | Today | 0 / 0 | Not received; stopped at 20,001 ms |
| Vigor | 1216 | 00.16.02 | Yesterday | 0 / 0 | Not received; stopped at 20,001 ms |
| Vanta (ECG) | 5973 | 00.91.01 | Today | 0 / 0 | Not received; stopped at 20,002 ms |
| Vanta (ECG) | 5973 | 00.91.01 | Yesterday | 0 / 0 | Not received; stopped at 20,000 ms |

The raw JSON and corresponding `device*-summary.json` files are saved alongside this report. No intervals were returned, so beat timing, units, artifact rate and HRV cannot be assessed. These were unanswered/incomplete reads, not successful transfers explicitly reporting an empty history. The SDK write acknowledgement was not separately recorded, so these results do not prove that firmware accepted the RR command.

The user subsequently confirmed that Vanta had not been worn for a day. Its result is inconclusive for firmware support because there may be no recorded RR history. Vigor wear history is awaiting confirmation. The other ECG model has not been tested.

No continuous sensor settings were changed by the RR probe, and no recurring RR task was installed. Four accepted reads were capped at 20 seconds each (about 80 seconds total request-wait time), with no day traversal or immediate transfer retries. This is a bounded test design, not a measurement of battery consumption.

Next useful check: normal overnight wear with existing monitoring settings, then one explicit history read. Normal wear alone does not guarantee that firmware records RR intervals. If results remain absent, ask the manufacturer whether these firmware builds implement `readRRIntervalByDay`, whether RR/IBI logging must be enabled, its power cost, and the interval units/source/timestamp and gap semantics. Do not enable continuous ECG/raw optical streaming merely to fill history.

The analyzer checks sample distributions, sentinel/invalid values, distinct values, per-block timing shape, duplicate blocks and timestamp gaps. Plausible values are labelled candidates only: units, optical versus ECG origin, filtering and accuracy still require confirmation. No RMSSD/SDNN is calculated from unverified units. A timeout or an empty history does not establish absence of the sensor capability.
