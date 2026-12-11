import { useEffect, useMemo, useRef, useState } from 'react';
import { AppState, NativeEventEmitter, NativeModules } from 'react-native';
import {
  asRecords,
  type Capabilities,
  type DeviceAPI,
  type DeviceRecord,
} from './health';
import {
  activityFor,
  applyWorkoutReport,
  sportKey,
  workoutPhase,
  workoutGpsSupport,
  hasWorkoutTelemetry,
  type SportKey,
  type WorkoutSession,
} from './workouts';

type Control = 'START' | 'PAUSE' | 'RESUME' | 'STOP' | 'READ';
export function useWorkouts({
  connected,
  disabled,
  caps,
  run,
  runQuiet = run,
  bandKey,
  visible = false,
}: {
  connected: boolean;
  disabled: boolean;
  caps: Capabilities;
  run: (action: () => Promise<void>) => Promise<void>;
  runQuiet?: (action: () => Promise<void>) => Promise<void>;
  bandKey?: string;
  visible?: boolean;
}) {
  const api: DeviceAPI = NativeModules.Band;
  const [selected, setSelected] = useState<SportKey>();
  const [record, setRecord] = useState<DeviceRecord>();
  const [session, setSession] = useState<WorkoutSession>();
  const [history, setHistory] = useState<DeviceRecord[]>();
  const [working, setWorking] = useState('');
  const [error, setError] = useState('');
  const [historyError, setHistoryError] = useState('');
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
      setHistory(undefined);
    }
    setError('');
    setHistoryError('');
    if (!connected || !api) return;
    const listener = new NativeEventEmitter(NativeModules.Band).addListener(
      'BandEvent',
      payload => {
        const event = payload as {
          type: string;
          kind: string;
          data: DeviceRecord;
        };
        if (
          event.type !== 'deviceFeature' ||
          event.kind !== 'workout' ||
          epoch.current !== generation
        )
          return;
        const data = event.data as DeviceRecord;
        if (hasWorkoutTelemetry(data)) lastTelemetry.current = Date.now();
        const key =
          sportKey(data) ?? current.current?.sport ?? selection.current;
        if (!key) return;
        reportVersion.current++;
        const next = applyWorkoutReport(current.current, data, key, Date.now());
        current.current = next;
        setSession(next);
      },
    );
    return () => {
      epoch.current = generation + 1;
      listener.remove();
    };
  }, [connected, api, bandKey]);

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
          const value = await api.deviceCommand('workout', {
            sport: key,
            control: action,
          });
          if (token !== epoch.current) return;
          if (!value || typeof value !== 'object')
            throw new Error(
              'The band did not confirm the workout state. Try checking the session again.',
            );
          const data = value as DeviceRecord;
          const phase = workoutPhase(data);
          // Read acknowledgments without state/telemetry must not fabricate live progress.
          if (
            action === 'READ' &&
            !phase &&
            !(hasWorkoutTelemetry(data) && current.current)
          )
            return;
          if (before !== reportVersion.current) return;
          const confirmed =
            data.control === action ||
            phase !== undefined ||
            (action === 'READ' && hasWorkoutTelemetry(data));
          if (!confirmed)
            throw new Error('The band did not confirm this action.');
          const fallbackControl =
            before === reportVersion.current ? action : undefined;
          const next = applyWorkoutReport(
            current.current,
            data,
            key,
            Date.now(),
            fallbackControl,
          );
          saveSession(next);
          if (hasWorkoutTelemetry(data)) lastTelemetry.current = Date.now();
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
    if (
      !connected ||
      caps.workouts !== true ||
      (!quiet && (disabled || inFlight.current))
    )
      return;
    const token = epoch.current;
    if (!quiet) {
      inFlight.current = true;
      setWorking('history');
      setHistoryError('');
    }
    try {
      await (quiet ? runQuiet : run)(async () => {
        if (
          current.current?.phase === 'running' ||
          current.current?.phase === 'paused'
        )
          return;
        try {
          const value = await api.deviceCommand('workoutHistory', {});
          if (token !== epoch.current) return;
          setHistory(asRecords(value));
        } catch (e) {
          if (token === epoch.current) {
            setHistoryError(e instanceof Error ? e.message : String(e));
          }
        }
      });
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
  ]);
  return {
    selected,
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
    refresh: async () => {
      if (current.current?.sport || selection.current)
        await control('READ', undefined, true);
      await syncHistory(true);
    },
  };
}
export type WorkoutController = ReturnType<typeof useWorkouts>;
