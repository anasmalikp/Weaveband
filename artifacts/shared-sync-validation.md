# Shared history capture and separate uploads

## Result

Release build succeeded: 1.1.1000410 (1000410). Universal, arm64-v8a and armeabi-v7a APKs were generated, and ECG library packaging was verified for both ABIs. The versioned universal APK is WeaveBand-1.1.1000410-1000410.apk in this artifacts directory.

Each full sync now creates a session-scoped origin snapshot and a session-scoped sleep snapshot. The same native SDK responses supply the app cache and raw backend payload. The existing live battery/activity reads, workout transfer and any distinct supplemental streams required by older protocols remain separate.

The band-status popover reports Band sync and Upload independently. Network retries use an encrypted, durable phone queue and do not require a connected band or another history download. Temporary band sync protection is released after capture and local queue commit, before HTTP finishes.

## Implementation

- Added sharedOriginHistory to the native feature dispatcher. It runs readOriginDataBySetting once and retains the existing app record decoder plus raw-block decoding. Daily heart, blood-pressure, stress, glucose, temperature, HRV and oxygen fields remain available to their existing consumers when supplied by the SDK.
- Added readSharedSleepHistory, which decodes local sleep records and raw stage sessions from one SDK sleep response. Duplicate sessions are keyed by identity. The shared decoder preserves gaps and actual sample durations; absent stage lines are not fabricated as light sleep.
- SharedHistory selects a window covering both local dataset checkpoints and the durable raw-capture checkpoint. First capture preserves retained app history; later captures preserve overnight overlap. Snapshots are isolated to the selected band/session and incomplete or stale snapshots are rejected.
- HealthSync accepts the shared reader while retaining its original fallback for older native bridges. Removed its separate three-minute whole-batch cutoff; native per-command deadlines and the background-only protection budget remain.
- Added an immutable encrypted SQLite upload queue. Queue insertion and the account/backend/band-scoped capture checkpoint commit in one transaction. Server success is required before acknowledgement removes a row. Earlier/duplicate captures cannot override a newer capture or a discard cutoff. Existing explicit wellness-device discard also clears pending raw uploads and establishes a cutoff.
- Queue capacity is bounded to 64 snapshots / 32 MiB of encrypted payload, with an explicit storage error instead of silent eviction. Existing AES-GCM vault code encrypts payloads. Owner identities are hashed for storage.
- RawUploadSync sends queued snapshots without BLE access, pauses further sends while backgrounded, and resumes on app activation or Retry upload. It adds no polling timer, wake lock or background battery exemption. A drain refreshes scores once per changed device instead of once per batch.
- Normalized wellness uploads and raw history uploads retain their existing server endpoints and share a combined Upload presentation. Network work no longer extends the band-sync status or pull-refresh indicator.

## Verification

- Full JavaScript suite: 313 passed, 5 failed, 318 total. The five unchanged date-based failures are HeartHistoryCard (2), sleep (2), SleepPresentation (1). All new and modified sync/upload suites pass.
- Integration checks count one shared origin call and one shared sleep call per sync; legacy history calls throw if invoked in the shared-path test. The app finishes band syncing and releases its transfer lease while HTTP remains unresolved.
- Retry upload is tested after disconnecting the band and performs no extra origin or sleep reads. Tests also cover persistent-store contract across worker restart, server rejection, storage failure, account isolation, disposal during HTTP, concurrent retry requests, combined upload presentation and batched score refresh.
- Local-cache checks preserve the app's detailed daily fields while preparing the raw backend payload from the same capture. Incomplete snapshots and stale-band completion cannot become upload history.
- Native JVM checks pass for shared sleep stage mapping, sample duration, missing data, clipping, lifecycle protection, bounded sync leases, reconnect policy, widget policy and scan names.
- TypeScript passes. Targeted ESLint has zero errors and one pre-existing Home inline-style warning. Release native Java compilation passes.

## Limits

No APK was installed and no physical Honor Bluetooth/battery test or screenshot was performed. Radio-speed improvement is established by eliminating duplicate SDK requests, not by an on-device timing measurement. SQLite persistence/encryption is implemented natively and compiled; the upload-worker restart tests use a durable-store test double, not an Android process-kill test.

The manufacturer still controls BLE throughput, retained history and supported day windows. Interrupted incomplete band reads may need retrying; completed upload snapshots retry from the phone queue.

## Logs

- shared-sync-tests.log
- shared-sync-full-tests.log
- shared-sync-native-tests.log
- shared-sync-typecheck.log
- shared-sync-lint.log
- shared-sync-release.log
