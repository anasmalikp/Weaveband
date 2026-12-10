# PulseBand for Android

A React Native Android companion for the connected fitness band. Dark mode uses black and neon green; light mode uses white and neon green.

## Current refresh behavior

- App-open restores encrypted local health readings before reconnecting. Returning to the foreground, authenticated reconnect, and dashboard pull all use one shared sync flow.
- Follow-up syncs use verified SDK selected-day reads with overlap; first syncs and long gaps merge full batches. There is no recurring health-polling timer.
- Sync uses the same serialized BLE queue as user commands. Existing data stays visible during failures; status and the last successful sync time are shown, and the pull indicator stops on completion, failure, disconnect or timeout.
- Settings and workout records load once when first opened, then update on pull-to-refresh. Live workout reports still arrive directly from the band.
- Long history reads yield to an active workout. User commands and reads share a queue to prevent overlapping SDK operations.

Home puts daily goal rings first, followed by grouped Activity and Health & rest summaries and band controls. The steps goal and Activity panel open Activity details; the sleep goal and latest-sleep tile open Sleep; the pulse tile opens focused Heart rate details. Interactive summaries have explicit View details cues and press feedback. Goal rings use targets explicitly saved in Settings. Back returns to the previous page and retains its scroll position. Disconnected Home keeps saved readings visible alongside a connection action.

## Band controls and calibration

Home shows the confirmed band name in its header and a dedicated battery card with a native progress ring, charging/low-battery state, saved-reading context and the existing evidence-based discharge estimate. Rename now persists the SDK-confirmed name, updates Home immediately, and displays a success modal. Quiet history sync yields between transfers for interactive band actions.

Step calibration accepts either an already-adjusted app count or a raw band count from the same comparison walk. It computes a precise multiplier without rewriting raw records, and the home-screen widget uses that same multiplier. The 0.627× quick choice corresponds to an adjusted app count of 122 versus a reference count of 90 with the previous 0.85× factor. A multiplier cannot change the firmware's step-detection algorithm or guarantee agreement across different activities.

Explicit Disconnect cancels the app's current transfer, disables automatic reconnect, invokes the vendor BLE and classic Bluetooth disconnect/unpair paths, and checks Android's connection/bond state. Some Android builds require manual unpairing; a Bluetooth settings action is shown when release cannot be confirmed. Other Bluetooth devices are untouched. These changes were built without running tests or physical-device checks.

## Android home-screen widget

Settings → About PulseBand → Add home screen widget opens the launcher's pin flow where supported. You can also long-press the Android home screen, open Widgets, and choose PulseBand daily overview. The resizable widget shows saved steps, the latest recorded pulse for the day, recent sleep, goal rings and the last sync time. Tapping opens the app. It reads the existing encrypted cache and updates after app sync; it does not start its own BLE scheduler. This UI/widget change was built without running tests or device checks, as requested.

## Battery-life estimate

Battery percentages and observation times are stored locally per band, capped at 96 observations from the recent seven days. Health history is now saved in an encrypted per-band cache with atomic batch checkpoints. See [BLE sync implementation and verification](docs/BLE_SYNC.md) for exact SDK APIs, firmware findings, capability limits and background behavior.

Remaining hours = current percentage * observed discharge hours / percentage points consumed. An estimate requires at least two hours and a 3% decrease within the current observed discharge segment. Until then, the app shows Learning battery life. Charging, a percentage increase, or a backwards clock change restarts the segment. Level-only battery reports are not treated as percentages. Runtime varies with use, and charging between observations can reduce accuracy.

## Health and settings

The Heart & circulation card includes manual spot checks and recorded heart-rate history. Slide across Daily heart rate to explore hourly averages and ranges for today. The graph draws at most 24 hourly range pills and leaves gaps for missing readings. Vertical gestures continue to scroll the page, and the selected point remains after release. Screen readers have next/previous recording actions. Individual record rows are omitted from this summary. Invalid values and duplicate timestamps are omitted. Monitoring settings are read without enabling or changing monitoring. The band continues its configured recording independently of the app; pull-to-refresh retrieves records saved on the band.

Rest & recovery includes a compact sleep preview. Open View details for a dedicated Sleep page with Day/Week periods limited to the most recent seven days, time-in-bed and time-asleep summaries, and a connected stage timeline. Precision curves use the SDK's one-minute deep/light/REM/restless/awake codes; standard curves use five-minute light/deep/awake codes. Light remains labeled Light, and missing stage sequences or REM are left unreported. Period charts use only synced records, leave gaps for missing dates, and average over recorded dates rather than filling missing days with zero. Time in bed is the recorded start-to-end window. Each saved session can be selected separately; the app does not fabricate longer history or health scores.

Settings includes supported monitoring, reminders, alerts, and profile/goals. Height and weight use wheels; the sleep goal uses hh:mm and is saved as total minutes. Confirmed writes show a themed success modal. Validation, rejected changes, and save-success/read-failure outcomes have distinct messages. Capabilities are read on connection, so unsupported controls stay hidden.

The band address and confirmed configuration survive closing or swiping away the app. Connection credentials and configuration are encrypted locally with an Android Keystore key. Reopening the app or returning to it while disconnected attempts reconnection once, without polling or replaying settings. Explicit Disconnect disables automatic reconnection while retaining saved settings and a manual reconnect action. An unavailable band or disabled Bluetooth leaves the saved configuration intact.

After upgrading from a version that did not retain configuration, connect and save the profile/goals once to establish the local copy. The SDK does not expose a complete profile read, so previously unsaved profile values cannot be recovered from the band.

## ECG

Open ECG from Home or Heart & circulation. A large signal canvas combines heart rate, HRV, band-reported progress, and electrode-contact guidance. Android draws the waveform in one native Canvas view, paced by Choreographer at the active display refresh rate, with a high-refresh preference on Android 15+. A bounded ring buffer and 120 ms playout delay smooth BLE packet arrivals without inventing samples. Duplicate snapshots are ignored, missing signal remains a gap, and playback stops advancing when packets stall. Drawing pauses offscreen, in the background, and for reduced motion. Completed recordings show a static overview. Actual frame rate depends on the device and system refresh policy. Start is enabled only when the connected band advertises ECG support through the SDK. This module uses the SDK's single-lead `startDetectECG` interface; a multi-lead-only device is shown as unsupported rather than sent an incompatible command.

ECG shares the serialized measurement queue and cancellation controls. Contact loss, failed writes, empty signals, background interruption, and disconnects do not produce successful recordings. Capture stops on the band's completion report, at 60 seconds, or at 30,000 samples. Stop acknowledgments have a ten-second limit. No rhythm diagnosis or vendor disease-risk scores are displayed.

The vendor ECG/HRV JNI library is included in `android/app/src/main/jniLibs` for each ABI, independently of the protocol AAR. Native entry-point names are retained in release builds. The build wrapper verifies that every packaged ABI contains this library; native initialization failures are returned as recording errors.

Waveforms use bounded, transient, relative-amplitude previews, not calibrated mV/paper-speed axes. Invalid ADC markers create gaps; extrema are preserved when previews are reduced. Live packets are limited to ten per second, except status changes. Signal arrays are not logged, uploaded, saved to preferences, or replayed as fake live data. ECG state is retained while navigating within the current connection and cleared on disconnect. Recording on a physical ECG-capable band still requires hardware verification. SDK contract: [ECG API documentation](https://github.com/HBandSDK/Android_Ble_SDK/wiki/VeepooSDK-Android-API-Document#ecg-function).

## Workouts

Individual screens cover outdoor walking/running, indoor running, cycling, hiking, yoga, and fitness. Local animations respect reduced-motion settings and stop in the background. Screens show activity-specific measurements, a session clock, real received heart-rate samples, pause/resume when supported, finish confirmation, and saved-session summaries.

Workout state survives navigation, and active workouts are reachable from Home. Device reports can update live data without polling. Pull refresh requests current session state and saved records. Acknowledgments without status data are not treated as telemetry. Controls require device confirmation; late responses after disconnect are ignored.

Live protocol units are meters, calories, seconds/km, and meters/hour. GPS history uses meters/calories. They are converted for display; unverified legacy distance units are omitted. Missing measurements remain blank. Workout acceptance and available data depend on firmware.

## Build and install

Dependencies and local Android/JDK tools are in this workspace. The scripts prefer the project-local JDK, Android SDK, and Gradle cache.

```powershell
npm.cmd run typecheck
npm.cmd run lint
npm.cmd test -- --runInBand
npm.cmd run build:release
```

Phone release outputs: `android/app/build/outputs/apk/release/app-universal-release.apk` plus `app-arm64-v8a-release.apk` and `app-armeabi-v7a-release.apk`.
Installable copy: `artifacts/PulseBand-latest.apk`, plus a versioned copy. The old `PulseBand-1.0.apk` filename remains as a compatibility alias.

```powershell
.tooling\android-sdk\platform-tools\adb.exe -d install -r artifacts/PulseBand-latest.apk
```

The release bundles JavaScript and needs no Metro server. Local builds use the supplied development signing key. Phone APKs contain ARM libraries and are not the x86_64 emulator build. Use `npm.cmd run build:emulator` for Android Studio x86_64 virtual devices, then install `artifacts/PulseBand-emulator-x86_64-latest.apk` (or its versioned equivalent). The emulator build includes the matching React Native, Hermes and ECG native libraries, and does not overwrite the phone APKs. `npm.cmd run emulator` installs this emulator artifact when you want to launch it locally.

### Wireless installation and versions

Connect an authorized phone by USB while both devices are on the same Wi-Fi, then run `npm.cmd run wireless:setup`. Accept the phone's debugging authorization prompt if shown and rerun the command. The setup enables ADB on port 5555 and saves the phone address and hardware identity locally under ignored `.tooling/`.

Use `npm.cmd run android:wireless` to build a standalone release, install it over Wi-Fi, and launch it. Use `npm.cmd run install:wireless` to install the last release without rebuilding. USB can be disconnected after setup. If the phone reboots or its IP changes, reconnect USB and run setup again. Installation checks the saved hardware identity before targeting the address.

Each normal Gradle assemble, bundle, build, or install invocation reserves the next patch version and Android version code in `android/version.properties`, including builds from Android Studio. Keep this file when sharing the project; never reset the version code for updates. Tests, help, clean, and dry runs do not increment it. Failed builds may leave gaps. Configuration caching is disabled so version reservation runs for every build. Settings reads the version directly from the installed native APK rather than a separate label.

## Validation and implementation

Android build scripts now require successful TypeScript compilation before Gradle starts. The startup crash in 1.1.31/1.1.32 was an undefined theme variable in the Home header style; it is fixed in phone build 1.1.33. That update was installed over Wi-Fi and its running process, rendered Activity screen, band connection and successful sync were observed without fresh startup errors. The full test suite was not run for this fix.

TypeScript, ESLint, and 152 tests passed. Coverage includes shared sync triggers, cache-first launch, incremental windows, full-batch upserts, transfer interruptions, disk failures, cancellation during storage, refresh cleanup, ECG recording, saved settings, reconnection, partial auto-detect replies, manual check cancellation, battery estimation, filtering, workouts and navigation. Physical offline-recording and locked-phone reconnect tests remain separate from automated checks; see the BLE sync verification record.

React Native 0.88.1, React 19.3, TypeScript, and an Android Java bridge. BLE operations are serialized, bounded, and guarded against stale callbacks. The connection success illustration and workout animations are local React Native graphics; no embedded 3D model, sample data, account, analytics, or cloud health upload is included.

The native bridge uses the supplied Veepoo protocol SDK and Bluetooth library. Vendor binaries remain unchanged in `android/app/libs`; licensing and source attribution are retained in `docs/VENDOR_README.md`. SDK class names and license notices are implementation dependencies, not visible branding.



## App icon

The launcher uses the app's navy, soft blue ring, and pulse mark. Adaptive layers, Android themed-icon artwork, and legacy density PNGs are generated together by `powershell -ExecutionPolicy Bypass -File scripts/generate-app-icon.ps1`. Editable SVG and a 512 px preview are in `assets/brand/`.


## Performance and APK size

Run all checks is manual and can be stopped. The app no longer schedules foreground measurement batches; automatic sensor monitoring is configured on the band through the SDK. Auto-detect settings preserve confirmed values across partial replies, keep previously reported options visible, and show save results inline. A freshly unavailable option stays visible but disabled until the band reports it available again.

Settings supports Bluetooth band renaming using the SDK's `bleDeviceRename`. Names are validated using the firmware's 8-byte or 18-byte UTF-8 limit and saved only after the band confirms success. Firmware may reject renaming; Bluetooth name caches may require a reconnect or rescan.

Release builds produce a universal ARM phone APK and smaller standalone APKs for ARM64 and ARMv7. All contain the same app features, JavaScript bundle, and signing identity. Choose ARM64 for modern phones; use the universal file when the recipient's architecture is unknown. Emulator libraries are excluded from phone APKs. Architecture and ECG-library checks run before artifacts are published.

Wireless installation selects the matching architecture-specific APK when it is at least as recent as the universal artifact, and otherwise falls back to universal. `PulseBand-latest.apk` remains the broadly compatible phone build.

Goal rings use one static native Canvas view each instead of up to 180 tiny React views. Decorative tile breathing runs once after entering rather than indefinitely; read-only tiles do not run this animation. Touch feedback and entry animations remain native-driven, and decorative motion does not hold interaction handles. These changes remove unnecessary rendering work; RAM, startup, and battery improvements still require device profiling.

## Insight interpretation

Home insights explain main-sleep duration, movement relative to the saved step goal, and the context of pulse readings. Day labels are wellness heuristics rather than clinical assessments: an active step day starts at 75% of the personal goal, and low movement is below 25%. Pulse context requires at least four distinct, valid readings across two hours on the current local day; a manual burst cannot supply a daily average. A rise of 10 bpm against recent synced readings, or a synced adult average above 100 bpm, prompts higher-pulse context. Sparse records, future records, and old activity/pulse data do not establish today's pattern. The displayed average describes synced samples, not continuous all-day monitoring or a verified resting baseline.

Sleep uses the longest session per recorded day, distinguishes a possible nap or partial night, accounts for the saved goal and age-specific general guidance, and asks for a recent sync when records are old. Short-main-sleep guidance explicitly asks users to include naps in the daily total. It does not infer sleep quality from duration.

Heart-rate checks offer General, At rest, and Active contexts. Resting labels use the general adult 60-100 bpm reference, with no inference that a user is resting from pulse alone. Active labels require a saved adult age and use the approximate 220-minus-age estimate with 50%, 70%, and 85% boundaries. These estimates are not individualized safety limits. Adult ranges are not applied to a known child profile.

Guidance sources, reviewed for this change:
- [CDC: About Sleep](https://www.cdc.gov/sleep/about/)
- [American Heart Association: Target Heart Rates](https://www.heart.org/en/healthy-living/exercise-and-physical-activity/fitness-basics/target-heart-rates)

## Step validation

Open Activity details and scroll to Step validation. Choose a counted walk, seated arm movements, or a still/repeat-read test. Let earlier steps settle, note the band display, then start. Count individual footfalls; after stopping, wait about ten seconds and finish. Enter the manually counted steps and optionally the increase on the band display. Fresh reads use the existing BLE queue and leave dashboard totals and calibration unchanged. Results include raw/display deltas, factor, firmware, calculation mode, timestamps and diagnostic axis values. Tests crossing midnight, a counter reset, band/firmware change or connection change are rejected or cancelled. Keep the Activity page open during a test; leaving it discards the unfinished interval. The latest 20 completed tests are stored encrypted per band on this phone and can be shared individually. No raw IMU streaming or firmware change is enabled.
