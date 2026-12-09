import { validateBandName } from '../bandName';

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
