# Expanded workout picker validation

Release build: 1.1.1000404 (1000404).

## Implementation

- Curated 173 workout types from the supplied SDK's 188 sport enums, excluding board games, driving and ambiguous non-fitness labels. Every included key and numeric ID was checked against the SDK export.
- The picker uses reported workout control/multi-sport capabilities. Generic-only bands show Fitness alone. Water activities remain hidden without explicit water-sport suitability; a multi-sport band currently shows 161 choices.
- The SDK does not publish an exhaustive per-device sport list. These choices are capability-gated; individual firmware acceptance is established when a workout is started. A rejected start does not create a running app session.
- Added case-insensitive search, category filters, locally persisted favourites and pagination in groups of 24. Favourites are encrypted using the existing preferences storage and scoped to the account/band settings key. Stale loads cannot overwrite a different scope.
- Foot and cycle activities use relevant travel measurements. Strength, team, racket, rowing-machine and other general activities use heart rate, duration and energy; mind/body activities emphasize duration. No estimated repetitions, strokes or sets are introduced.
- Search, filters and favourite changes issue no BLE commands. The picker does not run the session clock timer. Existing bounded foreground telemetry, energy baselines and complete-session heart summaries are retained.

## Checks

- All 111 focused tests across seven suites pass, covering search, categories, persistence/remount, account/band isolation, SDK keys, capability gating, water-mode filtering, relevant metrics, rejected starts and prior heart-rate/energy fixes.
- TypeScript and targeted ESLint pass.
- Native workout policy, callback lifetime and workout heart history checks pass, including additional foot-sport classification.
- Release build succeeds for arm64-v8a and armeabi-v7a; ECG libraries verified in packaged APKs.
- Version 1.1.1000404 installed successfully, launched and verified through Android package metadata. Vigor (device 1216, firmware 00.16.02) reconnected successfully.
- User is testing a new workout and favourite persistence; physical confirmation pending.
- No screenshots or raw health-value captures taken. Empirical battery consumption has not been measured.

Evidence: workout-catalog-tests.log, workout-catalog-typecheck.log, workout-catalog-lint.log and workout-catalog-release.log. SDK export: workout-catalog/sdk-sports.json.
