# Faster sync validation — 1.1.1001500

## Changes

- A connection-scoped native workout-history cache reuses a completed snapshot for up to five minutes. Both home syncing and the workout screen's quiet reads share it.
- Reconnect/band switch, requested workout start/stop, reported workout activity and explicit workout-history refresh invalidate the snapshot. A stale in-flight history result cannot repopulate an invalidated cache. Empty successful reads can be reused; failures are not cached.
- The workout screen's explicit refresh forces a fresh read. Quiet refreshes may use the recent cache. No timer initiates cache refreshes.
- Late-discovered workouts and HR/route corrections no longer get discarded by the more recent general health-data checkpoint. They still undergo timestamp/future-date validation.
- Server-acknowledged workout contents are recognized by compact SHA-256 fingerprints. Unchanged workout arrays and empty unchanged raw snapshots avoid repeat queue writes/uploads when the queue is known empty. Queued/in-flight data is kept intact. Fingerprints are account-worker, device and firmware scoped, bounded, and cleared for purge; late acknowledgements cannot undo invalidation. Restart/eviction safely permits idempotent replay.
- Large routes use the same small fingerprints rather than retaining their full JSON as deduplication metadata.
- Shared health/sleep capture reuses one durable-checkpoint lookup per sync. Unchanged capabilities avoid an extra encrypted full-cache write.
- Primary health/sleep overlap and sequential BLE execution remain intact to protect recording accuracy and SDK stability. No added background polling, monitoring/sensor commands or wake locks.

The first sync after connecting still performs a full workout read. A band-only workout without a reported state event can take until the five-minute cache expires to appear in an ordinary refresh; explicitly refreshing workout history fetches it immediately.

## Verification

- 336 Jest tests passed across 41 suites, including App integration, history sharing, upload retries, scopes, forced refresh, late workout discovery, offline snapshots and purge/ACK races.
- TypeScript passed.
- Full application lint passed with the existing App.tsx inline-style warning. New/changed sync modules also passed explicit ESLint checks.
- JVM policy tests passed for history-cache expiry/invalidation/stale completion, shared sleep decoding, connection/sync leases, widget refresh and band scan names.
- SHA-256 fingerprint UTF-8 behavior was checked against Node's standard implementation, including non-ASCII/emoji and escaped lone surrogates. Large-route and bounded-cache replay cases passed.
- Release Android build succeeded, including Java compilation, Metro/Hermes bundling and all ARM APKs. The required ECG library was verified in both ABI variants.
- Universal APK signature verified. Certificate SHA-256 matches the previously installed builds: `fac61745dc0903786fb9ede62a962b399f7348f0bb6f899b8332667591033b9c`.

No physical band timing or battery-drain measurement was performed. The checks verify reduced redundant work and preservation/retry behavior. The APK was not installed on a phone or published.

## Build artifacts

Built with the existing release script and `WEAVEBAND_CI_VERSION=1001500`, above the latest published build 1001401. The local tracked version counter was not reset or downgraded.

- Universal: `WeaveBand-1.1.1001500-1001500.apk` (33,902,869 bytes)
- ARM64: `WeaveBand-1.1.1001500-1001500-arm64-v8a.apk`
- ARMv7: `WeaveBand-1.1.1001500-1001500-armeabi-v7a.apk`
- Universal APK SHA-256: `6D0167D55A5E09C9748227964A73FE0C8BECB6C33622185581192ED567EE1F83`

Logs: `faster-sync-all-tests.log`, `faster-sync-typecheck.log`, `faster-sync-lint.log`, `faster-sync-native-tests.log`, `faster-sync-release-build.log`.
