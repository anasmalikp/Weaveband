# Workout screens and live telemetry validation

Date: 2026-12-18

- Installed and launched Android version 1.1.1000114 (1000114) on the authorized phone.
- Seven activity layouts: outdoor walk, outdoor run, treadmill run, cycling, hiking, yoga and fitness. Each selects relevant metrics; missing measurements remain unavailable.
- Live telemetry uses one native foreground sampler, serialized BLE requests and real measurement timestamps. Timer-only updates do not mark sensor readings fresh. Background and paused sessions stop app-side polling; fallback heart-rate sensing has bounded starts and is stopped when this flow pauses or ends.
- Removed stride-estimated distance. Speed is km/h, with band-reported, session-average and phone GPS sources distinguished. Cadence needs recent real step-counter samples. Workout history sync is deferred during active measurements.
- Settings distinguishes seven app modes from the band total, which the current SDK does not expose. No SDK-wide enum count is presented as this band's capability.
- TypeScript and targeted ESLint passed. All 96 tests in six focused suites passed. Release build succeeded and packaged ECG libraries passed verification.
- Physical live-workout confirmation requested from the user; not yet verified. No screen captures taken. Battery consumption has not been measured experimentally.

Evidence: workout-specific-tests.log, workout-typecheck.log, workout-lint.log and workout-release-validated.log in this directory.
