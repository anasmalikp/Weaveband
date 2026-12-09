import { useEffect, useMemo, useRef, useState } from 'react';
import { NativeEventEmitter, NativeModules } from 'react-native';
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
}: {
  connected: boolean;
  disabled: boolean;
  caps: Capabilities;
  run: (action: () => Promise<void>) => Promise<void>;
  runQuiet?: (action: () => Promise<void>) => Promise<void>;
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
    selection.current = undefined;
    setSession(undefined);
    setSelected(undefined);
    setRecord(undefined);
    setHistory(undefined);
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
  }, [connected, api]);

  async function control(
    action: Control,
    key = current.current?.sport ?? selection.current,
    quiet = false,
  ) {
    if (!key || !canControl || (!quiet && (disabled || inFlight.current)))
      return;
    const token = epoch.current;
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
          if (action === 'READ' && !phase) return;
          if (before !== reportVersion.current) return;
          const confirmed = data.control === action || phase !== undefined;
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
        } catch (e) {
          if (token === epoch.current)
            setError(e instanceof Error ? e.message : String(e));
        }
      });
    } finally {
      if (!quiet) {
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
