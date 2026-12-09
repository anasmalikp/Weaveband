import { mergeAutoEntry, mergeCustomAuto } from '../autoDetect';

test('partial and unknown replies retain other confirmed sensors and their switch state', () => {
  const previous = {
    heart: { supported: true, enabled: true },
    hrv: { supported: true, enabled: false },
  };
  const next = mergeCustomAuto(previous, {
    hrv: { supported: true, enabled: true },
    heart: { known: false },
  });
  expect(next?.heart).toEqual(previous.heart);
  expect(next?.hrv).toMatchObject({
    supported: true,
    enabled: true,
    available: true,
  });
  expect(previous.hrv.enabled).toBe(false);
  expect(mergeCustomAuto(previous, undefined)).toBe(previous);
});

test('a previously supported option stays visible but disabled when explicitly unavailable', () => {
  const previous = { supported: true, enabled: true };
  const unavailable = mergeAutoEntry(previous, {
    supported: false,
    enabled: false,
  });
  expect(unavailable).toMatchObject({
    supported: true,
    enabled: true,
    available: false,
  });
  expect(mergeAutoEntry(undefined, unavailable)?.available).toBe(false);
  expect(
    mergeAutoEntry(unavailable, { supported: true, enabled: false }),
  ).toMatchObject({ available: true, enabled: false });
});

test('unknown options are never invented as supported or enabled', () => {
  expect(
    mergeCustomAuto(undefined, { heart: { known: false } }),
  ).toBeUndefined();
  expect(mergeAutoEntry(undefined, null)).toBeUndefined();
  expect(
    mergeAutoEntry(undefined, { supported: false, enabled: false }),
  ).toMatchObject({ supported: false, available: false });
});
