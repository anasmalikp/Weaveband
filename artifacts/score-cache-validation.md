# Backend score caching validation

Release commit: `15ba2ee3900f313db75e41ef807a7c0247ebb08a`.
Repository: `anasmalikp/weaveband_backend`, deployed through Render auto-deploy of main.

Implemented:

- Persistent per-user/band/day/time-zone/format/version score caches.
- Versioned daily source summaries with aggregate metadata and precise, bounded scoring-input chunks.
- Durable coalesced jobs, atomic leases, crash recovery, retry backoff and one reused calculation thread per consumer.
- Revision/write fences and profile/capability/calibration/ownership context invalidation, including backfills and workout changes.
- Read-only cache hits, explicit current/updating/pending responses, and lazy migration from existing biometric history.
- Bounded time-zone formatter reuse to reduce calculation memory use.
- Optional standalone worker entry point; current rollout embeds one consumer in the existing service.

Validation:

- Unit/regression suite: 31 passed, 0 failed. Database suite skipped in that command and run separately below.
- MongoDB 7.0.17 integration/load suite: 12 passed, 0 failed, 0 skipped.
- Synthetic workload: 20 users, 8,000 stored source records each (160,000 total), competing consumers and exact result comparisons.
- 200 concurrent cached reads completed in 129 ms total on this local test system. This is not a production latency or capacity guarantee.
- Additional authenticated HTTP checks: 20 users, 40 upload/replay requests, 500 input readings, 0 duplicate records; workout save/edit, profile update, ownership/auth checks and score reads passed.
- Recovery checks: expired leases, failed calculation, concurrent mutation during scoring, incomplete summary partitions, duplicate job claims, automatic background loop and purged data.
- Cache tests forbid raw-history reads and database writes during unchanged score requests.
- Final synthetic process RSS snapshot: 467 MiB. This includes the data generator, retained fixtures, web/database test code and two worker threads; it is not the production web process's measured memory.
- Existing raw records remain intact. No phone/band polling, phone installation, production health dumps or screenshots were used.

Logs: `score-cache-unit-tests.log`, `score-cache-load-test.log`.
Design, test reproduction and rollback: backend `SCORING_PIPELINE.md`.

Deployment verified: production `/api/version` reports `daily-summary-jobs-v1` and the exact release commit. Startup completed with the new collection indexes. The public health endpoint returns 200; an unauthenticated score request returns 401. No production health records were read during verification.
