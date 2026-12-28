# Workout live data and screen cleanup

Release: 1.1.1000117 (1000117). Build only; no phone installation performed.

## Live measurement fixes

- Modern workout callbacks now survive command acknowledgement and read deadlines. Data remains scoped to the original connection and workout session, so an older listener cannot feed a new workout.
- First-command measurements are retained when session telemetry initializes.
- Counter replies can update the same active session after the four-second BLE command deadline. Late replies cannot complete a newer unrelated command or replace a newer counter response.
- Missing heart-rate write acknowledgements no longer disable the measurement callback. The first sample has a 45-second acquisition window; an established stream is considered stalled after 25 seconds without readings. Recovery retains the existing three-start budget and foreground-only sampling.
- The controller consumes normalized native live updates as its measurement source. Duplicate raw reports cannot replace fresh values or switch the selected activity using a legacy/default sport identifier. Raw stop reports still end a session.
- Session step normalization and separate daily-total handling are preserved. No extra polling timer, raw PPG stream or background sampler was added.

## Screen changes

- Fitness has exactly three readings: heart rate, duration and energy burned, with no step, distance, speed, peak or trend cards.
- A single measurement card replaces the nested sport-shaped panels. Type scales for narrow screens and large text; content width is bounded on tablets and landscape displays.
- Controls sit below measurements. Active sessions omit history and instructional cards. The activity picker uses simple compact cards.
- Saved Gym/Fitness labels select the fitness presentation rather than the generic travel metrics. Saved indoor sessions omit the GPS route card.

## Verification

- All 98 tests in six focused React Native suites pass, including live gym reading changes, the three-metric gym layout, session counter uploads, session ownership and navigation.
- Standalone Java callback-lifetime and telemetry-policy assertions pass using scripts/test-workout-telemetry.ps1.
- TypeScript and targeted ESLint pass.
- Release build succeeds for arm64-v8a and armeabi-v7a. Packaged ECG libraries verified.
- Actual live measurements on Vigor remain to be verified after the later phone installation. Battery consumption has not been measured experimentally.

Evidence: workout-live-redesign-tests.log, workout-live-redesign-final-release.log, workout-live-redesign-lint.log and workout-live-redesign-hook-lint.log in this directory.
