import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Animated,
  Modal,
  NativeEventEmitter,
  NativeModules,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import type { Palette } from './theme';
import { installedAppVersion } from './appVersion';
import { mergeAutoEntry, mergeCustomAuto } from './autoDetect';
import RenameBand from './RenameBand';
import { bandDisplayName } from './bandName';
import CycleCalendar from './CycleCalendar';
import WorkoutsScreen from './WorkoutsScreen';
import EcgScreen from './EcgScreen';
import BodyCompositionGuide from './BodyCompositionGuide';
import { FluidValue } from './FluidMotion';
import { useEcg } from './useEcg';
import { useWorkouts } from './useWorkouts';
import {
  savedHeartPoints,
  type HeartPoint,
  type AutomaticHeartState,
} from './heartHistory';
import {
  availableActivities,
  workoutActivityCounts,
  type WorkoutSummary,
} from './workouts';
import { workoutCategories } from './workoutCatalog';
import type { SavedDeviceSettings } from './savedSettings';
import type { SyncedBandSummary, UserProfile } from './cloudSync';
import WheelPicker from './WheelPicker';
import ResultModal, { type SaveFeedback } from './ResultModal';
import { FitnessTile, tilePalette } from './UiGraphics';
import {
  asRecords,
  clock,
  friendly,
  measurements,
  measurementReading,
  latestMetricReading,
  parseClock,
  readings,
  recordTime,
  type Capabilities,
  type DeviceAPI,
  type DeviceRecord,
  type HistoryMetricKind,
} from './health';
type Props = {
  currentBandName?: string;
  syncedBands?: SyncedBandSummary[];
  connectedAddress?: string;
  onOpenDevices?: () => void;
  onOpenPage?: (page: FeaturePage) => void;
  onBandNameSaved?: (name: string) => void;
  sharedHistory?: DeviceRecord[];
  sharedSyncedAt?: number;
  sharedCapabilities?: Capabilities;
  onOpenEcg?: () => void;
  onCancelReady?: (cancel?: () => Promise<void>) => void;
  heartContent?: React.ReactNode;
  heartHistoryContent?: React.ReactNode;
  sleepContent?: React.ReactNode;
  connected: boolean;
  disabled: boolean;
  colors: Palette;
  run: (action: () => Promise<void>) => Promise<void>;
  runQuiet?: (action: () => Promise<void>) => Promise<void>;
  onRefreshReady?: (
    refresh?: (scope?: 'overview' | 'page') => Promise<void>,
  ) => void;
  page?: FeaturePage | 'Home' | 'Band';
  savedSettings?: SavedDeviceSettings;
  settingsKey?: string;
  onSettingsChanged?: () => void;
  onCapabilitiesChange?: (caps: Capabilities) => void;
  onReadingsChange?: (records: Record<string, DeviceRecord>) => void;
  onMeasuringChange?: (kind: string) => void;
  onGoalsSaved?: (goals: { steps: number; sleep: number }) => void;
  accountProfile?: UserProfile;
  cloudAccount?: { backendUrl: string; token: string };
  onProfileSaved?: (profile: UserProfile) => Promise<void> | void;
  callAlerts?: boolean;
  onCallAlertsChange?: (enabled: boolean) => Promise<void> | void;
  onAutomaticHeartChange?: (state: AutomaticHeartState) => void;
  onWorkoutChange?: (summary?: WorkoutSummary) => void;
  onWorkoutScreenChange?: (key: string) => void;
  onWorkoutBackChange?: (back?: () => void) => void;
};
export type FeaturePage =
  | 'Health'
  | 'Workouts'
  | 'Settings'
  | 'User details'
  | 'Reminders'
  | 'Cycle'
  | 'Safety'
  | 'Heart monitoring'
  | 'Sleep'
  | 'Activity'
  | 'Heart rate'
  | 'ECG';
const api: DeviceAPI = NativeModules.Band;
const tabs = ['Health', 'Workouts', 'Settings', 'Safety'] as const;
const savedActions: Record<string, string> = {
  renameBand: 'Band name',
  profile: 'Profile and goals',
  setAuto: 'Automatic monitoring',
  setCustomAuto: 'Band sensor auto-detect',
  setSpo2Auto: 'Blood oxygen auto-detect',
  setReminder: 'Reminder',
  setHeartAlert: 'Heart-rate alerts',
  setWomen: 'Cycle settings',
  safety: 'Safety mode',
  setSOSContact: 'SOS contact',
  addContact: 'Emergency contact',
  deleteContact: 'Emergency contact',
};
export default function DeviceFeatures({
  currentBandName,
  syncedBands,
  connectedAddress,
  onOpenDevices,
  onOpenPage,
  onBandNameSaved,
  sharedHistory,
  sharedSyncedAt,
  sharedCapabilities,
  connected,
  disabled,
  colors,
  heartContent,
  onOpenEcg,
  onCancelReady,
  heartHistoryContent,
  sleepContent,
  run,
  runQuiet = run,
  onRefreshReady,
  page,
  savedSettings,
  settingsKey,
  onSettingsChanged,
  onCapabilitiesChange,
  onReadingsChange,
  onMeasuringChange,
  onGoalsSaved,
  accountProfile,
  cloudAccount,
  onProfileSaved,
  callAlerts = false,
  onCallAlertsChange,
  onAutomaticHeartChange,
  onWorkoutChange,
  onWorkoutScreenChange,
  onWorkoutBackChange,
}: Props) {
  const s = useMemo(() => styles(colors), [colors]);
  const hasSharedSync = sharedHistory !== undefined;
  const [selectedTab, setTab] = useState<FeaturePage>('Health');
  const tab = page ?? selectedTab;
  const isMaleProfile =
    (accountProfile?.male ?? savedSettings?.profile?.male) === true;
  const [caps, setCaps] = useState<Capabilities>({});
  const [capError, setCapError] = useState('');
  useEffect(() => {
    onCapabilitiesChange?.(caps);
  }, [caps, onCapabilitiesChange]);
  const [results, setResults] = useState<Record<string, DeviceRecord>>(
    () => savedSettings?.readings ?? {},
  );
  const metricReadings = useMemo(
    () =>
      Object.fromEntries(
        measurements.map(item => [
          item.key,
          measurementReading(results, item.key),
        ]),
      ),
    [results],
  );
  const [checking, setChecking] = useState('');
  const [lastCheckAt, setLastCheckAt] = useState<number>();
  const checkInFlight = useRef(false);
  const checkGeneration = useRef(0);
  const stopChecks = useRef(false);
  const [metricErrors, setMetricErrors] = useState<Record<string, string>>({});
  const [measuring, setMeasuring] = useState('');
  const [progress, setProgress] = useState(0);
  const [bodyContact, setBodyContact] = useState<boolean>();
  const [auto, setAuto] = useState<DeviceRecord[]>();
  const [customAuto, setCustomAuto] = useState<DeviceRecord | undefined>(
    savedSettings?.customAuto,
  );
  const [spo2Auto, setSpo2Auto] = useState<DeviceRecord | undefined>(
    savedSettings?.spo2Auto,
  );
  const autoSettingsKey = useRef(settingsKey);
  const [bandName, setBandName] = useState<string | undefined>(
    savedSettings?.bandName,
  );
  const [renameOpen, setRenameOpen] = useState(false);
  const [devicesOpen, setDevicesOpen] = useState(false);
  const [contactName, setContactName] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const displayBandName = bandDisplayName(bandName ?? currentBandName);
  const [inlineStatus, setInlineStatus] = useState<{
    action: string;
    message: string;
    error?: boolean;
  }>();
  const [heartPoints, setHeartPoints] = useState<HeartPoint[]>([]);
  const [heartSyncedAt, setHeartSyncedAt] = useState<number>();
  const [heartSyncing, setHeartSyncing] = useState(false);
  const [heartError, setHeartError] = useState('');
  const automaticHeart = useMemo<AutomaticHeartState>(
    () => ({
      points: heartPoints,
      syncedAt: heartSyncedAt,
      syncing: heartSyncing,
      error: heartError,
      monitoring: auto?.find(setting =>
        /^(PULSE_RATE|HEART_RATE|HEART)$/.test(String(setting.funType)),
      ),
    }),
    [auto, heartPoints, heartSyncedAt, heartSyncing, heartError],
  );
  useEffect(() => {
    onAutomaticHeartChange?.(automaticHeart);
  }, [onAutomaticHeartChange, automaticHeart]);
  const [reminders, setReminders] = useState<DeviceRecord[]>();
  const [alert, setAlert] = useState<DeviceRecord>();
  const [cycle, setCycle] = useState<DeviceRecord>();
  const [notificationAccess, setNotificationAccess] = useState(false);
  const [contacts, setContacts] = useState<DeviceRecord[]>();
  const [events, setEvents] = useState<DeviceRecord[]>([]);
  const [location, setLocation] = useState<DeviceRecord>();
  const [safety, setSafety] = useState<boolean>();
  const [notice, setNotice] = useState('');
  const [feedback, setFeedback] = useState<SaveFeedback>();
  useEffect(() => {
    setFeedback(undefined);
    setInlineStatus(undefined);
  }, [page, selectedTab]);
  const savedCache = useRef(savedSettings);
  savedCache.current = savedSettings;
  const persistReadings = useCallback(
    (
      updater: (
        previous: Record<string, DeviceRecord>,
      ) => Record<string, DeviceRecord>,
    ) => {
      setResults(previous => {
        const next = updater(previous);
        if (next !== previous) onSettingsChanged?.();
        return next;
      });
    },
    [onSettingsChanged],
  );
  useEffect(() => {
    if (!connected && savedSettings?.capabilities)
      setCaps(savedSettings.capabilities);
    setAuto(savedSettings?.monitoring);
    if (autoSettingsKey.current !== settingsKey) {
      autoSettingsKey.current = settingsKey;
      setCustomAuto(savedSettings?.customAuto);
      setSpo2Auto(savedSettings?.spo2Auto);
      setBandName(savedSettings?.bandName);
      setInlineStatus(undefined);
    } else {
      if (typeof savedSettings?.bandName === 'string')
        setBandName(savedSettings.bandName);
      setCustomAuto(previous =>
        mergeCustomAuto(previous, savedSettings?.customAuto),
      );
      setSpo2Auto(previous =>
        mergeAutoEntry(previous, savedSettings?.spo2Auto),
      );
    }
    setReminders(savedSettings?.reminders);
    setAlert(savedSettings?.heartAlert);
    setCycle(savedSettings?.cycle);
    setContacts(savedSettings?.contacts);
    setSafety(savedSettings?.safety);
    if (savedSettings?.readings)
      setResults(previous => ({ ...savedSettings.readings, ...previous }));
  }, [savedSettings, connected, settingsKey]);
  const epoch = useRef(0);
  const allowed = (key: string) => connected && caps[key] === true;
  const locked = !connected || disabled;
  const workoutBandAddress = connectedAddress ?? settingsKey;
  const workouts = useWorkouts({
    deviceAddress: connectedAddress,
    visible: tab === 'Workouts',
    bandKey: settingsKey ?? connectedAddress,
    connected,
    disabled,
    caps,
    run,
    runQuiet,
    cloud:
      cloudAccount?.token && workoutBandAddress
        ? {
            backendUrl: cloudAccount.backendUrl,
            token: cloudAccount.token,
            bandAddress: workoutBandAddress,
          }
        : undefined,
  });
  const ecg = useEcg({
    connected,
    supported: caps.ecg === true,
    blocked: disabled || !!measuring || workouts.active,
    run,
    onRecorded: record =>
      persistReadings(previous => ({ ...previous, ecg: record })),
  });
  const cancelCurrent = useRef<() => Promise<void>>(async () => {});
  cancelCurrent.current = ecg.active ? ecg.cancel : cancel;
  useEffect(() => {
    onCancelReady?.(() => cancelCurrent.current());
    return () => onCancelReady?.(undefined);
  }, [onCancelReady]);
  useEffect(() => {
    onWorkoutChange?.(workouts.summary);
  }, [onWorkoutChange, workouts.summary]);
  useEffect(() => {
    onWorkoutScreenChange?.(
      workouts.record
        ? 'record:' +
            String(workouts.record.recordedAt ?? workouts.record.date ?? '')
        : workouts.selected ?? 'browse',
    );
  }, [onWorkoutScreenChange, workouts.selected, workouts.record]);
  useEffect(() => {
    onWorkoutBackChange?.(
      workouts.selected || workouts.record ? workouts.browse : undefined,
    );
    return () => onWorkoutBackChange?.(undefined);
  }, [
    onWorkoutBackChange,
    workouts.browse,
    workouts.selected,
    workouts.record,
  ]);
  useEffect(() => {
    onReadingsChange?.(results);
  }, [results, onReadingsChange]);
  useEffect(() => {
    onMeasuringChange?.(ecg.recording ? 'ecg' : measuring);
  }, [measuring, ecg.recording, onMeasuringChange]);
  useEffect(() => {
    const session = ++epoch.current;
    checkGeneration.current++;
    checkInFlight.current = false;
    stopChecks.current = true;
    setChecking('');
    setCaps(savedCache.current?.capabilities ?? {});
    setCapError('');
    if (!hasSharedSync) setResults(savedCache.current?.readings ?? {});
    setMetricErrors({});
    setMeasuring('');
    setAuto(savedCache.current?.monitoring);
    if (!hasSharedSync) {
      setHeartPoints([]);
      setHeartSyncedAt(undefined);
    }
    setHeartSyncing(false);
    setHeartError('');
    setReminders(savedCache.current?.reminders);
    setAlert(savedCache.current?.heartAlert);
    setCycle(savedCache.current?.cycle);
    setContacts(savedCache.current?.contacts);
    setEvents([]);
    setLocation(undefined);
    setSafety(savedCache.current?.safety);
    setNotice('');
    setFeedback(undefined);
    if (connected && api?.getFeatures) {
      api
        .getFeatures()
        .then(value => {
          if (epoch.current === session) setCaps(value);
        })
        .catch(e => {
          if (epoch.current === session) setCapError(String(e.message ?? e));
        });
    }
    return () => {
      epoch.current = session + 1;
    };
  }, [connected, hasSharedSync]);
  useEffect(() => {
    if (!api) return;
    const subscription = new NativeEventEmitter(NativeModules.Band).addListener(
      'BandEvent',
      payload => {
        const event = payload as {
          type: string;
          kind: string;
          progress: number;
          data: DeviceRecord;
          contact?: boolean;
        };
        if (event.type === 'featureProgress' && connected)
          setProgress(event.progress);
        if (
          event.type === 'featureContact' &&
          connected &&
          event.kind === 'bodyComposition'
        )
          setBodyContact(event.contact);
        if (event.type !== 'deviceFeature' || !connected) return;
        if (event.kind === 'location') setLocation(event.data);
        if (event.kind === 'sos')
          setNotice(
            'SOS event received from band. Weave Band does not place emergency calls or upload location.',
          );
        if (event.kind === 'buttonEvent')
          setNotice(
            `Band button triggered: ${String(
              (event.data as DeviceRecord | undefined)?.action ?? 'event',
            )}`,
          );
        if (event.kind === 'safetyEvent')
          setEvents(previous => [event.data, ...previous].slice(0, 100));
        if (
          event.kind === 'safety' &&
          (event.data.value === 'true' || event.data.value === 'false')
        )
          setSafety(event.data.value === 'true');
      },
    );
    return () => subscription.remove();
  }, [connected]);
  async function command(
    action: string,
    options: DeviceRecord = {},
    receive?: (value: unknown) => void,
    inline = false,
  ) {
    const session = epoch.current;
    if (inline) {
      setInlineStatus(undefined);
      setFeedback(undefined);
    }
    await run(async () => {
      try {
        const value = await api.deviceCommand(action, options);
        if (session !== epoch.current) return;
        receive?.(value);
        if (savedActions[action]) {
          onSettingsChanged?.();
          if (action === 'renameBand') {
            const name = String((value as DeviceRecord).bandName);
            setFeedback({
              success: true,
              title: 'Band renamed',
              message: `Your band confirmed its new name: ${name}.`,
              details: [{ label: 'Band name', value: name }],
            });
          } else if (inline)
            setInlineStatus({ action, message: 'Saved on your band.' });
          else showSaved(action, options);
        }
      } catch (e) {
        if (!savedActions[action]) throw e;
        if (inline) {
          if (session === epoch.current)
            setInlineStatus({
              action,
              error: true,
              message: e instanceof Error ? e.message : String(e),
            });
          return;
        }
        if (session === epoch.current)
          setFeedback({
            success: false,
            title: 'Couldn’t save settings',
            message: e instanceof Error ? e.message : String(e),
          });
      }
    });
  }
  async function saveAndRead(
    action: string,
    options: DeviceRecord,
    read: string,
    receive: (value: DeviceRecord[]) => void,
  ) {
    const session = epoch.current;
    await run(async () => {
      let saved = false;
      try {
        await api.deviceCommand(action, options);
        saved = true;
        onSettingsChanged?.();
        if (session !== epoch.current) return;
        const value = await api.deviceCommand(read, {});
        if (session !== epoch.current) return;
        receive(asRecords(value));
        onSettingsChanged?.();
        showSaved(action, options);
      } catch (e) {
        if (session === epoch.current)
          setFeedback({
            success: false,
            title: saved
              ? 'Saved, but refresh failed'
              : 'Couldn’t save settings',
            message: saved
              ? 'The band accepted your change, but its updated settings could not be read. Pull down to verify the settings.'
              : e instanceof Error
              ? e.message
              : String(e),
          });
      }
    });
  }
  function showSaved(action: string, options: DeviceRecord) {
    setFeedback({
      success: true,
      title:
        action === 'profile'
          ? 'Goals updated'
          : `${savedActions[action]} saved`,
      message:
        action === 'profile'
          ? 'Your band confirmed your profile and daily goals. Your Home rings will use these targets.'
          : 'Your band confirmed the change. You’re all set.',
      details:
        action === 'profile'
          ? [
              {
                label: 'Daily steps',
                value: Number(options.steps).toLocaleString(),
              },
              {
                label: 'Sleep goal',
                value: `${String(
                  Math.floor(Number(options.sleep) / 60),
                ).padStart(2, '0')}:${String(
                  Number(options.sleep) % 60,
                ).padStart(2, '0')}`,
              },
              {
                label: 'Height',
                value: `${options.height} cm`,
              },
              {
                label: 'Weight',
                value: `${options.weight} kg`,
              },
            ]
          : undefined,
    });
  }
  function measure(kind: string) {
    const session = epoch.current;
    return run(async () => {
      setMeasuring(kind);
      setProgress(0);
      setBodyContact(undefined);
      setResults(previous => {
        const next = {
          ...previous,
        };
        delete next[kind];
        return next;
      });
      try {
        const value = await api.deviceCommand('measure', {
          kind,
        });
        if (session === epoch.current && value && typeof value === 'object')
          persistReadings(previous => ({
            ...previous,
            [kind]: value as DeviceRecord,
          }));
      } finally {
        if (session === epoch.current) setMeasuring('');
      }
    });
  }
  async function cancel() {
    if (checkInFlight.current) {
      stopChecks.current = true;
      setChecking('Stopping');
    }
    try {
      await api.cancelDeviceMeasurement();
    } catch (e) {
      setNotice(e instanceof Error ? e.message : String(e));
    }
  }
  const button = (label: string, action: () => unknown, enabled = true) => (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{
        disabled:
          locked ||
          ecg.active ||
          !enabled ||
          (workouts.active && (tab === 'Health' || tab === 'Heart rate')),
      }}
      disabled={
        locked ||
        ecg.active ||
        !enabled ||
        (workouts.active && (tab === 'Health' || tab === 'Heart rate'))
      }
      onPress={action}
      style={({ pressed }) => [
        s.button,
        (locked || !enabled || pressed) && s.dim,
      ]}
    >
      <Text style={s.buttonText}>{label}</Text>
    </Pressable>
  );
  const resultRows = (rows: ReturnType<typeof readings>, title: string) =>
    rows.map(row =>
      rows.length === 1 && row.label === title ? (
        <FluidValue key={row.label} style={s.value} value={row.value} />
      ) : (
        <View key={row.label} style={s.row}>
          <Text style={s.muted}>{row.label}</Text>
          <FluidValue style={s.value} value={row.value} />
        </View>
      ),
    );
  const loadedPages = useRef(new Set<string>());
  useEffect(() => {
    loadedPages.current.delete('Cycle');
    if (isMaleProfile) setCycle(undefined);
  }, [isMaleProfile]);
  const sharedDevice = useRef(settingsKey);
  useEffect(() => {
    if (!sharedHistory) return;
    const changedBand = sharedDevice.current !== settingsKey;
    sharedDevice.current = settingsKey;
    setHeartPoints(savedHeartPoints(sharedHistory));
    setHeartSyncedAt(sharedSyncedAt);
    if (sharedCapabilities) setCaps(sharedCapabilities);
    setResults(previous => {
      const next = changedBand
        ? { ...savedCache.current?.readings }
        : { ...previous };
      for (const kind of [
        'temperature',
        'hrv',
        'oxygen',
        'bloodPressure',
        'stress',
        'glucose',
        'bloodComponents',
      ] as const) {
        const latest = latestMetricReading(sharedHistory, kind);
        if (
          latest &&
          Number(next[kind]?.recordedAt ?? 0) <= Number(latest.recordedAt)
        )
          next[kind] = latest;
      }
      return next;
    });
  }, [sharedHistory, sharedSyncedAt, sharedCapabilities, settingsKey]);
  const lastHistorySync = useRef(0);
  const automaticHistoryFailed = useRef(false);
  useEffect(() => {
    loadedPages.current.clear();
    lastHistorySync.current = 0;
  }, [connected]);
  const refreshStoredRef = useRef<
    (scope?: 'overview' | 'page', navigation?: boolean) => Promise<void>
  >(async () => {});
  refreshStoredRef.current = async (scope = 'page', navigation = false) => {
    if (scope === 'page' && (tab === 'Sleep' || tab === 'Activity')) return;
    if (scope === 'page' && tab === 'ECG') {
      if (ecg.active) return;
      const token = epoch.current;
      await runQuiet(async () => {
        const available = await api.getFeatures();
        if (token === epoch.current) setCaps(available);
      });
      return;
    }
    if (scope === 'page' && tab === 'Workouts') {
      await workouts.refresh();
      return;
    }
    if (measuring || workouts.active || ecg.active) return;
    await runQuiet(async () => {
      const session = epoch.current;
      const available = Object.keys(caps).length
        ? caps
        : await api.getFeatures();
      if (session !== epoch.current) return;
      if (
        navigation &&
        (tab === 'Health' || tab === 'Heart rate') &&
        lastHistorySync.current > 0 &&
        Date.now() - lastHistorySync.current < 60000
      )
        return;
      if (!Object.keys(caps).length) setCaps(available);
      try {
        if (available.autoMonitoring === true) {
          const settings = await api.deviceCommand('readAuto', {});
          if (session !== epoch.current) return;
          setAuto(asRecords(settings));
        }
        if (scope === 'page' && tab === 'Heart monitoring') {
          if (available.heartAlert === true) {
            const value = await api.deviceCommand('readHeartAlert', {});
            if (session !== epoch.current) return;
            setAlert(value as DeviceRecord);
          }
          return;
        }
        if (scope === 'page' && tab === 'Reminders') {
          if (available.reminders === true) {
            const value = await api.deviceCommand('readReminders', {});
            if (session === epoch.current) setReminders(asRecords(value));
          }
          return;
        }
        if (scope === 'page' && tab === 'Cycle') {
          if (available.women === true && !isMaleProfile) {
            const value = await api.deviceCommand('readWomen', {});
            if (session === epoch.current)
              setCycle((value as DeviceRecord) ?? {});
          }
          return;
        }
        if (scope === 'page' && tab === 'Settings') {
          NativeModules.Band?.isNotificationAccessEnabled?.()
            .then((granted: boolean) => {
              if (session === epoch.current)
                setNotificationAccess(Boolean(granted));
            })
            .catch(() => {});
          for (const [cap, action, receive] of [
            [
              'reminders',
              'readReminders',
              (value: unknown) => setReminders(asRecords(value)),
            ],
            [
              'heartAlert',
              'readHeartAlert',
              (value: unknown) => setAlert(value as DeviceRecord),
            ],
            [
              'women',
              'readWomen',
              (value: unknown) => setCycle((value as DeviceRecord) ?? {}),
            ],
          ] as const) {
            if (available[cap] !== true || (cap === 'women' && isMaleProfile))
              continue;
            const value = await api.deviceCommand(action, {});
            if (session !== epoch.current) return;
            receive(value);
          }
          for (const [action, receive] of [
            [
              'readCustomAuto',
              (v: unknown) =>
                setCustomAuto(previous => mergeCustomAuto(previous, v)),
            ],
            [
              'readSpo2Auto',
              (v: unknown) =>
                setSpo2Auto(previous => mergeAutoEntry(previous, v)),
            ],
          ] as const) {
            try {
              const value = await api.deviceCommand(action, {});
              if (session !== epoch.current) return;
              if (value && typeof value === 'object') receive(value);
            } catch {
              // Firmware may not expose this optional auto-detect group.
            }
          }
          return;
        }
        if (scope === 'page' && tab === 'Safety') {
          if (available.contacts === true) {
            const value = await api.deviceCommand('readContacts', {});
            if (session === epoch.current) setContacts(asRecords(value));
          }
          if (session !== epoch.current) return;
          if (available.events === true) {
            const value = await api.deviceCommand('events', {});
            if (session === epoch.current) setEvents(asRecords(value));
          }
          return;
        }
        if (sharedHistory) return;
        if (
          (scope === 'overview' || navigation) &&
          automaticHistoryFailed.current
        )
          return;
        setHeartSyncing(true);
        try {
          // One transfer supplies pulse, temperature and HRV. Separate SDK history
          // reads can stall each other and keep every measurement queued behind them.
          const records = await api.deviceCommand('heartHistory', {});
          if (session !== epoch.current) return;
          setHeartPoints(savedHeartPoints(asRecords(records)));
          setHeartSyncedAt(Date.now());
          lastHistorySync.current = Date.now();
          automaticHistoryFailed.current = false;
          setHeartError('');
          for (const kind of [
            'temperature',
            'hrv',
            'oxygen',
            'bloodPressure',
            'stress',
            'glucose',
            'bloodComponents',
          ] as const satisfies readonly HistoryMetricKind[]) {
            const latest = latestMetricReading(records, kind);
            if (latest)
              persistReadings(previous =>
                Number(previous[kind]?.recordedAt ?? 0) >
                Number(latest.recordedAt)
                  ? previous
                  : { ...previous, [kind]: latest },
              );
            setMetricErrors(previous => ({ ...previous, [kind]: '' }));
          }
          if (tab === 'Health') {
            try {
              const daily = await api.deviceCommand('dailyHistory', {});
              if (session === epoch.current && Array.isArray(daily)) {
                for (const kind of [
                  'temperature',
                  'hrv',
                  'oxygen',
                  'bloodPressure',
                  'stress',
                  'glucose',
                  'bloodComponents',
                ] as const satisfies readonly HistoryMetricKind[]) {
                  const latest = latestMetricReading(daily, kind);
                  if (latest)
                    persistReadings(previous =>
                      Number(previous[kind]?.recordedAt ?? 0) >
                      Number(latest.recordedAt)
                        ? previous
                        : { ...previous, [kind]: latest },
                    );
                }
              }
            } catch {
              // Keep heartHistory results if dailyHistory is unsupported on this band.
            }
          }
        } catch (e) {
          automaticHistoryFailed.current = true;
          if (session !== epoch.current) return;
          setHeartError(e instanceof Error ? e.message : String(e));
        } finally {
          if (session === epoch.current) setHeartSyncing(false);
        }
      } catch (e) {
        if (session === epoch.current)
          setHeartError(e instanceof Error ? e.message : String(e));
      }
    });
  };
  const runAllChecks = async () => {
    if (
      !connected ||
      disabled ||
      measuring ||
      workouts.active ||
      ecg.active ||
      checkInFlight.current
    )
      return;
    const targets = measurements.filter(item => allowed(item.capability));
    if (!targets.length) return;
    const session = epoch.current;
    const generation = ++checkGeneration.current;
    checkInFlight.current = true;
    stopChecks.current = false;
    try {
      await run(async () => {
        for (const item of targets) {
          if (
            session !== epoch.current ||
            generation !== checkGeneration.current ||
            stopChecks.current
          )
            break;
          setChecking(item.title);
          setMeasuring(item.key);
          setProgress(0);
          setBodyContact(undefined);
          try {
            const value = await api.deviceCommand('measure', {
              kind: item.key,
            });
            if (
              session === epoch.current &&
              value &&
              typeof value === 'object'
            ) {
              persistReadings(previous => ({
                ...previous,
                [item.key]: value as DeviceRecord,
              }));
              setMetricErrors(previous => ({ ...previous, [item.key]: '' }));
            }
          } catch (error) {
            if ((error as { code?: string })?.code === 'CANCELLED')
              stopChecks.current = true;
            if (session === epoch.current && !stopChecks.current)
              setMetricErrors(previous => ({
                ...previous,
                [item.key]:
                  error instanceof Error ? error.message : String(error),
              }));
          } finally {
            if (session === epoch.current) setMeasuring('');
          }
        }
        if (session === epoch.current && !stopChecks.current)
          setLastCheckAt(Date.now());
      });
    } finally {
      if (generation === checkGeneration.current) {
        checkInFlight.current = false;
        setChecking('');
      }
    }
  };
  const refreshStored = useCallback(
    (scope?: 'overview' | 'page', navigation = false) =>
      refreshStoredRef.current(scope, navigation),
    [],
  );
  useEffect(() => {
    onRefreshReady?.(refreshStored);
    return () => onRefreshReady?.(undefined);
  }, [onRefreshReady, refreshStored]);
  useEffect(() => {
    if (
      (tab === 'Cycle' && isMaleProfile) ||
      !connected ||
      !Object.keys(caps).length ||
      ![
        'Health',
        'Heart rate',
        'Settings',
        'Safety',
        'Workouts',
        'Heart monitoring',
        'Cycle',
        'Reminders',
      ].includes(tab) ||
      loadedPages.current.has(tab)
    )
      return;
    loadedPages.current.add(tab);
    refreshStored('page', true).catch(() => {});
  }, [connected, caps, tab, refreshStored, isMaleProfile]);

  // Stay mounted across pages so in-flight operations and received records survive navigation.
  if (
    page === 'Home' ||
    page === 'Band' ||
    page === 'Sleep' ||
    page === 'Activity'
  )
    return null;
  const renderMeasurement = (item: (typeof measurements)[number]) => {
    const tone = tilePalette(item.key, colors);
    const reading = metricReadings[item.key];
    return (
      <View
        key={item.key}
        testID={`health-metric-${item.key}`}
        style={s.metricSection}
      >
        <View style={s.row}>
          <Text style={s.title}>{item.title}</Text>
          <View style={[s.metricDot, { backgroundColor: tone.accent }]} />
        </View>
        {item.key === 'hrv' && (
          <Text style={s.caption}>
            Your band's heart-rate variability value. Its measurement unit is
            not specified by this SDK.
          </Text>
        )}
        {item.key === 'bodyComposition' && (
          <BodyCompositionGuide
            colors={colors}
            active={measuring === item.key}
            contact={bodyContact}
            progress={progress}
          />
        )}
        {reading ? (
          <>
            {resultRows(reading.rows, item.title)}
            {typeof reading.record.recordedAt === 'number' &&
              Number.isFinite(reading.record.recordedAt) &&
              reading.record.recordedAt > 0 && (
                <Text style={s.caption}>
                  {reading.record.source === 'recorded'
                    ? 'Recorded'
                    : 'Measured'}{' '}
                  {new Date(reading.record.recordedAt).toLocaleTimeString()}
                </Text>
              )}
          </>
        ) : (
          <Text style={s.value}>—</Text>
        )}
        {!!metricErrors[item.key] && (
          <Text style={s.note}>{metricErrors[item.key]}</Text>
        )}
        {measuring === item.key ? (
          <>
            <Text accessibilityLiveRegion="polite" style={s.note}>
              Measuring… {progress}%
            </Text>
            <Pressable
              accessibilityRole="button"
              onPress={cancel}
              style={s.button}
            >
              <Text style={s.buttonText}>
                Stop {item.title.toLowerCase()} measurement
              </Text>
            </Pressable>
          </>
        ) : !connected || allowed(item.capability) ? (
          <>
            {button(
              `Measure ${
                item.key === 'hrv' ? 'HRV' : item.title.toLowerCase()
              }`,
              () => measure(item.key),
              allowed(item.capability),
            )}
            {!connected && (
              <Text style={s.caption}>
                Connect your band to take a reading.
              </Text>
            )}
          </>
        ) : (
          <Text style={s.caption}>
            This band records readings automatically. Pull down to load its
            latest saved reading.
          </Text>
        )}
      </View>
    );
  };
  return (
    <View style={s.section}>
      <ResultModal
        feedback={feedback}
        colors={colors}
        close={() => setFeedback(undefined)}
      />
      {!page && <Text style={s.heading}>Explore your band</Text>}
      {!!capError && <Text style={s.note}>{capError}</Text>}
      {!page && (
        <View style={s.tabs}>
          {tabs.map(title => (
            <Pressable
              key={title}
              accessibilityRole="tab"
              accessibilityState={{
                selected: tab === title,
              }}
              onPress={() => setTab(title)}
              style={[s.tab, tab === title && s.selected]}
            >
              <Text style={s.buttonText}>{title}</Text>
            </Pressable>
          ))}
        </View>
      )}
      {!!notice && (
        <View accessibilityRole="alert" style={s.card}>
          <Text style={s.note}>{notice}</Text>
          <Pressable accessibilityRole="button" onPress={() => setNotice('')}>
            <Text style={s.buttonText}>Dismiss notice</Text>
          </Pressable>
        </View>
      )}

      {(tab === 'Health' || tab === 'Heart rate') && (
        <>
          {tab === 'Health' && (
            <FitnessTile
              kind="check"
              colors={colors}
              index={0}
              style={s.card}
              testID="run-all-checks-card"
            >
              <View style={s.row}>
                <Text style={s.title}>Health check</Text>
                {!!checking && <Text style={s.note}>Checking {checking}…</Text>}
              </View>
              <Text style={s.caption}>
                Run supported checks once, when you choose. Automatic monitoring
                is handled by your band.
              </Text>
              {lastCheckAt !== undefined && (
                <Text style={s.caption}>
                  Last full check: {new Date(lastCheckAt).toLocaleTimeString()}
                </Text>
              )}
              {checking ? (
                <Pressable
                  accessibilityRole="button"
                  disabled={stopChecks.current}
                  onPress={cancel}
                  style={s.button}
                >
                  <Text style={s.buttonText}>
                    {stopChecks.current ? 'Stopping…' : 'Stop all checks'}
                  </Text>
                </Pressable>
              ) : (
                button(
                  'Run all checks now',
                  runAllChecks,
                  connected &&
                    !workouts.active &&
                    !ecg.active &&
                    measurements.some(item => allowed(item.capability)),
                )
              )}
            </FitnessTile>
          )}
          {[
            {
              id: 'heart',
              title: 'Heart & circulation',
              keys: ['hrv', 'bloodPressure', 'oxygen'],
              content: heartContent,
            },
            {
              id: 'recovery',
              title: 'Rest & recovery',
              keys: ['stress'],
              content: sleepContent,
            },
            {
              id: 'body',
              title: 'Body',
              keys: ['temperature', 'bodyComposition'],
              content: undefined,
            },
            {
              id: 'blood',
              title: 'Blood markers',
              keys: ['glucose', 'bloodComponents'],
              content: undefined,
            },
          ].map(group => {
            if (tab === 'Heart rate' && group.id !== 'heart') return null;
            const items = group.keys.flatMap(key =>
              measurements.filter(
                item =>
                  item.key === key &&
                  (allowed(item.capability) ||
                    !!metricReadings[item.key] ||
                    ('history' in item && allowed(item.history)) ||
                    (!connected &&
                      ['temperature', 'hrv', 'bloodPressure'].includes(
                        item.key,
                      ))),
              ),
            );
            if (!group.content && !items.length) return null;
            return (
              <View
                key={group.id}
                testID={'health-group-' + group.id}
                style={s.card}
              >
                <Text accessibilityRole="header" style={s.heading}>
                  {group.title}
                </Text>
                {group.content}
                {items.map(renderMeasurement)}
                {group.id === 'heart' && onOpenEcg && (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Open ECG"
                    onPress={onOpenEcg}
                    style={[s.row, s.ecgLink]}
                  >
                    <View style={s.section}>
                      <Text style={s.title}>ECG</Text>
                      <Text style={s.caption}>Electrical heart recording</Text>
                    </View>
                    <Text style={s.buttonText}>{'Open \u203a'}</Text>
                  </Pressable>
                )}
                {group.id === 'heart' && heartHistoryContent}
              </View>
            );
          })}
        </>
      )}

      {tab === 'ECG' && (
        <EcgScreen
          colors={colors}
          connected={connected}
          supported={caps.ecg === true}
          multiLead={caps.ecgMultiLead === true}
          checking={connected && !Object.keys(caps).length}
          blocked={disabled || !!measuring || workouts.active}
          state={ecg.state}
          start={ecg.start}
          cancel={ecg.cancel}
        />
      )}

      {tab === 'Heart monitoring' && (
        <>
          <View style={s.card}>
            <Text style={s.title}>Automatic heart-rate monitoring</Text>
            <Text style={s.muted}>
              Choose whether your band records your pulse automatically and how
              often it takes a reading.
            </Text>
            {auto
              ?.filter(item =>
                /^(PULSE_RATE|HEART_RATE|HEART)$/.test(String(item.funType)),
              )
              .map(item => (
                <Monitoring
                  key={String(item.funType)}
                  item={item}
                  colors={colors}
                  disabled={locked}
                  save={options =>
                    saveAndRead('setAuto', options, 'readAuto', setAuto)
                  }
                />
              ))}
            {!connected && (
              <Text style={s.caption}>
                Connect your band to load and change heart-rate monitoring.
              </Text>
            )}
            {connected &&
              !auto &&
              !heartError &&
              caps.autoMonitoring === true && (
                <Text style={s.caption}>
                  Loading heart-rate monitoring settings...
                </Text>
              )}
            {!!heartError && (
              <Text accessibilityRole="alert" style={s.note}>
                {heartError} Pull down to try again.
              </Text>
            )}
            {connected &&
              Object.keys(caps).length > 0 &&
              caps.autoMonitoring !== true && (
                <Text style={s.caption}>
                  This band does not support configurable automatic heart-rate
                  monitoring.
                </Text>
              )}
            {connected &&
              auto &&
              !auto.some(item =>
                /^(PULSE_RATE|HEART_RATE|HEART)$/.test(String(item.funType)),
              ) && (
                <Text style={s.caption}>
                  Your band has not returned configurable heart-rate monitoring.
                  Pull down to try again.
                </Text>
              )}
          </View>
          {(allowed('heartAlert') || (!connected && !!alert)) && (
            <View style={s.card}>
              <Text style={s.title}>Heart-rate alerts</Text>
              {alert && (
                <HeartAlert
                  item={alert}
                  colors={colors}
                  disabled={locked}
                  save={options =>
                    command('setHeartAlert', options, value => {
                      if (value) setAlert(value as DeviceRecord);
                    })
                  }
                />
              )}
            </View>
          )}
        </>
      )}

      {tab === 'Workouts' && (
        <WorkoutsScreen
          controller={workouts}
          colors={colors}
          disabled={disabled || ecg.active}
          connected={connected}
        />
      )}

      {tab === 'Settings' && (
        <>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Devices"
            testID="settings-devices-row"
            onPress={() => setDevicesOpen(true)}
            style={[s.card, s.renameRowCard]}
          >
            <View style={s.renameRowCopy}>
              <Text style={s.caption}>DEVICES</Text>
              <Text style={s.title} numberOfLines={1}>
                {syncedBands?.length
                  ? `${syncedBands.length} ${
                      syncedBands.length === 1 ? 'device' : 'devices'
                    }`
                  : displayBandName}
              </Text>
              <Text style={s.muted}>
                {connected
                  ? `Connected to ${displayBandName} · Tap to view devices`
                  : 'Tap to view paired and synced devices'}
              </Text>
            </View>
            <Text style={s.renameChevron}>›</Text>
          </Pressable>
          {devicesOpen && (
            <Modal
              visible
              transparent
              animationType="fade"
              onRequestClose={() => setDevicesOpen(false)}
            >
              <View style={s.modalBackdrop}>
                <View style={[s.card, s.modalCard]}>
                  <Text style={s.title}>Devices</Text>
                  <View style={s.record}>
                    <Text style={s.caption}>CURRENT BAND</Text>
                    <Text style={s.value}>{displayBandName}</Text>
                    <Text style={s.muted}>
                      {connected
                        ? `Connected${
                            connectedAddress ? ` · ${connectedAddress}` : ''
                          }`
                        : 'Not currently connected'}
                    </Text>
                  </View>
                  {!!syncedBands?.length && (
                    <View style={s.record}>
                      <Text style={s.caption}>ACCOUNT DEVICES</Text>
                      {syncedBands.map(item => {
                        const isLive = item.bandAddress === connectedAddress;
                        const isPaired = item.isPaired !== false;
                        return (
                          <View key={item.bandAddress} style={s.row}>
                            <View style={s.renameRowCopy}>
                              <Text style={s.value} numberOfLines={1}>
                                {item.bandAddress === settingsKey
                                  ? displayBandName
                                  : bandDisplayName(item.bandName)}
                              </Text>
                              <Text style={s.caption}>{item.bandAddress}</Text>
                            </View>
                            <Text style={s.caption}>
                              {isLive
                                ? 'Connected'
                                : isPaired
                                ? 'Paired'
                                : 'Unpaired'}
                            </Text>
                          </View>
                        );
                      })}
                    </View>
                  )}
                  {onOpenDevices && (
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => {
                        setDevicesOpen(false);
                        onOpenDevices();
                      }}
                      style={s.button}
                    >
                      <Text style={s.buttonText}>Manage & switch devices</Text>
                    </Pressable>
                  )}
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Close devices"
                    onPress={() => setDevicesOpen(false)}
                    style={s.button}
                  >
                    <Text style={s.buttonText}>Close</Text>
                  </Pressable>
                </View>
              </View>
            </Modal>
          )}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Band name: ${displayBandName}`}
            testID="rename-band-row"
            onPress={() => {
              setInlineStatus(undefined);
              setRenameOpen(true);
            }}
            style={[s.card, s.renameRowCard]}
          >
            <View style={s.renameRowCopy}>
              <Text style={s.caption}>BAND NAME</Text>
              <Text style={s.title} numberOfLines={1}>
                {displayBandName}
              </Text>
              <Text style={s.muted}>Tap to rename your band</Text>
            </View>
            <Text style={s.renameChevron}>›</Text>
          </Pressable>
          {renameOpen && (
            <Modal
              visible
              transparent
              animationType="fade"
              onRequestClose={() => setRenameOpen(false)}
            >
              <View style={s.modalBackdrop}>
                <View style={[s.card, s.modalCard]}>
                  <RenameBand
                    key={settingsKey || 'band-name'}
                    name={displayBandName}
                    colors={colors}
                    maximumBytes={caps.bandNameMaxBytes === 18 ? 18 : 8}
                    disabled={locked}
                    status={
                      inlineStatus?.action === 'renameBand'
                        ? inlineStatus
                        : undefined
                    }
                    save={name =>
                      command(
                        'renameBand',
                        { name },
                        value => {
                          if (
                            !value ||
                            typeof value !== 'object' ||
                            typeof (value as DeviceRecord).bandName !== 'string'
                          )
                            throw new Error(
                              'The band did not confirm its new name.',
                            );
                          const confirmed = (value as DeviceRecord)
                            .bandName as string;
                          setBandName(confirmed);
                          onBandNameSaved?.(confirmed);
                          setRenameOpen(false);
                        },
                        true,
                      )
                    }
                  />
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Cancel rename"
                    onPress={() => setRenameOpen(false)}
                    style={s.button}
                  >
                    <Text style={s.buttonText}>Cancel</Text>
                  </Pressable>
                </View>
              </View>
            </Modal>
          )}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="User details"
            testID="settings-user-details-row"
            onPress={() =>
              onOpenPage ? onOpenPage('User details') : setTab('User details')
            }
            style={[s.card, s.renameRowCard]}
          >
            <View style={s.renameRowCopy}>
              <Text style={s.title}>User details</Text>
              <Text style={s.muted}>
                Height, weight, age, sex, and daily goals
              </Text>
            </View>
            <Text style={s.renameChevron}>›</Text>
          </Pressable>
          {(allowed('autoMonitoring') || (!connected && !!auto?.length)) && (
            <View style={s.card}>
              <Text style={s.title}>Automatic monitoring</Text>

              {auto?.length === 0 && (
                <Text style={s.muted}>
                  No configurable monitoring settings returned.
                </Text>
              )}
              {auto?.map(item => (
                <Monitoring
                  key={String(item.funType)}
                  item={item}
                  disabled={locked}
                  colors={colors}
                  save={options =>
                    saveAndRead('setAuto', options, 'readAuto', setAuto)
                  }
                />
              ))}
            </View>
          )}
          {(connected || !!customAuto || !!spo2Auto) && (
            <BandAutoDetect
              customAuto={customAuto}
              spo2Auto={spo2Auto}
              colors={colors}
              disabled={locked}
              status={
                inlineStatus &&
                ['setCustomAuto', 'setSpo2Auto'].includes(inlineStatus.action)
                  ? inlineStatus
                  : undefined
              }
              onToggleCustom={(key, enabled) =>
                command(
                  'setCustomAuto',
                  { [key]: enabled },
                  value => {
                    setCustomAuto(previous => mergeCustomAuto(previous, value));
                    const entry =
                      value && typeof value === 'object'
                        ? ((value as DeviceRecord)[key] as
                            | DeviceRecord
                            | undefined)
                        : undefined;
                    if (entry?.supported !== true || entry.enabled !== enabled)
                      throw new Error(
                        'The band did not confirm this auto-detect change. Refresh and try again.',
                      );
                  },
                  true,
                )
              }
              onToggleSpo2={(enabled, schedule) =>
                command(
                  'setSpo2Auto',
                  {
                    enabled,
                    startHour: schedule.startHour,
                    startMinute: schedule.startMinute,
                    endHour: schedule.endHour,
                    endMinute: schedule.endMinute,
                  },
                  value => {
                    setSpo2Auto(previous => mergeAutoEntry(previous, value));
                    if (
                      !value ||
                      typeof value !== 'object' ||
                      (value as DeviceRecord).enabled !== enabled
                    )
                      throw new Error(
                        'The band did not confirm the oxygen auto-detect change. Refresh and try again.',
                      );
                  },
                  true,
                )
              }
            />
          )}
          {(() => {
            const fallEntry = customAuto?.fallDetection as
              | DeviceRecord
              | undefined;
            const fallSupported =
              fallEntry?.supported === true || allowed('fallDetection');
            if (!connected && !fallEntry) return null;
            return (
              <View style={s.card} testID="fall-detection-card">
                <Text style={s.title}>Fall detection</Text>
                {fallEntry?.supported === true ? (
                  <View style={s.row}>
                    <Text style={s.muted}>Enable fall detection on band</Text>
                    <SlideSwitch
                      label="Fall detection"
                      value={Boolean(fallEntry.enabled)}
                      disabled={locked}
                      colors={colors}
                      onChange={enabled =>
                        command(
                          'setCustomAuto',
                          { fallDetection: enabled },
                          value => {
                            setCustomAuto(previous =>
                              mergeCustomAuto(previous, value),
                            );
                            const entry =
                              value && typeof value === 'object'
                                ? ((value as DeviceRecord).fallDetection as
                                    | DeviceRecord
                                    | undefined)
                                : undefined;
                            if (
                              entry?.supported !== true ||
                              entry.enabled !== enabled
                            )
                              throw new Error(
                                'The band did not confirm fall detection.',
                              );
                          },
                          true,
                        )
                      }
                    />
                  </View>
                ) : (
                  <Text style={s.muted}>
                    {fallSupported
                      ? 'Pull down to refresh band settings before toggling fall detection.'
                      : 'Fall detection is not reported as supported by this band firmware.'}
                  </Text>
                )}
              </View>
            );
          })()}
          {(allowed('heartAlert') || (!connected && !!alert)) && (
            <View style={s.card}>
              <Text style={s.title}>Heart-rate alerts</Text>

              {alert && (
                <HeartAlert
                  item={alert}
                  colors={colors}
                  disabled={locked}
                  save={options =>
                    command('setHeartAlert', options, value => {
                      if (value) setAlert(value as DeviceRecord);
                    })
                  }
                />
              )}
            </View>
          )}
          {allowed('findBand') && (
            <View style={s.card}>
              <Text style={s.title}>Find your band</Text>
              {button(
                'Find band',
                () =>
                  command('find', {
                    enabled: true,
                  }),
                allowed('findBand'),
              )}
              {button(
                'Stop finding band',
                () =>
                  command('find', {
                    enabled: false,
                  }),
                allowed('findBand'),
              )}
            </View>
          )}
          <View style={s.card} testID="call-alerts-card">
            <Text style={s.title}>Calls & notifications</Text>
            <Text style={s.muted}>
              Vibrates while your phone rings (stops when answered) and buzzes
              once for WhatsApp and SMS messages.
            </Text>
            <SlideSwitch
              label="Alert band on calls & messages"
              value={callAlerts}
              disabled={disabled}
              colors={colors}
              onChange={async next => {
                try {
                  await onCallAlertsChange?.(next);
                  if (connected) {
                    await command('enableCallAlerts', { enabled: next });
                  }
                } catch (e) {
                  setNotice(e instanceof Error ? e.message : String(e));
                }
              }}
            />
            <Text style={s.caption}>
              {notificationAccess
                ? 'WhatsApp & SMS notification access: Granted'
                : 'Grant notification access so WhatsApp & SMS alerts reach your band.'}
            </Text>
            {!notificationAccess && (
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  NativeModules.Band?.openNotificationAccessSettings?.().catch(
                    () => {},
                  );
                }}
                style={s.button}
              >
                <Text style={s.buttonText}>Grant notification access</Text>
              </Pressable>
            )}
          </View>
          <View style={s.card} testID="app-version-card">
            <Text style={s.title}>About Weave Band</Text>
            <View style={s.row} testID="settings-band-firmware">
              <Text style={s.muted}>Band firmware</Text>
              <Text style={s.value}>
                {caps.firmware || 'Connect and sync your band'}
                {caps.deviceTestVersion ? ` (${caps.deviceTestVersion})` : ''}
              </Text>
            </View>
            <View style={s.row}>
              <Text style={s.muted}>App version</Text>
              <Text style={s.value}>{installedAppVersion(api)}</Text>
            </View>
            <Text style={s.muted}>
              Add your steps, saved pulse and sleep to your phone’s home screen.
            </Text>
            <Text style={s.caption}>
              ECG recording is available on supported bands.
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Add home screen widget"
              style={s.button}
              onPress={async () => {
                try {
                  const requested = await api.requestHomeWidget?.();
                  setNotice(
                    requested
                      ? 'Confirm Add on your home screen to place the Weave Band widget.'
                      : 'Long-press your home screen → Widgets → Weave Band → Daily overview.',
                  );
                } catch (failure) {
                  setNotice(
                    failure instanceof Error
                      ? failure.message
                      : 'Open your home screen’s Widgets menu and choose Weave Band.',
                  );
                }
              }}
            >
              <Text style={s.buttonText}>Add home screen widget</Text>
            </Pressable>
          </View>
          <View style={s.card} testID="settings-sports-activities">
            <Text style={s.title}>Sports activities</Text>
            <View style={s.row}>
              <Text style={s.muted}>Workout modes in this app</Text>
              <Text style={s.value}>{workoutActivityCounts(caps).app}</Text>
            </View>
            <Text style={s.caption}>{workoutCategories.join(' · ')}</Text>
            <View style={s.row}>
              <Text style={s.muted}>Shown for this band</Text>
              <Text style={s.value}>{availableActivities(caps).length}</Text>
            </View>
            <View style={s.row}>
              <Text style={s.muted}>Total modes on your band</Text>
              <Text style={s.value}>
                {workoutActivityCounts(caps).band ?? 'Not reported'}
              </Text>
            </View>
            <Text style={s.caption}>
              This firmware does not provide a complete supported-sports list.
              The app’s count is separate from the band’s total.
            </Text>
          </View>
        </>
      )}

      {tab === 'User details' && (
        <>
          {!page && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Back to Settings"
              onPress={() => setTab('Settings')}
              style={s.button}
            >
              <Text style={s.buttonText}>‹ Settings</Text>
            </Pressable>
          )}
          <View style={s.card}>
            <Text style={s.title}>User details</Text>
            <Text style={s.muted}>
              Your height, weight, age, and sex are used by the band for
              activity estimates. Save your own details to update the band.
            </Text>
            <Profile
              key={settingsKey || 'profile'}
              item={{ ...savedSettings?.profile, ...accountProfile }}
              colors={colors}
              disabled={connected ? locked : !onProfileSaved}
              save={async options => {
                const profilePayload: UserProfile = {
                  height: Number(options.height),
                  weight: Number(options.weight),
                  age: Number(options.age),
                  male: Boolean(options.male),
                  steps: Number(options.steps),
                  sleep: Number(options.sleep),
                };
                if (!connected) {
                  await onProfileSaved?.(profilePayload);
                  onGoalsSaved?.({
                    steps: Number(options.steps),
                    sleep: Number(options.sleep),
                  });
                  showSaved('profile', options);
                  return;
                }
                await command('profile', options, () => {
                  onGoalsSaved?.({
                    steps: Number(options.steps),
                    sleep: Number(options.sleep),
                  });
                  Promise.resolve(onProfileSaved?.(profilePayload)).catch(
                    () => {},
                  );
                });
              }}
            />
          </View>
        </>
      )}

      {tab === 'Reminders' && (
        <View style={s.card} testID="reminders-page-card">
          <Text style={s.title}>Reminders</Text>
          <Text style={s.muted}>
            Configure water, sedentary, and band health reminders.
          </Text>
          {!connected && !reminders?.length && (
            <Text style={s.caption}>
              Connect your band to load and edit reminders.
            </Text>
          )}
          {connected &&
            Object.keys(caps).length > 0 &&
            caps.reminders !== true && (
              <Text style={s.caption}>
                This band does not report configurable reminders.
              </Text>
            )}
          {reminders?.length === 0 && (
            <Text style={s.muted}>No configurable reminders returned.</Text>
          )}
          {reminders?.map(item => (
            <Reminder
              key={String(item.remindType)}
              item={item}
              disabled={locked}
              colors={colors}
              save={options =>
                saveAndRead(
                  'setReminder',
                  options,
                  'readReminders',
                  setReminders,
                )
              }
            />
          ))}
        </View>
      )}

      {tab === 'Cycle' && !isMaleProfile && (
        <CycleCalendar
          item={cycle}
          colors={colors}
          disabled={locked || (connected && caps.women !== true)}
          save={options => command('setWomen', options)}
        />
      )}

      {tab === 'Safety' && (
        <>
          {allowed('safety') && (
            <View style={s.card}>
              <Text style={s.title}>GPS & safety</Text>
              <Text style={s.note}>
                Weave Band shows band reports while connected. It does not place
                emergency calls, upload location, or provide a background
                emergency service. Keep the manufacturer's companion app
                configured for its emergency features.
              </Text>

              <Text style={s.muted}>
                Safety mode:{' '}
                {safety === undefined
                  ? 'Not confirmed'
                  : safety
                  ? 'Enabled on band'
                  : 'Disabled on band'}
              </Text>
              {button(
                'Enable band safety mode',
                () =>
                  command(
                    'safety',
                    {
                      enabled: true,
                    },
                    value =>
                      setSafety(Boolean((value as DeviceRecord).enabled)),
                  ),
                allowed('safety'),
              )}
              {button(
                'Disable band safety mode',
                () =>
                  command(
                    'safety',
                    {
                      enabled: false,
                    },
                    value =>
                      setSafety(Boolean((value as DeviceRecord).enabled)),
                  ),
                allowed('safety'),
              )}
              {button(
                'Request band location',
                () =>
                  command('location', {}, () =>
                    setNotice(
                      'Location requested. Waiting for the band to report a fix.',
                    ),
                  ),
                allowed('safety'),
              )}
              {location && (
                <>
                  <Text style={s.caption}>
                    {location.state === 'VALID_POSITION'
                      ? 'Location found'
                      : 'Waiting for a location fix'}
                  </Text>
                  {location.state === 'VALID_POSITION' &&
                    typeof location.latitude === 'number' &&
                    typeof location.longitude === 'number' && (
                      <Text selectable style={s.value}>
                        {location.latitude.toFixed(6)},{' '}
                        {location.longitude.toFixed(6)}
                      </Text>
                    )}
                </>
              )}
            </View>
          )}
          {(allowed('contacts') || (!connected && !!contacts?.length)) && (
            <View style={s.card}>
              <Text style={s.title}>Emergency contacts</Text>
              <Text style={s.muted}>
                Add emergency contacts to your band and choose who receives SOS
                alerts.
              </Text>
              {allowed('contacts') && (
                <View style={s.record}>
                  <View style={s.field}>
                    <Text style={s.caption}>Contact name</Text>
                    <TextInput
                      accessibilityLabel="Emergency contact name"
                      value={contactName}
                      onChangeText={setContactName}
                      placeholder="e.g. Mom"
                      placeholderTextColor={colors.caption}
                      editable={!locked}
                      style={s.input}
                    />
                  </View>
                  <View style={s.field}>
                    <Text style={s.caption}>Phone number</Text>
                    <TextInput
                      accessibilityLabel="Emergency contact phone"
                      value={contactPhone}
                      onChangeText={setContactPhone}
                      placeholder="+1 555 0100"
                      placeholderTextColor={colors.caption}
                      keyboardType="phone-pad"
                      editable={!locked}
                      style={s.input}
                    />
                  </View>
                  {button(
                    'Add emergency contact',
                    () =>
                      command(
                        'addContact',
                        {
                          name: contactName.trim(),
                          phoneNumber: contactPhone.trim(),
                          sos: true,
                        },
                        value => {
                          setContacts(asRecords(value));
                          setContactName('');
                          setContactPhone('');
                        },
                      ),
                    allowed('contacts') &&
                      contactName.trim().length > 0 &&
                      contactPhone.trim().length > 0,
                  )}
                </View>
              )}

              {contacts?.length === 0 && (
                <Text style={s.caption}>
                  No emergency contacts saved on the band yet.
                </Text>
              )}
              {contacts?.map(item => (
                <View key={String(item.contactID)} style={s.record}>
                  <Text style={s.title}>{String(item.name ?? 'Contact')}</Text>
                  <Text style={s.muted}>{String(item.phoneNumber ?? '')}</Text>
                  <Text style={s.caption}>
                    {item.settingSOS
                      ? 'SOS contact enabled'
                      : 'SOS contact disabled'}
                  </Text>
                  {button(
                    item.settingSOS
                      ? 'Disable SOS contact'
                      : 'Enable SOS contact',
                    () =>
                      command(
                        'setSOSContact',
                        {
                          id: item.contactID,
                          enabled: !item.settingSOS,
                        },
                        () =>
                          setNotice(
                            'Contact setting saved. Pull down to verify.',
                          ),
                      ),
                    allowed('sosContacts') && item.supportSOS === true,
                  )}
                  {button(
                    'Remove contact',
                    () =>
                      command('deleteContact', { id: item.contactID }, value =>
                        setContacts(asRecords(value)),
                      ),
                    allowed('contacts'),
                  )}
                </View>
              ))}
            </View>
          )}
          {allowed('events') && (
            <View style={s.card}>
              <Text style={s.title}>Fall & sedentary events</Text>

              <Text style={s.caption}>
                {events.length
                  ? `${events.length} reported events`
                  : 'No events loaded in this session'}
              </Text>
              {events.map((item, i) => (
                <View key={i} style={s.record}>
                  <Text style={s.note}>{friendly(item.remindEvent)}</Text>
                  <Text style={s.caption}>{recordTime(item)}</Text>
                </View>
              ))}
            </View>
          )}
        </>
      )}
    </View>
  );
}
type FormProps = {
  item: DeviceRecord;
  colors: Palette;
  disabled: boolean;
  save: (options: DeviceRecord) => Promise<void>;
};
function SlideSwitch({
  label,
  value,
  disabled,
  colors,
  onChange,
}: {
  label: string;
  value: boolean;
  disabled: boolean;
  colors: Palette;
  onChange: (v: boolean) => void;
}) {
  const s = useMemo(() => styles(colors), [colors]);
  const slide = useRef(new Animated.Value(value ? 1 : 0)).current;
  useEffect(() => {
    const anim = Animated.timing(slide, {
      toValue: value ? 1 : 0,
      duration: 180,
      useNativeDriver: true,
    });
    anim.start();
    return () => anim.stop();
  }, [value, slide]);
  return (
    <Pressable
      disabled={disabled}
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityState={{
        checked: value,
        disabled,
      }}
      onPress={() => onChange(!value)}
      style={s.row}
    >
      <Text style={s.muted}>{label}</Text>
      <View
        style={[s.toggleTrack, value && s.toggleTrackOn, disabled && s.dim]}
      >
        <Animated.View
          style={[
            s.toggleThumb,
            {
              transform: [
                {
                  translateX: slide.interpolate({
                    inputRange: [0, 1],
                    outputRange: [0, 20],
                  }),
                },
              ],
            },
          ]}
        />
      </View>
    </Pressable>
  );
}

function useForm(colors: Palette, disabled: boolean) {
  const s = useMemo(() => styles(colors), [colors]);
  const [error, setError] = useState('');
  const field = (
    label: string,
    value: string,
    change: (v: string) => void,
    numeric = false,
  ) => (
    <View style={s.field}>
      <Text style={s.caption}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        value={value}
        onChangeText={change}
        editable={!disabled}
        keyboardType={numeric ? 'number-pad' : 'default'}
        style={s.input}
      />
    </View>
  );
  const toggle = (
    label: string,
    value: boolean,
    change: (v: boolean) => void,
  ) => (
    <SlideSwitch
      label={label}
      value={value}
      disabled={disabled}
      colors={colors}
      onChange={change}
    />
  );
  const save = (label: string, action: () => Promise<void>) => (
    <>
      <Pressable
        accessibilityRole="button"
        disabled={disabled}
        onPress={async () => {
          setError('');
          try {
            await action();
          } catch (e) {
            setError(e instanceof Error ? e.message : String(e));
          }
        }}
        style={[s.button, disabled && s.dim]}
      >
        <Text style={s.buttonText}>{label}</Text>
      </Pressable>
      {!!error && (
        <ResultModal
          feedback={{
            success: false,
            title: 'Check your details',
            message: error,
          }}
          colors={colors}
          close={() => setError('')}
        />
      )}
    </>
  );
  return {
    s,
    field,
    toggle,
    save,
  };
}
function Profile({ item, colors, disabled, save }: FormProps) {
  const f = useForm(colors, disabled);
  const [values, setValues] = useState<Record<string, string>>({
    height: '',
    weight: '',
    age: '',
    steps: '',
    sleep: '',
  });
  const [sex, setSex] = useState<string>();
  const { height, weight, age, steps, sleep, male } = item;
  useEffect(() => {
    if (
      [height, weight, age, steps, sleep, male].every(
        value => value === undefined,
      )
    )
      return;
    setValues({
      height: typeof height === 'number' ? String(height) : '',
      weight: typeof weight === 'number' ? String(weight) : '',
      age: typeof age === 'number' ? String(age) : '',
      steps: typeof steps === 'number' ? String(steps) : '',
      sleep: typeof sleep === 'number' ? String(sleep) : '',
    });
    setSex(typeof male === 'boolean' ? (male ? 'Male' : 'Female') : undefined);
  }, [height, weight, age, steps, sleep, male]);
  const [picker, setPicker] = useState<'height' | 'weight' | 'sleep'>();
  const labels: Record<string, string> = {
    height: 'Height (cm)',
    weight: 'Weight (kg)',
    age: 'Age (years)',
    steps: 'Daily step goal',
    sleep: 'Sleep goal (hh:mm)',
  };
  return (
    <View style={f.s.record}>
      {Object.keys(values).map(key => (
        <React.Fragment key={key}>
          {key === 'height' || key === 'weight' || key === 'sleep' ? (
            <View style={f.s.field}>
              <Text style={f.s.caption}>{labels[key]}</Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Select ${
                  key === 'sleep' ? 'sleep goal' : key
                }`}
                disabled={disabled}
                onPress={() => setPicker(key)}
                style={[f.s.input, disabled && f.s.dim]}
              >
                <Text style={f.s.value}>
                  {values[key]
                    ? key === 'sleep'
                      ? `${String(
                          Math.floor(Number(values.sleep) / 60),
                        ).padStart(2, '0')}:${String(
                          Number(values.sleep) % 60,
                        ).padStart(2, '0')}`
                      : `${values[key]} ${key === 'height' ? 'cm' : 'kg'}`
                    : 'Select'}
                </Text>
              </Pressable>
            </View>
          ) : (
            f.field(
              labels[key],
              values[key],
              value =>
                setValues(previous => ({
                  ...previous,
                  [key]: value,
                })),
              true,
            )
          )}
        </React.Fragment>
      ))}
      {picker && (
        <WheelPicker
          duration={picker === 'sleep'}
          title={
            picker === 'sleep'
              ? 'Sleep goal'
              : picker === 'height'
              ? 'Height'
              : 'Weight'
          }
          colors={colors}
          columns={
            picker === 'sleep'
              ? [
                  {
                    label: 'Hours',
                    min: 1,
                    max: 24,
                    value: Math.floor(Number(values.sleep || 480) / 60),
                    pad: true,
                  },
                  {
                    label: 'Minutes',
                    min: 0,
                    max: 59,
                    value: Number(values.sleep || 480) % 60,
                    pad: true,
                  },
                ]
              : [
                  {
                    label: picker === 'height' ? 'cm' : 'kg',
                    min: picker === 'height' ? 30 : 10,
                    max: 250,
                    value: Number(
                      values[picker] || (picker === 'height' ? 170 : 70),
                    ),
                  },
                ]
          }
          close={() => setPicker(undefined)}
          confirm={selected => {
            const value =
              picker === 'sleep'
                ? Math.min(1440, selected[0] * 60 + selected[1])
                : selected[0];
            setValues(previous => ({
              ...previous,
              [picker]: String(value),
            }));
            setPicker(undefined);
          }}
        />
      )}
      <Text style={f.s.caption}>Sex used by the band algorithm</Text>
      <View style={f.s.tabs}>
        {['Female', 'Male'].map(option => (
          <Pressable
            accessibilityRole="button"
            accessibilityState={{
              selected: sex === option,
            }}
            disabled={disabled}
            key={option}
            onPress={() => setSex(option)}
            style={[f.s.tab, sex === option && f.s.selected]}
          >
            <Text style={f.s.buttonText}>{option}</Text>
          </Pressable>
        ))}
      </View>
      {f.save('Save profile and goals', async () => {
        if (!sex || Object.values(values).some(value => !/^\d+$/.test(value)))
          throw new Error(
            'Fill in every field and select the sex used by the band.',
          );
        await save({
          ...Object.fromEntries(
            Object.entries(values).map(([key, value]) => [key, Number(value)]),
          ),
          male: sex === 'Male',
        });
      })}
    </View>
  );
}
const customSensorLabels: readonly [string, string][] = [
  ['heart', 'Auto heart rate'],
  ['bp', 'Auto blood pressure'],
  ['hrv', 'Auto HRV'],
  ['temperature', 'Auto temperature'],
  ['stress', 'Auto stress'],
  ['glucose', 'Auto blood glucose'],
  ['bloodComponents', 'Auto blood components'],
];

function BandAutoDetect({
  customAuto,
  spo2Auto,
  colors,
  disabled,
  onToggleCustom,
  onToggleSpo2,
  status,
}: {
  customAuto?: DeviceRecord;
  status?: { message: string; error?: boolean };
  spo2Auto?: DeviceRecord;
  colors: Palette;
  disabled: boolean;
  onToggleCustom: (key: string, enabled: boolean) => void;
  onToggleSpo2: (
    enabled: boolean,
    schedule: {
      startHour: number;
      startMinute: number;
      endHour: number;
      endMinute: number;
    },
  ) => void;
}) {
  const f = useForm(colors, disabled);
  const supportedCustom = customSensorLabels.filter(([key]) => {
    const entry = customAuto?.[key] as DeviceRecord | undefined;
    return entry?.supported === true;
  });
  const spo2Supported = spo2Auto?.supported === true;
  const startHour = Number(spo2Auto?.startHour ?? 0);
  const startMinute = Number(spo2Auto?.startMinute ?? 0);
  const endHour = Number(spo2Auto?.endHour ?? 23);
  const endMinute = Number(spo2Auto?.endMinute ?? 59);
  const pad = (n: number) => String(n).padStart(2, '0');
  return (
    <View style={f.s.card} testID="band-auto-detect-card">
      <Text style={f.s.title}>Band sensor auto-detect</Text>
      <Text style={f.s.caption}>
        Runs directly on your band even when your phone is locked or away, and
        saves preferences locally.
      </Text>
      {!supportedCustom.length && !spo2Supported && (
        <Text style={f.s.caption}>
          Monitoring options have not been reported. Pull down to refresh.
        </Text>
      )}
      {supportedCustom.map(([key, label]) => {
        const entry = customAuto?.[key] as DeviceRecord;
        return (
          <View key={key} style={f.s.record}>
            <SlideSwitch
              label={label}
              value={entry.enabled === true}
              colors={colors}
              disabled={disabled || entry.available === false}
              onChange={next => onToggleCustom(key, next)}
            />
            {entry.available === false && (
              <Text style={f.s.caption}>
                Last confirmed setting. Refresh to verify availability.
              </Text>
            )}
          </View>
        );
      })}
      {spo2Supported && (
        <View style={f.s.record}>
          <SlideSwitch
            label="Auto blood oxygen (SpO₂)"
            value={spo2Auto?.enabled === true}
            disabled={disabled || spo2Auto?.available === false}
            colors={colors}
            onChange={next =>
              onToggleSpo2(next, { startHour, startMinute, endHour, endMinute })
            }
          />
          {spo2Auto?.available === false && (
            <Text style={f.s.caption}>
              Last confirmed setting. Refresh to verify availability.
            </Text>
          )}
          <Text style={f.s.caption}>
            Schedule: {pad(startHour)}:{pad(startMinute)}–{pad(endHour)}:
            {pad(endMinute)}
          </Text>
        </View>
      )}
      {!!status && (
        <Text
          accessibilityRole={status.error ? 'alert' : undefined}
          accessibilityLiveRegion="polite"
          style={status.error ? f.s.note : f.s.caption}
        >
          {status.message}
        </Text>
      )}
    </View>
  );
}

function Monitoring({ item, colors, disabled, save }: FormProps) {
  const f = useForm(colors, disabled);
  const [enabled, setEnabled] = useState(Boolean(item.switchOpen));
  const [interval, setInterval] = useState(String(item.measureInterval ?? ''));
  const [low, setLow] = useState(item.lowOxygenAlertSwitch === 1);
  useEffect(() => {
    setEnabled(Boolean(item.switchOpen));
    setInterval(String(item.measureInterval ?? ''));
    setLow(item.lowOxygenAlertSwitch === 1);
  }, [item.switchOpen, item.measureInterval, item.lowOxygenAlertSwitch]);
  return (
    <View style={f.s.record}>
      <Text style={f.s.title}>{friendly(item.funType)}</Text>
      {f.toggle(`${friendly(item.funType)} monitoring`, enabled, setEnabled)}
      <Text style={f.s.caption}>
        Window: {clock(Number(item.currentStartMinute ?? 0))}–
        {clock(Number(item.currentEndMinute ?? 0))}
      </Text>
      {item.intervalModify === true ? (
        f.field(
          `Interval minutes for ${friendly(item.funType)}`,
          interval,
          setInterval,
          true,
        )
      ) : (
        <Text style={f.s.caption}>
          Band interval: {String(item.measureInterval ?? '—')} minutes
        </Text>
      )}
      {Number(item.lowOxygenAlertSwitch) >= 0 &&
        f.toggle('Low oxygen alert', low, setLow)}
      {f.save(
        `Save ${friendly(item.funType).toLowerCase()} monitoring`,
        async () => {
          const options: DeviceRecord = {
            kind: item.funType,
            enabled,
          };
          if (item.intervalModify === true) {
            if (!/^\d+$/.test(interval))
              throw new Error('Enter a whole number of minutes.');
            options.interval = Number(interval);
          }
          if (Number(item.lowOxygenAlertSwitch) >= 0)
            options.lowOxygenAlert = low;
          await save(options);
        },
      )}
    </View>
  );
}
function Reminder({ item, colors, disabled, save }: FormProps) {
  const f = useForm(colors, disabled);
  const initial = (key: string) => {
    const t = item[key] as DeviceRecord;
    return clock(Number(t?.hour ?? 0) * 60 + Number(t?.minute ?? 0));
  };
  const [enabled, setEnabled] = useState(Boolean(item.status));
  const [start, setStart] = useState(initial('startTime'));
  const [end, setEnd] = useState(initial('endTime'));
  const [interval, setInterval] = useState(String(item.interval ?? 60));
  const savedStart = initial('startTime'),
    savedEnd = initial('endTime');
  useEffect(() => {
    setEnabled(Boolean(item.status));
    setStart(savedStart);
    setEnd(savedEnd);
    setInterval(String(item.interval ?? 60));
  }, [item.status, item.interval, savedStart, savedEnd]);
  return (
    <View style={f.s.record}>
      <Text style={f.s.title}>{friendly(item.remindType)}</Text>
      {f.toggle(`${friendly(item.remindType)} reminder`, enabled, setEnabled)}
      {f.field('Start time (HH:MM)', start, setStart)}
      {f.field('End time (HH:MM)', end, setEnd)}
      {f.field('Reminder interval minutes', interval, setInterval, true)}
      {f.save(
        `Save ${friendly(item.remindType).toLowerCase()} reminder`,
        async () => {
          if (!/^\d+$/.test(interval))
            throw new Error('Enter a whole number of minutes.');
          await save({
            kind: item.remindType,
            enabled,
            start: parseClock(start),
            end: parseClock(end),
            interval: Number(interval),
          });
        },
      )}
    </View>
  );
}
function HeartAlert({ item, colors, disabled, save }: FormProps) {
  const f = useForm(colors, disabled);
  const [enabled, setEnabled] = useState(Boolean(item.open));
  const [high, setHigh] = useState(String(item.heartHigh ?? 120));
  const [low, setLow] = useState(String(item.heartLow ?? 40));
  useEffect(() => {
    setEnabled(Boolean(item.open));
    setHigh(String(item.heartHigh ?? 120));
    setLow(String(item.heartLow ?? 40));
  }, [item.open, item.heartHigh, item.heartLow]);
  return (
    <View style={f.s.record}>
      {f.toggle('Heart-rate alerts', enabled, setEnabled)}
      {f.field('High heart rate (bpm)', high, setHigh, true)}
      {f.field('Low heart rate (bpm)', low, setLow, true)}
      {f.save('Save heart-rate alerts', async () => {
        if (!/^\d+$/.test(high) || !/^\d+$/.test(low))
          throw new Error('Enter whole-number heart-rate limits.');
        await save({
          enabled,
          high: Number(high),
          low: Number(low),
        });
      })}
    </View>
  );
}
const styles = (c: Palette) =>
  StyleSheet.create({
    section: {
      gap: 14,
    },
    heading: {
      fontSize: 21,
      fontWeight: '600',
      color: c.text,
    },
    tabs: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
    },
    tab: {
      padding: 10,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.secondary,
    },
    selected: {
      borderColor: c.accent,
      backgroundColor: c.surface,
    },
    card: {
      borderRadius: 28,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
      backgroundImage: c.glassSheen,
      padding: 24,
      gap: 14,
      elevation: 2,
    },
    ecgLink: { minHeight: 76, paddingTop: 18 },
    metricSection: {
      gap: 10,
      paddingTop: 18,
      borderTopWidth: 1,
      borderTopColor: c.divider,
    },
    metricDot: {
      width: 10,
      height: 10,
      borderRadius: 5,
    },
    title: {
      fontSize: 17,
      fontWeight: '600',
      color: c.text,
    },
    muted: {
      fontSize: 13,
      color: c.muted,
      lineHeight: 21,
      flexShrink: 1,
    },
    caption: {
      fontSize: 12,
      color: c.caption,
      lineHeight: 18,
    },
    note: {
      fontSize: 13,
      color: c.accent,
      lineHeight: 21,
    },
    value: {
      fontSize: 16,
      fontWeight: '600',
      color: c.text,
      flexShrink: 1,
    },
    row: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      gap: 12,
    },
    button: {
      padding: 13,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: c.secondaryBorder,
      backgroundColor: c.secondary,
      alignItems: 'center',
    },
    buttonText: {
      fontSize: 13,
      fontWeight: '600',
      color: c.secondaryText,
    },
    dim: {
      opacity: 0.4,
    },
    record: {
      borderTopWidth: 1,
      borderTopColor: c.divider,
      paddingTop: 14,
      gap: 9,
    },
    field: {
      gap: 5,
    },
    input: {
      borderWidth: 1,
      borderColor: c.inputBorder,
      borderRadius: 12,
      padding: 10,
      color: c.text,
      backgroundColor: c.inset,
    },
    toggleTrack: {
      width: 48,
      height: 28,
      borderRadius: 14,
      padding: 3,
      justifyContent: 'center',
      backgroundColor: c.inactive,
    },
    toggleTrackOn: {
      backgroundColor: c.action,
    },
    toggleThumb: {
      width: 22,
      height: 22,
      borderRadius: 11,
      backgroundColor: '#FFFFFF',
      elevation: 2,
    },
    renameRowCard: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    renameRowCopy: {
      flex: 1,
      gap: 4,
    },
    renameChevron: {
      fontSize: 24,
      color: c.caption,
      paddingLeft: 8,
    },
    modalBackdrop: {
      flex: 1,
      backgroundColor: 'rgba(0, 0, 0, 0.55)',
      justifyContent: 'center',
      padding: 20,
    },
    modalCard: {
      width: '100%',
    },
  });
