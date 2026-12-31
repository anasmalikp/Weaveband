# Sync during screen lock: validation

## Findings in the app

- The former sync lease expired three minutes after it began, regardless of incoming progress.
- A transfer did not request its foreground service when it began. The policy waited until backgrounding, when Android may restrict foreground-service creation.
- Screen-lock and host-destroy handlers could send sensor or sport stop commands into an active history transfer.
- Raw sync always requested three days before reading the successful-upload checkpoint.
- App activation could start another full sync shortly after a completed sync.

These are code findings that can contribute to the reported behavior; the particular Honor phone's runtime cause was not confirmed with device logs.

## Changes

- Begin temporary connected-device foreground protection during the visible connection/cache-loading phase, and hand it to history sync before releasing the earlier lease.
- Preserve an active transfer across screen lock and avoid sensor/sport stop commands in its lifecycle cleanup.
- Refresh a sync lease on native progress and completed BLE commands. Expire after three minutes without progress or fifteen minutes total; adding an owner cannot extend the total budget. There is one deadline callback, with no recurring polling or added wake lock.
- Cancel expired sync continuations, preserve already committed records, report a paused sync, and permit retry.
- Reconnect the remembered band promptly on app resume when no connection, scan, disconnect or BLE command is already active. Respect manual disconnect and existing reconnect consent.
- Read the successful-upload checkpoint before choosing the raw BLE history window. Repeated current-day syncs read two days to retain overnight overlap; gaps can expand to seven days; the first sync retains the former three-day default. Explicit requested windows remain honored.
- Avoid repeating a successfully completed full sync for five minutes on automatic activation/reconnection. Pull-to-refresh and manual band connection still force a sync, and a failed sync remains eligible to retry. The in-memory cooldown is scoped to account, backend and band.
- Added metadata-only lifecycle/protection logs. No heart-rate values, coordinates or other health readings were added to these logs.

## Validation

- Focused JavaScript suites: 111 passed across 7 suites (App, valdusSync, healthSync, connectionAttempt, BandStatusCard, WorkoutActivityPanel and WorkoutPicker).
- Full suite after final source changes: 296 passed, 5 failed, 301 total. The unchanged failures are the previously observed date-based HeartHistoryCard (2), sleep (2) and SleepPresentation (1) cases.
- Native sync-lease and connection-policy checks pass, including progress after the former three-minute cutoff, inactivity expiry, absolute budget, connection-to-sync handoff, late completion, sensor cleanup and foreground reconnect gates. Widget and scan-name regressions also pass.
- TypeScript passed. Targeted ESLint has zero errors and one pre-existing Home inline-style warning.
- Tests simulate lock/unlock during an unresolved transfer, duplicate-sync prevention after completion and reconnection, forced pull-to-refresh, lease handoff, interrupted-transfer recovery and checkpoint-based read windows.

## Limitations and platform references

Release build succeeded: 1.1.1000408 (1000408), with universal and ABI-specific APKs. Native Java compilation and the build's ECG library packaging verification passed. The universal APK is WeaveBand-1.1.1000408-1000408.apk in this artifacts directory.

No physical Honor lock-screen test or battery measurement was performed, and this task did not install an APK. A first sync can still require substantial BLE history transfer. Existing dataset/upload checkpoints preserve completed work; this change does not add packet-level resume support to the manufacturer's protocol.

Android documents restrictions on starting foreground services after backgrounding: https://developer.android.com/develop/background-work/services/fgs/restrictions-bg-start

Honor documents that its app-launch/background management can terminate apps and provides per-app Run in background controls: https://www.honor.com/uk/support/content/en-us00406916/

## Logs

- lock-sync-tests.log
- lock-sync-full-tests.log
- lock-sync-native-tests.log
- lock-sync-typecheck.log
- lock-sync-lint.log
- lock-sync-release.log
