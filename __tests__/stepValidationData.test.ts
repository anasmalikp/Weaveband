import {
  stepSnapshot,
  stepTestReport,
  stepTestResult,
  type StepTest,
} from '../stepValidationData';
const at = new Date(2026, 11, 10, 10).getTime();
const test = (changes: Partial<StepTest> = {}): StepTest => ({
  id: 'a:1',
  mode: 'walk',
  scale: 0.85,
  actual: 200,
  start: { steps: 1000, recordedAt: at, address: 'a', firmware: '1' },
  end: { steps: 1400, recordedAt: at + 120000, address: 'a', firmware: '1' },
  ...changes,
});
it('uses interval deltas rather than whole-day totals', () => {
  const result = stepTestResult(test());
  expect(result).toMatchObject({
    rawDelta: 400,
    displayedDelta: 340,
    error: 200,
    percentError: 100,
  });
});
it('matches displayed endpoint rounding and preserves raw totals', () => {
  const record = test({
    scale: 0.5,
    actual: 1,
    start: { steps: 1, address: 'a', recordedAt: at },
    end: { steps: 2, address: 'a', recordedAt: at + 1 },
  });
  expect(stepTestResult(record).displayedDelta).toBe(0);
  expect(record.end.steps).toBe(2);
});
it('identifies matching band-display and SDK overcount', () => {
  expect(stepTestResult(test({ bandDelta: 400 })).finding).toContain(
    'firmware',
  );
});
it('identifies a band-display and SDK discrepancy', () => {
  expect(stepTestResult(test({ bandDelta: 200 })).finding).toContain(
    'SDK/protocol',
  );
});
it('identifies a calibration that worsens a correct raw count', () => {
  expect(stepTestResult(test({ actual: 400 })).finding).toContain(
    'display adjustment',
  );
});
it('reports false steps without dividing by zero', () => {
  expect(stepTestResult(test({ mode: 'seated', actual: 0 }))).toMatchObject({
    percentError: undefined,
    rawDelta: 400,
  });
});
it('rejects counter resets, changed bands and midnight crossings', () => {
  const base = test();
  expect(() =>
    stepTestResult(test({ end: { ...base.end, steps: 999 } })),
  ).toThrow('reset');
  expect(() =>
    stepTestResult(test({ end: { ...base.end, address: 'b' } })),
  ).toThrow('band changed');
  expect(() =>
    stepTestResult(test({ end: { ...base.end, recordedAt: at + 86400000 } })),
  ).toThrow('midnight');
});
it('rejects invalid references, firmware changes and bad readings', () => {
  expect(() => stepTestResult(test({ actual: 0 }))).toThrow('at least one');
  expect(() => stepTestResult(test({ actual: NaN }))).toThrow();
  expect(() => stepTestResult(test({ bandDelta: -1 }))).toThrow();
  expect(() =>
    stepTestResult(test({ end: { ...test().end, firmware: '2' } })),
  ).toThrow('Firmware');
  expect(() => stepSnapshot({ steps: -1 }, 'a')).toThrow();
  expect(() => stepSnapshot({ steps: 1, address: 'b' }, 'a')).toThrow(
    'another band',
  );
});
it('exports the measured inputs and diagnostic result', () => {
  const report = JSON.parse(stepTestReport(test({ bandDelta: 400 })));
  expect(report.start.steps).toBe(1000);
  expect(report.result.rawDelta).toBe(400);
  expect(report.scale).toBe(0.85);
});
