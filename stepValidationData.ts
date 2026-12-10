export type StepReading = {
  steps: number;
  recordedAt?: number;
  address?: string;
  firmware?: string;
  deviceNumber?: number;
  calcType?: number;
  triaxialX?: number;
  triaxialY?: number;
  triaxialZ?: number;
};
export type StepSnapshot = StepReading & {
  address: string;
  recordedAt: number;
};
export type ValidationMode = 'walk' | 'seated' | 'resync';
export type StepTest = {
  id: string;
  mode: ValidationMode;
  start: StepSnapshot;
  end: StepSnapshot;
  scale: number;
  actual: number;
  bandDelta?: number;
};
export const validationModes: Record<ValidationMode, string> = {
  walk: 'Counted walk',
  seated: 'Seated arm movements',
  resync: 'Still / repeat read',
};
function localDay(at: number) {
  const d = new Date(at);
  return [d.getFullYear(), d.getMonth(), d.getDate()].join('-');
}
export function stepSnapshot(
  reading: StepReading,
  address: string,
): StepSnapshot {
  if (!Number.isSafeInteger(reading.steps) || reading.steps < 0)
    throw new Error(
      'The band returned an invalid step total. Retry the reading.',
    );
  if (reading.address && reading.address !== address)
    throw new Error('The reading came from another band. Start a new test.');
  const recordedAt = reading.recordedAt ?? Date.now();
  if (!Number.isFinite(recordedAt) || recordedAt <= 0)
    throw new Error('The reading has an invalid time. Start a new test.');
  return { ...reading, address, recordedAt };
}
export function stepTestResult(test: StepTest) {
  const { start, end, actual, scale } = test;
  if (start.address !== end.address)
    throw new Error('The band changed. Start a new test.');
  if (
    end.recordedAt < start.recordedAt ||
    localDay(start.recordedAt) !== localDay(end.recordedAt)
  )
    throw new Error(
      'The test crossed midnight or the clock changed. Start a new test.',
    );
  if (end.steps < start.steps)
    throw new Error(
      'The step counter reset during the test. Start a new test.',
    );
  if (start.firmware && end.firmware && start.firmware !== end.firmware)
    throw new Error('Firmware changed during the test. Start a new test.');
  if (
    !Number.isSafeInteger(actual) ||
    actual < 0 ||
    (test.mode === 'walk' && actual === 0)
  )
    throw new Error(
      'Enter the manually counted steps. Walking tests require at least one.',
    );
  if (!Number.isFinite(scale) || scale < 0.2 || scale > 2)
    throw new Error('The calibration factor is invalid. Check Settings.');
  if (
    test.bandDelta !== undefined &&
    (!Number.isSafeInteger(test.bandDelta) || test.bandDelta < 0)
  )
    throw new Error(
      'Enter a valid increase shown on the band, or leave it blank.',
    );
  const rawDelta = end.steps - start.steps;
  // Match the app: subtract rounded displayed totals, rather than rounding the delta.
  const displayedDelta =
    Math.round(end.steps * scale) - Math.round(start.steps * scale);
  const error = rawDelta - actual;
  const percentError = actual > 0 ? (error / actual) * 100 : undefined;
  const tolerance = Math.max(3, actual * 0.05);
  const rawClose = Math.abs(error) <= tolerance;
  const bandClose =
    test.bandDelta !== undefined &&
    Math.abs(test.bandDelta - actual) <= tolerance;
  let finding: string;
  if (actual === 0) {
    finding =
      rawDelta === 0
        ? 'No extra raw steps in this interval. Repeat with other activities.'
        : 'The raw total increased without walking. Compare the band display; delayed step updates can also arrive after a previous walk.';
  } else if (
    test.bandDelta !== undefined &&
    Math.abs(test.bandDelta - rawDelta) > tolerance
  ) {
    finding = bandClose
      ? 'The band display is close to your manual count, but the SDK total differs. Investigate the SDK/protocol and update timing.'
      : 'The band display and SDK disagree. Check update timing and repeat before choosing a fix.';
  } else if (!rawClose && test.bandDelta !== undefined) {
    finding =
      'The band display and SDK agree on the error. Investigate band firmware and sensor configuration.';
  } else if (!rawClose) {
    finding =
      'The raw band total differs from your manual count. Enter the band display increase to help distinguish firmware from SDK behavior.';
  } else if (Math.abs(displayedDelta - actual) > tolerance) {
    finding =
      'The raw count is close, but the display adjustment adds error. Review the saved calibration factor.';
  } else {
    finding =
      'Counts are close for this interval. Repeat at other speeds and test nonwalking movements.';
  }
  return { rawDelta, displayedDelta, error, percentError, finding };
}
export function stepTestReport(test: StepTest) {
  const result = stepTestResult(test);
  return JSON.stringify(
    {
      ...test,
      result,
      note: 'Diagnostic interval; not an automatic calibration or proof of sensor configuration.',
    },
    null,
    2,
  );
}
