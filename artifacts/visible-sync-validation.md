# Foreground sync incorrectly paused by background budget

The user confirmed that the app remained visible and the phone was unlocked when version 1.1.1000408 reported a background-limit pause.

## Cause and correction

The app's own lease counted elapsed time from the start of sync, including visible use. Its expiry handler also always instructed the user to reopen the app.

- Foreground sync now has no background-expiry timer. Native Bluetooth command timeouts remain unchanged.
- The three-minute idle limit and fifteen-minute absolute limit count background time only. Foreground time does not spend the background budget, and unlock removes any pending background expiry callback.
- Background time remains cumulative within the transfer across lock/unlock cycles; adding another owner does not extend that budget. A new sync receives a fresh budget.
- A delayed expiry callback returns without interrupting a now-visible transfer.
- When a background interruption is received by the visible app, the message directs the user to pull to refresh or tap Sync now. It does not tell an already-visible user to reopen the app.
- No recurring polling, wake lock, monitoring change or battery-optimization exemption was added.

## Verification

- Release build succeeded: 1.1.1000409 (1000409). Universal and ABI-specific APKs were generated; native compilation and ECG library packaging verification passed. The universal APK is WeaveBand-1.1.1000409-1000409.apk in this directory.
- Focused JavaScript run: 89 passed across App, BandStatusCard, healthSync and connectionAttempt.

- Native lease and lifecycle-policy checks pass. Regression cases include more than an hour of visible syncing, the transition to background after that period, unlock, cumulative background time across locks, delayed callbacks, idle expiry and stale completion.
- Full JavaScript suite: 296 passed, 5 failed, 301 total. App and connection/sync suites pass. The five pre-existing fixed-date failures remain in HeartHistoryCard (2), sleep (2) and SleepPresentation (1).
- TypeScript passed; targeted ESLint has zero errors and one pre-existing Home inline-style warning.
- No physical Honor test or installation was performed in this task. This specifically fixes the incorrect foreground pause; actual Bluetooth transfer failures continue to report their own errors.

Logs: visible-sync-native-tests.log, visible-sync-tests.log, visible-sync-full-tests.log, visible-sync-typecheck.log, visible-sync-lint.log, visible-sync-release.log.
