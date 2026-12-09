import { restoredSettings, savedGoals } from '../savedSettings';

test('restores confirmed profile/goals without inventing defaults', () => {
  expect(savedGoals(restoredSettings())).toBeUndefined();
  const profile = {
    height: 175,
    weight: 72,
    age: 30,
    male: true,
    steps: 9000,
    sleep: 450,
  };
  const restored = restoredSettings({ profile });
  expect(restored.profile).toEqual(profile);
  expect(savedGoals(restored)).toEqual({ steps: 9000, sleep: 450 });
  expect(
    savedGoals(restoredSettings({ profile: { steps: 0, sleep: NaN } })),
  ).toBeUndefined();
});
test('retains acknowledged changes when the subsequent settings read failed', () => {
  const restored = restoredSettings({
    monitoring: [
      {
        funType: 'PULSE_RATE',
        switchOpen: false,
        measureInterval: 30,
        intervalModify: true,
      },
    ],
    writes: {
      setAuto: { PULSE_RATE: { enabled: true, interval: 10 } },
      setHeartAlert: { enabled: true, high: 140, low: 50 },
    },
  });
  expect(restored.monitoring?.[0]).toEqual({
    funType: 'PULSE_RATE',
    switchOpen: true,
    measureInterval: 10,
    intervalModify: true,
  });
  expect(restored.heartAlert).toEqual({
    open: true,
    heartHigh: 140,
    heartLow: 50,
  });
});
test('restores independent reminder and cycle configuration', () => {
  const restored = restoredSettings({
    writes: {
      setReminder: {
        SEDENTARY: { enabled: true, start: 540, end: 1080, interval: 60 },
      },
      setWomen: { enabled: true, date: '2026-12-01', period: 5, cycle: 28 },
    },
  });
  expect(restored.reminders?.[0]).toMatchObject({
    remindType: 'SEDENTARY',
    status: true,
    startTime: { hour: 9, minute: 0 },
    endTime: { hour: 18, minute: 0 },
  });
  expect(restored.cycle).toMatchObject({
    womenStatus: 'MENES',
    menesLasterday: { year: 2026, month: 12, day: 1 },
    menseLength: 5,
    menesInterval: 28,
  });
});
