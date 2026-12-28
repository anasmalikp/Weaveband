# Vigor workout heart rate and session energy

Final installed build: 1.1.1000403 (1000403).

## Diagnosis and correction

- Vigor uses the legacy workout control path, while the newer measurement-read API returns heart rate. Workout telemetry is now read independently of Start/Stop capability, at most once every ten seconds within the existing foreground loop.
- Legacy sessions use the heart-rate field from measurement packets without adopting their unrelated NOT_STARTED control state. Valid final readings are consumed before session teardown.
- Two unanswered measurement probes stop further probes for that session and permit the existing bounded manual fallback. No raw PPG stream or extra background timer was added. Owned fallback sensing stops when the session ends.
- Per-minute workout heart readings are joined to saved headers by date, start time and CRC, with duplicate minutes and invalid values filtered. Valid band summary values take precedence over derived per-minute summaries.
- Stop zeros no longer replace the last valid pulse. Completed screens and uploads use whole-session heart totals, independent of the rolling 90-reading display buffer. Matching backend summaries survive empty band headers.
- The first physical check exposed retained energy counters on a new workout. Both counter sources now establish a fresh energy baseline per session; duplicate packets, counter resets and raw command totals cannot restore the previous session's energy.

## Automated checks

- 102 focused React Native tests pass across five suites.
- Standalone Java telemetry policy, callback lifetime and workout heart history checks pass.
- TypeScript and targeted ESLint pass.
- Final Android release build succeeds for arm64-v8a and armeabi-v7a; ECG library packaging is verified.
- Version 1.1.1000403 installed successfully and launched; package metadata verified.

## Physical evidence

- Band: device 1216, firmware 00.16.02.
- On 1.1.1000402, four consecutive valid legacy-control measurement replies arrived about ten seconds apart. No manual fallback was needed in that observed interval.
- User confirmed live heart rate now appears. Their energy restart report was corrected in 1.1.1000403.
- On 1.1.1000403, live metadata again showed valid measurement-read heart responses on the legacy control path, including a final reply at Stop.
- User confirmed: "Average heart rate shows, and the next workout starts at 0 energy."
- Diagnostic output contains status metadata rather than heart-rate values. No screenshots were taken. Battery drain has not been measured experimentally.

Evidence: workout-heart-tests.log, workout-heart-final-release.log and workout-heart-lint.log in this directory. Native checks: scripts/test-workout-telemetry.ps1.
