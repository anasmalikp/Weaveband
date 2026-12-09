import { batteryEstimate } from '../battery';

const observation = (at: number, percent: number, charging = false) => ({
  at,
  percent,
  charging,
});
test('calculates time remaining from a sufficiently long discharge segment', () => {
  const estimate = batteryEstimate({
    isPercent: true,
    value: 76,
    powerMode: 0,
    history: [observation(0, 80), observation(4 * 3600000, 76)],
  });
  expect(estimate.hours).toBe(76);
  expect(estimate.label).toBe('About 3d 4h left');
});
test('does not invent an estimate from one reading or a small short-lived change', () => {
  expect(
    batteryEstimate({
      isPercent: true,
      value: 80,
      powerMode: 0,
      history: [observation(0, 80)],
    }).hours,
  ).toBeUndefined();
  expect(
    batteryEstimate({
      isPercent: true,
      value: 79,
      powerMode: 0,
      history: [observation(0, 80), observation(60000, 79)],
    }).hours,
  ).toBeUndefined();
});
test('discards old trends after charging or a reported percentage increase', () => {
  expect(
    batteryEstimate({
      isPercent: true,
      value: 99,
      powerMode: 0,
      history: [
        observation(0, 80),
        observation(4 * 3600000, 76),
        observation(5 * 3600000, 100, true),
        observation(6 * 3600000, 99),
      ],
    }).hours,
  ).toBeUndefined();
  expect(
    batteryEstimate({
      isPercent: true,
      value: 99,
      powerMode: 0,
      history: [
        observation(0, 80),
        observation(4 * 3600000, 76),
        observation(6 * 3600000, 99),
      ],
    }).hours,
  ).toBeUndefined();
});
test('handles charging, level-only devices and invalid percentages honestly', () => {
  expect(
    batteryEstimate({ isPercent: true, value: 80, powerMode: 1 }).label,
  ).toBe('Charging');
  expect(
    batteryEstimate({ isPercent: false, value: 4, powerMode: 0 }).hours,
  ).toBeUndefined();
  expect(
    batteryEstimate({ isPercent: true, value: NaN, powerMode: 0 }).label,
  ).toBe('Estimate unavailable');
});
