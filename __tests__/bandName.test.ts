import { validateBandName, bandDisplayName } from '../bandName';

test('shows the exact configured name with no model detection or capitalization changes', () => {
  expect(bandDisplayName('vanta')).toBe('vanta');
  expect(bandDisplayName('My daily band')).toBe('My daily band');
  expect(bandDisplayName('Evening  band')).toBe('Evening  band');
  expect(bandDisplayName(undefined)).toBe('Band');
  expect(bandDisplayName('   ')).toBe('Band');
});

test('validates the actual UTF-8 byte budget, including non-ASCII names', () => {
  expect(validateBandName('  My Band  ', 8)).toBe('My Band');
  expect(validateBandName('éééé', 8)).toBe('éééé');
  expect(() => validateBandName('ééééé', 8)).toThrow('shorter');
  expect(validateBandName('😀😀', 8)).toBe('😀😀');
  expect(() => validateBandName('😀😀😀', 8)).toThrow('shorter');
  expect(validateBandName('123456789012345678', 18)).toHaveLength(18);
});

test.each(['', '  ', 'A\nB\nC', 'A\u0000B', '\ud800'])(
  'rejects empty or malformed names: %p',
  value => {
    expect(() => validateBandName(value, 18)).toThrow();
  },
);
