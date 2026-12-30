# Connection recovery validation

## Changed behavior

- Removed the stale “Switching bands…” sync-cancellation message from selection.
- Band controls and Manage band now report permission checking, closing a previous connection, connecting, enabling Bluetooth updates, and authentication from the active attempt. Saved-data restoration is reported separately after authentication.
- Added a 45-second end-to-end attempt deadline in addition to the native 35-second connection deadline and 3-second transport-release limit. Saved metadata/cache reads have an 8-second limit.
- Failed and cancelled attempts release the selected native connection, stop automatic retries for that attempt, clear busy state, and expose Retry connection. Users can also cancel a pending connection or search again after failure.
- Retry uses the selected band's address and configured connection code without clearing pairing, saved readings or credentials.
- Old attempt completions and late connection events cannot revive an abandoned connection. Native cleanup is address-scoped; native connection callbacks remain generation-scoped.
- A saved-data timeout keeps an authenticated link connected. Sync can be retried, and a late cache from the abandoned controller cannot overwrite a newer controller's readings.
- No new recurring polling, wake locks, background scanning or battery-optimization exemptions were added.

## Automated checks

- 131 focused tests passed in 7 suites: App, BandStatusCard, connectionAttempt, healthSync, DeviceFeatures, WorkoutPicker and WorkoutActivityPanel.
- Full suite: 291 passed, 5 failed, 296 total. The five previously observed date-based failures remain in HeartHistoryCard (2), sleep (2) and SleepPresentation (1). All connection-related suites pass in the full run.
- Native connection policy, widget policy and band scan-name checks passed, including address-scoped cancellation checks.
- TypeScript passed before release compilation; release compilation also runs TypeScript.
- Targeted ESLint has zero errors and one existing inline-style warning for Home header padding.
- Jest reports an existing package-name collision with .tooling/wellness-baseline/package.json; the suites still execute.

## Limits

Release build succeeded: version 1.1.1000407 (1000407). Universal, arm64-v8a and armeabi-v7a packages were generated. ECG library packaging was verified by the build for both supported ABIs. The versioned universal and arm64 APKs are in this artifacts directory. No installation was requested in this task.

The Honor phone was not connected for physical Bluetooth testing. These checks cover simulated permission failures, native rejections, missing callbacks, late events, cancelling, retrying, scanning after failure, saved-band reconnect recovery and stalled cache recovery. Successful pairing on that particular Honor/Android combination still needs an on-device check. No installation, screenshots or health-data capture was performed for this task.

## Logs

- connection-retry-tests.log
- connection-retry-full-tests.log
- connection-retry-native-tests.log
- connection-retry-typecheck.log
- connection-retry-lint.log
- connection-retry-release.log
