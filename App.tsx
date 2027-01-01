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
  Alert,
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
  useWindowDimensions,
} from 'react-native';
import { darkColors, lightColors, type Palette } from './theme';
import {
  FitnessTile,
  GoalRing,
  TileIcon,
  cardBackground,
  tilePalette,
} from './UiGraphics';
import { type BatteryObservation } from './battery';
import BandBatteryTile from './BandBatteryTile';
import WellnessCard, {
  isWellnessPage,
  type WellnessPage,
} from './WellnessCard';
import WellnessDetails from './WellnessDetails';
import {
  isDashboardResponse,
  WellnessScoreSession,
  type ScorePayload,
  type WellnessScoreStore,
} from './wellnessCache';
import {
  runSequentialValdusSync,
  type DashboardResponse,
  type ValdusNativeBridge,
} from './valdusSync';
import { FluidMotionProvider, FluidNumber, FluidValue } from './FluidMotion';
import { normalizeHealth, type WellnessResponse } from './wellnessProtocol';
import {
  WellnessSync,
  type WellnessStore,
  type UploadStatus,
} from './wellnessSync';
import BandConnection from './BandConnection';
import { SharedHistory, type SharedHistoryNative } from './sharedHistory';
import {
  RawUploadSync,
  combinedUploadStatus,
  type RawUploadStore,
} from './rawUploadSync';
import {
  ConnectionAttempt,
  connectionLabels,
  connectionFailureMessage,
  loadSavedBandData,
} from './connectionAttempt';
import BandStatusCard, { type ReportedBandStatus } from './BandStatusCard';
import WearDetectionTest from './WearDetectionTest';
import { bandDisplayName } from './bandName';
import {
  HealthSync,
  cachedHistory,
  cachedSleep,
  type HealthCache,
  type SyncBand,
  type SyncStatus,
} from './healthSync';
import HeartHistoryCard from './HeartHistoryCard';
import HeartRateContext from './HeartRateContext';
import { validPulse, type HeartContext } from './heartRate';
import HealthRestOverview from './HealthRestOverview';
import ActivityDetails from './ActivityDetails';
import { LiveActivityPoller } from './liveActivity';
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
import AccountModal from './AccountModal';
import {
  ApiError,
  adoptBandData,
  fetchAccountProfile,
  fetchBandData,
  listSyncedBands,
  loadAccountState,
  saveAccountState,
  syncBandData,
  unpairBand,
  updateAccountProfile,
  syncBiometricBatch,
  syncRawBiometrics,
  fetchWellness,
  confirmCuffCalibration,
  wellnessStorageOwner,
  type AccountState,
  type SyncedBandPayload,
  type SyncedBandSummary,
  type UserProfile,
} from './cloudSync';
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
  | ({ type: 'bandStatus' } & ReportedBandStatus)
  | { type: 'featureProgress'; kind: string; progress: number }
  | { type: 'syncInterrupted'; message: string }
  | {
      type: 'sleepProgress';
      progress: number;
    }
  | {
      type: 'state';
      state: string;
      address?: string;
    }
  | ({
      type: 'device';
    } & Device)
  | {
      type: 'info';
      firmware: string;
      deviceTestVersion?: string;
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
interface BandAPI extends SyncBand {
  readSharedSleepHistory?: SharedHistoryNative['readSharedSleepHistory'];
  getBandStatus?(): Promise<ReportedBandStatus>;
  refreshBandStatus?(): Promise<ReportedBandStatus>;
  nativeReconnectManaged?: boolean;
  companionPresenceSupported?: boolean;
  requestCompanionAssociation?(): Promise<boolean>;
  beginBackgroundTransfer?(): Promise<number | null>;
  endBackgroundTransfer?(token: number): Promise<void>;
  getRememberedBand?(): Promise<RememberedBand | null>;
  reconnectRememberedBand?(): Promise<void>;
  closeConnection?(): Promise<void>;
  scan(): Promise<void>;
  connect(address: string, password: string): Promise<void>;
  cancelConnectionAttempt?(address: string): Promise<void>;
  disconnect(): Promise<{
    released: boolean;
    manualForgetRequired: boolean;
  } | void>;
  openBluetoothSettings?(): Promise<void>;
  readBattery(): Promise<Battery>;
  readActivity(): Promise<Activity>;
  readSleep(): Promise<SleepReport>;
  startHeart(): Promise<void>;
  stopHeart(): Promise<void>;
  getCallAlertsEnabled?(): Promise<boolean>;
  setCallAlertsEnabled?(enabled: boolean): Promise<boolean>;
  authenticateAndGetCapabilities?: ValdusNativeBridge['authenticateAndGetCapabilities'];
  enableContinuousTracking?: ValdusNativeBridge['enableContinuousTracking'];
  syncRawOriginData?: ValdusNativeBridge['syncRawOriginData'];
  syncRawSleepData?: ValdusNativeBridge['syncRawSleepData'];
  readSportGpsData?: ValdusNativeBridge['readSportGpsData'];
  stopSensors?: ValdusNativeBridge['stopSensors'];
  startEcgStream?: ValdusNativeBridge['startEcgStream'];
  getLastSyncedTimestamp?: ValdusNativeBridge['getLastSyncedTimestamp'];
  setLastSyncedTimestamp?: ValdusNativeBridge['setLastSyncedTimestamp'];
}
const band: BandAPI = NativeModules.Band;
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
  releasing: 'Closing previous connection…',
  enabling: 'Enabling Bluetooth updates…',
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
  type Page = FeaturePage | 'Home' | 'Band' | WellnessPage;
  const [page, setCurrentPage] = useState<Page>('Home');
  const [wearTestOpen, setWearTestOpen] = useState(false);
  const window = useWindowDimensions();
  const [viewportWidth, setViewportWidth] = useState(window.width);
  const pagePadding = viewportWidth < 380 ? 12 : viewportWidth >= 768 ? 28 : 20;
  const pageWidth = Math.min(
    viewportWidth,
    page === 'Home' || page === 'Health' ? 1120 : 800,
  );
  const contentWidth = Math.max(0, pageWidth - pagePadding * 2);
  const navigationColumns = Math.max(
    1,
    Math.min(
      3,
      Math.floor(
        (contentWidth + 10) / (320 * Math.max(1, window.fontScale) + 10),
      ),
    ),
  );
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
  const [account, setAccount] = useState<AccountState>();
  const [accountOpen, setAccountOpen] = useState(false);
  const accountRef = useRef<AccountState | undefined>(undefined);
  accountRef.current = account;
  const [syncedBands, setSyncedBands] = useState<SyncedBandSummary[]>([]);
  const [cloudSyncing, setCloudSyncing] = useState(false);
  const [cloudError, setCloudError] = useState('');
  const [cloudSyncedAt, setCloudSyncedAt] = useState<string>();
  const [activeDataBand, setActiveDataBand] = useState<string>();
  const blockedSyncAddressesRef = useRef<Set<string>>(new Set());
  const [callAlerts, setCallAlerts] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [disconnectNotice, setDisconnectNotice] = useState<{
    message: string;
    manual: boolean;
  }>();
  const [advancedMeasurement, setAdvancedMeasurement] = useState('');
  const advancedActive = useRef('');
  advancedActive.current = advancedMeasurement;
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
  const startupReconnectKey = useRef<string | undefined>(undefined);
  const preferenceRequest = useRef(0);
  const initialReadRef = useRef<(force?: boolean) => Promise<void>>(
    async () => {},
  );
  const completedSyncAt = useRef(new Map<string, number>());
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
  useEffect(() => {
    loadAccountState()
      .then(saved => {
        if (mounted.current && saved) setAccount(saved);
      })
      .catch(() => {});
    band
      .getCallAlertsEnabled?.()
      .then(value => {
        if (mounted.current && typeof value === 'boolean') setCallAlerts(value);
      })
      .catch(() => {});
  }, []);
  useEffect(() => {
    if (!account?.token) return;
    listSyncedBands(account.backendUrl, account.token)
      .then(bands => {
        if (mounted.current) setSyncedBands(bands);
      })
      .catch(() => {});
    fetchAccountProfile(account.backendUrl, account.token)
      .then(res => {
        if (!mounted.current || !res?.user) return;
        setAccount(prev => {
          if (!prev) return prev;
          const next = { ...prev, user: res.user };
          saveAccountState(next).catch(() => {});
          return next;
        });
        const p = res.user.profile;
        if (p && typeof p.steps === 'number' && typeof p.sleep === 'number') {
          setGoals(prev => prev ?? { steps: p.steps!, sleep: p.sleep! });
        }
      })
      .catch(() => {});
  }, [account?.backendUrl, account?.token]);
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
  const [syncedActivityAt, setActivityAt] = useState<number>();
  const [polledActivity, setPolledActivity] = useState<{
    value: Activity;
    at: number;
    address: string;
  }>();
  const lastActivityRead = useRef(0);
  const displayedSteps = useRef<number | undefined>(undefined);
  const readLiveActivity = useRef<() => Promise<Activity | undefined>>(
    async () => undefined,
  );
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
  const [healthCache, setHealthCache] = useState<HealthCache>();
  const [bandFirmware, setBandFirmware] = useState<string>();
  const [reportedBandStatus, setReportedBandStatus] =
    useState<ReportedBandStatus>();
  const desiredAddress = useRef<string | undefined>(undefined);
  const selectingBand = useRef(false);
  const activeConnection = useRef<ConnectionAttempt | undefined>(undefined);
  const connectionEventsBlocked = useRef(false);
  const lastConnection = useRef<
    { device: Device; password: string; reconnect: boolean } | undefined
  >(undefined);
  const [connectionStage, setConnectionStage] = useState<string>();
  const [connectionFailure, setConnectionFailure] = useState<string>();
  const initialFlight = useRef<
    { token: number; address?: string; promise: Promise<void> } | undefined
  >(undefined);
  const basicSyncError = useRef<string | undefined>(undefined);
  const basicSyncPaused = useRef(false);
  const syncSegment = useRef<'basic' | 'raw' | 'scores'>('basic');
  const rawProgressWindow = useRef<{ start: number; end: number } | undefined>(
    undefined,
  );
  const [syncStatus, setSyncStatus] = useState<SyncStatus>({
    phase: 'idle',
    message: 'Saved readings appear here while your band is offline.',
  });
  const currentSyncPhase = useRef(syncStatus.phase);
  currentSyncPhase.current = syncStatus.phase;
  const syncController = useRef<HealthSync | undefined>(undefined);
  const syncAddress = useRef<string | undefined>(undefined);
  const historyRestore = useRef<Promise<void> | undefined>(undefined);
  const syncedRecords = useMemo(
    () => cachedHistory(healthCache),
    [healthCache],
  );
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
  const connectionText =
    connectionStage ??
    (!connected && connectionFailure
      ? 'Connection failed'
      : labels[state] ?? state);
  const bandLabel = bandDisplayName(savedConfiguration.bandName);
  const deviceLabel = (device: Device) =>
    device.address === remembered?.address &&
    savedConfiguration.bandName?.trim()
      ? bandLabel
      : bandDisplayName(device.name);
  const wellnessSync = useRef<WellnessSync | undefined>(undefined);
  const [wellnessState, setWellnessState] = useState<{
    scope: string;
    result: ScorePayload;
    cached: boolean;
  }>();
  const [wellnessError, setWellnessError] = useState('');
  const [uploadStatus, setUploadStatus] = useState<UploadStatus>({
    state: 'idle',
    pending: 0,
    message: 'Waiting for device capabilities and saved records.',
  });
  const rawUpload = useRef<RawUploadSync | undefined>(undefined);
  const [rawUploadStatus, setRawUploadStatus] = useState<UploadStatus>({
    state: 'idle',
    pending: 0,
    message: 'Uploads up to date',
  });
  const scoreSession = useRef<WellnessScoreSession | undefined>(undefined);
  const scoreOwner = account?.token
    ? wellnessStorageOwner(account.backendUrl, account.user.id)
    : undefined;
  const scoreScope =
    scoreOwner && remembered?.address
      ? JSON.stringify([scoreOwner, remembered.address])
      : undefined;
  const wellness =
    wellnessState && wellnessState.scope === scoreScope
      ? wellnessState.result
      : undefined;
  const dashboard: DashboardResponse | undefined = isDashboardResponse(wellness)
    ? wellness
    : undefined;
  const legacyWellness: WellnessResponse | undefined = dashboard
    ? undefined
    : (wellness as WellnessResponse | undefined);
  const wellnessCached =
    wellnessState?.scope === scoreScope && wellnessState?.cached === true;
  const scoreTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  const refreshWellness = useCallback(
    () => scoreSession.current?.refresh() ?? Promise.resolve(),
    [],
  );
  useEffect(() => {
    const active = accountRef.current;
    const store = NativeModules.Band as Partial<RawUploadStore>;
    if (
      !active?.token ||
      !store.enqueueRawUpload ||
      !store.peekRawUpload ||
      !store.acknowledgeRawUpload ||
      !store.pendingRawUploads ||
      !store.getCapturedRawAt
    )
      return;
    const worker = new RawUploadSync({
      owner: wellnessStorageOwner(active.backendUrl, active.user.id),
      store: store as RawUploadStore,
      active: () =>
        AppState.currentState !== 'background' &&
        AppState.currentState !== 'inactive',
      send: payload =>
        syncRawBiometrics(
          active.backendUrl,
          active.token,
          payload.deviceId,
          payload,
        ),
      status: value => {
        if (mounted.current) setRawUploadStatus(value);
        if (value.httpStatus)
          console.warn(
            `[Upload][history] HTTP ${value.httpStatus}; reason=${value.reason}`,
          );
      },
      synced: device => {
        if (device === rememberedRef.current?.address)
          refreshWellness().catch(() => {});
      },
    });
    rawUpload.current = worker;
    worker.resume().catch(() => {});
    const listener = AppState.addEventListener('change', next => {
      if (next === 'active') worker.resume().catch(() => {});
    });
    return () => {
      worker.dispose();
      if (rawUpload.current === worker) rawUpload.current = undefined;
      listener.remove();
    };
  }, [account?.backendUrl, account?.token, account?.user.id, refreshWellness]);
  useEffect(() => {
    setWellnessError('');
    const current = accountRef.current;
    const deviceId = remembered?.address;
    if (!current?.token || !deviceId || !scoreOwner || !scoreScope) return;
    const identityMatches = () => {
      const latest = accountRef.current;
      return (
        mounted.current &&
        !!latest?.token &&
        wellnessStorageOwner(latest.backendUrl, latest.user.id) ===
          scoreOwner &&
        rememberedRef.current?.address === deviceId
      );
    };
    const native = NativeModules.Band as Partial<WellnessScoreStore>;
    const scoreClient = new WellnessScoreSession({
      owner: scoreOwner,
      device: deviceId,
      store:
        native.getWellnessScores && native.saveWellnessScores
          ? (native as WellnessScoreStore)
          : undefined,
      fetch: () => {
        const latest = accountRef.current;
        if (!latest || !identityMatches())
          return Promise.reject(new Error('Score session changed.'));
        const timeZone =
          Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
        return fetchWellness(
          latest.backendUrl,
          latest.token,
          deviceId,
          timeZone,
        );
      },
      publish: (result, cached) => {
        if (!identityMatches()) return;
        setWellnessState({ scope: scoreScope, result, cached });
        setWellnessError('');
      },
      error: message => {
        if (identityMatches()) setWellnessError(message);
      },
    });
    scoreSession.current = scoreClient;
    scoreClient.restore().catch(() => {});
    scoreClient.refresh().catch(() => {});
    return () => {
      scoreClient.dispose();
      if (scoreSession.current === scoreClient)
        scoreSession.current = undefined;
    };
  }, [scoreOwner, scoreScope, remembered?.address]);
  useEffect(() => {
    setWellnessError('');
    const sessionAccount = accountRef.current;
    if (!sessionAccount?.token) return;
    const store = NativeModules.Band as Partial<WellnessStore>;
    if (
      !store.enqueueWellness ||
      !store.peekWellness ||
      !store.acknowledgeWellness ||
      !store.pendingWellness
    ) {
      setUploadStatus({
        state: 'error',
        pending: 0,
        message:
          'Install the current Android build to enable durable wellness sync.',
      });
      return;
    }
    const sync = new WellnessSync({
      owner: wellnessStorageOwner(
        sessionAccount.backendUrl,
        sessionAccount.user.id,
      ),
      store: store as WellnessStore,
      send: (deviceId, batch) =>
        syncBiometricBatch(
          sessionAccount.backendUrl,
          sessionAccount.token,
          deviceId,
          batch,
        ),
      status: value => {
        if (mounted.current) setUploadStatus(value);
        if (value.httpStatus)
          console.warn(
            `[Upload][wellness] HTTP ${value.httpStatus}; reason=${value.reason}`,
          );
      },
      synced: deviceId => {
        if (deviceId !== rememberedRef.current?.address) return;
        clearTimeout(scoreTimer.current);
        scoreTimer.current = setTimeout(() => {
          refreshWellness().catch(() => {});
        }, 500);
      },
    });
    wellnessSync.current = sync;
    sync.resume().catch(() => {});
    refreshWellness().catch(() => {});
    const app = AppState.addEventListener('change', nextState => {
      if (nextState === 'active') {
        sync.resume().catch(() => {});
        refreshWellness().catch(() => {});
      }
    });
    return () => {
      sync.dispose();
      wellnessSync.current = undefined;
      app.remove();
      clearTimeout(scoreTimer.current);
    };
  }, [account?.backendUrl, account?.token, account?.user.id, refreshWellness]);
  useEffect(() => {
    if (
      !connected ||
      !healthCache ||
      !account?.token ||
      healthCache.address !== remembered?.address ||
      blockedSyncAddressesRef.current.has(healthCache.address)
    )
      return;
    wellnessSync.current
      ?.enqueue(normalizeHealth(healthCache, advancedReadings))
      .catch(() => {});
  }, [
    connected,
    healthCache,
    advancedReadings,
    account?.token,
    remembered?.address,
  ]);
  const handleBandConflict = useCallback(
    (bandAddress: string, message: string) => {
      if (bandAddress) blockedSyncAddressesRef.current.add(bandAddress);
      autoWanted.current = false;
      clearTimeout(retryTimer.current);
      if (mounted.current) {
        setCloudError(message);
        setError(message);
      }
      if (
        connectedRef.current &&
        (!bandAddress || rememberedRef.current?.address === bandAddress)
      ) {
        syncController.current?.cancel('Band is paired to another account.');
        connectedRef.current = false;
        setState('disconnected');
        band.disconnect?.().catch(() => {});
      }
      Alert.alert(
        'Band paired to another account',
        message ||
          'This band is already paired to another account. Unpair it from that account before pairing here.',
      );
    },
    [],
  );
  const performUnpairBand = useCallback(
    async (bandAddress: string, purge: boolean) => {
      const currentAccount = accountRef.current;
      if (!currentAccount?.token || !bandAddress) return;
      setCloudSyncing(true);
      setCloudError('');
      try {
        await unpairBand(
          currentAccount.backendUrl,
          currentAccount.token,
          bandAddress,
          purge,
        );
        if (purge && NativeModules.Band.discardWellness) {
          rawUpload.current?.forgetWorkouts(bandAddress);
          await NativeModules.Band.discardWellness(
            wellnessStorageOwner(
              currentAccount.backendUrl,
              currentAccount.user.id,
            ),
            bandAddress,
          );
        }
        blockedSyncAddressesRef.current.delete(bandAddress);
        if (
          connectedRef.current &&
          rememberedRef.current?.address === bandAddress
        ) {
          autoWanted.current = false;
          clearTimeout(retryTimer.current);
          syncController.current?.cancel('Unpairing your band…');
          connectedRef.current = false;
          setState('disconnected');
          await band.disconnect?.().catch(() => {});
        }
        if (mounted.current) {
          setSyncedBands(prev =>
            purge
              ? prev.filter(item => item.bandAddress !== bandAddress)
              : prev.map(item =>
                  item.bandAddress === bandAddress
                    ? { ...item, isPaired: false }
                    : item,
                ),
          );
          if (purge && activeDataBand === bandAddress) {
            setActiveDataBand(undefined);
          }
        }
        const bands = await listSyncedBands(
          currentAccount.backendUrl,
          currentAccount.token,
        );
        if (mounted.current) setSyncedBands(bands);
      } catch (err) {
        if (mounted.current) {
          const msg = err instanceof Error ? err.message : String(err);
          setCloudError(msg);
          setError(msg);
        }
      } finally {
        if (mounted.current) setCloudSyncing(false);
      }
    },
    [activeDataBand],
  );
  const confirmUnpairBand = useCallback(
    (bandAddress: string, nameForPrompt: string) => {
      Alert.alert(
        `Unpair ${nameForPrompt}?`,
        'You can keep synced history in your account or delete it permanently.',
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Unpair (keep history)',
            onPress: () => performUnpairBand(bandAddress, false),
          },
          {
            text: 'Unpair & delete history',
            style: 'destructive',
            onPress: () => performUnpairBand(bandAddress, true),
          },
        ],
      );
    },
    [performUnpairBand],
  );
  useEffect(() => {
    if (!connected || !account?.token || !remembered?.address) return;
    const bandAddress = remembered.address;
    if (blockedSyncAddressesRef.current.has(bandAddress)) return;
    const timer = setTimeout(() => {
      syncBandData(account.backendUrl, account.token, bandAddress, {
        bandName: bandLabel,
        activity: liveActivity ?? null,
        battery: (liveBattery as unknown as DeviceRecord) ?? null,
        heartPoints: automaticHeart.points,
        sleepRecords: liveSleep?.records ?? [],
        readings: advancedReadings,
        settings: savedConfiguration as unknown as DeviceRecord,
      })
        .then(res => {
          if (mounted.current)
            setCloudSyncedAt(res.lastSyncedAt ?? new Date().toISOString());
          return listSyncedBands(account.backendUrl, account.token);
        })
        .then(bands => {
          if (mounted.current) setSyncedBands(bands);
        })
        .catch(err => {
          if (err instanceof ApiError && err.status === 409) {
            handleBandConflict(bandAddress, err.message);
          }
        });
    }, 1500);
    return () => clearTimeout(timer);
  }, [
    connected,
    account?.backendUrl,
    account?.token,
    remembered?.address,
    bandLabel,
    liveActivity,
    liveBattery,
    automaticHeart.points,
    liveSleep,
    advancedReadings,
    savedConfiguration,
    handleBandConflict,
  ]);
  const battery = liveBattery;
  const usePolledActivity =
    polledActivity?.address === remembered?.address &&
    polledActivity !== undefined &&
    polledActivity.at > (syncedActivityAt ?? 0);
  const activity = usePolledActivity ? polledActivity.value : liveActivity;
  const activityAt = usePolledActivity ? polledActivity.at : syncedActivityAt;
  displayedSteps.current = activity?.steps;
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
  const isMaleProfile =
    (account?.user.profile?.male ?? savedConfiguration.profile?.male) === true;
  useEffect(() => {
    if (!isMaleProfile) return;
    pageHistory.current = pageHistory.current.filter(item => item !== 'Cycle');
    if (page === 'Cycle') {
      pageRef.current = 'Settings';
      setCurrentPage('Settings');
    }
  }, [isMaleProfile, page]);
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
      const event = payload as BandEvent & { address?: string };
      if (
        connectionEventsBlocked.current &&
        event.type !== 'device' &&
        !(
          event.type === 'state' &&
          (event.state === 'scanning' || event.state === 'disconnected')
        )
      )
        return;
      if (
        event.type !== 'device' &&
        event.address &&
        desiredAddress.current &&
        event.address.toLowerCase() !== desiredAddress.current.toLowerCase()
      )
        return;
      if (event.type === 'bandStatus') setReportedBandStatus(event);
      if (event.type === 'syncInterrupted') {
        const resumeMessage =
          AppState.currentState !== 'background' &&
          AppState.currentState !== 'inactive'
            ? 'Sync paused in the background. Saved readings were kept. Pull down to refresh or tap Sync now to resume.'
            : 'Sync paused in the background. Saved readings were kept. Open the app to resume.';
        session.current++;
        preferenceRequest.current++;
        activeConnection.current?.cancel();
        syncController.current?.cancel(resumeMessage);
        initialFlight.current = undefined;
        requestQueue.current = Promise.resolve();
        foregroundRequests.current = 0;
        pulling.current = false;
        setBusy(false);
        setRefreshing(false);
        setSyncStatus({ phase: 'error', message: resumeMessage });
      }
      if (event.type === 'featureProgress' || event.type === 'sleepProgress') {
        if (syncSegment.current === 'basic')
          syncController.current?.reportProgress(event.progress);
        else if (
          syncSegment.current === 'raw' &&
          initialFlight.current?.token === session.current &&
          rawProgressWindow.current
        ) {
          const progressWindow = rawProgressWindow.current;
          const progress = Math.round(
            progressWindow.start +
              ((progressWindow.end - progressWindow.start) *
                Math.max(0, Math.min(99, event.progress))) /
                100,
          );
          setSyncStatus(previous =>
            previous.phase === 'syncing'
              ? {
                  ...previous,
                  progress: Math.max(previous.progress ?? 0, progress),
                }
              : previous,
          );
        }
      }
      if (event.type === 'info') {
        setBandFirmware(
          event.deviceTestVersion
            ? `${event.firmware} (${event.deviceTestVersion})`
            : event.firmware,
        );
      }
      if (event.type === 'state') {
        if (
          activeConnection.current &&
          (event.state === 'releasing' ||
            event.state === 'connecting' ||
            event.state === 'enabling' ||
            event.state === 'authenticating')
        ) {
          activeConnection.current.stage = event.state;
          setConnectionStage(connectionLabels[event.state]);
        }
        setState(event.state);
        connectedRef.current = event.state === 'connected';
        if (event.state === 'connected') {
          setConnectionFailure(undefined);
          setDisconnectNotice(undefined);
          retryAttempts.current = 0;
          clearTimeout(retryTimer.current);
          // The explicit attempt restores/syncs once its native promise resolves.
          if (activeConnection.current) return;
          const token = session.current;
          restoreRef
            .current()
            .then(() => {
              if (
                mounted.current &&
                token === session.current &&
                connectedRef.current
              )
                initialReadRef.current(false).catch(() => {});
            })
            .catch(() => {});
        }
        if (event.state === 'disconnected') {
          setReportedBandStatus(undefined);
          setBandFirmware(undefined);
          if (selectingBand.current) {
            setState('connecting');
            return;
          }
          activeConnection.current?.cancel();
          setConnectionStage(undefined);
          const previousSyncPhase = currentSyncPhase.current;
          syncController.current?.cancel();
          if (previousSyncPhase === 'success' || previousSyncPhase === 'idle')
            setSyncStatus({
              phase: 'idle',
              message: 'Saved readings are available offline.',
            });
          if (!selectingBand.current) session.current++;
          requestQueue.current = Promise.resolve();
          foregroundRequests.current = 0;
          setBusy(false);
          pulling.current = false;
          setRefreshing(false);
          clearTimeout(retryTimer.current);
          if (autoWanted.current && !band.nativeReconnectManaged) {
            const delay = [2000, 6000, 15000, 60000, 300000][
              Math.min(4, retryAttempts.current++)
            ];
            retryTimer.current = setTimeout(
              () => reconnectRef.current().catch(() => {}),
              delay,
            );
          }
          setAdvancedMeasurement('');
          setWorkoutSummary(undefined);
          measurementActive.current = false;
          setMeasuring(false);
          setHeartContext('unknown');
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
      else if (
        autoWanted.current &&
        !connectedRef.current &&
        !band.nativeReconnectManaged
      )
        reconnectRef.current().catch(() => {});
      else if (connectedRef.current)
        initialReadRef.current(false).catch(() => {});
    });
    restoreRef
      .current()
      .then(saved => {
        if (saved?.connected && mounted.current) {
          connectedRef.current = true;
          setState('connected');
          initialReadRef.current(false).catch(() => {});
        }
      })
      .catch(() => {});
    return () => {
      mounted.current = false;
      activeConnection.current?.cancel();
      clearTimeout(retryTimer.current);
      session.current = -1;
      subscription.remove();
      app.remove();
      band.closeConnection?.().catch(() => {});
      syncController.current?.cancel();
    };
  }, []);
  useEffect(() => {
    // The account and remembered band load independently. Wait for both instead
    // of losing the one startup reconnect when account loading finishes later.
    if (!account?.token) {
      startupReconnectKey.current = undefined;
      return;
    }
    if (
      band?.nativeReconnectManaged ||
      !remembered?.autoReconnect ||
      !autoWanted.current ||
      connectedRef.current
    )
      return;
    const key = `${account.user.id}:${remembered.address}`;
    if (startupReconnectKey.current === key) return;
    startupReconnectKey.current = key;
    reconnectRef.current().catch(() => {});
  }, [
    account?.token,
    account?.user.id,
    remembered?.address,
    remembered?.autoReconnect,
  ]);
  useEffect(() => {
    if (
      account?.token &&
      connected &&
      remembered?.address &&
      !activeConnection.current
    )
      initialReadRef.current(false).catch(() => {});
  }, [
    account?.token,
    account?.backendUrl,
    account?.user.id,
    connected,
    remembered?.address,
  ]);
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
  readLiveActivity.current = async () => {
    const available = () =>
      mounted.current &&
      connectedRef.current &&
      AppState.currentState === 'active' &&
      foregroundRequests.current === 0 &&
      !measurementActive.current &&
      !advancedActive.current &&
      !latestWorkout.current &&
      !pulling.current &&
      currentSyncPhase.current !== 'syncing' &&
      Date.now() - lastActivityRead.current >= 15_000;
    if (!available()) return undefined;
    const token = session.current;
    const address = rememberedRef.current?.address;
    if (!address) return undefined;
    let value: Activity | undefined;
    let failure: unknown;
    await runQuiet(async () => {
      if (
        !available() ||
        token !== session.current ||
        address !== rememberedRef.current?.address
      )
        return;
      try {
        const result = await band.readActivity();
        if (
          mounted.current &&
          connectedRef.current &&
          token === session.current &&
          address === rememberedRef.current?.address &&
          AppState.currentState === 'active'
        ) {
          value = result;
          lastActivityRead.current = Date.now();
        }
      } catch (readError) {
        failure = readError;
      }
    });
    if (failure) throw failure;
    return value;
  };
  const liveStepsEnabled =
    connected && !!account?.token && ['Home', 'Activity'].includes(page);
  useEffect(() => {
    const address = remembered?.address;
    if (!liveStepsEnabled || !address) return;
    const poller = new LiveActivityPoller({
      read: () => readLiveActivity.current(),
      currentSteps: () => displayedSteps.current,
      publish: value => setPolledActivity({ value, at: Date.now(), address }),
    });
    const visibility = (next?: string | null) =>
      next === 'active' ? poller.start() : poller.stop();
    visibility(AppState.currentState);
    const subscription = AppState.addEventListener('change', visibility);
    return () => {
      subscription.remove();
      poller.stop();
    };
  }, [liveStepsEnabled, remembered?.address]);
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
      await initialReadRef.current();
      if (token !== session.current) return;
      await featureRefresh.current?.('page');
      if (token !== session.current) return;
      wellnessSync.current?.resume().catch(() => {});
      rawUpload.current?.resume().catch(() => {});
      refreshWellness().catch(() => {});
    } finally {
      if (token === session.current) {
        pulling.current = false;
        setRefreshing(false);
      }
    }
  }
  initialReadRef.current = (force = true) => {
    if (
      !accountRef.current?.token ||
      AppState.currentState === 'background' ||
      AppState.currentState === 'inactive' ||
      !connectedRef.current
    )
      return Promise.resolve();
    if (
      latestWorkout.current ||
      measurementActive.current ||
      advancedActive.current
    ) {
      setSyncStatus({
        phase: 'idle',
        message: latestWorkout.current
          ? 'Workout recording. Live measurements continue; saved history syncs after the session.'
          : 'Sync paused while a measurement is active.',
      });
      return Promise.resolve();
    }
    const token = session.current;
    const address = desiredAddress.current ?? rememberedRef.current?.address;
    const existing = initialFlight.current;
    if (existing?.token === token && existing.address === address)
      return existing.promise;
    const owner = accountRef.current;
    const historyScope = `${owner?.backendUrl}:${
      owner?.user.id
    }:${address?.toLowerCase()}`;
    const completedAt = completedSyncAt.current.get(historyScope);
    if (
      !force &&
      currentSyncPhase.current !== 'error' &&
      completedAt !== undefined &&
      Date.now() >= completedAt &&
      Date.now() - completedAt < 300_000
    )
      return Promise.resolve();
    const current = () =>
      mounted.current &&
      token === session.current &&
      accountRef.current?.user.id === owner?.user.id &&
      accountRef.current?.backendUrl === owner?.backendUrl &&
      connectedRef.current &&
      (!address || rememberedRef.current?.address === address);
    const work = (async () => {
      let transfer: number | null = null;
      let withheldTimeRecords = 0;
      try {
        transfer = (await band.beginBackgroundTransfer?.()) ?? null;
        if (!current()) return;
        if (!syncController.current) await restoreRef.current();
        await historyRestore.current;
        if (current()) {
          syncSegment.current = 'basic';
          setSyncStatus({
            phase: 'syncing',
            progress: 0,
            stage: 'Preparing',
            message: 'Preparing band sync…',
          });
          basicSyncError.current = undefined;
          basicSyncPaused.current = false;
          band
            .getBandStatus?.()
            .then(status => {
              if (current()) setReportedBandStatus(status);
            })
            .catch(() => {});
          await band
            .refreshBandStatus?.()
            .then(status => {
              if (current()) setReportedBandStatus(status);
            })
            .catch(() => {});
          if (!current()) return;
          const controller = syncController.current;
          const shared =
            band.readSharedSleepHistory && address
              ? new SharedHistory({
                  native: band as SharedHistoryNative,
                  capturedAt: () =>
                    rawUpload.current?.capturedAt(address) ??
                    Promise.resolve(null),
                  current,
                })
              : undefined;
          await controller?.sync(shared);
          if (!current()) return;
          if (basicSyncPaused.current) return;
          if (basicSyncError.current) throw new Error(basicSyncError.current);
          const activeAccount = accountRef.current;
          const deviceId = rememberedRef.current?.address;
          if (
            activeAccount?.token &&
            deviceId &&
            !blockedSyncAddressesRef.current.has(deviceId) &&
            band.authenticateAndGetCapabilities &&
            band.syncRawOriginData &&
            band.syncRawSleepData
          ) {
            syncSegment.current = 'raw';
            const worker = rawUpload.current;
            const uploadOwner = wellnessStorageOwner(
              activeAccount.backendUrl,
              activeAccount.user.id,
            );
            const bridge = shared
              ? {
                  authenticateAndGetCapabilities: (code: string) =>
                    band.authenticateAndGetCapabilities!(code),
                  enableContinuousTracking: () =>
                    band.enableContinuousTracking!(),
                  syncRawOriginData: () => shared.originBlocks(),
                  syncRawSleepData: () => shared.sleepSessions(),
                  readSportGpsData: band.readSportGpsData
                    ? () => band.readSportGpsData!()
                    : undefined,
                  getLastSyncedTimestamp: () =>
                    worker?.capturedAt(deviceId) ?? Promise.resolve(null),
                }
              : band;
            const rawTask = requestQueue.current.then(() =>
              runSequentialValdusSync(bridge as unknown as ValdusNativeBridge, {
                deviceId,
                deviceName: rememberedRef.current?.name,
                isCurrent: current,
                yieldRequested: () => foregroundRequests.current > 0,
                advanceCheckpoint: !shared,
                capturedHistory: !!shared,
                onProgress: (progress, stage) => {
                  const next =
                    progress < 10
                      ? 10
                      : progress < 45
                      ? 45
                      : progress < 70
                      ? 70
                      : progress < 90
                      ? 90
                      : 100;
                  rawProgressWindow.current = {
                    start: 55 + progress * 0.4,
                    end: 55 + next * 0.4,
                  };
                  if (current())
                    setSyncStatus({
                      phase: 'syncing',
                      progress: Math.round(55 + progress * 0.4),
                      stage,
                      message: stage,
                    });
                },
                upload: payload => {
                  if (shared) {
                    if (!worker || worker.owner !== uploadOwner)
                      throw new Error(
                        'Upload account is not ready. Band history is saved on this phone.',
                      );
                    return worker.enqueue(payload);
                  }
                  return syncRawBiometrics(
                    activeAccount.backendUrl,
                    activeAccount.token,
                    deviceId,
                    payload,
                  );
                },
              }),
            );
            requestQueue.current = rawTask.then(
              () => {},
              () => {},
            );
            const rawResult = await rawTask;
            withheldTimeRecords = rawResult.withheldTimeRecords;
            if (!current()) return;
            if (!shared) {
              // Compatibility with older native bridges; current builds upload separately.
              await refreshWellness();
            }
          }
          if (current()) {
            completedSyncAt.current.set(historyScope, Date.now());
            setSyncStatus({
              phase: 'success',
              progress: 100,
              message: withheldTimeRecords
                ? `Sync finished. ${withheldTimeRecords} recordings have an incorrect date or time and were not uploaded.`
                : 'Your band is up to date.',
            });
          }
        }
      } catch (failure) {
        if (current())
          setSyncStatus({
            phase:
              failure instanceof Error &&
              failure.message.startsWith('Sync paused')
                ? 'idle'
                : 'error',
            message:
              failure instanceof Error ? failure.message : String(failure),
          });
      } finally {
        if (transfer !== null)
          await band.endBackgroundTransfer?.(transfer).catch(() => {});
      }
    })();
    const flight = { token, address, promise: work };
    initialFlight.current = flight;
    work
      .finally(() => {
        if (initialFlight.current === flight) initialFlight.current = undefined;
      })
      .catch(() => {});
    return work;
  };
  restoreRef.current = async () => {
    const request = ++preferenceRequest.current;
    const saved = await loadSavedBandData(async () =>
      band.getRememberedBand?.(),
    );
    if (!mounted.current || request !== preferenceRequest.current)
      return undefined;
    if (!saved) return undefined;
    if (desiredAddress.current && desiredAddress.current !== saved.address)
      return undefined;
    desiredAddress.current = saved.address;
    rememberedRef.current = saved;
    setRemembered(saved);
    autoWanted.current = saved.autoReconnect;
    const restored = restoredSettings(saved.settings);
    const acctProfile = accountRef.current?.user.profile;
    if (
      restored.profile === undefined &&
      acctProfile &&
      typeof acctProfile.height === 'number' &&
      typeof acctProfile.weight === 'number' &&
      typeof acctProfile.age === 'number' &&
      typeof acctProfile.male === 'boolean' &&
      typeof acctProfile.steps === 'number' &&
      typeof acctProfile.sleep === 'number' &&
      connectedRef.current
    ) {
      band.deviceCommand?.('profile', acctProfile).catch(() => {});
    }
    setGoals(
      savedGoals(restored) ??
        (acctProfile?.steps && acctProfile?.sleep
          ? { steps: acctProfile.steps, sleep: acctProfile.sleep }
          : undefined),
    );
    if (syncAddress.current !== saved.address) {
      syncController.current?.cancel();
      syncAddress.current = saved.address;
      setHealthCache(undefined);
      setActivity(undefined);
      setActivityAt(undefined);
      setPolledActivity(undefined);
      lastActivityRead.current = 0;
      setBattery(undefined);
      setSleep(undefined);
      setBpm(undefined);
      setManualHeartAt(undefined);
      setSamples([]);
      setAdvancedReadings({});
      setUpdated(undefined);
      const controller = new HealthSync({
        address: saved.address,
        band,
        exclusive: work => {
          const token = session.current;
          const queued = requestQueue.current.then(async () => {
            if (!mounted.current || token !== session.current)
              throw new Error('Sync interrupted. Saved readings were kept.');
            await work();
          });
          requestQueue.current = queued.catch(() => {});
          return queued;
        },
        ready: () =>
          mounted.current &&
          connectedRef.current &&
          !measurementActive.current &&
          !advancedActive.current &&
          !latestWorkout.current,
        yieldRequested: () => foregroundRequests.current > 0,
        publish: cache => {
          if (
            !mounted.current ||
            syncController.current !== controller ||
            syncAddress.current !== cache.address
          )
            return;
          setHealthCache(cache);
          setActivity(cache.activity);
          setActivityAt(cache.activityAt);
          if (cache.activityAt) lastActivityRead.current = cache.activityAt;
          setBattery(cache.battery);
          setSleep(cachedSleep(cache));
          if (cache.lastSuccessAt)
            setUpdated(new Date(cache.lastSuccessAt).toLocaleString());
        },
        status: status => {
          if (
            mounted.current &&
            syncController.current === controller &&
            syncAddress.current === saved.address
          ) {
            if (status.phase === 'error')
              basicSyncError.current = status.message;
            if (status.phase === 'idle') basicSyncPaused.current = true;
            setSyncStatus(
              status.phase === 'syncing' || status.phase === 'success'
                ? {
                    ...status,
                    phase: 'syncing',
                    progress: Math.round((status.progress ?? 0) * 0.55),
                  }
                : status,
            );
          }
        },
      });
      syncController.current = controller;
      historyRestore.current = loadSavedBandData(() => controller.restore());
      await historyRestore.current.catch(failure => {
        const ownsRestore =
          syncController.current === controller &&
          request === preferenceRequest.current;
        controller.cancel();
        if (ownsRestore) {
          syncController.current = undefined;
          syncAddress.current = undefined;
          historyRestore.current = undefined;
        }
        if (mounted.current && ownsRestore)
          setSyncStatus({
            phase: 'error',
            message:
              failure instanceof Error ? failure.message : String(failure),
          });
        throw failure;
      });
    }
    return saved;
  };
  reconnectRef.current = async (manual = false) => {
    if (!accountRef.current?.token) {
      if (manual) {
        setError('Sign in or create an account before connecting your band.');
        setAccountOpen(true);
      }
      return;
    }
    if (
      !mounted.current ||
      reconnecting.current ||
      activeConnection.current ||
      connectedRef.current ||
      !rememberedRef.current ||
      (!manual && !autoWanted.current)
    )
      return;
    reconnecting.current = true;
    try {
      await connectBand(
        {
          address: rememberedRef.current.address,
          name: bandLabel,
          rssi: 0,
        },
        '0000',
        true,
        manual,
      );
    } finally {
      reconnecting.current = false;
    }
  };
  const scan = () => {
    if (!accountRef.current?.token) {
      setError('Sign in or create an account before connecting your band.');
      setAccountOpen(true);
      return Promise.resolve();
    }
    autoWanted.current = false;
    clearTimeout(retryTimer.current);
    return run(async () => {
      await permissions();
      setConnectionFailure(undefined);
      setDevices([]);
      await band.scan();
    });
  };
  const connect = (device: Device) =>
    connectBand(device, useCustomPassword ? password : '0000');
  async function connectBand(
    device: Device,
    code: string,
    reconnect = false,
    manual = true,
  ) {
    if (!accountRef.current?.token) {
      setError('Sign in or create an account before connecting your band.');
      setAccountOpen(true);
      return;
    }
    activeConnection.current?.cancel();
    const attempt = new ConnectionAttempt();
    activeConnection.current = attempt;
    connectionEventsBlocked.current = false;
    lastConnection.current = { device, password: code, reconnect };
    autoWanted.current = false;
    clearTimeout(retryTimer.current);
    // Invalidate every old-band continuation before the native selection begins.
    session.current++;
    const token = session.current;
    const current = () => mounted.current && token === session.current;
    preferenceRequest.current++;
    selectingBand.current = true;
    desiredAddress.current = device.address;
    connectedRef.current = false;
    syncController.current?.cancel();
    setSyncStatus({ phase: 'idle', message: '' });
    setConnectionFailure(undefined);
    setConnectionStage(connectionLabels.permissions);
    setError('');
    syncController.current = undefined;
    syncAddress.current = undefined;
    initialFlight.current = undefined;
    requestQueue.current = Promise.resolve();
    foregroundRequests.current = 1;
    setBusy(true);
    setRefreshing(false);
    pulling.current = false;
    setReportedBandStatus(undefined);
    setState('connecting');
    if (rememberedRef.current?.address !== device.address) {
      setGoals(undefined);
      setRemembered(undefined);
      rememberedRef.current = undefined;
    }
    blockedSyncAddressesRef.current.delete(device.address);
    let authenticated = false;
    let succeeded = false;
    let connectionTransfer: number | null = null;
    let syncAfterConnect: Promise<void> | undefined;
    try {
      await attempt.run(async () => {
        if (manual) await permissions();
        attempt.check();
        if (!current()) return;
        attempt.stage = 'connecting';
        setConnectionStage(connectionLabels.connecting);
        if (reconnect) {
          if (!band.reconnectRememberedBand)
            throw new Error('Select your band to reconnect.');
          await band.reconnectRememberedBand();
        } else await band.connect(device.address, code);
        attempt.check();
        if (!current()) return;
        authenticated = true;
        selectingBand.current = false;
        connectedRef.current = true;
        setState('connected');
        attempt.stage = 'restoring';
        setConnectionStage(connectionLabels.restoring);
        setSyncStatus({
          phase: 'syncing',
          progress: 0,
          stage: 'Preparing',
          message: 'Loading saved band data…',
        });
        const acquired = (await band.beginBackgroundTransfer?.()) ?? null;
        try {
          attempt.check();
        } catch (failure) {
          if (acquired !== null)
            band.endBackgroundTransfer?.(acquired).catch(() => {});
          throw failure;
        }
        connectionTransfer = acquired;
        const restored = await restoreRef.current();
        attempt.check();
        if (!current()) return;
        if (
          !restored ||
          restored.address.toLowerCase() !== device.address.toLowerCase()
        )
          throw new Error(
            'Connected, but saved band details are unavailable. Try syncing again.',
          );
        succeeded = true;
      });
    } catch (failure) {
      if (!current()) return;
      preferenceRequest.current++;
      const message = connectionFailureMessage(failure);
      setError(message);
      if (authenticated && connectedRef.current) {
        setSyncStatus({ phase: 'error', message });
      } else {
        // Block abandoned callbacks until the next deliberate attempt.
        connectionEventsBlocked.current = true;
        autoWanted.current = false;
        setConnectionFailure(message);
        connectedRef.current = false;
        setState('disconnected');
        setSyncStatus({ phase: 'idle', message: '' });
        band.cancelConnectionAttempt?.(device.address).catch(() => {});
      }
    } finally {
      if (mounted.current && activeConnection.current === attempt) {
        selectingBand.current = false;
        activeConnection.current = undefined;
        setConnectionStage(undefined);
        setBusy(false);
        if (current()) {
          requestQueue.current = Promise.resolve();
          foregroundRequests.current = 0;
        }
      }
      // Start the sync lease before ending the connection/restoration lease.
      if (succeeded && current() && connectedRef.current)
        syncAfterConnect = initialReadRef.current(manual);
      if (connectionTransfer !== null)
        await band.endBackgroundTransfer?.(connectionTransfer).catch(() => {});
    }
    await syncAfterConnect;
  }
  const retryConnection = () => {
    const last = lastConnection.current;
    if (last) return connectBand(last.device, last.password, last.reconnect);
    return reconnectRef.current(true);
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
      <View style={s.frame}>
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
              <Text style={s.backText}>‹</Text>
            </Pressable>
            <Text
              accessibilityRole="header"
              numberOfLines={1}
              adjustsFontSizeToFit
              style={s.pageTitle}
            >
              {page === 'Band' ? 'Your band' : page}
            </Text>
            <View style={s.headerSpacer} />
          </View>
        )}
        <ScrollView
          onLayout={event => setViewportWidth(event.nativeEvent.layout.width)}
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
          contentContainerStyle={[
            s.page,
            {
              maxWidth: pageWidth,
              paddingHorizontal: pagePadding,
              paddingTop: page === 'Home' ? 10 : 24,
            },
          ]}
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
          {page === 'Home' && (
            <View style={s.homeHeader}>
              <View style={s.homeIdentity}>
                <Text style={s.homeTitle}>Today</Text>
                <Text style={s.caption}>
                  {new Date().toLocaleDateString(undefined, {
                    weekday: 'short',
                    month: 'short',
                    day: 'numeric',
                  })}
                </Text>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Account and cloud sync"
                onPress={() => setAccountOpen(true)}
                style={s.accountAvatar}
              >
                <Text style={s.accountInitials}>
                  {account
                    ? account.user.name
                        .split(/\s+/)
                        .filter(Boolean)
                        .slice(0, 2)
                        .map(part => part[0])
                        .join('')
                        .toUpperCase()
                    : 'Sign in'}
                </Text>
              </Pressable>
            </View>
          )}
          {page === 'Band' && (
            <>
              <View style={s.row}>
                <View style={s.headerIdentity}>
                  <Text style={s.brand}>
                    weave<Text style={s.accent}>band.</Text>
                  </Text>
                  <Text style={s.bandNameHeader} numberOfLines={1}>
                    {bandLabel}
                  </Text>
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Account and cloud sync"
                  onPress={() => setAccountOpen(true)}
                  style={[s.secondary, s.accountPill]}
                >
                  <Text style={[s.buttonText, s.secondaryText]}>
                    {account ? account.user.name : 'Sign in'}
                  </Text>
                </Pressable>
              </View>
            </>
          )}
          {!!error && (
            <View accessibilityRole="alert" style={s.error}>
              <Text style={s.errorText}>{error}</Text>
              <Pressable
                accessibilityRole="button"
                onPress={() => setError('')}
              >
                <Text style={s.errorText}>Dismiss</Text>
              </Pressable>
            </View>
          )}
          {disconnectNotice?.manual && (
            <View style={s.card} accessibilityLiveRegion="polite">
              <Text style={s.subtitle}>{disconnectNotice.message}</Text>
              {disconnectNotice.manual && (
                <Button
                  label="Open Bluetooth settings"
                  secondary
                  onPress={() =>
                    band
                      .openBluetoothSettings?.()
                      .catch((failure: Error) => setError(failure.message))
                  }
                />
              )}
            </View>
          )}
          {account?.token && (page === 'Home' || page === 'Health') && (
            <WellnessCard
              compact={page === 'Home'}
              key={scoreScope ?? 'no-scores'}
              colors={colors}
              result={legacyWellness}
              dashboard={dashboard}
              cached={wellnessCached}
              open={setPage}
              openFeature={setPage}
            />
          )}
          {account?.token && isWellnessPage(page) && (
            <WellnessDetails
              key={`${scoreScope}:${page}`}
              page={page}
              colors={colors}
              result={legacyWellness}
              dashboard={dashboard}
              cached={wellnessCached}
              error={wellnessError}
              status={uploadStatus}
              refresh={() => {
                wellnessSync.current?.resume().catch(() => {});
                refreshWellness().catch(() => {});
              }}
              confirmCalibration={() =>
                Alert.alert(
                  'Record cuff calibration?',
                  'Only record this after completing the band’s calibration with an upper-arm cuff. This action records the date; it does not calibrate the band.',
                  [
                    { text: 'Cancel', style: 'cancel' },
                    {
                      text: 'Record completed calibration',
                      onPress: () => {
                        const current = accountRef.current,
                          deviceId = rememberedRef.current?.address;
                        if (!current || !deviceId) return;
                        confirmCuffCalibration(
                          current.backendUrl,
                          current.token,
                          deviceId,
                        )
                          .then(() => refreshWellness())
                          .catch(failure =>
                            setWellnessError(
                              failure instanceof Error
                                ? failure.message
                                : String(failure),
                            ),
                          );
                      },
                    },
                  ],
                )
              }
            />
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
              {(connected ||
                !!healthCache?.activity ||
                !!healthCache?.datasets.sleep?.length) && (
                <>
                  <View style={s.row}>
                    <Text style={s.sectionTitle}>Daily goals</Text>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Edit fitness goals"
                      onPress={() => setPage('User details')}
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
              {(connected || !!healthCache) && (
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
                      <Text style={s.accentSmall}>›</Text>
                    </View>
                    <View style={s.summaryRow}>
                      <Metric
                        index={2}
                        title="STEPS"
                        value={activity?.steps.toLocaleString() ?? '—'}
                        unit={
                          activityAt &&
                          new Date(activityAt).toDateString() ===
                            new Date().toDateString()
                            ? 'today'
                            : 'last saved'
                        }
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
                    {workoutSummary.phase === 'paused'
                      ? 'Paused'
                      : 'In progress'}
                  </Text>
                  <Button
                    label="Return to workout"
                    onPress={() => setPage('Workouts')}
                  />
                </View>
              )}
              <Text style={s.sectionTitle}>Browse</Text>
              <View style={s.navigationList}>
                {(
                  [
                    ['Health', 'Pulse, sleep, and health records.'],
                    ['ECG', 'Electrical heart recording and signal preview.'],
                    [
                      'Workouts',
                      'Record an activity and review saved sessions.',
                    ],
                    ['Reminders', 'Water, sedentary, and health reminders.'],
                    ['Cycle', 'Menstrual cycle tracking and calendar.'],
                    ['Settings', 'Monitoring, alerts, profile, and goals.'],
                    [
                      'Safety',
                      'Band location, safety reports, and SOS contacts.',
                    ],
                  ] as const
                )
                  .filter(
                    ([destination]) =>
                      (destination !== 'Cycle' || !isMaleProfile) &&
                      (destination !== 'ECG' ||
                        (dashboard
                          ? dashboard.deviceCapabilities.hasEcg
                          : capabilities.ecg !== false)) &&
                      (destination !== 'Safety' ||
                        (connected &&
                          (capabilities.safety === true ||
                            capabilities.contacts === true ||
                            capabilities.events === true))),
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
                        accessibilityHint={description}
                        onPress={() => setPage(destination)}
                        style={[
                          s.navigationCard,
                          {
                            width:
                              (contentWidth - (navigationColumns - 1) * 10) /
                              navigationColumns,
                          },
                        ]}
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
                        </View>
                        <View style={s.openAction}>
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
              <View style={s.card}>
                <Text style={s.cardTitle}>Wear detection test</Text>
                <Text style={s.subtitle}>
                  Check both bands for live removal and re-wear reports.
                </Text>
                <Button
                  label="Open wear detection test"
                  secondary
                  onPress={() => setWearTestOpen(true)}
                />
              </View>
              {connected && <BandConnection colors={colors} />}
              <View style={s.card}>
                <View style={s.row}>
                  <Text style={s.label}>
                    {connected ? 'YOUR BAND' : 'LET’S GET CONNECTED'}
                  </Text>
                  <Text style={s.accentSmall}>BLUETOOTH LE</Text>
                </View>
                <Text style={s.cardTitle}>
                  {connected ? bandLabel : 'Find your fitness band'}
                </Text>
                <Text style={s.subtitle}>
                  {connected
                    ? 'Connected and authenticated over Bluetooth LE'
                    : 'Keep your band charged and close to your phone.'}
                </Text>
                <Text
                  testID="band-connection-status"
                  accessibilityLiveRegion="polite"
                  style={s.muted}
                >
                  {connectionText}
                </Text>
                {!connected && !!connectionFailure && (
                  <>
                    <Text accessibilityRole="alert" style={s.caption}>
                      {connectionFailure}
                    </Text>
                    <Button
                      label="Retry connection"
                      disabled={!!connectionStage}
                      onPress={retryConnection}
                    />
                  </>
                )}
                {!connected && !!connectionStage && (
                  <Button
                    label="Cancel connection"
                    secondary
                    onPress={() => activeConnection.current?.cancel()}
                  />
                )}
                {connected ? (
                  <>
                    <Text style={s.muted} testID="band-firmware-version">
                      Firmware:{' '}
                      {bandFirmware ||
                        (healthCache?.address === remembered?.address
                          ? healthCache?.capabilities?.firmware
                          : undefined) ||
                        'Reading from band…'}
                    </Text>
                    <Text style={s.caption}>
                      Android pairing is separate from this connection. Your
                      band can sync without appearing in the phone’s
                      paired-device list.
                    </Text>
                    <BandBatteryTile
                      battery={battery}
                      name={bandLabel}
                      connected={connected}
                      colors={colors}
                    />

                    <Button
                      label={
                        disconnecting ? 'Releasing your band…' : 'Disconnect'
                      }
                      secondary
                      disabled={disconnecting}
                      onPress={async () => {
                        session.current++;
                        connectedRef.current = false;
                        initialFlight.current = undefined;
                        autoWanted.current = false;
                        clearTimeout(retryTimer.current);
                        syncController.current?.cancel(
                          'Disconnecting your band…',
                        );
                        setDisconnecting(true);
                        try {
                          const result = await band.disconnect();
                          await restoreRef.current();
                          autoWanted.current = false;
                          const manual =
                            !!result && result.manualForgetRequired;
                          setDisconnectNotice({
                            manual,
                            message: manual
                              ? `The app has disconnected. Finish releasing ${bandLabel} in Android Bluetooth settings using Disconnect or Unpair.`
                              : 'Disconnected from this band. You can search for another band without unpairing.',
                          });
                        } catch (failure) {
                          setError(
                            failure instanceof Error
                              ? failure.message
                              : String(failure),
                          );
                        } finally {
                          setDisconnecting(false);
                        }
                      }}
                    />
                    {account?.token && remembered?.address && (
                      <Button
                        label="Unpair band"
                        secondary
                        disabled={disconnecting || cloudSyncing}
                        onPress={() =>
                          confirmUnpairBand(remembered.address, bandLabel)
                        }
                      />
                    )}
                  </>
                ) : !account?.token ? (
                  <>
                    <Text style={s.caption}>
                      Sign in or create an account before connecting your band.
                    </Text>
                    <Button
                      label="Sign in or create account"
                      onPress={() => setAccountOpen(true)}
                    />
                  </>
                ) : (
                  <>
                    {remembered && (
                      <>
                        <Button
                          label="Reconnect saved band"
                          disabled={busy}
                          onPress={() => reconnectRef.current(true)}
                        />
                        {account?.token && (
                          <Button
                            label="Unpair band"
                            secondary
                            disabled={busy || cloudSyncing}
                            onPress={() =>
                              confirmUnpairBand(remembered.address, bandLabel)
                            }
                          />
                        )}
                      </>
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
                      No code entry needed for the default connection.
                      Disconnect your band from its other companion app and
                      close that app first.
                    </Text>

                    {devices.map(device => (
                      <Pressable
                        key={device.address}
                        accessibilityRole="button"
                        accessibilityLabel={`Connect to ${deviceLabel(device)}`}
                        disabled={
                          busy ||
                          (useCustomPassword && !/^\d{4}$/.test(password))
                        }
                        onPress={() => connect(device)}
                        style={s.device}
                      >
                        <View>
                          <Text style={s.deviceName}>
                            {deviceLabel(device)}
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
                {remembered &&
                  account?.token &&
                  band.nativeReconnectManaged && (
                    <>
                      <Text style={s.caption}>
                        Background connection stays active for band alerts,
                        workouts, and transfers. Idle use does not poll the
                        band. Reconnection pauses after repeated failures to
                        save battery.
                      </Text>
                      {band.companionPresenceSupported && (
                        <Button
                          label="Improve background reconnection"
                          secondary
                          disabled={busy}
                          onPress={() =>
                            run(async () => {
                              if (Number(Platform.Version) >= 33) {
                                await PermissionsAndroid.request(
                                  PermissionsAndroid.PERMISSIONS
                                    .POST_NOTIFICATIONS,
                                );
                              }
                              const enabled =
                                await band.requestCompanionAssociation?.();
                              if (enabled)
                                Alert.alert(
                                  'Background reconnection ready',
                                  'Android can detect when your band returns nearby. Alerts or an active workout keep the connection running.',
                                );
                            })
                          }
                        />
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
              editGoal={() => setPage('User details')}
              workouts={() => setPage('Workouts')}
            />
          )}
          {page === 'Sleep' && (
            <SleepPresentation
              report={sleep}
              connected={connected}
              colors={colors}
              goalMinutes={goals?.sleep}
              editGoal={() => setPage('User details')}
            />
          )}
          {
            <DeviceFeatures
              sharedHistory={syncedRecords}
              sharedSyncedAt={healthCache?.lastSuccessAt}
              sharedCapabilities={healthCache?.capabilities}
              connected={connected}
              disabled={busy || measuring}
              colors={colors}
              run={run}
              runQuiet={runQuiet}
              onRefreshReady={registerRefresh}
              onCancelReady={registerCancel}
              onOpenEcg={() => setPage('ECG')}
              page={isWellnessPage(page) ? 'Home' : page}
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
                    <FluidNumber style={s.big} value={bpm} />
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
                    {connected
                      ? sensor
                      : 'Connect your band to take a reading.'}
                  </Text>
                  <Button
                    label={
                      measuring ? 'Stop measurement' : 'Measure heart rate'
                    }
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
              accountProfile={account?.user.profile}
              cloudAccount={
                account?.token
                  ? { backendUrl: account.backendUrl, token: account.token }
                  : undefined
              }
              onOpenPage={setPage}
              onProfileSaved={async (profile: UserProfile) => {
                const current = accountRef.current;
                if (!current?.token) return;
                const next: AccountState = {
                  ...current,
                  user: { ...current.user, profile },
                };
                setAccount(next);
                saveAccountState(next).catch(() => {});
                await updateAccountProfile(
                  current.backendUrl,
                  current.token,
                  profile,
                );
              }}
              currentBandName={bandLabel}
              syncedBands={syncedBands}
              connectedAddress={connected ? remembered?.address : undefined}
              onOpenDevices={() => setAccountOpen(true)}
              onBandNameSaved={name => {
                const current = rememberedRef.current;
                if (!current) return;
                const next = {
                  ...current,
                  name,
                  settings: { ...current.settings, bandName: name },
                };
                rememberedRef.current = next;
                setRemembered(next);
              }}
              callAlerts={callAlerts}
              onCallAlertsChange={async enabled => {
                if (enabled) {
                  if (Number(Platform.Version) >= 33) {
                    await PermissionsAndroid.request(
                      PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS,
                    );
                  }
                  const permission =
                    PermissionsAndroid.PERMISSIONS.READ_PHONE_STATE;
                  if (permission) {
                    const granted = await PermissionsAndroid.request(
                      permission,
                    );
                    if (granted !== PermissionsAndroid.RESULTS.GRANTED) {
                      throw new Error(
                        'Allow Phone permission in Android Settings for call alerts.',
                      );
                    }
                  }
                }
                await band.setCallAlertsEnabled?.(enabled);
                setCallAlerts(enabled);
              }}
              savedSettings={savedConfiguration}
              settingsKey={remembered?.address}
              onSettingsChanged={settingsChanged}
              onAutomaticHeartChange={setAutomaticHeart}
              onWorkoutChange={setWorkoutSummary}
              onWorkoutScreenChange={restoreWorkoutScroll}
              onWorkoutBackChange={registerWorkoutBack}
            />
          }
          <AccountModal
            visible={accountOpen}
            colors={colors}
            account={account}
            connectedAddress={connected ? remembered?.address : undefined}
            configuredBand={{ address: remembered?.address, name: bandLabel }}
            activeDataBandAddress={activeDataBand ?? remembered?.address}
            syncedBands={syncedBands}
            syncing={cloudSyncing}
            syncError={cloudError}
            lastSyncedAt={cloudSyncedAt}
            onClose={() => setAccountOpen(false)}
            onAuthenticated={next => {
              blockedSyncAddressesRef.current.clear();
              setAccount(next);
              setCloudError('');
              setError('');
              saveAccountState(next).catch(() => {});
            }}
            onSignOut={() => {
              setAccount(undefined);
              setSyncedBands([]);
              setCloudError('');
              saveAccountState(undefined).catch(() => {});
            }}
            onSyncNow={() => {
              if (account && remembered?.address) {
                setCloudSyncing(true);
                setCloudError('');
                syncBandData(
                  account.backendUrl,
                  account.token,
                  remembered.address,
                  {
                    bandName: bandLabel,
                    activity: liveActivity ?? null,
                    battery: (liveBattery as unknown as DeviceRecord) ?? null,
                    heartPoints: automaticHeart.points,
                    sleepRecords: liveSleep?.records ?? [],
                    readings: advancedReadings,
                    settings: savedConfiguration as unknown as DeviceRecord,
                  },
                )
                  .then(res => {
                    setCloudSyncedAt(
                      res.lastSyncedAt ?? new Date().toISOString(),
                    );
                    return listSyncedBands(account.backendUrl, account.token);
                  })
                  .then(bands => {
                    if (mounted.current) setSyncedBands(bands);
                  })
                  .catch(err => {
                    if (err instanceof ApiError && err.status === 409) {
                      handleBandConflict(remembered.address, err.message);
                      return;
                    }
                    if (mounted.current)
                      setCloudError(
                        err instanceof Error ? err.message : String(err),
                      );
                  })
                  .finally(() => {
                    if (mounted.current) setCloudSyncing(false);
                  });
              }
            }}
            onViewBandData={bandAddress => {
              if (!account) return;
              setCloudSyncing(true);
              setCloudError('');
              fetchBandData(account.backendUrl, account.token, bandAddress)
                .then((payload: SyncedBandPayload) => {
                  if (!mounted.current) return;
                  setActiveDataBand(payload.bandAddress);
                  if (payload.activity) setActivity(payload.activity);
                  if (Array.isArray(payload.sleepRecords)) {
                    setSleep({
                      records: sortSleepRecords(payload.sleepRecords),
                      days: 3,
                      truncated: false,
                    });
                  }
                  if (payload.readings) setAdvancedReadings(payload.readings);
                  setAccountOpen(false);
                })
                .catch(err => {
                  if (err instanceof ApiError && err.status === 409) {
                    handleBandConflict(remembered?.address ?? '', err.message);
                    return;
                  }
                  if (mounted.current)
                    setCloudError(
                      err instanceof Error ? err.message : String(err),
                    );
                })
                .finally(() => {
                  if (mounted.current) setCloudSyncing(false);
                });
            }}
            onAdoptBandData={sourceBandAddress => {
              if (!account || !remembered?.address) return;
              setCloudSyncing(true);
              setCloudError('');
              adoptBandData(
                account.backendUrl,
                account.token,
                sourceBandAddress,
                remembered.address,
                bandLabel,
              )
                .then((payload: SyncedBandPayload) => {
                  if (!mounted.current) return;
                  setActiveDataBand(payload.bandAddress);
                  if (payload.activity) setActivity(payload.activity);
                  if (Array.isArray(payload.sleepRecords)) {
                    setSleep({
                      records: sortSleepRecords(payload.sleepRecords),
                      days: 3,
                      truncated: false,
                    });
                  }
                  if (payload.readings) setAdvancedReadings(payload.readings);
                  return listSyncedBands(account.backendUrl, account.token);
                })
                .then(bands => {
                  if (mounted.current && bands) setSyncedBands(bands);
                  setAccountOpen(false);
                })
                .catch(err => {
                  if (err instanceof ApiError && err.status === 409) {
                    handleBandConflict(remembered.address, err.message);
                    return;
                  }
                  if (mounted.current)
                    setCloudError(
                      err instanceof Error ? err.message : String(err),
                    );
                })
                .finally(() => {
                  if (mounted.current) setCloudSyncing(false);
                });
            }}
            onUnpairBand={(bandAddress, _bandName, purge) => {
              performUnpairBand(bandAddress, purge);
            }}
          />
          {page === 'Settings' && (
            <Text style={s.disclaimer}>
              Band readings are for general wellness. This app does not provide
              medical measurements or advice.
            </Text>
          )}
        </ScrollView>
        <BandStatusCard
          key={remembered?.address ?? 'no-band'}
          battery={battery}
          left={pagePadding}
          refresh={pullRefresh}
          canRefresh={
            !busy && !measuring && !advancedMeasurement && !workoutSummary
          }
          colors={colors}
          name={remembered ? bandLabel : 'Your band'}
          connected={connected}
          connection={connectionText}
          connecting={!!connectionStage && !connected}
          connectionError={!connected ? connectionFailure : undefined}
          retry={
            !connected && connectionFailure && !connectionStage
              ? retryConnection
              : undefined
          }
          sync={syncStatus}
          upload={
            account?.token
              ? combinedUploadStatus(rawUploadStatus, uploadStatus)
              : undefined
          }
          retryUpload={() => {
            rawUpload.current?.resume().catch(() => {});
            wellnessSync.current?.resume().catch(() => {});
          }}
          report={
            reportedBandStatus?.address === remembered?.address
              ? reportedBandStatus
              : undefined
          }
          updated={updated}
          measurement={
            measuring
              ? 'Measuring heart rate'
              : advancedMeasurement || undefined
          }
          workout={
            workoutSummary
              ? `${workoutSummary.title} · ${
                  workoutSummary.phase === 'paused' ? 'Paused' : 'Recording'
                }`
              : undefined
          }
          action={
            !connected && !account?.token
              ? 'Sign in to connect'
              : connected
              ? 'Manage band'
              : remembered
              ? 'Manage saved band'
              : 'Connect your band'
          }
          manage={() => {
            if (!connected && !account?.token) setAccountOpen(true);
            else setPage('Band');
          }}
        />
        {wearTestOpen && (
          <WearDetectionTest
            colors={colors}
            onClose={() => setWearTestOpen(false)}
          />
        )}
      </View>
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
      <FluidValue
        style={s.metricValue}
        adjustsFontSizeToFit
        numberOfLines={1}
        value={value}
      />
      <Text style={s.caption}>{unit}</Text>
    </View>
  );
}
export default function App() {
  const isDark = useColorScheme() === 'dark';
  return (
    <ThemeContext.Provider value={isDark ? darkTheme : lightTheme}>
      <SafeAreaProvider>
        <FluidMotionProvider>
          <Dashboard />
        </FluidMotionProvider>
      </SafeAreaProvider>
    </ThemeContext.Provider>
  );
}
const createStyles = (c: Palette) =>
  StyleSheet.create({
    frame: { flex: 1 },
    homeHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      minHeight: 72,
      paddingLeft: 88,
      gap: 12,
      marginBottom: 8,
    },
    homeIdentity: { flex: 1, gap: 4 },
    homeTitle: {
      color: c.text,
      fontSize: 28,
      fontWeight: '600',
      letterSpacing: -0.8,
    },
    accountAvatar: {
      minWidth: 46,
      minHeight: 46,
      paddingHorizontal: 12,
      borderRadius: 24,
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.border,
      alignItems: 'center',
      justifyContent: 'center',
    },
    accountInitials: { color: c.text, fontSize: 12, fontWeight: '600' },
    pageHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 0,
      paddingLeft: 104,
      paddingRight: 16,
      minHeight: 92,
      paddingVertical: 20,
      borderBottomWidth: 1,
      borderBottomColor: c.divider,
    },
    backButton: {
      minHeight: 44,
      justifyContent: 'center',
      paddingVertical: 10,
      paddingHorizontal: 0,
      width: 40,
      alignItems: 'center',
    },
    pageTitle: {
      flex: 1,
      textAlign: 'left',
      marginLeft: 8,
      color: c.text,
      fontSize: 17,
      fontWeight: '600',
    },
    headerSpacer: { width: 0 },
    backText: { color: c.accent, fontSize: 32, fontWeight: '400' },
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
    navigationList: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
    openAction: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    navigationCard: {
      width: '100%',
      minHeight: 108,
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
      minWidth: 0,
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
    headerIdentity: { flex: 1, gap: 4 },
    bandNameHeader: { color: c.caption, fontSize: 14, fontWeight: '500' },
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
    accountPill: {
      paddingHorizontal: 14,
      paddingVertical: 8,
      borderRadius: 16,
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
