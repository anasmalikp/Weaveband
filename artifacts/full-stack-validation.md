# Backend, web and mobile validation

Backend/web release: `675a46251974bd6b08c4ef44d4312f5743a582b6`.
Published to company repository `DevLogifex/weaveband_backend`.

## Results

- Backend unit/regression tests: 38 passed, no failures. The database suite is intentionally skipped in that command and executed separately.
- Real MongoDB integration/API suite: 12 passed, no skips or failures.
- Multi-user workload: 20 synthetic users with 8,000 stored records each, totaling 160,000 records. Additional authenticated API checks exercised 40 upload/replay requests with 500 readings and no duplicate records.
- Source/result equivalence, late history, concurrent uploads, two-worker claims, cache reuse, obsolete-version retirement, partial-summary recovery, expired leases, profile/workout edits, legacy web response fields and purge were checked.
- Dense strain overlap handling now uses a disjoint interval union. One hundred seeded scenarios matched the previous algorithm's results exactly; an 8,000-sample duration-equivalence regression is included in the unit suite.
- Final database/API suite completed in 58 seconds on the local test machine. This is not a production capacity estimate.
- Web frontend: all 3 tests passed and the Vite production build passed. Its score request now explicitly selects the legacy response format that its readiness/stress UI consumes.
- React Native frontend: all 324 tests across 40 suites passed. TypeScript passed. Lint passed with one existing inline-style warning in App.tsx.
- Native host checks passed for shared sleep decoding, foreground/background sync leases, connection policy, widget refresh and band scan names.

The five previous mobile failures came from stale date/individual-reading and six-month-view expectations. Tests now use current-day heart/sleep fixtures, exercise the actual hourly graph and current weekly sleep view, and freeze the clock where calendar boundaries are under test. The production mobile behavior is unchanged. Jest now excludes the tooling baseline from its module map.

## Live checks

The live Render endpoint now reports release `675a46251974bd6b08c4ef44d4312f5743a582b6`. It returned 200 for health/version, 401 for unauthenticated profile/band/score requests, and 204 for the browser CORS preflight. No production health records, credentials or screenshots were read.

The previous website URL `https://weaveband-backend.vercel.app/` returned HTTP 404. The current deployed frontend URL has been requested for live verification. The known Render endpoint has since switched to the published release and passed its post-deployment smoke checks.

## Original local backend edits

The original `pulseband_backend` checkout was left untouched after automatic approval review rejected replacing/moving its uncommitted files. Their intended changes were integrated into the tested release from a separate worktree. An exact tracked patch and the untracked upload test are preserved locally at `D:\Projects\FitnessBand\.tooling\backend-pending-before-675a462`.

## Logs

- `final-backend-merged-tests.log`
- `final-backend-load-tests.log`
- `final-web-tests.log`, `final-web-build.log`
- `final-mobile-tests.log`, `final-mobile-typecheck.log`, `final-mobile-lint.log`
- `final-native-policy.log`
