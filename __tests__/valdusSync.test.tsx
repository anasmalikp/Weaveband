import React from 'react';
import Renderer, { act } from 'react-test-renderer';
import {
  detectValdusModel,
  rawHistoryDays,
  runSequentialValdusSync,
  type DashboardResponse,
  type ValdusNativeBridge,
} from '../valdusSync';
import WellnessCard from '../WellnessCard';
import WellnessDetails from '../WellnessDetails';
import { darkColors } from '../theme';
import { isDashboardResponse } from '../wellnessCache';

test('late-discovered and corrected workouts survive a newer health checkpoint', async () => {
  const workout = {
    startTime: '2026-12-09T08:00:00Z',
    endTime: '2026-12-09T08:30:00Z',
    durationSeconds: 1800,
    avgHeartRateBpm: 125,
  };
  const result = await runSequentialValdusSync(
    {
      authenticateAndGetCapabilities: async () => ({
        workouts: true,
        sportModel: true,
      }),
      enableContinuousTracking: jest.fn(),
      syncRawOriginData: async () => [],
      syncRawSleepData: async () => [],
      readSportGpsData: async () => [workout],
      getLastSyncedTimestamp: async () => '2026-12-10T11:00:00Z',
    },
    {
      deviceId: 'AA:BB:CC:DD:EE:FF',
      deviceName: 'vigor',
      now: () => Date.parse('2026-12-10T12:00:00Z'),
      upload: async () => {},
    },
  );
  expect(result.payload.sportSessions).toHaveLength(1);
  expect(result.payload.sportSessions?.[0].avgHeartRateBpm).toBe(125);
});

test('raw history window follows the successful checkpoint with overnight overlap and a seven-day cap', () => {
  const now = new Date('2026-12-10T12:00:00').getTime();
  const iso = (date: string) => new Date(date).toISOString();
  expect(rawHistoryDays(null, now)).toBe(3);
  expect(rawHistoryDays('invalid', now)).toBe(3);
  expect(rawHistoryDays(iso('2026-12-11T12:00:00'), now)).toBe(3);
  expect(rawHistoryDays(iso('2026-12-10T08:00:00'), now)).toBe(2);
  expect(rawHistoryDays(iso('2026-12-08T12:00:00'), now)).toBe(4);
  expect(rawHistoryDays(iso('2026-11-01T12:00:00'), now)).toBe(7);
  expect(rawHistoryDays(iso('2026-12-10T08:00:00'), now, 5)).toBe(5);
});

test('reads the successful checkpoint before selecting a smaller BLE history window', async () => {
  const checkpoint = new Date('2026-12-10T08:00:00').toISOString();
  const readCheckpoint = jest.fn(async () => checkpoint);
  const origin = jest.fn(async (_days: number) => []);
  const sleep = jest.fn(async (_days: number) => []);
  await runSequentialValdusSync(
    {
      authenticateAndGetCapabilities: async () => ({}),
      enableContinuousTracking: async () => ({}),
      syncRawOriginData: origin,
      syncRawSleepData: sleep,
      getLastSyncedTimestamp: readCheckpoint,
    },
    {
      deviceId: 'AA:BB:CC:DD:EE:FF',
      now: () => new Date('2026-12-10T12:00:00').getTime(),
      upload: async () => {},
    },
  );
  expect(origin).toHaveBeenCalledWith(2);
  expect(sleep).toHaveBeenCalledWith(2);
  expect(readCheckpoint.mock.invocationCallOrder[0]).toBeLessThan(
    origin.mock.invocationCallOrder[0],
  );
});

test('detectValdusModel distinguishes Vitro, Vigor, and Vanta by name and capabilities', () => {
  expect(
    detectValdusModel('Valdus Vigor', { ecg: false, sportModel: true }),
  ).toBe('vigor');
  expect(
    detectValdusModel('Valdus Vanta', { ecg: true, temperatureFunction: true }),
  ).toBe('vanta');
  expect(
    detectValdusModel('Valdus Vitro', { ecg: true, temperatureFunction: true }),
  ).toBe('vitro');
  expect(
    detectValdusModel('Band-123', { ecg: false, agps: true, sportModel: true }),
  ).toBe('vigor');
  expect(
    detectValdusModel('Band-456', { ecg: true, temperatureFunction: true }),
  ).toBe('vitro');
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
      track('auth', {
        originProtocolVersion: 5,
        ecg: true,
        temperatureFunction: true,
        hrvFunction: true,
      }),
    enableContinuousTracking: () =>
      track('track', { heart5Min: true, spo2Night: true }),
    syncRawOriginData: () =>
      track('origin', [
        { timestamp: '2026-12-10T07:55:00.000Z', heartRateBpm: 60 },
        {
          timestamp: '2026-12-10T08:05:00.000Z',
          heartRateBpm: 68,
          hrvMs: 54,
          spo2Percent: 98,
          steps: 120,
          calories: 6.4,
          skinTempCelsius: 36.5,
        },
      ]),
    syncRawSleepData: () =>
      track('sleep', [
        {
          startTime: '2026-12-10T01:00:00.000Z',
          endTime: '2026-12-10T07:30:00.000Z',
          stage: 'deep',
        },
        {
          startTime: '2026-12-10T13:00:00.000Z',
          endTime: '2026-12-10T13:30:00.000Z',
          stage: 'light',
        },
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
  expect(order).toEqual(['auth', 'origin', 'sleep']);
  expect(uploaded).toEqual({
    deviceId: 'AA:BB:CC:DD:EE:01',
    deviceModel: 'vanta',
    syncTimestamp: '2026-12-10T14:00:00.000Z',
    deviceCapabilities: { hasGps: false, hasEcg: true, hasTemp: true },
    originBlocks: [
      {
        timestamp: '2026-12-10T08:05:00.000Z',
        heartRateBpm: 68,
        hrvMs: 54,
        spo2Percent: 98,
        steps: 120,
        calories: 6.4,
        skinTempCelsius: 36.5,
      },
    ],
    sleepIntervals: [
      {
        startTime: '2026-12-10T13:00:00.000Z',
        endTime: '2026-12-10T13:30:00.000Z',
        stage: 'light',
      },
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
        dashboard={{
          ...base,
          deviceCapabilities: { hasGps: true, hasEcg: false, hasTemp: false },
        }}
        colors={darkColors}
        open={jest.fn()}
      />,
    );
  });
  expect(byId('capability-card-ecg-temp')).toHaveLength(0);
  expect(byId('capability-card-gps')).toHaveLength(1);
  const missing: DashboardResponse = {
    ...base,
    recovery: {
      ...base.recovery,
      score: null,
      zone: 'unknown',
      hrvMs: null,
      rhrBpm: null,
    },
    strain: { ...base.strain, score: null, observedMinutes: 0 },
    sleep: { ...base.sleep, available: false },
  };
  expect(isDashboardResponse(missing)).toBe(true);
  expect(
    isDashboardResponse({
      ...missing,
      strain: { ...missing.strain, score: NaN },
    }),
  ).toBe(false);
  await act(async () => {
    tree.update(
      <WellnessCard dashboard={missing} colors={darkColors} open={jest.fn()} />,
    );
  });
  expect(JSON.stringify(tree.toJSON())).toContain('Building your baseline');
  await act(async () => {
    tree.unmount();
  });
});

test('runSequentialValdusSync preserves session-scoped sleepSessions from native bridge', async () => {
  const bridge: ValdusNativeBridge = {
    authenticateAndGetCapabilities: async () => ({
      originProtocolVersion: 5,
      ecg: false,
      sportModel: true,
      agps: true,
    }),
    enableContinuousTracking: async () => ({ heart5Min: true }),
    syncRawOriginData: async () => [],
    syncRawSleepData: async () => [
      {
        sessionId: 'band_s1',
        sessionStartTime: '2026-12-10T01:00:00.000Z',
        sessionEndTime: '2026-12-10T06:30:00.000Z',
        intervals: [
          {
            startTime: '2026-12-10T01:00:00.000Z',
            endTime: '2026-12-10T06:30:00.000Z',
            stage: 'light',
          },
        ],
      },
      {
        sessionId: 'band_s2',
        sessionStartTime: '2026-12-10T14:00:00.000Z',
        sessionEndTime: '2026-12-10T16:00:00.000Z',
        intervals: [
          {
            startTime: '2026-12-10T14:00:00.000Z',
            endTime: '2026-12-10T16:00:00.000Z',
            stage: 'deep',
          },
        ],
      },
    ],
    readSportGpsData: async () => [],
    getLastSyncedTimestamp: async () => '2026-12-10T08:00:00.000Z',
    setLastSyncedTimestamp: async () => {},
  };

  let uploaded: Record<string, unknown> = {};
  await runSequentialValdusSync(bridge, {
    deviceId: 'AA:BB:CC:DD:EE:02',
    deviceName: 'Valdus Vigor',
    now: () => Date.parse('2026-12-10T18:00:00.000Z'),
    upload: async payload => {
      uploaded = payload as unknown as Record<string, unknown>;
    },
  });

  expect(uploaded.sleepIntervals).toEqual([]);
  expect(uploaded.sleepSessions).toEqual([
    {
      sessionId: 'band_s2',
      sessionStartTime: '2026-12-10T14:00:00.000Z',
      sessionEndTime: '2026-12-10T16:00:00.000Z',
      intervals: [
        {
          startTime: '2026-12-10T14:00:00.000Z',
          endTime: '2026-12-10T16:00:00.000Z',
          stage: 'deep',
        },
      ],
    },
  ]);
});

test('Sleep Coach renders Session 1, Session 2 badges and inter-session awake gap on unified hypnogram', async () => {
  const dashboard: DashboardResponse = {
    recovery: {
      score: 80,
      zone: 'green',
      hrvMs: 60,
      hrvBaselineMs: 55,
      rhrBpm: 54,
      rhrBaselineBpm: 55,
      sleepPerformancePercent: 93,
      illnessAlert: false,
      insight: 'Ready',
    },
    strain: {
      score: 11.2,
      targetRange: [14.0, 17.0],
      zonesMinutes: { z1: 30, z2: 15, z3: 5, z4: 0, z5: 0 },
      calories: 1950,
      insight: 'Light day',
    },
    sleep: {
      totalMinutes: 420,
      needMinutes: 450,
      efficiencyPercent: 93,
      restorativeMinutes: 120,
      recommendedBedtime: '23:00',
      sessions: [
        {
          sessionId: 's1',
          label: 'Session 1',
          startTime: '2026-12-10T01:00:00.000Z',
          endTime: '2026-12-10T06:30:00.000Z',
          asleepMinutes: 300,
          restorativeMinutes: 90,
        },
        {
          sessionId: 's2',
          label: 'Session 2',
          startTime: '2026-12-10T14:00:00.000Z',
          endTime: '2026-12-10T16:00:00.000Z',
          asleepMinutes: 120,
          restorativeMinutes: 30,
        },
      ],
      timelineStages: [
        {
          startTime: '2026-12-10T01:00:00.000Z',
          endTime: '2026-12-10T02:30:00.000Z',
          stage: 'deep',
          sessionIndex: 1,
        },
        {
          startTime: '2026-12-10T02:30:00.000Z',
          endTime: '2026-12-10T06:30:00.000Z',
          stage: 'light',
          sessionIndex: 1,
        },
        {
          startTime: '2026-12-10T06:30:00.000Z',
          endTime: '2026-12-10T14:00:00.000Z',
          stage: 'awake',
          isInterSessionGap: true,
        },
        {
          startTime: '2026-12-10T14:00:00.000Z',
          endTime: '2026-12-10T16:00:00.000Z',
          stage: 'rem',
          sessionIndex: 2,
        },
      ],
      stages: [],
    },
    deviceCapabilities: { hasGps: true, hasEcg: false, hasTemp: true },
  };

  let screen!: Renderer.ReactTestRenderer;
  await act(async () => {
    screen = Renderer.create(
      <WellnessDetails
        page="Sleep score"
        dashboard={dashboard}
        status={{ state: 'idle', pending: 0, message: 'Up to date' }}
        colors={darkColors}
        refresh={jest.fn()}
        confirmCalibration={jest.fn()}
      />,
    );
  });

  const byId = (id: string) =>
    screen.root.findAll(
      n => n.props.testID === id && typeof n.type === 'string',
    );
  expect(byId('sleep-session-badge-1')).toHaveLength(1);
  expect(byId('sleep-session-badge-2')).toHaveLength(1);
  expect(byId('sleep-combined-total-badge')).toHaveLength(1);
  expect(byId('sleep-inter-session-gap')).toHaveLength(1);
  expect(byId('sleep-stage-deep')).toHaveLength(1);
  expect(byId('sleep-stage-rem')).toHaveLength(1);

  await act(async () => {
    screen.unmount();
  });
});

test('history sync reads sport sessions without changing monitoring or stopping recordings', async () => {
  const stopCalls: boolean[] = [];
  const bridge: ValdusNativeBridge = {
    authenticateAndGetCapabilities: async () => ({
      originProtocolVersion: 5,
      sportModel: true,
      workouts: true,
    }),
    enableContinuousTracking: async () => ({ heart5Min: true }),
    syncRawOriginData: async () => [],
    syncRawSleepData: async () => [],
    readSportGpsData: async () => [
      {
        date: '2026-12-13',
        startTime: { hour: 10, minute: 15, second: 0 },
        sportTime: 1200,
        stepCount: 300,
        kcals: 185,
        averRate: 136,
        sportKey: 'OUTDOOR_RIDING',
      },
    ],
    stopSensors: async includeSport => {
      stopCalls.push(includeSport);
    },
    getLastSyncedTimestamp: async () => '2026-12-12T08:00:00.000Z',
    setLastSyncedTimestamp: async () => {},
  };

  let uploaded: any;
  await runSequentialValdusSync(bridge, {
    deviceId: 'AA:BB:CC:DD:EE:02',
    deviceName: 'Valdus Vigor',
    now: () => Date.parse('2026-12-13T12:00:00.000Z'),
    upload: async payload => {
      uploaded = payload;
    },
  });

  expect(uploaded.sportSessions).toHaveLength(1);
  expect(uploaded.sportSessions[0].sportType).toBe('OUTDOOR_RIDING');
  expect(uploaded.sportSessions[0].durationSeconds).toBe(1200);
  expect(uploaded.sportSessions[0].steps).toBe(300);
  expect(uploaded.sportSessions[0].calories).toBe(185);
  expect(uploaded.sportSessions[0].avgHeartRateBpm).toBe(136);
  expect(uploaded.sportSessions[0].source).toBe('band_sport');
  expect(stopCalls).toEqual([]);
});

test('switching bands during raw history prevents the next BLE command and any upload', async () => {
  let current = true;
  let release!: (rows: []) => void;
  let started!: () => void;
  const entered = new Promise<void>(resolve => {
    started = resolve;
  });
  const bridge: ValdusNativeBridge = {
    authenticateAndGetCapabilities: jest.fn(async () => ({
      deviceId: 'old-band',
    })),
    enableContinuousTracking: jest.fn(),
    syncRawOriginData: jest.fn(() => {
      started();
      return new Promise<[]>(resolve => {
        release = resolve;
      });
    }),
    syncRawSleepData: jest.fn(async () => []),
    stopSensors: jest.fn(),
  };
  const upload = jest.fn();
  const task = runSequentialValdusSync(bridge, {
    deviceId: 'old-band',
    isCurrent: () => current,
    upload,
  });
  const outcome = task.catch(error => error);
  await entered;
  current = false;
  release([]);
  const failure = await outcome;
  expect(failure).toBeInstanceOf(Error);
  expect(String(failure)).toContain('Band changed');
  expect(bridge.syncRawSleepData).not.toHaveBeenCalled();
  expect(upload).not.toHaveBeenCalled();
  expect(bridge.enableContinuousTracking).not.toHaveBeenCalled();
  expect(bridge.stopSensors).not.toHaveBeenCalled();
});

test('a mismatched authenticated device cannot be read under another band identity', async () => {
  const bridge: ValdusNativeBridge = {
    authenticateAndGetCapabilities: async () => ({ deviceId: 'new-band' }),
    enableContinuousTracking: jest.fn(),
    syncRawOriginData: jest.fn(),
    syncRawSleepData: jest.fn(),
  };
  await expect(
    runSequentialValdusSync(bridge, {
      deviceId: 'old-band',
      upload: jest.fn(),
    }),
  ).rejects.toThrow('connected band changed');
  expect(bridge.syncRawOriginData).not.toHaveBeenCalled();
});

test('future or invalid recording times cannot reject the valid part of a raw batch', async () => {
  const valid = '2026-12-10T08:00:00.000Z';
  const future = '2026-12-11T08:00:00.000Z';
  const checkpoint = jest.fn();
  const bridge: ValdusNativeBridge = {
    authenticateAndGetCapabilities: async () => ({
      deviceId: 'band',
      ecg: true,
      sportModel: true,
    }),
    enableContinuousTracking: jest.fn(),
    syncRawOriginData: async () => [
      { timestamp: valid, heartRateBpm: 70 },
      { timestamp: future, heartRateBpm: 72 },
      { timestamp: '1970-01-01T00:00:00Z', heartRateBpm: 73 },
    ],
    syncRawSleepData: async () => [
      {
        sessionId: 'future-sleep',
        sessionStartTime: valid,
        sessionEndTime: future,
        intervals: [{ startTime: valid, endTime: future, stage: 'light' }],
      },
    ],
    readSportGpsData: async () => [{ startTime: future, durationSeconds: 60 }],
    setLastSyncedTimestamp: checkpoint,
  };
  const upload = jest.fn(async () => ({}));
  const result = await runSequentialValdusSync(bridge, {
    deviceId: 'band',
    now: () => Date.parse('2026-12-10T12:00:00Z'),
    pendingEcgSpotChecks: [{ timestamp: future }],
    upload,
  });
  expect(result.withheldTimeRecords).toBe(5);
  expect(result.payload.originBlocks).toEqual([
    { timestamp: valid, heartRateBpm: 70 },
  ]);
  expect(result.payload.sleepSessions).toBeUndefined();
  expect(result.payload.sportSessions).toBeUndefined();
  expect(result.payload.ecgSpotChecks).toEqual([]);
  expect(upload).toHaveBeenCalledWith(result.payload);
  expect(checkpoint).toHaveBeenCalledWith('band', '2026-12-10T12:00:00.000Z');
});
