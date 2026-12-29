# Floating band control validation

## Changes

- Replaced the scrolling sync card with a persistent top-left band button.
- While syncing, a spinning outer arc indicates activity and the inner ring shows actual reported sync progress.
- Once syncing finishes, the ring shows battery percentage: red at 20% or below and green above 20%. Unknown battery levels remain neutral.
- Tapping opens an anchored, dismissible panel with band name, connection state, battery, last sync, current reported activity, Manage band and Sync now.
- Reduced duplicate Home headings, status paragraphs and navigation captions. Detailed measurement guidance remains available.
- The panel clamps to the viewport and scrolls in small landscape or split-screen layouts. Motion follows the existing reduced-motion and foreground settings.

## Checks

- Final focused tests: 97 passed across 5 suites, covering band controls, battery thresholds, actual sync progress, menu actions, reduced motion, narrow layouts, App integration and workout regressions.
- TypeScript passed in the final release build.
- Targeted ESLint: zero errors, one inline-style warning for the Home header padding adjustment.
- Full suite: 273 passed, 5 failed across 3 unchanged history/sleep suites. The same failures reproduce independently with fixed-date fixtures: HeartHistoryCard (2), sleep (2), SleepPresentation (1). These remain unresolved outside this UI change.
- Opening the panel adds no Bluetooth reads. The spinner stops while idle and when motion is disabled; no additional polling was introduced.
- No phone installation or screenshots were performed. Native on-device appearance and physical battery usage have not been measured for this change.

## Logs

Release build succeeded: version 1.1.1000406 (1000406). The build verified ECG library packaging for arm64-v8a and armeabi-v7a. Versioned universal and arm64 APKs are available in this artifacts directory; neither was installed.

- floating-band-final-tests.log
- floating-band-final-lint.log
- floating-band-full-tests.log
- floating-band-unrelated-tests.log
- floating-band-final-release.log
