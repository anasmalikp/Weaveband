import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AppState,
  NativeEventEmitter,
  NativeModules,
  PermissionsAndroid,
  Platform,
} from 'react-native';
import {
  fetchBandWorkouts,
  saveManualWorkouts,
  updateBandWorkout,
  type BackendWorkout,
} from './cloudSync';
import {
  asRecords,
  type Capabilities,
  type DeviceAPI,
  type DeviceRecord,
} from './health';
import {
  activityFor,
  applyLiveWorkoutUpdate,
  applyPhoneGpsLocation,
  applyWorkoutReport,
  sportKey,
  workoutPhase,
  workoutGpsSupport,
  canStartSport,
  activities,
  availableActivities,
  hasWorkoutTelemetry,
  type SportKey,
  type WorkoutSession,
} from './workouts';

type Control = 'START' | 'PAUSE' | 'RESUME' | 'STOP' | 'READ';
export type WorkoutCloudConfig = {
  backendUrl: string;
  token: string;
  bandAddress: string;
};

function workoutRecordTimestampMs(record: DeviceRecord): number {
  const iso =
    typeof record.recordedAtUtc === 'string'
      ? record.recordedAtUtc
      : typeof record.startTime === 'string'
      ? record.startTime
      : undefined;
  if (iso) {
    const ms = Date.parse(iso);
    if (Number.isFinite(ms)) return ms;
  }
  return typeof record.recordedAt === 'number' ? record.recordedAt : 0;
}

function backendToDeviceRecord(w: BackendWorkout): DeviceRecord {
  const hasRoute = Array.isArray(w.route) && w.route.length > 0;
  return {
    recordedAtUtc: w.startTime,
    startTime: w.startTime,
    ...(w.endTime ? { endTime: w.endTime } : {}),
    sportType: w.sportType,
    source: w.source,
    confirmed: w.confirmed,
    ...(typeof w.strainScore === 'number'
      ? { strainScore: w.strainScore }
      : {}),
    ...(typeof w.durationSeconds === 'number'
      ? { durationSeconds: w.durationSeconds }
      : {}),
    ...(typeof w.distanceMeters === 'number'
      ? { distanceMeters: w.distanceMeters }
      : {}),
    ...(typeof w.calories === 'number' ? { calories: w.calories } : {}),
    ...(typeof w.steps === 'number' ? { steps: w.steps } : {}),
    ...(typeof w.avgHeartRateBpm === 'number'
      ? { avgHeartRateBpm: w.avgHeartRateBpm }
      : {}),
    ...(typeof w.maxHeartRateBpm === 'number'
      ? { maxHeartRateBpm: w.maxHeartRateBpm }
      : {}),
    ...(Array.isArray(w.heartRateSamples)
      ? { heartRateSamples: w.heartRateSamples }
      : {}),
    ...(hasRoute ? { gpsFormat: true, hasGpsInfo: true, route: w.route } : {}),
  };
}

function mergeWorkoutHistories(
  bandHistory: DeviceRecord[] | undefined,
  backendHistory: BackendWorkout[] | undefined,
): DeviceRecord[] | undefined {
  if (bandHistory === undefined && backendHistory === undefined)
    return undefined;
  const backendMap = new Map<string, BackendWorkout>();
  for (const w of backendHistory ?? []) {
    backendMap.set(w.startTime, w);
  }
  const seenKeys = new Set<string>();
  const merged: DeviceRecord[] = [];
  for (const item of bandHistory ?? []) {
    const key =
      typeof item.recordedAtUtc === 'string'
        ? item.recordedAtUtc
        : typeof item.startTime === 'string'
        ? item.startTime
        : undefined;
    const matched = key ? backendMap.get(key) : undefined;
    if (key) seenKeys.add(key);
    merged.push(
      matched
        ? {
            ...item,
            source: matched.source,
            confirmed: matched.confirmed,
            ...(typeof matched.avgHeartRateBpm === 'number'
              ? { avgHeartRateBpm: matched.avgHeartRateBpm }
              : {}),
            ...(typeof matched.maxHeartRateBpm === 'number'
              ? { maxHeartRateBpm: matched.maxHeartRateBpm }
              : {}),
            ...(!Array.isArray(item.heartRateSamples) &&
            Array.isArray(matched.heartRateSamples)
              ? { heartRateSamples: matched.heartRateSamples }
              : {}),
            ...(typeof matched.strainScore === 'number'
              ? { strainScore: matched.strainScore }
              : {}),
            ...(matched.sportType && !sportKey(item)
              ? { sportType: matched.sportType }
              : {}),
          }
        : item,
    );
  }
  for (const w of backendHistory ?? []) {
    if (!seenKeys.has(w.startTime)) {
      merged.push(backendToDeviceRecord(w));
    }
  }
  if ((backendHistory?.length ?? 0) > 0) {
    merged.sort(
      (a, b) => workoutRecordTimestampMs(b) - workoutRecordTimestampMs(a),
    );
  }
  return merged;
}

export function useWorkouts({
  connected,
  disabled,
  caps,
  run,
  runQuiet = run,
  bandKey,
  deviceAddress,
  visible = false,
  cloud,
}: {
  connected: boolean;
  disabled: boolean;
  caps: Capabilities;
  run: (action: () => Promise<void>) => Promise<void>;
  runQuiet?: (action: () => Promise<void>) => Promise<void>;
  bandKey?: string;
  deviceAddress?: string;
  visible?: boolean;
  cloud?: WorkoutCloudConfig;
}) {
  const api: DeviceAPI = NativeModules.Band;
  const [selected, setSelected] = useState<SportKey>();
  const [record, setRecord] = useState<DeviceRecord>();
  const [session, setSession] = useState<WorkoutSession>();
  const [favourites, setFavourites] = useState<SportKey[]>([]);
  const [favouritesReady, setFavouritesReady] = useState(
    !api.getWorkoutFavourites,
  );
  const [favouritesError, setFavouritesError] = useState('');
  const favouriteScope = useRef(0);
  const favouriteValues = useRef<SportKey[]>([]);
  const favouriteWrites = useRef<Promise<unknown>>(Promise.resolve());
  useEffect(() => {
    const generation = ++favouriteScope.current;
    const scope = bandKey ?? 'guest';
    favouriteValues.current = [];
    setFavourites([]);
    setFavouritesError('');
    setFavouritesReady(!api.getWorkoutFavourites);
    if (!api.getWorkoutFavourites) return;
    api
      .getWorkoutFavourites(scope)
      .then(values => {
        if (generation !== favouriteScope.current) return;
        const restored = [...new Set(values)].filter((key): key is SportKey =>
          activities.some(activity => activity.key === key),
        );
        favouriteValues.current = restored;
        setFavourites(restored);
      })
      .catch(() => {
        if (generation === favouriteScope.current)
          setFavouritesError('Favourites could not be loaded.');
      })
      .finally(() => {
        if (generation === favouriteScope.current) setFavouritesReady(true);
      });
    return () => {
      favouriteScope.current = generation + 1;
    };
  }, [api, bandKey]);
  const toggleFavourite = (key: SportKey) => {
    if (!favouritesReady) return;
    const next = favouriteValues.current.includes(key)
      ? favouriteValues.current.filter(item => item !== key)
      : [...favouriteValues.current, key];
    favouriteValues.current = next;
    setFavourites(next);
    setFavouritesError('');
    if (!api.saveWorkoutFavourites) return;
    const generation = favouriteScope.current,
      scope = bandKey ?? 'guest';
    favouriteWrites.current = favouriteWrites.current
      .catch(() => {})
      .then(() => api.saveWorkoutFavourites!(scope, next))
      .catch(() => {
        if (generation === favouriteScope.current)
          setFavouritesError(
            'Favourites could not be saved. Tap the star again to retry.',
          );
      });
  };
  const [bandHistory, setBandHistory] = useState<DeviceRecord[]>();
  const [backendHistory, setBackendHistory] = useState<BackendWorkout[]>();
  const [working, setWorking] = useState('');
  const [error, setError] = useState('');
  const [historyError, setHistoryError] = useState('');
  const workoutChoices = useMemo(() => availableActivities(caps), [caps]);
  const cloudRef = useRef(cloud);
  cloudRef.current = cloud;
  const epoch = useRef(0);
  const current = useRef<WorkoutSession | undefined>(undefined);
  const selection = useRef<SportKey | undefined>(undefined);
  const inFlight = useRef(false);
  const reportVersion = useRef(0);
  const historyBand = useRef(bandKey);
  const readInFlight = useRef(false);
  const lastTelemetry = useRef(0);
  const [foreground, setForeground] = useState(
    AppState.currentState === 'active',
  );
  const foregroundRef = useRef(foreground);
  useEffect(() => {
    const listener = AppState.addEventListener('change', state => {
      foregroundRef.current = state === 'active';
      setForeground(state === 'active');
    });
    return () => listener?.remove();
  }, []);
  const canControl =
    connected &&
    (caps.workoutControl === true || caps.legacyWorkoutControl === true);
  const active = session?.phase === 'running' || session?.phase === 'paused';
  function saveSession(next: WorkoutSession | undefined) {
    current.current = next;
    setSession(next);
  }
  // Native live events own session-normalized counters. Raw control/report packets
  // can contain daily totals; never let those overwrite the session counter.
  const controlRecord = useCallback(
    (
      value: DeviceRecord,
      action?: string,
      requestedSport?: SportKey,
    ): DeviceRecord => {
      if (!api.nativeWorkoutTelemetry) return value;
      const sport =
        requestedSport ?? current.current?.sport ?? selection.current;
      return {
        ...value,
        ...(sport ? { sportType: sport, sportKey: sport } : {}),
        calories:
          action === 'START'
            ? 0
            : typeof current.current?.data.calories === 'number'
            ? current.current.data.calories
            : 0,
        stepCount:
          action === 'START'
            ? 0
            : typeof current.current?.data.stepCount === 'number'
            ? current.current.data.stepCount
            : 0,
        stepSampleIsNew: false,
      };
    },
    [api.nativeWorkoutTelemetry],
  );
  useEffect(() => {
    const generation = ++epoch.current;
    current.current = undefined;
    readInFlight.current = false;
    lastTelemetry.current = 0;
    inFlight.current = false;
    setWorking('');
    selection.current = undefined;
    setSession(undefined);
    setSelected(undefined);
    setRecord(undefined);
    if (!bandKey || historyBand.current !== bandKey) {
      historyBand.current = bandKey;
      setBandHistory(undefined);
      setBackendHistory(undefined);
    }
    setError('');
    setHistoryError('');
    if (!connected || !api) return;
    const emitter = new NativeEventEmitter(NativeModules.Band);
    const bandListener = emitter.addListener('BandEvent', payload => {
      if (epoch.current !== generation) return;
      const event = payload as {
        address?: string;
        type: string;
        kind?: string;
        data?: DeviceRecord;
        latitude?: unknown;
        longitude?: unknown;
        speedMps?: unknown;
        accuracyMeters?: unknown;
        timestampMs?: unknown;
      };
      if (
        event.address &&
        deviceAddress &&
        event.address.toLowerCase() !== deviceAddress.toLowerCase()
      )
        return;
      if (event.type === 'gpsLocation') {
        const next = applyPhoneGpsLocation(current.current, event, Date.now());
        if (next && next !== current.current) {
          current.current = next;
          setSession(next);
        }
        return;
      }
      if (
        event.type !== 'deviceFeature' ||
        event.kind !== 'workout' ||
        !event.data
      )
        return;
      const data = controlRecord(event.data as DeviceRecord);
      const incomingPhase = workoutPhase(data);
      // Native has already converted these packets into session-scoped live
      // events. Processing both streams can overwrite fresh values or change
      // the selected sport using a legacy/default sport identifier.
      if (
        api.nativeWorkoutTelemetry &&
        incomingPhase !== 'finished' &&
        incomingPhase !== 'idle'
      )
        return;
      if (
        incomingPhase === 'idle' &&
        current.current?.phase === 'running' &&
        Date.now() - current.current.receivedAt < 5000
      ) {
        return;
      }
      if (hasWorkoutTelemetry(data)) lastTelemetry.current = Date.now();
      const key = sportKey(data) ?? current.current?.sport ?? selection.current;
      if (!key) return;
      reportVersion.current++;
      const next = applyWorkoutReport(current.current, data, key, Date.now());
      current.current = next;
      setSession(next);
    });
    const liveListener = emitter.addListener(
      'VeepooLiveWorkoutUpdate',
      payload => {
        if (
          epoch.current !== generation ||
          !payload ||
          typeof payload !== 'object'
        )
          return;
        const update = payload as DeviceRecord;
        if (
          typeof update.address === 'string' &&
          deviceAddress &&
          update.address.toLowerCase() !== deviceAddress.toLowerCase()
        )
          return;
        if (!current.current && update.runState !== 'RUNNING') return;
        const key =
          sportKey(update) ?? current.current?.sport ?? selection.current;
        if (!key) return;
        if (!current.current && !selection.current) return;
        const next = applyLiveWorkoutUpdate(
          current.current,
          update,
          key,
          Date.now(),
        );
        if (next) {
          if (next.telemetryAt) lastTelemetry.current = next.telemetryAt;
          current.current = next;
          setSession(next);
        }
      },
    );
    return () => {
      epoch.current = generation + 1;
      bandListener.remove();
      liveListener.remove();
      api.stopLocationWatch?.().catch(() => {});
    };
  }, [connected, api, bandKey, deviceAddress, controlRecord]);

  const refreshBackendHistory = useCallback(async () => {
    const activeCloud = cloudRef.current;
    if (!activeCloud?.token || !activeCloud.bandAddress) return;
    const token = epoch.current;
    try {
      const items = await fetchBandWorkouts(
        activeCloud.backendUrl,
        activeCloud.token,
        activeCloud.bandAddress,
      );
      if (token === epoch.current) setBackendHistory(items);
    } catch {
      // Offline or unauthenticated reads fall back to local band history.
    }
  }, []);

  useEffect(() => {
    if (visible && cloud?.token && cloud?.bandAddress) {
      refreshBackendHistory().catch(() => {});
    }
  }, [
    visible,
    cloud?.backendUrl,
    cloud?.token,
    cloud?.bandAddress,
    refreshBackendHistory,
  ]);

  const history = useMemo(
    () => mergeWorkoutHistories(bandHistory, backendHistory),
    [bandHistory, backendHistory],
  );

  async function control(
    action: Control,
    key = current.current?.sport ?? selection.current,
    quiet = false,
  ) {
    if (!key || !canControl || (!quiet && (disabled || inFlight.current)))
      return;
    if (action === 'READ' && readInFlight.current) return;
    if (action === 'READ') readInFlight.current = true;
    const token = epoch.current;
    if (action !== 'READ') reportVersion.current++;
    const before = reportVersion.current;
    if (!quiet) {
      inFlight.current = true;
      setWorking(action);
      setError('');
    }
    try {
      await (quiet ? runQuiet : run)(async () => {
        if (token !== epoch.current) return;
        try {
          if (
            (action === 'START' || action === 'RESUME') &&
            activityFor(key).outdoor &&
            workoutGpsSupport(caps, history) === true
          ) {
            if (
              Platform.OS === 'android' &&
              PermissionsAndroid?.requestMultiple
            ) {
              try {
                await PermissionsAndroid.requestMultiple([
                  PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
                  PermissionsAndroid.PERMISSIONS.ACCESS_COARSE_LOCATION,
                ]);
              } catch {
                // Fall back to step-derived metrics when permission prompt is unavailable.
              }
            }
            api.startLocationWatch?.(1500).catch(() => {});
          } else if (action === 'PAUSE' || action === 'STOP') {
            api.stopLocationWatch?.().catch(() => {});
          }
          const value = await api.deviceCommand('workout', {
            sport: key,
            control: action,
          });
          if (token !== epoch.current) return;
          if (!value || typeof value !== 'object')
            throw new Error(
              'The band did not confirm the workout state. Try checking the session again.',
            );
          const data = controlRecord(value as DeviceRecord, action, key);
          const phase = workoutPhase(data);
          // Read acknowledgments without state/telemetry must not fabricate live progress.
          if (
            action === 'READ' &&
            !phase &&
            !(hasWorkoutTelemetry(data) && current.current)
          )
            return;
          if (action === 'READ' && before !== reportVersion.current) return;
          const confirmed =
            data.control === action ||
            phase !== undefined ||
            (action === 'READ' && hasWorkoutTelemetry(data));
          if (!confirmed)
            throw new Error('The band did not confirm this action.');
          const fallbackControl = action !== 'READ' ? action : undefined;
          const next = applyWorkoutReport(
            current.current,
            data,
            key,
            Date.now(),
            fallbackControl,
          );
          saveSession(next);
          if (hasWorkoutTelemetry(data)) lastTelemetry.current = Date.now();
          if (action === 'STOP' && next?.phase === 'finished') {
            const durSec = Math.max(1, Math.round(next.seconds));
            const endMs = Date.now();
            const startIso = new Date(endMs - durSec * 1000).toISOString();
            const caloriesRaw =
              typeof next.data.calories === 'number'
                ? next.data.calories / 1000
                : typeof next.data.kcals === 'number'
                ? next.data.kcals
                : undefined;
            const finishedWorkout: BackendWorkout = {
              startTime: startIso,
              endTime: new Date(endMs).toISOString(),
              sportType: next.sport,
              source: 'manual',
              confirmed: true,
              durationSeconds: durSec,
              ...(typeof next.strainScore === 'number'
                ? { strainScore: next.strainScore }
                : {}),
              ...(typeof next.gpsDistanceMeters === 'number'
                ? { distanceMeters: Math.round(next.gpsDistanceMeters) }
                : typeof next.data.distance === 'number'
                ? { distanceMeters: next.data.distance }
                : {}),
              ...(caloriesRaw !== undefined ? { calories: caloriesRaw } : {}),
              ...(typeof next.data.stepCount === 'number'
                ? { steps: next.data.stepCount }
                : {}),
              ...(next.heartTotals?.count
                ? {
                    heartRateSamples: next.samples.map(s => s.bpm),
                    avgHeartRateBpm: Math.round(
                      next.heartTotals.sum / next.heartTotals.count,
                    ),
                    maxHeartRateBpm: next.heartTotals.max,
                  }
                : {}),
              ...(next.route && next.route.length
                ? {
                    route: next.route.map(p => ({
                      latitude: p.latitude,
                      longitude: p.longitude,
                      minute: p.minute,
                    })),
                  }
                : {}),
            };
            if (cloudRef.current?.token && cloudRef.current.bandAddress) {
              setBackendHistory(prev => [finishedWorkout, ...(prev ?? [])]);
              saveManualWorkouts(
                cloudRef.current.backendUrl,
                cloudRef.current.token,
                cloudRef.current.bandAddress,
                [finishedWorkout],
              )
                .then(() => refreshBackendHistory())
                .catch(() => {});
            }
          }
        } catch (e) {
          if (token === epoch.current)
            setError(e instanceof Error ? e.message : String(e));
        }
      });
    } finally {
      if (token === epoch.current && action === 'READ')
        readInFlight.current = false;
      if (!quiet && token === epoch.current) {
        inFlight.current = false;
        setWorking('');
      }
    }
  }
  async function syncHistory(quiet = false) {
    if (
      current.current?.phase === 'running' ||
      current.current?.phase === 'paused'
    )
      return;
    if ((!connected || caps.workouts !== true) && !cloudRef.current?.token)
      return;
    if (!quiet && (disabled || inFlight.current)) return;
    const token = epoch.current;
    if (!quiet) {
      inFlight.current = true;
      setWorking('history');
      setHistoryError('');
    }
    try {
      await refreshBackendHistory();
      if (connected && caps.workouts === true) {
        await (quiet ? runQuiet : run)(async () => {
          if (
            current.current?.phase === 'running' ||
            current.current?.phase === 'paused'
          )
            return;
          try {
            const value = await api.deviceCommand('workoutHistory', {
              force: !quiet,
            });
            if (token !== epoch.current) return;
            setBandHistory(asRecords(value));
          } catch (e) {
            if (token === epoch.current) {
              setHistoryError(e instanceof Error ? e.message : String(e));
            }
          }
        });
      }
    } finally {
      if (!quiet) {
        inFlight.current = false;
        setWorking('');
      }
    }
  }
  const summary = useMemo(
    () =>
      active && session
        ? { title: activityFor(session.sport).title, phase: session.phase }
        : undefined,
    [active, session],
  );
  const liveRead = useRef<() => Promise<void>>(async () => {});
  liveRead.current = async () => {
    if (
      !foregroundRef.current ||
      api.nativeWorkoutTelemetry === true ||
      !visible ||
      disabled ||
      inFlight.current ||
      readInFlight.current ||
      !current.current ||
      current.current.phase !== 'running' ||
      current.current.sport !== selection.current
    )
      return;
    if (lastTelemetry.current && Date.now() - lastTelemetry.current < 7000)
      return;
    await control('READ', current.current.sport, true);
  };
  useEffect(() => {
    if (
      !foreground ||
      api.nativeWorkoutTelemetry === true ||
      !visible ||
      !canControl ||
      session?.phase !== 'running' ||
      selected !== session.sport ||
      record
    )
      return;
    let disposed = false;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      try {
        await liveRead.current();
      } finally {
        if (!disposed) timer = setTimeout(tick, 5000);
      }
    };
    timer = setTimeout(tick, 1000);
    return () => {
      disposed = true;
      clearTimeout(timer);
    };
  }, [
    foreground,
    visible,
    canControl,
    session?.phase,
    session?.sport,
    selected,
    record,
    bandKey,
    api.nativeWorkoutTelemetry,
  ]);
  return {
    selected,
    availableActivities: workoutChoices,
    favourites,
    favouritesReady,
    favouritesError,
    toggleFavourite,
    canStartSport: (key: SportKey) => connected && canStartSport(caps, key),
    record,
    session,
    history,
    working,
    error,
    historyError,
    active,
    canControl,
    canPause: connected && caps.workoutControl === true,
    canHistory: connected && caps.workouts === true && !active,
    gpsSupported: workoutGpsSupport(caps, history),
    summary,
    choose: (key: SportKey) => {
      selection.current = key;
      setSelected(key);
      setRecord(undefined);
      setError('');
    },
    browse: () => {
      selection.current = undefined;
      setSelected(undefined);
      setRecord(undefined);
    },
    openRecord: (item: DeviceRecord) => {
      setRecord(item);
      setError('');
    },
    control,
    syncHistory,
    confirmOrRelabel: async (
      item: DeviceRecord,
      patch: { sportType?: string; confirmed?: boolean },
    ) => {
      const activeCloud = cloudRef.current;
      const startTime =
        typeof item.startTime === 'string'
          ? item.startTime
          : typeof item.recordedAtUtc === 'string'
          ? item.recordedAtUtc
          : undefined;
      if (!activeCloud?.token || !activeCloud.bandAddress || !startTime) return;
      const updated = await updateBandWorkout(
        activeCloud.backendUrl,
        activeCloud.token,
        activeCloud.bandAddress,
        startTime,
        patch,
      );
      setBackendHistory(prev => {
        const list = prev ?? [];
        const exists = list.some(w => w.startTime === updated.startTime);
        return exists
          ? list.map(w => (w.startTime === updated.startTime ? updated : w))
          : [updated, ...list];
      });
      setRecord(prev =>
        prev &&
        (prev.startTime === startTime || prev.recordedAtUtc === startTime)
          ? {
              ...prev,
              sportType: updated.sportType,
              confirmed: updated.confirmed,
            }
          : prev,
      );
    },
    refresh: async () => {
      if (current.current?.sport || selection.current)
        await control('READ', undefined, true);
      await syncHistory(true);
    },
  };
}
export type WorkoutController = ReturnType<typeof useWorkouts>;
