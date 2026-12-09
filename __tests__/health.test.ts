import {
  latestMetricReading,
  parseClock,
  readings,
  recordTime,
} from '../health';

test('latest metric history ignores invalid values and timestamps and selects the newest reading', () => {
  const history = [
    { date: '2026-12-08', clock: '10:30', values: { hrv: 45 } },
    { date: '2026-12-08', clock: '08:00', values: { hrv: 38 } },
    { date: '2026-12-08', clock: '11:00', values: { hrv: 255 } },
    { date: '2026-02-31', clock: '10:00', values: { hrv: 70 } },
    { values: { hrv: 80 } },
  ];
  expect(latestMetricReading(history, 'hrv')).toMatchObject({
    hrv: 45,
    source: 'recorded',
  });
  expect(latestMetricReading(history, 'temperature')).toBeUndefined();
});

test('keeps invalid readings and SDK sentinel values out of the health display', () => {
  expect(
    readings({
      oxygen: 255,
      hrv: 255,
      temperature: -273.15,
      glucose: 0,
      stress: NaN,
    }),
  ).toEqual([]);
  expect(
    readings({
      oxygen: 98,
      hrv: 42,
      temperature: 36.5,
      bloodComponents: { uricAcid: 310 },
    }),
  ).toEqual([
    { label: 'Blood oxygen', value: '98 %' },
    { label: 'HRV', value: '42 ms' },
    { label: 'Temperature', value: '36.5 °C' },
    { label: 'Uric acid', value: '310 µmol/L' },
  ]);
});
test('preserves risk-only glucose results without fabricating a glucose concentration', () => {
  expect(readings({ glucoseRisk: 'HIGH_RISK' })).toEqual([
    { label: 'Glucose risk reported by band', value: 'High risk' },
  ]);
  expect(readings({ glucoseRisk: 'UNKNOWN' })).toEqual([]);
});
test('validates reminder times before sending settings to the band', () => {
  expect(parseClock('09:30')).toBe(570);
  for (const value of ['24:00', '9:30', '12:99', '-1:30', ''])
    expect(() => parseClock(value)).toThrow();
});
test('retains record dates and does not invent timestamps for undated data', () => {
  expect(recordTime({ date: '2026-12-02', clock: '10:30' })).toBe(
    '2026-12-02 10:30',
  );
  expect(recordTime({})).toBe('Time not supplied');
});
