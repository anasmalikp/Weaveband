import { useCallback, useEffect, useRef, useState } from 'react';
import { NativeEventEmitter, NativeModules } from 'react-native';
import { ecgData, emptyEcgState, type EcgState } from './ecg';
import type { DeviceAPI } from './health';
import type { DeviceRecord } from './health';

export function useEcg({
  connected,
  supported,
  blocked,
  run,
  onRecorded,
}: {
  connected: boolean;
  supported: boolean;
  blocked: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
  onRecorded?: (record: DeviceRecord) => void;
}) {
  const api: DeviceAPI = NativeModules.Band;
  const [state, setState] = useState<EcgState>(emptyEcgState);
  const current = useRef(state);
  const sequence = useRef(0);
  const activeId = useRef<number | undefined>(undefined);
  const locked = useRef(false);
  const cancelling = useRef(false);
  const started = useRef(0);
  const update = useCallback((patch: Partial<EcgState>) => {
    current.current = { ...current.current, ...patch };
    setState(current.current);
  }, []);
  useEffect(() => {
    activeId.current = undefined;
    locked.current = false;
    cancelling.current = false;
    current.current = emptyEcgState();
    setState(current.current);
    const listener =
      api && connected
        ? new NativeEventEmitter(NativeModules.Band).addListener(
            'BandEvent',
            event => {
              if (
                (event as { type?: string }).type !== 'ecgData' ||
                current.current.phase !== 'recording'
              )
                return;
              const data = ecgData(event);
              if (data && data.sessionId === activeId.current) update({ data });
            },
          )
        : undefined;
    return () => {
      listener?.remove();
      const wasRecording = current.current.phase === 'recording';
      activeId.current = undefined;
      locked.current = false;
      if (wasRecording && connected)
        api?.cancelDeviceMeasurement().catch(() => {});
    };
  }, [api, connected, update]);
  useEffect(() => {
    if (state.phase !== 'recording') return;
    const timer = setInterval(
      () => update({ elapsedSeconds: (Date.now() - started.current) / 1000 }),
      500,
    );
    return () => clearInterval(timer);
  }, [state.phase, update]);

  const start = useCallback(async () => {
    if (
      !connected ||
      !supported ||
      blocked ||
      locked.current ||
      cancelling.current
    )
      return;
    const id = ++sequence.current;
    activeId.current = id;
    locked.current = true;
    update({ ...emptyEcgState(), phase: 'preparing' });
    await run(async () => {
      if (activeId.current !== id) return;
      started.current = Date.now();
      update({ phase: 'recording' });
      try {
        const result = await api.deviceCommand('measure', {
          kind: 'ecg',
          sessionId: id,
        });
        if (activeId.current !== id) return;
        const data = ecgData(result);
        if (!data || data.samples.filter(sample => sample !== null).length < 2)
          throw new Error(
            'No ECG signal was returned. Check electrode contact and try again.',
          );
        update({
          phase: 'complete',
          data,
          elapsedSeconds:
            data.durationSeconds ?? (Date.now() - started.current) / 1000,
        });
        onRecorded?.(result as DeviceRecord);
      } catch (error) {
        if (activeId.current !== id || cancelling.current) return;
        const code = (error as { code?: string })?.code;
        update({
          phase: code === 'CANCELLED' ? 'cancelled' : 'error',
          error:
            code === 'CANCELLED'
              ? ''
              : error instanceof Error
              ? error.message
              : String(error),
        });
      } finally {
        if (activeId.current === id && !cancelling.current) {
          activeId.current = undefined;
          locked.current = false;
        }
      }
    });
  }, [api, connected, supported, blocked, run, update, onRecorded]);

  const cancel = useCallback(async () => {
    if (cancelling.current) return;
    if (current.current.phase === 'preparing') {
      activeId.current = undefined;
      locked.current = false;
      update({ phase: 'cancelled' });
      return;
    }
    if (current.current.phase !== 'recording') return;
    const id = activeId.current;
    cancelling.current = true;
    update({ phase: 'stopping' });
    try {
      await api.cancelDeviceMeasurement();
      if (activeId.current !== id) return;
      update({ phase: 'cancelled', error: '' });
    } catch (error) {
      if (activeId.current !== id) return;
      update({
        phase: 'error',
        error: error instanceof Error ? error.message : String(error),
      });
    } finally {
      if (activeId.current === id) {
        activeId.current = undefined;
        locked.current = false;
        cancelling.current = false;
      }
    }
  }, [api, update]);
  return {
    state,
    start,
    cancel,
    active: ['preparing', 'recording', 'stopping'].includes(state.phase),
    recording: ['recording', 'stopping'].includes(state.phase),
  };
}
