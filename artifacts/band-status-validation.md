# Band handover and home status — 2026-12-18

App 1.1.1000110 was installed over the existing app and launched successfully. Follow-up build 1.1.1000111 adds recording-time validation and was also installed and launched successfully.

## Changes

- The bundled SDK's `disconnectWatch` posts a 500 ms delayed task which reads its mutable current address when it runs. A quick selection can therefore disconnect the new band. Teardown now closes the captured old address through the same shared Bluetooth client. Selection waits up to three seconds for the previous GATT link to release; stale selections cannot start a connection.
- The native manager owns bounded reconnect attempts. Old companion observation stops when another band is selected. Android bonding is retained; no automatic unpair is performed.
- A complete visible sync has one flight per selected band/session. Address-tagged events from other bands are ignored. Switching cancels old continuations before another history read, upload, or checkpoint write.
- Refresh no longer enables continuous tracking or sends sensor/workout stop commands. Existing monitoring settings and ongoing recordings are left to their explicit control flows.
- Home has a band-status card: connection, staged percentage, current sync stage, errors, last successful sync and last band activity report. Native transfer callbacks advance the active stage; progress does not advance on a timer. Completion is shown only after the applicable sync stages finish.
- Passive optical-mode, ECG and workout reports populate the card. A local native snapshot restores the latest report when opening the app. Supported legacy workout-state queries run once per visible sync, with a four-second soft deadline that does not disconnect a working band. No new periodic status or sensor polling was added. Unsupported or absent sensor reports remain unknown, not inferred from enabled monitoring settings.
- Startup fallback reconnection waits for account and saved-band loading, preventing a lost reconnect when account loading finishes later.

## Validation

- 68 tests passed across App, HealthSync, sequential raw sync, BandStatusCard and wellness normalization.
- Regressions cover old-band event rejection, raw-transfer cancellation on a band switch, device-identity mismatch, monotonic transfer progress, cancellation, and visible progress/unknown sensor states.
- Updated old UI expectations for User details, removed step-validation controls, and current-date sleep fixtures. These preserve the existing product behavior rather than restoring retired test controls.
- TypeScript and targeted ESLint checks passed.
- Connection-policy JVM checks passed, including session-bound callbacks, finite reconnect attempts, widget cooldown, and scan-name handling.
- Release build and bundled ECG library verification passed for arm64-v8a and armeabi-v7a.
- Phone installation and app launch succeeded. The user confirmed that the Vanta stayed connected after the Vigor → Vanta → refresh test.

## Follow-up: recording-time rejection

The user reported `Invalid or future recording time` in the new status card while other functionality worked. The phone clock, computer clock and backend's public HTTP date agreed within the observation intervals. The raw sync previously accepted any parseable timestamp; a future or pre-2000 timestamp could reject the whole server batch. Existing sleep normalization also checked the start without checking a future end.

Build 1.1.1000111 validates every raw recording's time bounds, including sleep-stage intervals and workout ends, using the server's existing five-minute clock-skew allowance. Invalid calendar timestamps, pre-2000 dates and future records are withheld from upload. Valid records keep their original timestamps and upload normally. A bad stored future checkpoint is not used to discard all earlier valid history. The status card discloses how many recordings were withheld; it does not falsely acknowledge those records or rewrite their times. Legacy wellness normalization also rejects future sleep ends and invalid capture times. Backend validation remains unchanged.

Regression tests cover valid data surviving a mixed invalid/future batch, original timestamp preservation, correct checkpointing, and future sleep/capture metadata. The user refreshed the Vanta on 1.1.1000111 and confirmed: "Yes—sync completes." The earlier invalid/future-time error no longer blocked that physical test.

Logs: `band-status-tests.log`, `band-status-final-build.log`, `band-status-time-build.log`, `band-status-phone-connections.log`. No screenshots were captured.
