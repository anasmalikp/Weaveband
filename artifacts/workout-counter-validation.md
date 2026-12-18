# Workout session steps and live heart-rate recovery

Date: 2026-12-18

## Changes

- Daily and direct workout step counters each establish their own initial baseline. Duplicate packets add nothing; counter resets establish a new baseline without losing prior session progress. The session uses the greater normalized total, never a sum of overlapping sources.
- START displays zero. Raw control and status packets cannot overwrite normalized live steps. STOP preserves session steps for upload and consumes final native telemetry before ending the session.
- Daily activity remains the band's daily total. Workout records carry session steps separately. The backend workout endpoint writes workout records rather than incrementing daily step logs; no backend production change was needed.
- Heart-rate values are accepted in both documented detecting/normal states. An acknowledged request without readings is considered stalled after 25 seconds. The owned sensor is stopped before recovery; starts are at least 30 seconds apart and limited to three per foreground/resume attempt window. Valid fresh readings suppress new starts.
- Recovery uses the existing foreground five-second sampler, without another polling loop or raw sensor streams. Background, pause and stop retain sensor cleanup. No empirical battery-drain claim is made.

## Validation

- TypeScript and targeted ESLint pass.
- 62 focused app tests pass, including raw daily-counter overwrite prevention and normalized session-step upload.
- Standalone Java assertions pass for nonzero baselines, repeated packets, resets, overlapping sources, valid heart states, stale-stream detection, cooldown and retry limit.
- 12 backend wellness tests pass, including a regression that workout steps do not change daily step-derived totals or scores.
- Release 1.1.1000115 built successfully; packaged ECG libraries verified for both Android architectures. Phone installation pending.
- Previous phone address 10.201.1.219:34375 refused connection. Requested its current wireless debugging address. No screenshots taken.

Physical live heart-rate and workout-step confirmation remains required after installation.
