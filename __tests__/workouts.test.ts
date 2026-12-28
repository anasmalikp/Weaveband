import {
  applyLiveWorkoutUpdate,
  applyPhoneGpsLocation,
  applyWorkoutReport,
  elapsedSeconds,
  workoutMetrics,
  workoutPhase,
  workoutRoute,
  workoutGpsSupport,
  workoutCadence,
  workoutActivityCounts,
  canStartSport,
  sportKey,
  activities,
  availableActivities,
  filterActivities,
} from '../workouts';

test('saved gym and fitness labels use the fitness presentation', () => {
  for (const sportType of ['Fitness', 'FITNESS', 'Gym', 'gym workout']) {
    expect(sportKey({ sportType })).toBe('FITNESS');
  }
});

test('Stop zeros preserve the last pulse and the average covers the entire workout', () => {
  let session = applyWorkoutReport(
    undefined,
    { control: 'START' },
    'FITNESS',
    1000,
    'START',
  )!;
  for (let i = 1; i <= 120; i++) {
    session = applyLiveWorkoutUpdate(
      session,
      {
        runState: 'RUNNING',
        heartRateBpm: i <= 60 ? 100 : 160,
        heartMeasuredAt: 1000 + i * 1000,
        measuredAt: 1000 + i * 1000,
        durationSeconds: i,
        clockOnly: false,
      },
      'FITNESS',
      1000 + i * 1000,
    )!;
  }
  expect(session.samples).toHaveLength(90);
  const done = applyWorkoutReport(
    session,
    {
      runState: 'NOT_STARTED',
      heartRate: 0,
      sportDuration: 121,
    },
    'FITNESS',
    122000,
    'STOP',
  )!;
  expect(done.phase).toBe('finished');
  expect(done.data.heartRate).toBe(160);
  expect(done.heartTotals?.count).toBe(120);
  expect(done.data.avgHeartRateBpm).toBe(130);
  expect(done.data.maxHeartRateBpm).toBe(160);
  expect(
    workoutMetrics(done.data, true).find(m => m.key === 'heart'),
  ).toMatchObject({
    label: 'Average heart rate',
    value: '130',
  });
});

test('saved heart summaries skip zero headers and use available recorded readings', () => {
  expect(
    workoutMetrics({ avgHeartRate: 0, averRate: 120 }, false).find(
      m => m.key === 'heart',
    )?.value,
  ).toBe('120');
  expect(
    workoutMetrics(
      { avgHeartRate: 0, averRate: 0, avgHeartRateBpm: 135 },
      false,
    ).find(m => m.key === 'heart')?.value,
  ).toBe('135');
  expect(
    workoutMetrics({ heartRateSamples: [100, 140, 0, 255] }, false).find(
      m => m.key === 'heart',
    )?.value,
  ).toBe('120');
});

test('GPS support uses band workout evidence, never AGPS alone or an empty history', () => {
  expect(workoutGpsSupport({ agps: true }, [])).toBeUndefined();
  expect(workoutGpsSupport({}, [{ gpsFormat: false }])).toBe(false);
  expect(
    workoutGpsSupport({ workoutGps: false }, [
      { gpsFormat: true, hasGpsInfo: false },
    ]),
  ).toBe(true);
  expect(workoutGpsSupport({ workoutGps: true }, [{ gpsFormat: false }])).toBe(
    true,
  );
});
test('route coordinates belong only to GPS records and preserve gaps without inventing timestamps', () => {
  const point = {
    latitude: 25.2,
    longitude: 51.5,
    minute: 1,
    index: 0,
    breakBefore: false,
  };
  expect(workoutRoute({ gpsFormat: false, route: [point] })).toEqual([]);
  expect(
    workoutRoute({ gpsFormat: true, hasGpsInfo: false, route: [point] }),
  ).toEqual([]);
  const route = workoutRoute({
    gpsFormat: true,
    route: [
      point,
      { ...point, latitude: 999 },
      { ...point, index: 2, latitude: 25.201 },
    ],
  });
  expect(route).toHaveLength(2);
  expect(route[1].breakBefore).toBe(true);
  expect(route[0]).not.toHaveProperty('timestamp');
  expect(
    workoutRoute({
      gpsFormat: true,
      route: [{ ...point, latitude: 0, longitude: 0 }],
    }),
  ).toEqual([]);
});

test('formats live protocol units without mixing calories and kilocalories', () => {
  const metrics = workoutMetrics(
    {
      distance: 1500,
      calories: 12500,
      pace: 330,
      speed: 12000,
      heartRate: 128,
    },
    true,
  );
  const value = (key: string) =>
    metrics.find(metric => metric.key === key)?.value;
  expect(value('distance')).toBe('1.50');
  expect(value('energy')).toBe('12.5');
  expect(value('speed')).toBe('12.0');
  expect(metrics.some(metric => metric.unit === 'min/km')).toBe(false);
  expect(value('speed')).toBe('12.0');
  expect(value('heart')).toBe('128');
});
test('uses recorded GPS totals for summaries and omits unverified legacy distance units', () => {
  const gps = workoutMetrics(
    {
      gpsFormat: true,
      distance: 6000,
      calories: 150000,
      sportTime: 1800,
      sportDuration: 0,
      avgHeartRate: 0,
      averRate: 120,
    },
    false,
  );
  expect(gps.find(metric => metric.key === 'speed')?.value).toBe('12.0');
  expect(gps.some(metric => metric.key === 'pace')).toBe(false);
  expect(gps.find(metric => metric.key === 'energy')?.value).toBe('150.0');
  const legacy = workoutMetrics(
    { distance: 5, kcals: 150, averRate: 255 },
    false,
  );
  expect(legacy.find(metric => metric.key === 'distance')?.value).toBe('—');
  expect(legacy.find(metric => metric.key === 'heart')?.value).toBe('—');
});
test('pauses the elapsed clock and advances locally between band reports', () => {
  const running = applyWorkoutReport(
    undefined,
    { control: 'START' },
    'OUTDOOR_WALK',
    1000,
    'START',
  )!;
  expect(elapsedSeconds(running, 11000)).toBe(10);
  expect(elapsedSeconds(running, 100000)).toBe(99);
  const paused = applyWorkoutReport(
    running,
    { control: 'PAUSE' },
    'OUTDOOR_WALK',
    11000,
    'PAUSE',
  )!;
  expect(elapsedSeconds(paused, 61000)).toBe(10);
  const resumed = applyWorkoutReport(
    paused,
    { control: 'RESUME' },
    'OUTDOOR_WALK',
    61000,
    'RESUME',
  )!;
  expect(elapsedSeconds(resumed, 66000)).toBe(15);
});

test('converts reported pace to km/h when speed is missing, without dividing by zero', () => {
  const speed = (data: Record<string, unknown>, live = true) =>
    workoutMetrics(data, live).find(metric => metric.key === 'speed');
  expect(speed({ pace: 720 })?.value).toBe('5.0');
  expect(speed({ speed: 0, pace: 600 })?.value).toBe('6.0');
  expect(speed({ speed: 4200, pace: 600 })?.value).toBe('4.2');
  expect(speed({ pace: 0 })?.value).toBe('—');
  expect(speed({ speed: 0, pace: 0 })?.value).toBe('0.0');
  expect(speed({ peisuFormat: '12:00' }, false)?.value).toBe('5.0');
  expect(speed({ pace: 720 })?.unit).toBe('km/h');
});
test('device run-state overrides command acknowledgments and new sessions clear old data', () => {
  expect(workoutPhase({ runState: 'NOT_STARTED', control: 'START' })).toBe(
    'idle',
  );
  const ended = applyWorkoutReport(
    undefined,
    {
      runState: 'FINISHED',
      sportDuration: 500,
      distance: 3000,
      heartRate: 130,
    },
    'OUTDOOR_WALK',
    1000,
  )!;
  const started = applyWorkoutReport(
    ended,
    { control: 'START' },
    'OUTDOOR_WALK',
    10000,
    'START',
  )!;
  expect(started.seconds).toBe(0);
  expect(started.data.distance).toBeUndefined();
  expect(started.samples).toEqual([]);
});

test('applyPhoneGpsLocation and applyLiveWorkoutUpdate fuse phone GPS with BLE heart rate, steps, and live strain', () => {
  const started = applyWorkoutReport(
    undefined,
    { control: 'START' },
    'OUTDOOR_WALK',
    1000,
    'START',
  )!;
  const gps1 = applyPhoneGpsLocation(
    started,
    {
      latitude: 25.2,
      longitude: 51.5,
      speedMps: 1.4,
      accuracyMeters: 8,
      timestampMs: 2000,
    },
    2000,
  )!;
  const gps2 = applyPhoneGpsLocation(
    gps1,
    {
      latitude: 25.2005,
      longitude: 51.5,
      speedMps: 1.6,
      accuracyMeters: 8,
      timestampMs: 32000,
    },
    32000,
  )!;
  expect(gps2.gpsDistanceMeters).toBeGreaterThan(50);
  expect(gps2.route).toHaveLength(2);

  const live = applyLiveWorkoutUpdate(
    gps2,
    {
      sportType: 'OUTDOOR_WALK',
      runState: 'RUNNING',
      durationSeconds: 35,
      steps: 68,
      calories: 4.5,
      heartRateBpm: 124,
      distanceMeters: 0,
      speedKmh: 0,
    },
    'OUTDOOR_WALK',
    36000,
  )!;
  expect(live.data.stepCount).toBe(68);
  expect(live.data.heartRate).toBe(124);
  expect(live.data.distance).toBe(Math.round(gps2.gpsDistanceMeters!));
  expect((live.strainScore ?? 0) >= 0).toBe(true);

  const metrics = workoutMetrics(live.data, true);
  expect(metrics.find(m => m.key === 'steps')?.value).toBe('68');
  expect(metrics.find(m => m.key === 'heart')?.value).toBe('124');
  expect(metrics.find(m => m.key === 'energy')?.value).toBe('4.5');
  expect(metrics.find(m => m.key === 'strain')?.value).toBeDefined();
});

test('live indoor distance remains the reported zero instead of a guessed stride distance', () => {
  const started = applyWorkoutReport(
    undefined,
    { control: 'START' },
    'INDOOR_RUNNING',
    1000,
    'START',
  )!;
  const live = applyLiveWorkoutUpdate(
    started,
    {
      sportType: 'INDOOR_RUNNING',
      runState: 'RUNNING',
      durationSeconds: 60,
      steps: 160,
      calories: 12,
      heartRateBpm: 145,
      distanceMeters: 0,
      speedKmh: 0,
    },
    'INDOOR_RUNNING',
    61000,
  )!;
  expect(live.data.distance).toBe(0);
  expect(live.data.speed).toBe(0);
  expect(live.data.stepCount).toBe(160);
});

test('clock ticks cannot refresh sensor freshness or duplicate a pulse sample', () => {
  const first = applyLiveWorkoutUpdate(
    undefined,
    {
      runState: 'RUNNING',
      durationSeconds: 5,
      heartRateBpm: 110,
      heartMeasuredAt: 5000,
      measuredAt: 5000,
    },
    'OUTDOOR_WALK',
    5000,
  )!;
  const clockOnly = applyLiveWorkoutUpdate(
    first,
    {
      runState: 'RUNNING',
      durationSeconds: 20,
      heartRateBpm: 110,
      heartMeasuredAt: 5000,
      measuredAt: 5000,
      clockOnly: true,
    },
    'OUTDOOR_WALK',
    20000,
  )!;
  expect(clockOnly.seconds).toBe(20);
  expect(clockOnly.telemetryAt).toBe(5000);
  expect(clockOnly.samples).toEqual(first.samples);
});

test('cadence uses actual counter intervals and rejects resets or long gaps', () => {
  const session = applyWorkoutReport(
    undefined,
    { runState: 'RUNNING' },
    'OUTDOOR_RUNNING',
    1000,
  )!;
  expect(workoutCadence(session)).toBeUndefined();
  session.movementSamples = [
    { at: 1000, steps: 10 },
    { at: 11000, steps: 30 },
  ];
  expect(workoutCadence(session)).toBe(120);
  session.movementSamples[1].steps = 5;
  expect(workoutCadence(session)).toBeUndefined();
  session.movementSamples = [
    { at: 1000, steps: 10 },
    { at: 61000, steps: 30 },
  ];
  expect(workoutCadence(session)).toBeUndefined();
});

test('app modes are counted separately from an unknown or invalid band total', () => {
  expect(workoutActivityCounts({})).toEqual({
    app: activities.length,
    band: undefined,
  });
  expect(workoutActivityCounts({ bandSportModeCount: 20 })).toEqual({
    app: activities.length,
    band: 20,
  });
  expect(
    workoutActivityCounts({ bandSportModeCount: -1 }).band,
  ).toBeUndefined();
});

test('legacy generic workout support cannot silently start a different selected activity', () => {
  const caps = { legacyWorkoutControl: true, multipleSportModes: false };
  expect(canStartSport(caps, 'YOGA')).toBe(false);
  expect(canStartSport(caps, 'FITNESS')).toBe(true);
  expect(canStartSport({ ...caps, workoutControl: true }, 'YOGA')).toBe(true);
});

test('catalogue keeps protocol keys and IDs unique and gates modes by band capability', () => {
  expect(activities).toHaveLength(173);
  expect(new Set(activities.map(a => a.id)).size).toBe(173);
  expect(new Set(activities.map(a => a.key)).size).toBe(173);
  expect(activities.find(a => a.key === 'StrengthTraining')?.id).toBe(84);
  expect(activities.find(a => a.key === 'Pilates')?.id).toBe(89);
  expect(
    availableActivities({
      legacyWorkoutControl: true,
      multipleSportModes: false,
    }).map(a => a.key),
  ).toEqual(['FITNESS']);
  const list = availableActivities({
    legacyWorkoutControl: true,
    multipleSportModes: true,
  });
  expect(list).toHaveLength(161);
  expect(list.some(a => a.water)).toBe(false);
  expect(canStartSport({ workoutControl: true }, 'SWIM')).toBe(false);
  expect(
    canStartSport({ workoutControl: true, waterWorkouts: true }, 'SWIM'),
  ).toBe(true);
});

test('search combines category, query terms and favourites without changing the catalogue', () => {
  const list = availableActivities({ workoutControl: true });
  expect(
    filterActivities(list, ' WEIGHT ', 'Strength', []).some(
      a => a.key === 'WEIGHTLIFTING',
    ),
  ).toBe(true);
  expect(
    filterActivities(list, 'gym', 'Strength', []).some(
      a => a.key === 'FITNESS',
    ),
  ).toBe(true);
  expect(filterActivities(list, 'pilates', 'All', []).map(a => a.key)).toEqual([
    'Pilates',
  ]);
  expect(
    filterActivities(list, '', 'Favourites', ['Pilates', 'WEIGHTLIFTING'])
      .map(a => a.key)
      .sort(),
  ).toEqual(['Pilates', 'WEIGHTLIFTING'].sort());
  expect(filterActivities(list, 'pilates', 'Combat', [])).toHaveLength(0);
  expect(list).toHaveLength(161);
});
