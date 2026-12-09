import { installedAppVersion } from '../appVersion';

test('uses the installed APK metadata for any build', () => {
  expect(
    installedAppVersion({ appVersionName: '1.1.8', appVersionCode: 10 }),
  ).toBe('1.1.8 (10)');
  expect(
    installedAppVersion({ appVersionName: '2.0.1', appVersionCode: 11 }),
  ).toBe('2.0.1 (11)');
});

test.each([
  undefined,
  {},
  { appVersionName: '1.1', appVersionCode: 0 },
  { appVersionName: '', appVersionCode: 3 },
])('handles missing native metadata: %p', value => {
  expect(installedAppVersion(value)).toBe('Not available');
});
