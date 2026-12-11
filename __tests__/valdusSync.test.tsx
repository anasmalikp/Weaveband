import React from 'react';
import Renderer, { act } from 'react-test-renderer';
import {
  detectValdusModel,
  runSequentialValdusSync,
  type DashboardResponse,
  type ValdusNativeBridge,
} from '../valdusSync';
import WellnessCard from '../WellnessCard';
import { darkColors } from '../theme';

test('detectValdusModel distinguishes Vitro, Vigor, and Vanta by name and capabilities', () => {
  expect(detectValdusModel('Valdus Vigor', { ecg: false, sportModel: true })).toBe('vigor');
  expect(detectValdusModel('Valdus Vanta', { ecg: true, temperatureFunction: true })).toBe('vanta');
  expect(detectValdusModel('Valdus Vitro', { ecg: true, temperatureFunction: true })).toBe('vitro');
  expect(detectValdusModel('Band-123', { ecg: false, agps: true, sportModel: true })).toBe('vigor');
  expect(detectValdusModel('Band-456', { ecg: true, temperatureFunction: true })).toBe('vitro');
});

test('runSequentialValdusSync executes BLE commands sequentially and filters by lastSyncedTimestamp', async () => {
  const order: string[] = [];
  let inFlight = 0;
  let maxConcurrent = 0;
  const track = async <T,>(name: string, value: T): Promise<T> => {
    inFlight++;
    maxConcurrent = Math.max(maxConcurrent, inFlight);
    order.push(name);
    await Promise.resolve();
    inFlight--;
    return value;
  };

  let savedSync: string | null = '2026-12-10T08:00:00.000Z';
  const bridge: ValdusNativeBridge = {
    authenticateAndGetCapabilities: () =>
      track('auth', { originProtocolVersion: 5, ecg: true, temperatureFunction: true, hrvFunction: true }),
    enableContinuousTracking: () => track('track', { heart5Min: true, spo2Night: true }),
    syncRawOriginData: () =>
      track('origin', [
        { timestamp: '2026-12-10T07:55:00.000Z', heartRateBpm: 60 },
        { timestamp: '2026-12-10T08:05:00.000Z', heartRateBpm: 68, hrvMs: 54, spo2Percent: 98, steps: 120, calories: 6.4, skinTempCelsius: 36.5 },
      ]),
    syncRawSleepData: () =>
      track('sleep', [
        { startTime: '2026-12-10T01:00:00.000Z', endTime: '2026-12-10T07:30:00.000Z', stage: 'deep' },
        { startTime: '2026-12-10T13:00:00.000Z', endTime: '2026-12-10T13:30:00.000Z', stage: 'light' },
      ]),
    readSportGpsData: () => track('gps', []),
    getLastSyncedTimestamp: async () => savedSync,
    setLastSyncedTimestamp: async (_id, iso) => {
      savedSync = iso;
    },
  };

  let uploaded: unknown;
  await runSequentialValdusSync(bridge, {
    deviceId: 'AA:BB:CC:DD:EE:01',
    deviceName: 'Valdus Vanta',
    days: 3,
    now: () => Date.parse('2026-12-10T14:00:00.000Z'),
    upload: async payload => {
      uploaded = payload;
    },
  });

  expect(maxConcurrent).toBe(1);
  expect(order).toEqual(['auth', 'track', 'origin', 'sleep']);
  expect(uploaded).toEqual({
    deviceId: 'AA:BB:CC:DD:EE:01',
    deviceModel: 'vanta',
    syncTimestamp: '2026-12-10T14:00:00.000Z',
    deviceCapabilities: { hasGps: false, hasEcg: true, hasTemp: true },
    originBlocks: [
      { timestamp: '2026-12-10T08:05:00.000Z', heartRateBpm: 68, hrvMs: 54, spo2Percent: 98, steps: 120, calories: 6.4, skinTempCelsius: 36.5 },
    ],
    sleepIntervals: [
      { startTime: '2026-12-10T13:00:00.000Z', endTime: '2026-12-10T13:30:00.000Z', stage: 'light' },
    ],
    gpsWorkouts: [],
    ecgSpotChecks: [],
  });
  expect(savedSync).toBe('2026-12-10T14:00:00.000Z');
});

test('WellnessCard renders Whoop-style Recovery, Strain, Sleep Coach and gates ECG/Temp vs GPS cards', async () => {
  const base: DashboardResponse = {
    recovery: {
      score: 82,
      zone: 'green',
      hrvMs: 62,
      hrvBaselineMs: 55,
      rhrBpm: 52,
      rhrBaselineBpm: 55,
      sleepPerformancePercent: 94,
      illnessAlert: true,
      insight: 'Elevated temp noticed',
    },
    strain: {
      score: 12.4,
      targetRange: [14.0, 17.0],
      zonesMinutes: { z1: 45, z2: 22, z3: 14, z4: 6, z5: 1 },
      calories: 2150,
      insight: 'Below target',
    },
    sleep: {
      totalMinutes: 450,
      needMinutes: 475,
      efficiencyPercent: 91,
      restorativeMinutes: 165,
      recommendedBedtime: '22:45',
      stages: [],
    },
    deviceCapabilities: { hasGps: false, hasEcg: true, hasTemp: true },
  };

  let tree!: Renderer.ReactTestRenderer;
  await act(async () => {
    tree = Renderer.create(
      <WellnessCard dashboard={base} colors={darkColors} open={jest.fn()} />,
    );
  });
  const byId = (id: string) =>
    tree.root.findAll(
      node => node.props.testID === id && typeof node.type === 'string',
    );
  expect(byId('illness-alert-banner')).toHaveLength(1);
  expect(byId('capability-card-ecg-temp')).toHaveLength(1);
  expect(byId('capability-card-gps')).toHaveLength(0);

  await act(async () => {
    tree.update(
      <WellnessCard
        dashboard={{ ...base, deviceCapabilities: { hasGps: true, hasEcg: false, hasTemp: false } }}
        colors={darkColors}
        open={jest.fn()}
      />,
    );
  });
  expect(byId('capability-card-ecg-temp')).toHaveLength(0);
  expect(byId('capability-card-gps')).toHaveLength(1);
  await act(async () => {
    tree.unmount();
  });
});
