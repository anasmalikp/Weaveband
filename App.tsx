import React, {
  createContext,
  useContext,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ActivityIndicator,
  Image,
  AppState,
  BackHandler,
  NativeEventEmitter,
  NativeModules,
  PermissionsAndroid,
  Platform,
  Pressable,
  ScrollView,
  RefreshControl,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
  useColorScheme,
} from 'react-native';
import { darkColors, lightColors, type Palette } from './theme';
import {
  FitnessTile,
  GoalRing,
  TileIcon,
  cardBackground,
  tilePalette,
} from './UiGraphics';
import { batteryEstimate, type BatteryObservation } from './battery';
import BandConnection from './BandConnection';
import HeartHistoryCard from './HeartHistoryCard';
import HeartRateContext from './HeartRateContext';
import { validPulse, type HeartContext } from './heartRate';
import HealthRestOverview from './HealthRestOverview';
import ActivityDetails from './ActivityDetails';
import SleepPresentation, { SleepPreview } from './SleepPresentation';
import type { AutomaticHeartState } from './heartHistory';
import { type SleepReport, formatDuration, sortSleepRecords } from './sleep';
import DeviceFeatures, { type FeaturePage } from './DeviceFeatures';
import { healthInsights, type Goals } from './insights';
import type { DeviceRecord, Capabilities } from './health';
import type { WorkoutSummary } from './workouts';
import {
  restoredSettings,
  savedGoals,
  type RememberedBand,
} from './savedSettings';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
type Device = {
  address: string;
  name: string | null;
  rssi: number;
};
type Battery = {
  isPercent: boolean;
  value: number;
  powerMode: number;
  low: boolean;
  history?: BatteryObservation[];
};
type Activity = {
  steps: number;
  distance: number;
  calories: number;
};
type BandEvent =
  | {
      type: 'sleepProgress';
      progress: number;
    }
  | {
      type: 'state';
      state: string;
    }
  | ({
      type: 'device';
    } & Device)
  | {
      type: 'info';
      firmware: string;
    }
  | {
      type: 'error';
      message: string;
    }
  | {
      type: 'measurement';
      measuring: boolean;
    }
  | {
      type: 'heart';
      bpm: number;
      status: string;
    };
interface BandAPI {
  getRememberedBand?(): Promise<RememberedBand | null>;
  reconnectRememberedBand?(): Promise<void>;
  closeConnection?(): Promise<void>;
  scan(): Promise<void>;
  connect(address: string, password: string): Promise<void>;
  disconnect(): Promise<void>;
  readBattery(): Promise<Battery>;
  readActivity(): Promise<Activity>;
  readSleep(): Promise<SleepReport>;
  startHeart(): Promise<void>;
  stopHeart(): Promise<void>;
}
const band: BandAPI = NativeModules.Band;
const deviceLabel = (name: string | null) =>
  !name || /veepoo|vigor/i.test(name) ? 'Fitness band' : name;
const statuses: Record<string, string> = {
  STATE_INIT: 'Preparing sensor…',
  STATE_HEART_BUSY: 'Band is busy. Stop and try again.',
  STATE_HEART_DETECT: 'Keep your wrist still.',
  STATE_HEART_NORMAL: 'Reading your pulse',
  STATE_HEART_WEAR_ERROR: 'Adjust the band snugly against your skin.',
  STATE_LOW_BATTERY: 'Charge your band before measuring.',
};
const labels: Record<string, string> = {
  disconnected: 'Not connected',
  scanning: 'Searching nearby',
  connecting: 'Connecting…',
  authenticating: 'Verifying band…',
  connected: 'Band connected',
};
async function permissions() {
  const required =
    Number(Platform.Version) >= 31
      ? [
          PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN,
          PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT,
        ]
      : [PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION];
  const result = await PermissionsAndroid.requestMultiple(required);
  if (!required.every(p => result[p] === PermissionsAndroid.RESULTS.GRANTED)) {
    throw new Error(
      'Allow Nearby devices in Android Settings. On Android 11 and earlier, allow Location.',
    );
  }
}
function Dashboard() {
  const { s, colors, isDark } = useContext(ThemeContext);
  type Page = FeaturePage | 'Home' | 'Band';
  const [page, setCurrentPage] = useState<Page>('Home');
  const pageRef = useRef<Page>('Home');
  const pageHistory = useRef<Page[]>([]);
  const scrollPositions = useRef<Record<string, number>>({});
  const workoutScrollKey = useRef('Workouts:browse');
  const scrollKey = useCallback(
    (destination: Page) =>
      destination === 'Workouts' ? workoutScrollKey.current : destination,
    [],
  );
  const pendingScroll = useRef<number | null>(null);
  const setPage = useCallback(
    (next: Page) => {
      if (next === pageRef.current) return;
      pageHistory.current.push(pageRef.current);
      pageRef.current = next;
      pendingScroll.current = scrollPositions.current[scrollKey(next)] ?? 0;
      setCurrentPage(next);
    },
    [scrollKey],
  );
  const goBack = useCallback(() => {
    if (pageRef.current === 'Workouts' && workoutBack.current) {
      workoutBack.current();
      return;
    }
    const previous = pageHistory.current.pop() ?? 'Home';
    pageRef.current = previous;
    pendingScroll.current = scrollPositions.current[scrollKey(previous)] ?? 0;
    setCurrentPage(previous);
  }, [scrollKey]);
  const [capabilities, setCapabilities] = useState<Capabilities>({});
  const [advancedReadings, setAdvancedReadings] = useState<
    Record<string, DeviceRecord>
  >({});
  const [advancedMeasurement, setAdvancedMeasurement] = useState('');
  const [goals, setGoals] = useState<Goals>();
  const [remembered, setRemembered] = useState<RememberedBand>();
  const rememberedRef = useRef<RememberedBand | undefined>(undefined);
  const savedConfiguration = useMemo(
    () => restoredSettings(remembered?.settings),
    [remembered?.settings],
  );
  const autoWanted = useRef(false);
  const mounted = useRef(true);
  const reconnecting = useRef(false);
  const preferenceRequest = useRef(0);
  const initialReadRef = useRef<() => Promise<void>>(async () => {});
  const reconnectRef = useRef<(manual?: boolean) => Promise<void>>(
    async () => {},
  );
  const restoreRef = useRef<() => Promise<RememberedBand | undefined>>(
    async () => undefined,
  );
  const settingsChanged = useCallback(() => {
    restoreRef.current().catch(() => {});
  }, []);
  const [workoutSummary, setWorkoutSummary] = useState<WorkoutSummary>();
  const latestWorkout = useRef<WorkoutSummary | undefined>(undefined);
  latestWorkout.current = workoutSummary;
  const workoutBack = useRef<(() => void) | undefined>(undefined);
  const registerWorkoutBack = useCallback((back?: () => void) => {
    workoutBack.current = back;
  }, []);
  const restoreWorkoutScroll = useCallback((key: string) => {
    workoutScrollKey.current = 'Workouts:' + key;
    if (pageRef.current !== 'Workouts') return;
    const y = scrollPositions.current[workoutScrollKey.current] ?? 0;
    pendingScroll.current = y;
    scroll.current?.scrollTo({ y, animated: false });
  }, []);
  const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const [liveSleep, setSleep] = useState<SleepReport>();
  const [state, setState] = useState('disconnected');
  const [devices, setDevices] = useState<Device[]>([]);
  const [password, setPassword] = useState('0000');
  const [useCustomPassword, setUseCustomPassword] = useState(false);
  const [liveBattery, setBattery] = useState<Battery>();
  const [liveActivity, setActivity] = useState<Activity>();
  const [activityAt, setActivityAt] = useState<number>();
  const [liveBpm, setBpm] = useState<number>();
  const [manualHeartAt, setManualHeartAt] = useState<number>();
  const [automaticHeart, setAutomaticHeart] = useState<AutomaticHeartState>({
    points: [],
    syncing: false,
    error: '',
  });
  const [liveSamples, setSamples] = useState<number[]>([]);
  const [measuring, setMeasuring] = useState(false);
  const [sensor, setSensor] = useState('Ready when you are');
  const [heartContext, setHeartContext] = useState<HeartContext>('unknown');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [updated, setUpdated] = useState<string>();
  const requestQueue = useRef<Promise<void>>(Promise.resolve());
  const foregroundRequests = useRef(0);
  const measurementActive = useRef(false);
  const retryTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  const retryAttempts = useRef(0);
  const connectedRef = useRef(false);
  const [refreshing, setRefreshing] = useState(false);
  const [scrubbingHeart, setScrubbingHeart] = useState(false);
  const pulling = useRef(false);
  const featureRefresh = useRef<
    ((scope?: 'overview' | 'page') => Promise<void>) | undefined
  >(undefined);
  const registerRefresh = useCallback(
    (handler?: (scope?: 'overview' | 'page') => Promise<void>) => {
      featureRefresh.current = handler;
    },
    [],
  );
  const featureCancel = useRef<(() => Promise<void>) | undefined>(undefined);
  const registerCancel = useCallback((cancel?: () => Promise<void>) => {
    featureCancel.current = cancel;
  }, []);
  const session = useRef(0);
  const connected = state === 'connected';
  const battery = liveBattery;
  const remainingBattery = batteryEstimate(battery);
  const activity = liveActivity;
  const recordedHeart = automaticHeart.points.at(-1);
  const useRecordedHeart =
    !measuring &&
    recordedHeart !== undefined &&
    (manualHeartAt === undefined || recordedHeart.at > manualHeartAt);
  const bpm = useRecordedHeart ? recordedHeart.bpm : liveBpm;
  const samples = liveSamples;
  const sleep = liveSleep;
  const latestSleep = sleep?.records
    .slice()
    .sort(
      (a, b) => a.dayOffset - b.dayOffset || b.totalMinutes - a.totalMinutes,
    )[0];
  const profileAge = savedConfiguration.profile?.age;
  const age = typeof profileAge === 'number' ? profileAge : undefined;
  const insights = healthInsights({
    activity,
    activityAt,
    bpm,
    pulseAt: useRecordedHeart ? recordedHeart.at : manualHeartAt,
    samples: useRecordedHeart ? undefined : samples,
    heartPoints: automaticHeart.points,
    heartContext: useRecordedHeart ? 'unknown' : heartContext,
    age,
    sleep,
    goals: goals,
    measurements: advancedReadings,
  });
  useEffect(() => {
    setScrubbingHeart(false);
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      if (page === 'Home') return false;
      goBack();
      return true;
    });
    return () => back.remove();
  }, [page, goBack]);
  useEffect(() => {
    if (!band) {
      setError('Install the Android build to use the native band module.');
      return;
    }
    mounted.current = true;
    const events = new NativeEventEmitter(NativeModules.Band);
    const subscription = events.addListener('BandEvent', payload => {
      const event = payload as BandEvent;
      if (event.type === 'state') {
        setState(event.state);
        connectedRef.current = event.state === 'connected';
        if (event.state === 'connected') {
          retryAttempts.current = 0;
          clearTimeout(retryTimer.current);
        }
        if (event.state === 'disconnected') {
          session.current++;
          requestQueue.current = Promise.resolve();
          foregroundRequests.current = 0;
          setBusy(false);
          pulling.current = false;
          setRefreshing(false);
          clearTimeout(retryTimer.current);
          if (autoWanted.current && retryAttempts.current < 3) {
            const delay = [2000, 6000, 15000][retryAttempts.current++];
            retryTimer.current = setTimeout(
              () => reconnectRef.current().catch(() => {}),
              delay,
            );
          }
          setAdvancedReadings({});
          setAdvancedMeasurement('');
          setWorkoutSummary(undefined);
          measurementActive.current = false;
          setMeasuring(false);
          setBattery(undefined);
          setActivity(undefined);
          setActivityAt(undefined);
          setSleep(undefined);
          setBpm(undefined);
          setManualHeartAt(undefined);
          setSamples([]);
          setHeartContext('unknown');
          setUpdated(undefined);
        }
      }
      if (event.type === 'device') {
        setDevices(previous => {
          const existing = previous.find(d => d.address === event.address);
          if (
            existing &&
            existing.name === event.name &&
            Math.abs(existing.rssi - event.rssi) < 5
          ) {
            return previous;
          }
          return [
            ...previous.filter(d => d.address !== event.address),
            event as Device,
          ]
            .sort((a, b) => b.rssi - a.rssi)
            .slice(0, 30);
        });
      }
      if (event.type === 'error') {
        setError(event.message);
      }
      if (event.type === 'measurement') {
        measurementActive.current = false;
        setMeasuring(false);
        setSensor('Measurement ended');
      }
      if (event.type === 'heart') {
        setSensor(statuses[event.status] ?? event.status);
        if (validPulse(event.bpm) && event.status === 'STATE_HEART_NORMAL') {
          setBpm(event.bpm);
          setManualHeartAt(Date.now());
          setSamples(previous => [...previous.slice(-23), event.bpm]);
        }
      }
    });
    const app = AppState.addEventListener('change', next => {
      if (next !== 'active') setMeasuring(false);
      else if (autoWanted.current && !connectedRef.current)
        reconnectRef.current().catch(() => {});
    });
    restoreRef
      .current()
      .then(saved => {
        if (saved && saved.autoReconnect && !saved.connected && mounted.current)
          reconnectRef.current().catch(() => {});
        else if (saved?.connected && mounted.current) {
          connectedRef.current = true;
          setState('connected');
          initialReadRef.current().catch(() => {});
        }
      })
      .catch(() => {});
    return () => {
      mounted.current = false;
      clearTimeout(retryTimer.current);
      session.current = -1;
      subscription.remove();
      app.remove();
      band.closeConnection?.().catch(() => {});
    };
  }, []);
  function enqueue(action: () => Promise<void>, quiet = false): Promise<void> {
    const token = session.current;
    if (!quiet) {
      foregroundRequests.current++;
      setBusy(true);
      setError('');
    }
    const work = requestQueue.current.then(async () => {
      if (!mounted.current || token !== session.current) return;
      if (
        quiet &&
        (!connectedRef.current ||
          foregroundRequests.current > 0 ||
          measurementActive.current)
      )
        return;
      if (!quiet) {
        setBusy(true);
        setError('');
      }
      try {
        await action();
      } catch (e) {
        if (mounted.current && token === session.current)
          setError(e instanceof Error ? e.message : String(e));
      } finally {
        if (!quiet && mounted.current && token === session.current) {
          foregroundRequests.current--;
          setBusy(foregroundRequests.current > 0);
        }
      }
    });
    requestQueue.current = work;
    return work;
  }
  const run = (action: () => Promise<void>) => enqueue(action);
  const runQuiet = (action: () => Promise<void>) => enqueue(action, true);
  async function refresh() {
    const token = session.current;
    const nextBattery = await band.readBattery();
    if (token !== session.current) return;
    setBattery(nextBattery);
    const nextActivity = await band.readActivity();
    if (token !== session.current) return;
    setActivity(nextActivity);
    setActivityAt(Date.now());
    setUpdated(
      new Date().toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
      }),
    );
  }
  async function syncSleep() {
    const token = session.current;
    const report = await band.readSleep();
    if (token === session.current)
      setSleep({ ...report, records: sortSleepRecords(report.records) });
  }
  async function pullRefresh() {
    if (
      !connectedRef.current ||
      pulling.current ||
      measuring ||
      advancedMeasurement
    )
      return;
    const token = session.current;
    pulling.current = true;
    setRefreshing(true);
    try {
      await runQuiet(refresh);
      if (token !== session.current) return;
      await featureRefresh.current?.('page');
      if (token !== session.current) return;
      if (['Home', 'Health', 'Sleep'].includes(page) && !latestWorkout.current)
        await runQuiet(async () => {
          if (!latestWorkout.current) await syncSleep();
        });
    } finally {
      if (token === session.current) {
        pulling.current = false;
        setRefreshing(false);
      }
    }
  }
  initialReadRef.current = async () => {
    const token = session.current;
    await runQuiet(refresh);
    if (token !== session.current) return;
    await featureRefresh.current?.('overview');
    if (token !== session.current) return;
    await runQuiet(() => syncSleep());
  };
  restoreRef.current = async () => {
    const request = ++preferenceRequest.current;
    const saved = await band.getRememberedBand?.();
    if (!mounted.current || request !== preferenceRequest.current)
      return undefined;
    if (!saved) return undefined;
    rememberedRef.current = saved;
    setRemembered(saved);
    autoWanted.current = saved.autoReconnect;
    setGoals(savedGoals(restoredSettings(saved.settings)));
    return saved;
  };
  reconnectRef.current = async (manual = false) => {
    if (
      !mounted.current ||
      reconnecting.current ||
      connectedRef.current ||
      !rememberedRef.current ||
      (!manual && !autoWanted.current) ||
      AppState.currentState === 'background' ||
      AppState.currentState === 'inactive'
    )
      return;
    reconnecting.current = true;
    let succeeded = false;
    try {
      await run(async () => {
        if (manual) await permissions();
        if (!band.reconnectRememberedBand)
          throw new Error('Select your band to reconnect.');
        await band.reconnectRememberedBand();
        connectedRef.current = true;
        setState('connected');
        await restoreRef.current();
        succeeded = true;
      });
    } finally {
      reconnecting.current = false;
    }
    if (succeeded && mounted.current) await initialReadRef.current();
  };
  const scan = () =>
    run(async () => {
      await permissions();
      setDevices([]);
      await band.scan();
    });
  const connect = async (device: Device) => {
    if (reconnecting.current) return;
    if (rememberedRef.current?.address !== device.address) {
      setGoals(undefined);
      setRemembered(undefined);
    }
    let succeeded = false;
    await run(async () => {
      await permissions();
      await band.connect(device.address, useCustomPassword ? password : '0000');
      connectedRef.current = true;
      setState('connected');
      await restoreRef.current();
      succeeded = true;
    });
    if (succeeded) await initialReadRef.current();
  };
  const toggleHeart = () =>
    run(async () => {
      if (measuring) {
        await band.stopHeart();
        measurementActive.current = false;
        setMeasuring(false);
        setSensor('Measurement stopped');
      } else {
        setBpm(undefined);
        setSamples([]);
        setSensor('Preparing sensor…');
        await band.startHeart();
        measurementActive.current = true;
        setMeasuring(true);
      }
    });
  return (
    <SafeAreaView testID="dashboard" style={s.safe}>
      <View pointerEvents="none" accessible={false} style={s.backdrop} />
      <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} />
      {page !== 'Home' && (
        <View style={s.pageHeader}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Back"
            onPress={goBack}
            style={s.backButton}
          >
            <Text style={s.backText}>← Back</Text>
          </Pressable>
          <Text accessibilityRole="header" style={s.pageTitle}>
            {page === 'Band' ? 'Your band' : page}
          </Text>
          <View style={s.headerSpacer} />
        </View>
      )}
      <ScrollView
        scrollEnabled={!scrubbingHeart}
        ref={scroll}
        contentOffset={{
          x: 0,
          y: scrollPositions.current[scrollKey(page)] ?? 0,
        }}
        onScrollBeginDrag={() => {
          pendingScroll.current = null;
        }}
        onScroll={event => {
          if (pendingScroll.current === null) {
            scrollPositions.current[scrollKey(page)] =
              event.nativeEvent.contentOffset.y;
          }
        }}
        scrollEventThrottle={16}
        onContentSizeChange={() => {
          if (pendingScroll.current === null) return;
          const y = pendingScroll.current;
          scroll.current?.scrollTo({ y, animated: false });
          pendingScroll.current = null;
        }}
        contentContainerStyle={s.page}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={pullRefresh}
            enabled={connected && !measuring && !advancedMeasurement}
            tintColor={colors.accent}
            colors={[colors.accent]}
            progressBackgroundColor={colors.surface}
          />
        }
      >
        {(page === 'Home' || page === 'Band') && (
          <>
            <View style={s.row}>
              <View>
                <Text style={s.brand}>
                  pulse<Text style={s.accent}>band.</Text>
                </Text>
              </View>
              <Text style={s.mark}>∿</Text>
            </View>
          </>
        )}
        {page !== 'ECG' && (
          <View style={s.status}>
            <View style={[s.dot, connected && s.activeDot]} />
            <Text style={s.muted}>{labels[state]}</Text>
            {busy && <ActivityIndicator color={colors.accent} />}
            {busy && (
              <Text accessibilityLiveRegion="polite" style={s.caption}>
                Working with your band...
              </Text>
            )}
          </View>
        )}
        {page === 'Home' && (
          <>
            <View style={s.overviewHeading}>
              <Text style={s.label}>
                {new Date()
                  .toLocaleDateString(undefined, {
                    weekday: 'long',
                    month: 'long',
                    day: 'numeric',
                  })
                  .toUpperCase()}
              </Text>
              <Text style={s.title}>{'Your day.'}</Text>
            </View>
            <Text style={s.caption}>
              {connected
                ? `Pull down to refresh${
                    updated ? ` · Updated ${updated}` : ''
                  }`
                : 'Connect your band to see your day.'}
            </Text>
          </>
        )}
        {!!error && (
          <View accessibilityRole="alert" style={s.error}>
            <Text style={s.errorText}>{error}</Text>
            <Pressable accessibilityRole="button" onPress={() => setError('')}>
              <Text style={s.errorText}>Dismiss</Text>
            </Pressable>
          </View>
        )}
        {(measuring || advancedMeasurement) &&
          !(page === 'ECG' && advancedMeasurement === 'ecg') && (
            <View style={s.card}>
              <Text style={s.subtitle}>
                {advancedMeasurement
                  ? 'A health measurement is in progress.'
                  : 'Heart-rate measurement is in progress.'}
              </Text>
              <Button
                label="Stop active measurement"
                onPress={() => {
                  if (advancedMeasurement)
                    (
                      (featureCancel.current
                        ? featureCancel.current()
                        : NativeModules.Band.cancelDeviceMeasurement()) as Promise<void>
                    ).catch((e: Error) => setError(e.message));
                  else toggleHeart();
                }}
              />
            </View>
          )}
        {page === 'Home' && (
          <>
            {connected && (
              <>
                <View style={s.row}>
                  <Text style={s.sectionTitle}>Daily goals</Text>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Edit fitness goals"
                    onPress={() => setPage('Settings')}
                    style={s.goalLink}
                  >
                    <Text style={s.accentSmall}>EDIT GOALS ↗</Text>
                  </Pressable>
                </View>
                <View style={s.goalRow} testID="goal-rings">
                  <GoalRing
                    title="Steps"
                    onPress={() => setPage('Activity')}
                    value={activity?.steps}
                    target={goals?.steps}
                    detail={
                      goals?.steps
                        ? `${
                            activity?.steps.toLocaleString() ?? '—'
                          } / ${goals.steps.toLocaleString()} steps`
                        : 'Set your step target'
                    }
                    colors={colors}
                  />
                  <GoalRing
                    title="Sleep"
                    onPress={() => setPage('Sleep')}
                    value={latestSleep?.totalMinutes}
                    target={goals?.sleep}
                    detail={
                      goals?.sleep
                        ? `${
                            latestSleep
                              ? formatDuration(latestSleep.totalMinutes)
                              : '—'
                          } / ${formatDuration(goals.sleep)}`
                        : 'Set your sleep target'
                    }
                    colors={colors}
                  />
                </View>
              </>
            )}
            {connected && (
              <View style={s.healthContent} testID="home-basics">
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="View activity details"
                  onPress={() => setPage('Activity')}
                  style={({ pressed }) => [s.card, pressed && s.dim]}
                  testID="home-activity"
                >
                  <View style={s.row}>
                    <Text style={s.cardTitle}>Activity</Text>
                    <Text style={s.accentSmall}>View details ›</Text>
                  </View>
                  <View style={s.summaryRow}>
                    <Metric
                      index={2}
                      title="STEPS"
                      value={activity?.steps.toLocaleString() ?? '—'}
                      unit="today"
                    />
                    <Metric
                      index={3}
                      title="DISTANCE"
                      value={activity?.distance.toFixed(2) ?? '—'}
                      unit="kilometers"
                    />
                    <Metric
                      index={4}
                      title="ENERGY"
                      value={activity?.calories.toFixed(0) ?? '—'}
                      unit="kcal"
                    />
                  </View>
                </Pressable>
                <HealthRestOverview
                  colors={colors}
                  bpm={bpm}
                  pulseCaption={
                    useRecordedHeart
                      ? 'Recorded ' + recordedHeart.clock
                      : 'Latest measurement'
                  }
                  pulseReadings={
                    useRecordedHeart
                      ? automaticHeart.points.map(point => point.bpm)
                      : samples
                  }
                  sleep={latestSleep}
                  openHeart={() => setPage('Heart rate')}
                  openSleep={() => setPage('Sleep')}
                />
              </View>
            )}
            {workoutSummary && (
              <View style={[s.card, cardBackground(colors)]}>
                <Text style={s.cardTitle}>
                  {workoutSummary.title} ·{' '}
                  {workoutSummary.phase === 'paused' ? 'Paused' : 'In progress'}
                </Text>
                <Button
                  label="Return to workout"
                  onPress={() => setPage('Workouts')}
                />
              </View>
            )}
            <View style={[s.card, cardBackground(colors)]}>
              <Text style={s.label}>{'YOUR BAND'}</Text>
              {connected && battery && (
                <Text style={s.caption}>{remainingBattery.label}</Text>
              )}
              <Text style={s.cardTitle}>
                {connected
                  ? 'Your fitness band'
                  : remembered
                  ? 'Your saved band'
                  : 'Connect for your daily picture'}
              </Text>
              <Text style={s.subtitle}>
                {connected
                  ? `${
                      battery
                        ? `Battery ${battery.value}${
                            battery.isPercent ? '%' : ' (level)'
                          }`
                        : 'Battery awaiting refresh'
                    }${updated ? ` · Updated ${updated}` : ''}`
                  : remembered
                  ? 'Your settings are saved. Keep Bluetooth on and your band nearby to reconnect.'
                  : 'Pair your band to bring your activity, pulse, and sleep together.'}
              </Text>
              <Button
                label={
                  connected
                    ? 'Manage band'
                    : remembered
                    ? 'Manage saved band'
                    : 'Connect your band'
                }
                onPress={() => setPage('Band')}
              />

              {connected}
            </View>
            <Text style={s.sectionTitle}>Browse</Text>
            <Text style={s.caption}>Choose a section to open</Text>
            <View style={s.navigationList}>
              {(
                [
                  ['Health', 'Pulse, sleep, and health records.'],
                  ['ECG', 'Electrical heart recording and signal preview.'],
                  ['Workouts', 'Record an activity and review saved sessions.'],
                  ['Settings', 'Monitoring, reminders, profile, and goals.'],
                  [
                    'Safety',
                    'Band location, safety reports, and SOS contacts.',
                  ],
                ] as const
              )
                .filter(
                  ([destination]) =>
                    destination !== 'Safety' ||
                    (connected &&
                      (capabilities.safety === true ||
                        capabilities.contacts === true ||
                        capabilities.events === true)),
                )
                .map(([destination, description], index) => {
                  const tone = tilePalette(destination, colors);
                  return (
                    <FitnessTile
                      key={destination}
                      kind={destination}
                      colors={colors}
                      index={index}
                      accessibilityRole="button"
                      accessibilityLabel={`Open ${destination.toLowerCase()}`}
                      onPress={() => setPage(destination)}
                      style={s.navigationCard}
                    >
                      <View
                        style={[
                          s.tileIcon,
                          {
                            backgroundColor: tone.glow,
                            borderColor: tone.border,
                          },
                        ]}
                      >
                        <TileIcon name={destination} color={tone.accent} />
                      </View>
                      <View style={s.navigationCopy}>
                        <Text style={s.tileTitle}>{destination}</Text>
                        <Text style={s.caption} numberOfLines={2}>
                          {description}
                        </Text>
                      </View>
                      <View style={s.openAction}>
                        <Text style={s.accentSmall}>Open</Text>
                        <Text style={s.markSmall}>›</Text>
                      </View>
                    </FitnessTile>
                  );
                })}
            </View>
            <View
              style={[s.card, cardBackground(colors)]}
              testID="home-insights"
            >
              <Text style={s.cardTitle}>Health insights</Text>
              <Text style={s.caption}>
                {
                  'Guidance from your goals and synced readings · day labels are estimates'
                }
              </Text>
              {insights.map(insight => (
                <View key={insight.title} style={s.insight}>
                  <Text style={s.insightTitle}>{insight.title}</Text>
                  <Text style={s.subtitle}>{insight.detail}</Text>
                </View>
              ))}
            </View>
          </>
        )}
        {page === 'Band' && (
          <>
            {connected && <BandConnection colors={colors} />}
            <View style={s.card}>
              <View style={s.row}>
                <Text style={s.label}>
                  {connected ? 'YOUR BAND' : 'LET’S GET CONNECTED'}
                </Text>
                <Text style={s.accentSmall}>BLUETOOTH LE</Text>
              </View>
              <Text style={s.cardTitle}>
                {connected ? 'Your fitness band' : 'Find your fitness band'}
              </Text>
              <Text style={s.subtitle}>
                {connected
                  ? 'Connected to your phone'
                  : 'Keep your band charged and close to your phone.'}
              </Text>
              {connected ? (
                <>
                  <Text style={s.muted}>Connected</Text>
                  {battery && (
                    <View style={s.insight}>
                      <Text style={s.cardTitle}>{remainingBattery.label}</Text>
                      <Text style={s.caption}>{remainingBattery.detail}</Text>
                    </View>
                  )}

                  <Button
                    label="Disconnect"
                    secondary
                    disabled={busy}
                    onPress={() =>
                      run(async () => {
                        autoWanted.current = false;
                        await band.disconnect();
                        await restoreRef.current();
                      })
                    }
                  />
                </>
              ) : (
                <>
                  {remembered && (
                    <Button
                      label="Reconnect saved band"
                      disabled={busy}
                      onPress={() => reconnectRef.current(true)}
                    />
                  )}
                  <Button
                    label={
                      useCustomPassword
                        ? 'Use default connection'
                        : 'Use a custom band code'
                    }
                    secondary
                    disabled={busy}
                    onPress={() => setUseCustomPassword(!useCustomPassword)}
                  />
                  {useCustomPassword && (
                    <View style={s.row}>
                      <Text style={s.muted}>Band password</Text>
                      <TextInput
                        accessibilityLabel="Four-digit band password"
                        value={password}
                        onChangeText={setPassword}
                        editable={!busy}
                        maxLength={4}
                        keyboardType="number-pad"
                        secureTextEntry
                        style={s.input}
                        selectionColor={colors.accent}
                      />
                    </View>
                  )}
                  <Button
                    label={
                      state === 'scanning'
                        ? 'Searching for bands…'
                        : 'Search for a band'
                    }
                    disabled={busy || state === 'scanning' || !band}
                    onPress={scan}
                  />
                  <Text style={s.caption}>
                    No code entry needed for the default connection. Disconnect
                    your band from its other companion app and close that app
                    first.
                  </Text>

                  {devices.map(device => (
                    <Pressable
                      key={device.address}
                      accessibilityRole="button"
                      accessibilityLabel={`Connect to ${deviceLabel(
                        device.name,
                      )}`}
                      disabled={
                        busy || (useCustomPassword && !/^\d{4}$/.test(password))
                      }
                      onPress={() => connect(device)}
                      style={s.device}
                    >
                      <View>
                        <Text style={s.deviceName}>
                          {deviceLabel(device.name)}
                        </Text>
                        <Text style={s.caption}>
                          Band ending {device.address.slice(-5)}
                        </Text>
                      </View>
                      <Text style={s.accentSmall}>Connect ↗</Text>
                    </Pressable>
                  ))}
                  {!devices.length && (
                    <Text style={s.caption}>
                      {state === 'scanning'
                        ? 'Looking for nearby fitness bands…'
                        : 'Nearby bands will appear here after a search.'}
                    </Text>
                  )}
                </>
              )}
            </View>
          </>
        )}
        {page === 'Activity' && (
          <ActivityDetails
            activity={activity}
            stepGoal={goals?.steps}
            colors={colors}
            editGoal={() => setPage('Settings')}
            workouts={() => setPage('Workouts')}
          />
        )}
        {page === 'Sleep' && (
          <SleepPresentation
            report={sleep}
            connected={connected}
            colors={colors}
            goalMinutes={goals?.sleep}
            editGoal={() => setPage('Settings')}
          />
        )}
        {
          <DeviceFeatures
            connected={connected}
            disabled={busy || measuring}
            colors={colors}
            run={run}
            runQuiet={runQuiet}
            onRefreshReady={registerRefresh}
            onCancelReady={registerCancel}
            onOpenEcg={() => setPage('ECG')}
            page={page}
            heartContent={
              <View style={s.healthContent}>
                <View style={s.row}>
                  <Text style={s.label}>HEART RATE</Text>
                  <Image
                    source={require('./assets/icons/heart.png')}
                    style={s.heart}
                    resizeMode="contain"
                    accessible={false}
                  />
                </View>
                <View style={s.reading}>
                  <Text style={s.big}>{bpm ?? '—'}</Text>
                  <Text style={s.unit}>bpm</Text>
                  {measuring && <Text style={s.accentSmall}>● LIVE</Text>}
                </View>
                <HeartRateContext
                  bpm={bpm}
                  age={age}
                  context={useRecordedHeart ? 'unknown' : heartContext}
                  onChange={setHeartContext}
                  colors={colors}
                  selectable={connected && !useRecordedHeart}
                />
                <View style={s.chart}>
                  {samples.length ? (
                    samples.map((value, i) => (
                      <View
                        key={i}
                        style={[
                          s.bar,
                          {
                            height: Math.max(
                              8,
                              Math.min(64, (value / 180) * 64),
                            ),
                          },
                        ]}
                      />
                    ))
                  ) : (
                    <Text style={s.caption}>Your pulse will appear here</Text>
                  )}
                </View>
                <Text style={s.subtitle}>
                  {connected ? sensor : 'Connect your band to take a reading.'}
                </Text>
                <Button
                  label={measuring ? 'Stop measurement' : 'Measure heart rate'}
                  disabled={!connected || busy || !!workoutSummary}
                  onPress={toggleHeart}
                  secondary
                />
                <Text style={s.caption}>
                  Wear snugly and keep still. Stops after 60 seconds.
                </Text>
              </View>
            }
            heartHistoryContent={
              <HeartHistoryCard
                embedded
                onScrubStateChange={setScrubbingHeart}
                data={automaticHeart}
                connected={connected}
                colors={colors}
                settings={() => setPage('Heart monitoring')}
              />
            }
            sleepContent={
              <SleepPreview
                report={sleep}
                connected={connected}
                colors={colors}
                open={() => setPage('Sleep')}
              />
            }
            onReadingsChange={setAdvancedReadings}
            onCapabilitiesChange={setCapabilities}
            onMeasuringChange={setAdvancedMeasurement}
            onGoalsSaved={setGoals}
            savedSettings={savedConfiguration}
            settingsKey={remembered?.address}
            onSettingsChanged={settingsChanged}
            onAutomaticHeartChange={setAutomaticHeart}
            onWorkoutChange={setWorkoutSummary}
            onWorkoutScreenChange={restoreWorkoutScroll}
            onWorkoutBackChange={registerWorkoutBack}
          />
        }
        {page !== 'ECG' && (
          <Text style={s.disclaimer}>
            Band readings are for general wellness. This app does not provide
            medical measurements or advice.
          </Text>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
function Button({
  label,
  onPress,
  disabled,
  secondary,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  secondary?: boolean;
}) {
  const { s } = useContext(ThemeContext);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{
        disabled: !!disabled,
      }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        s.button,
        secondary && s.secondary,
        (disabled || pressed) && s.dim,
      ]}
    >
      <Text style={[s.buttonText, secondary && s.secondaryText]}>{label}</Text>
    </Pressable>
  );
}
function Metric({
  title,
  value,
  unit,
}: {
  title: string;
  value: string;
  unit: string;
  index?: number;
}) {
  const { s } = useContext(ThemeContext);
  return (
    <View style={s.summaryMetric}>
      <Text style={s.label}>{title}</Text>
      <Text style={s.metricValue} adjustsFontSizeToFit numberOfLines={1}>
        {value}
      </Text>
      <Text style={s.caption}>{unit}</Text>
    </View>
  );
}
export default function App() {
  const isDark = useColorScheme() === 'dark';
  return (
    <ThemeContext.Provider value={isDark ? darkTheme : lightTheme}>
      <SafeAreaProvider>
        <Dashboard />
      </SafeAreaProvider>
    </ThemeContext.Provider>
  );
}
const createStyles = (c: Palette) =>
  StyleSheet.create({
    pageHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 0,
      paddingHorizontal: 16,
      paddingVertical: 12,
      borderBottomWidth: 1,
      borderBottomColor: c.divider,
    },
    backButton: {
      minHeight: 44,
      justifyContent: 'center',
      paddingVertical: 10,
      paddingHorizontal: 0,
      width: 80,
    },
    pageTitle: {
      flex: 1,
      textAlign: 'center',
      color: c.text,
      fontSize: 17,
      fontWeight: '600',
    },
    headerSpacer: { width: 80 },
    backText: { color: c.accent, fontSize: 15, fontWeight: '600' },
    insight: {
      gap: 5,
      paddingTop: 14,
      borderTopWidth: 1,
      borderTopColor: c.divider,
    },
    insightTitle: {
      fontSize: 15,
      fontWeight: '600',
      color: c.text,
    },
    navigationList: { gap: 10 },
    openAction: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    navigationCard: {
      width: '100%',
      height: 108,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      padding: 16,
      borderRadius: 28,
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.border,
    },
    navigationCopy: {
      flex: 1,
      gap: 4,
    },
    tileTitle: {
      color: c.text,
      fontSize: 15,
      fontWeight: '600',
    },
    tileIcon: {
      padding: 9,
      borderRadius: 13,
      backgroundColor: c.secondary,
    },
    goalRow: {
      flexDirection: 'row',
      gap: 12,
    },
    goalLink: {
      paddingVertical: 12,
      paddingLeft: 12,
    },
    markSmall: {
      color: c.accent,
      fontSize: 20,
    },
    summaryRow: { flexDirection: 'row', gap: 16 },
    summaryMetric: { flex: 1, minWidth: 0, gap: 8 },
    healthContent: { gap: 16 },
    sectionTitle: {
      fontSize: 22,
      letterSpacing: -0.7,
      fontWeight: '600',
      color: c.text,
    },
    safe: {
      flex: 1,
      backgroundColor: c.background,
    },
    backdrop: {
      position: 'absolute',
      top: 0,
      bottom: 0,
      left: 0,
      right: 0,
      backgroundImage: c.backdrop,
    },
    page: {
      padding: 20,
      gap: 18,
      paddingTop: 24,
      paddingBottom: 36,
      maxWidth: 640,
      width: '100%',
      alignSelf: 'center',
    },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 8,
    },
    brand: {
      fontSize: 24,
      fontWeight: '700',
      color: c.text,
      letterSpacing: -1.1,
    },
    accent: {
      color: c.accent,
    },
    accentSmall: {
      color: c.accent,
      fontSize: 10,
      fontWeight: '700',
    },
    mark: {
      color: c.accent,
      fontSize: 24,
      width: 48,
      height: 48,
      textAlign: 'center',
      lineHeight: 43,
      borderRadius: 17,
      backgroundColor: c.secondary,
      borderWidth: 1,
      borderColor: c.border,
    },
    status: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      alignSelf: 'flex-start',
      backgroundColor: c.secondary,
      borderWidth: 1,
      borderColor: c.border,
      borderTopColor: c.highlight,
      borderRadius: 20,
      paddingHorizontal: 12,
      paddingVertical: 8,
    },
    dot: {
      width: 7,
      height: 7,
      backgroundColor: c.inactive,
      borderRadius: 4,
    },
    activeDot: {
      backgroundColor: c.accent,
    },
    overviewHeading: { gap: 8, paddingVertical: 8 },
    title: {
      fontSize: 34,
      lineHeight: 42,
      color: c.text,
      fontWeight: '600',
      letterSpacing: -1.5,
    },
    subtitle: {
      fontSize: 13,
      color: c.muted,
      lineHeight: 20,
    },
    muted: {
      fontSize: 12,
      color: c.muted,
    },
    card: {
      padding: 24,
      borderRadius: 28,
      backgroundColor: c.surface,
      backgroundImage: c.glassSheen,
      borderWidth: 1,
      borderColor: c.border,
      borderTopColor: c.highlight,
      borderBottomColor: c.edge,
      shadowColor: c.shadow,
      elevation: 2,
      gap: 16,
    },
    label: {
      fontSize: 10,
      letterSpacing: 1.1,
      color: c.label,
      fontWeight: '700',
    },
    cardTitle: {
      fontSize: 18,
      fontWeight: '600',
      letterSpacing: -0.5,
      color: c.text,
    },
    input: {
      color: c.text,
      backgroundColor: c.inset,
      borderWidth: 1,
      borderColor: c.inputBorder,
      borderRadius: 14,
      width: 98,
      textAlign: 'center',
      padding: 10,
      letterSpacing: 5,
    },
    button: {
      backgroundColor: c.action,
      backgroundImage: c.buttonSheen,
      borderWidth: 1,
      borderColor: c.secondaryBorder,
      borderTopColor: c.highlight,
      paddingVertical: 15,
      paddingHorizontal: 18,
      borderRadius: 17,
      alignItems: 'center',
      justifyContent: 'center',
      minHeight: 50,
    },
    buttonText: {
      color: c.onAccent,
      fontWeight: '600',
      fontSize: 13,
    },
    secondary: {
      backgroundColor: c.secondary,
      backgroundImage: c.glassSheen,
      borderWidth: 1,
      borderColor: c.secondaryBorder,
    },
    secondaryText: {
      color: c.secondaryText,
    },
    dim: {
      opacity: 0.5,
    },
    caption: {
      fontSize: 11,
      lineHeight: 17,
      color: c.caption,
    },
    device: {
      paddingVertical: 15,
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      borderTopWidth: 1,
      borderColor: c.divider,
      minHeight: 58,
    },
    deviceName: {
      color: c.text,
      fontWeight: '600',
      marginBottom: 4,
    },
    heartCard: {
      backgroundColor: c.heartSurface,
      borderColor: c.heartBorder,
    },
    heart: {
      width: 26,
      height: 26,
      tintColor: c.heart,
    },
    reading: {
      flexDirection: 'row',
      alignItems: 'baseline',
      gap: 8,
    },
    big: {
      fontSize: 56,
      fontWeight: '300',
      color: c.reading,
      letterSpacing: -4,
    },
    unit: {
      fontSize: 17,
      color: c.muted,
    },
    chart: {
      height: 72,
      flexDirection: 'row',
      alignItems: 'flex-end',
      gap: 4,
      paddingBottom: 8,
      borderBottomWidth: 1,
      borderColor: c.divider,
    },
    bar: {
      flex: 1,
      backgroundColor: c.heart,
      opacity: 0.8,
      borderRadius: 4,
      maxWidth: 15,
    },
    grid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 12,
    },
    metric: {
      flexGrow: 1,
      flexBasis: '45%',
      padding: 20,
      backgroundColor: c.surface,
      backgroundImage: c.glassSheen,
      borderRadius: 24,
      borderWidth: 1,
      borderColor: c.border,
      borderTopColor: c.highlight,
      borderBottomColor: c.edge,
      shadowColor: c.shadow,
      elevation: 1,
      gap: 16,
    },
    metricIcon: {
      color: c.accent,
      fontSize: 17,
    },
    metricBadge: {
      width: 34,
      height: 34,
      borderRadius: 17,
      borderWidth: 1,
      alignItems: 'center',
      justifyContent: 'center',
    },
    metricValue: {
      color: c.text,
      fontSize: 28,
      fontWeight: '600',
      letterSpacing: -1,
    },
    error: {
      padding: 16,
      borderRadius: 14,
      backgroundColor: c.errorSurface,
      gap: 12,
    },
    errorText: {
      color: c.errorText,
      lineHeight: 20,
      fontSize: 13,
    },
    disclaimer: {
      fontSize: 10,
      color: c.caption,
      textAlign: 'center',
      lineHeight: 16,
      marginBottom: 20,
    },
  });
const darkTheme = {
  s: createStyles(darkColors),
  colors: darkColors,
  isDark: true,
};
const lightTheme = {
  s: createStyles(lightColors),
  colors: lightColors,
  isDark: false,
};
const ThemeContext = createContext(darkTheme);
