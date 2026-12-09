import { heartRateCategory } from '../heartRate';

test.each([0, -1, NaN, Infinity, 255, undefined])(
  'does not classify invalid pulse %p',
  bpm => {
    expect(heartRateCategory(bpm)).toBeUndefined();
  },
);

test('pulse alone never confirms physical activity or a resting state', () => {
  expect(heartRateCategory(120)?.label).toBe('Raised pulse');
  expect(heartRateCategory(72)?.label).toBe('Resting-range pulse');
  expect(heartRateCategory(72)?.detail).toContain('does not confirm');
});

test('resting ranges include their boundaries and do not diagnose low or high readings', () => {
  for (const bpm of [60, 100])
    expect(heartRateCategory(bpm, 'resting')?.label).toBe(
      'Typical resting range',
    );
  expect(heartRateCategory(59, 'resting')?.label).toBe(
    'Below typical resting range',
  );
  expect(heartRateCategory(101, 'resting')?.label).toBe(
    'Above typical resting range',
  );
});

test('active context uses the saved age for estimated effort ranges', () => {
  expect(heartRateCategory(89, 'active', 40)?.label).toBe(
    'Light activity range',
  );
  expect(heartRateCategory(90, 'active', 40)?.label).toBe(
    'Moderate activity range',
  );
  expect(heartRateCategory(126, 'active', 40)?.label).toBe(
    'Vigorous activity range',
  );
  expect(heartRateCategory(153, 'active', 40)?.label).toBe(
    'High effort estimate',
  );
  expect(heartRateCategory(180, 'active', 40)?.label).toBe(
    'Above age-based estimate',
  );
  expect(heartRateCategory(120, 'active')?.detail).toContain('Save your age');
});

test('adult ranges are not applied to children', () => {
  expect(heartRateCategory(120, 'resting', 12)?.label).toBe('Pulse recorded');
  expect(heartRateCategory(120, 'active', 12)?.detail).toContain('not applied');
});
