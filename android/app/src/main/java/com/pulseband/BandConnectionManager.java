package com.pulseband;

import android.Manifest;
import android.bluetooth.*;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageManager;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.*;
import android.provider.Settings;
import android.telephony.TelephonyManager;
import com.facebook.react.bridge.*;
import com.facebook.react.modules.core.DeviceEventManagerModule;
import com.inuker.bluetooth.library.Code;
import com.inuker.bluetooth.library.Constants;
import com.inuker.bluetooth.library.search.SearchResult;
import com.inuker.bluetooth.library.search.response.SearchResponse;
import com.veepoo.protocol.VPOperateManager;
import com.veepoo.protocol.listener.base.IABleConnectStatusListener;
import com.veepoo.protocol.listener.data.*;
import com.veepoo.protocol.model.datas.*;
import com.veepoo.protocol.model.enums.EPwdStatus;
import com.veepoo.protocol.model.enums.ESocailMsg;
import com.veepoo.protocol.model.settings.ReadSleepSetting;
import java.util.LinkedHashMap;
import java.util.Locale;
import org.json.JSONArray;
import org.json.JSONObject;

/** All state and SDK access is confined to the main looper. One command at a time. */
final class BandConnectionManager {
  private final Handler handler = new Handler(Looper.getMainLooper());
  private VPOperateManager sdk;
  private com.inuker.bluetooth.library.BluetoothClient transport;
  private static boolean initialized;
  private boolean ready, scanning, measuring;
  private String address;
  private String selectedAddress;
  private String releasingAddress;
  private int generation, operation;
  private boolean stopping;
  private boolean disconnecting;
  private boolean connectionInProgress;
  private String connectionPhase = "connecting";
  private int sleepHistoryDays = 3;
  private Promise pending;
  private Runnable timeout;
  private IABleConnectStatusListener connectionListener;
  private final BandFeatures features;
  private final BandPreferences preferences;
  private final WellnessOutbox wellnessOutbox;
  private final RawUploadQueue rawUploads;
  private final java.util.concurrent.ExecutorService healthStorage =
      java.util.concurrent.Executors.newSingleThreadExecutor();
  private PwdData authenticatedData;
  private boolean wearDiagnosticActive;
  private boolean functionReady;
  private BroadcastReceiver phoneReceiver;

  private static BandConnectionManager instance;
  private final Context context;
  private java.lang.ref.WeakReference<ReactApplicationContext> bridge = new java.lang.ref.WeakReference<>(null);
  private boolean foreground, workoutActive, userStartedWorkout, workoutHeartActive, retriesPaused, explicitStop;
  private int workoutLatestHr, workoutBaselineSteps = -1, workoutLatestSteps;
  private double workoutBaselineDistKm = -1, workoutLatestDistM, workoutBaselineKcal = -1, workoutLatestKcal;
  private long workoutStartedAtMs, workoutPausedAtMs, workoutPausedTotalMs, lastSportPacketMs;
  private String workoutLastRunState = "IDLE";
  private int workoutPollTick;
  private int workoutSessionId, workoutCounterRequest;
  private int workoutTelemetryRequest;
  private boolean legacyWorkoutSession;
  private WorkoutTelemetryPolicy.ReadProbe workoutReadProbe = new WorkoutTelemetryPolicy.ReadProbe();
  private long workoutMetricAt, workoutMovementAt, workoutHeartAt, workoutEmittedAt;
  private int workoutHeartAttempts;
  private long workoutHeartStartedAt;
  private long workoutManualHeartAt;
  private int workoutHeartTicket;
  private WorkoutTelemetryPolicy.Counter dailyWorkoutSteps = new WorkoutTelemetryPolicy.Counter();
  private WorkoutTelemetryPolicy.Counter directWorkoutSteps = new WorkoutTelemetryPolicy.Counter();
  private WorkoutTelemetryPolicy.AmountCounter counterWorkoutEnergy = new WorkoutTelemetryPolicy.AmountCounter();
  private WorkoutTelemetryPolicy.AmountCounter reportedWorkoutEnergy = new WorkoutTelemetryPolicy.AmountCounter();
  private long directWorkoutMetricAt;
  private boolean workoutEnergyFromDaily;
  private boolean workoutCountersAreSessionTotals;
  private final Runnable workoutTelemetryPoll = this::pollWorkoutTelemetry;
  private LocationManager workoutLocationManager;
  private LocationListener workoutLocationListener;
  private int retryAttempt;
  private Runnable retry;
  private BandConnectionService service;
  private boolean serviceRequested;
  private final WidgetRefreshPolicy widgetRefresh = new WidgetRefreshPolicy();
  private Runnable widgetTimeout;
  private boolean widgetConnection, widgetOriginalStop;
  private String widgetAddress;

  private void completeWidgetRefresh(int request, String message, boolean restoreStop) {
    if (!widgetRefresh.finish(request)) return;
    android.util.Log.i("PulseBand", "Widget refresh finished: " + message);
    if (widgetTimeout != null) handler.removeCallbacks(widgetTimeout);
    widgetTimeout = null;
    if (widgetConnection && restoreStop) explicitStop = widgetOriginalStop;
    widgetConnection = false;
    PulseBandWidget.showRefreshStatus(context, message);
    updateBackgroundPolicy();
  }

  private void refreshWidgetSteps() {
    if (!widgetRefresh.start(SystemClock.elapsedRealtime())) { updateBackgroundPolicy(); return; }
    final int request = widgetRefresh.ticket();
    android.util.Log.i("PulseBand", "Widget step refresh requested");
    widgetAddress = preferences.address();
    widgetOriginalStop = explicitStop;
    widgetConnection = false;
    if (!hasAccount() || widgetAddress == null) {
      completeWidgetRefresh(request, "Open the app to connect your band", true);
      return;
    }
    if (!bluetoothEnabled()) {
      completeWidgetRefresh(request, "Check Bluetooth and Nearby devices permission", true);
      return;
    }
    if (pending != null || sendingAlert || stopping || disconnecting || scanning || measuring
        || features.isMeasuring() || workoutActive || !transfers.isEmpty()) {
      completeWidgetRefresh(request, "Band busy · tap refresh after it finishes", true);
      return;
    }
    widgetTimeout = () -> completeWidgetRefresh(request, "No response · tap refresh to try again", true);
    handler.postDelayed(widgetTimeout, WidgetRefreshPolicy.TIMEOUT_MS);
    PulseBandWidget.showRefreshStatus(context, "Updating steps…");
    if (ready) { readWidgetSteps(request); return; }
    // A user tap can make one connection attempt, without enabling auto-reconnect.
    widgetConnection = true;
    try {
      connect(widgetAddress, preferences.password(), new PromiseImpl(
          args -> handler.post(() -> readWidgetSteps(request)),
          args -> handler.post(() -> completeWidgetRefresh(request, "Could not connect · keep your band nearby", true))));
    } catch (Exception unavailable) {
      completeWidgetRefresh(request, "Open the app to reconnect your band", true);
    }
  }

  private void readWidgetSteps(int request) {
    if (!widgetRefresh.current(request)) return;
    if (!ready || !String.valueOf(widgetAddress).equals(address)) {
      completeWidgetRefresh(request, "Band disconnected · tap to try again", true);
      return;
    }
    final String mac = widgetAddress;
    readActivity(new PromiseImpl(args -> handler.post(() -> {
      if (!widgetRefresh.current(request)) return;
      if (args.length == 0 || !(args[0] instanceof ReadableMap)) {
        completeWidgetRefresh(request, "No step reading returned · try again", true);
        return;
      }
      JSONObject value = new JSONObject(((ReadableMap) args[0]).toHashMap());
      healthStorage.execute(() -> {
        try {
          preferences.saveWidgetActivity(mac, value);
          handler.post(() -> completeWidgetRefresh(request, "Steps updated · " + new java.text.SimpleDateFormat("HH:mm", Locale.getDefault()).format(new java.util.Date()), true));
        } catch (Exception unavailable) {
          handler.post(() -> completeWidgetRefresh(request, "Could not save steps · try again", true));
        }
      });
    }), args -> handler.post(() -> completeWidgetRefresh(request, "Could not refresh · keep your band nearby", true))));
  }
  private long connectedAt;
  private int nextTransfer;
  private final BandSyncLease transfers = new BandSyncLease();
  private final Runnable transferExpiry = this::expireTransfers;

  private void expireTransfers() {
    if (transfers.isEmpty()) return;
    long remaining = transfers.remaining(SystemClock.elapsedRealtime());
    if (remaining < 0) return;
    if (remaining > 0) {
      handler.postDelayed(transferExpiry, remaining);
      return;
    }
    transfers.clear();
    android.util.Log.w("PulseBand", "Sync protection expired");
    WritableMap event = Arguments.createMap();
    event.putString("message", "Sync paused in the background. Saved readings were kept.");
    emit("syncInterrupted", event);
    if (pending != null && !connectionInProgress && !features.isMeasuring() && !workoutActive) {
      fail("SYNC_TIMEOUT", "Sync stopped responding. Saved readings were kept.");
      reset("Sync interrupted");
    }
    updateBackgroundPolicy();
  }

  private void syncProgress() {
    if (transfers.isEmpty()) return;
    transfers.progress(SystemClock.elapsedRealtime());
    handler.removeCallbacks(transferExpiry);
    long remaining = transfers.remaining(SystemClock.elapsedRealtime());
    if (remaining >= 0) handler.postDelayed(transferExpiry, remaining);
  }

  void beginBackgroundTransfer(Promise promise) {
    handler.post(() -> {
      if (!ready) { promise.resolve(null); return; }
      int token = ++nextTransfer;
      transfers.setForeground(foreground, SystemClock.elapsedRealtime());
      transfers.add(token, SystemClock.elapsedRealtime());
      syncProgress();
      // Start while visible, before screen lock can restrict service creation.
      updateBackgroundPolicy();
      android.util.Log.i("PulseBand", "Sync protection begun: service=" + serviceRequested);
      promise.resolve(token);
    });
  }

  void endBackgroundTransfer(double token, Promise promise) {
    handler.post(() -> {
      transfers.remove((int) token);
      if (transfers.isEmpty()) handler.removeCallbacks(transferExpiry);
      updateBackgroundPolicy();
      if (transfers.isEmpty()) android.util.Log.i("PulseBand", "Sync protection completed");
      promise.resolve(null);
    });
  }
  private final java.util.ArrayDeque<java.util.function.Consumer<java.util.function.IntConsumer>> alerts = new java.util.ArrayDeque<>();
  private boolean sendingAlert;
  private Runnable alertTimeout;

  private void queueAlert(java.util.function.Consumer<java.util.function.IntConsumer> alert) {
    if (!ready || !preferences.callAlerts()) return;
    if (alerts.size() >= 4) alerts.removeFirst();
    alerts.addLast(alert);
    drainAlerts();
  }

  private void drainAlerts() {
    if (!ready || !preferences.callAlerts() || pending != null || measuring || stopping || disconnecting || sendingAlert || alerts.isEmpty()) return;
    sendingAlert = true;
    int token = generation;
    Runnable deadline = () -> {
      if (token == generation && sendingAlert) reset("Alert write timed out");
    };
    alertTimeout = deadline;
    handler.postDelayed(deadline, 8000);
    try {
      alerts.removeFirst().accept(code -> handler.post(() -> {
        if (token != generation || alertTimeout != deadline) return;
        handler.removeCallbacks(deadline);
        alertTimeout = null;
        sendingAlert = false;
        drainAlerts();
      }));
    } catch (RuntimeException failed) {
      handler.removeCallbacks(deadline);
      alertTimeout = null;
      sendingAlert = false;
      drainAlerts();
    }
  }
  private String workoutSport;
  private final Runnable workoutExpiry = this::expireWorkout;
  private void expireWorkout() {
    workoutActive = false;
    workoutSport = null;
    preferences.saveBackgroundWorkout(null);
    updateBackgroundPolicy();
  }

  private void armWorkoutExpiry() {
    handler.removeCallbacks(workoutExpiry);
    if (workoutActive && workoutSport != null) {
      handler.postDelayed(workoutExpiry, Math.max(0, preferences.backgroundWorkoutUntil() - System.currentTimeMillis()));
    }
  }

  private Promise silentPromise() {
    return new PromiseImpl(args -> {}, args -> {});
  }

  private boolean hasAccount() {
    try {
      String account = preferences.readAccount();
      return account != null && !new JSONObject(account).optString("token").isEmpty();
    } catch (Exception unavailable) {
      return false;
    }
  }

  private boolean wantsBackground() {
    return hasAccount() && (widgetRefresh.active() || (!explicitStop
        && (!transfers.isEmpty() || (preferences.autoReconnect()
        && BandConnectionPolicy.retain(preferences.callAlerts(), workoutActive, !foreground && pending != null)))));
  }

  private boolean bluetoothEnabled() {
    try {
      if (Build.VERSION.SDK_INT >= 31 && (context.checkSelfPermission(Manifest.permission.BLUETOOTH_CONNECT) != PackageManager.PERMISSION_GRANTED
          || context.checkSelfPermission(Manifest.permission.BLUETOOTH_SCAN) != PackageManager.PERMISSION_GRANTED)) return false;
      BluetoothManager manager = (BluetoothManager) context.getSystemService(Context.BLUETOOTH_SERVICE);
      return manager != null && manager.getAdapter() != null && manager.getAdapter().isEnabled();
    } catch (SecurityException denied) {
      return false;
    }
  }

  private boolean canReconnect() {
    return !explicitStop && !retriesPaused && hasAccount() && preferences.autoReconnect()
        && BandConnectionPolicy.mayReconnectTo(preferences.address(), selectedAddress) && bluetoothEnabled()
        && (foreground || (serviceRequested && wantsBackground()));
  }

  private void cancelRetry() {
    if (retry != null) handler.removeCallbacks(retry);
    retry = null;
  }

  private void scheduleReconnect() {
    if (!canReconnect() || ready || pending != null || disconnecting || retry != null) return;
    long delay = BandConnectionPolicy.retryDelay(retryAttempt);
    if (delay < 0) {
      retriesPaused = true;
      updateBackgroundPolicy();
      android.util.Log.i("PulseBand", "Reconnect budget exhausted; waiting for presence or app resume");
      return;
    }
    retry = () -> {
      retry = null;
      if (!canReconnect() || ready || pending != null || disconnecting) return;
      retryAttempt++;
      reconnectRememberedBand(silentPromise());
    };
    handler.postDelayed(retry, delay);
  }

  private void resumeConnection() {
    updateBackgroundPolicy();
    scheduleReconnect();
  }

  private void updateBackgroundPolicy() {
    boolean wanted = wantsBackground() && bluetoothEnabled() && !retriesPaused;
    if (wanted && !serviceRequested) {
      serviceRequested = BandConnectionService.start(context);
      if (!serviceRequested) error("Background connection could not start. Open the app to reconnect.");
    } else if (!wanted && serviceRequested) {
      serviceRequested = false;
      context.stopService(new Intent(context, BandConnectionService.class));
    }
    if (!wantsBackground()) BandCompanionSetup.stopObserving(context);
    if (service != null && serviceRequested) service.showState(ready, retriesPaused, workoutActive, preferences.callAlerts());
    if (!foreground && !wanted && pending == null && transfers.isEmpty()) {
      cancelRetry();
      if (ready || address != null) reset("Background connection idle");
    }
  }

  void serviceStarted(BandConnectionService started, boolean widgetRequest) {
    handler.post(() -> {
      service = started;
      serviceRequested = true;
      if (widgetRequest) { refreshWidgetSteps(); return; }
      registerCallReceiver();
      if (!wantsBackground() || retriesPaused) updateBackgroundPolicy();
      else resumeConnection();
    });
  }

  void serviceStopped(BandConnectionService stopped) {
    handler.post(() -> {
      if (service != null && service != stopped) return;
      service = null;
      serviceRequested = false;
      if (!foreground) {
        cancelRetry();
        unregisterCallReceiver();
        if (ready || address != null) reset("Background service stopped");
      }
    });
  }

  void companionAppeared(String mac) {
    handler.post(() -> {
      if (!mac.equalsIgnoreCase(String.valueOf(preferences.address()))) return;
      retriesPaused = false;
      retryAttempt = 0;
      resumeConnection();
    });
  }

  void companionDisappeared(String mac) {
    handler.post(() -> {
      if (!mac.equalsIgnoreCase(String.valueOf(preferences.address())) || ready || foreground) return;
      retriesPaused = true;
      cancelRetry();
      updateBackgroundPolicy();
    });
  }

  void stopFromNotification() {
    handler.post(() -> {
      explicitStop = true;
      if (widgetRefresh.active()) completeWidgetRefresh(widgetRefresh.ticket(), "Connection paused", false);
      workoutActive = false;
      userStartedWorkout = false;
      workoutSport = null;
      preferences.saveBackgroundWorkout(null);
      handler.removeCallbacks(workoutExpiry);
      cancelRetry();
      BandCompanionSetup.stopObserving(context);
      try { preferences.setAutoReconnect(false); } catch (Exception ignored) {}
      stopAllSensorsInternal(
          true,
          () -> {
            reset("Background connection stopped by user");
            updateBackgroundPolicy();
          });
    });
  }

  private void updateWorkout(ReadableMap data, String confirmedControl) {
    if (data == null) return;
    android.util.Log.i(
        "PulseBand",
        "Workout packet (confirmed="
            + confirmedControl
            + ", userStarted="
            + userStartedWorkout
            + "): "
            + data.toString());
    boolean wasActive = workoutActive;
    String state = data.hasKey("runState") ? data.getString("runState") : "";
    String legacy = data.hasKey("oprateStauts") ? data.getString("oprateStauts") : "";
    String device = data.hasKey("deviceStauts") ? data.getString("deviceStauts") : "";
    // The newer measurement read can report NOT_STARTED while the legacy
    // workout engine is recording. Its control state must not end that session.
    if (workoutStartedAtMs > 0 && (workoutActive || userStartedWorkout) && legacyWorkoutSession && confirmedControl == null && data.hasKey("runState")) {
      consumeWorkoutHeart(data, "legacy telemetry report");
      return;
    }
    if (workoutStartedAtMs > 0 && ("FINISHED".equals(state) || "NOT_STARTED".equals(state)))
      consumeWorkoutHeart(data, "final telemetry report");
    if ("RUNNING".equals(state) || "RESUMING".equals(state) || "OPEN_SUCCESS".equals(legacy) || "DEVICE_HAD_START_BEFORE".equals(device)) {
      reportedBandActivity = "Band reports a workout in progress";
      reportedBandActivityAt = System.currentTimeMillis();
      emitBandStatus();
    } else if ("PAUSED".equals(state)) {
      reportedBandActivity = "Band reports a paused workout";
      reportedBandActivityAt = System.currentTimeMillis();
      emitBandStatus();
    } else if ("FINISHED".equals(state) || "CLOSE_SUCCESS".equals(legacy) || "STOP".equals(confirmedControl)) {
      reportedBandActivity = "Workout ended on band";
      reportedBandActivityAt = System.currentTimeMillis();
      emitBandStatus();
    } else if ("NOT_STARTED".equals(state) || "DEVICE_FREE".equals(device)) {
      reportedBandActivity = "No active workout reported by band";
      reportedBandActivityAt = System.currentTimeMillis();
      emitBandStatus();
    }
    boolean explicitStartOrPause =
        "START".equals(confirmedControl)
            || "RESUME".equals(confirmedControl)
            || "PAUSE".equals(confirmedControl);
    if ("STOP".equals(confirmedControl)
        || "FINISHED".equals(state)
        || "CLOSE_SUCCESS".equals(legacy)
        || (data.hasKey("stopped") && data.getBoolean("stopped"))) {
      workoutActive = false;
      userStartedWorkout = false;
    } else if (explicitStartOrPause) {
      workoutActive = true;
      userStartedWorkout = true;
    } else if ("RUNNING".equals(state)
        || "RESUMING".equals(state)
        || "PAUSED".equals(state)
        || "OPEN_SUCCESS".equals(legacy)
        || "DEVICE_HAD_START_BEFORE".equals(device)) {
      if (confirmedControl != null || userStartedWorkout) {
        workoutActive = true;
      } else {
        android.util.Log.i(
            "PulseBand",
            "Ignoring unsolicited band sport active state for background retention.");
      }
    } else if ("NOT_STARTED".equals(state) || "DEVICE_FREE".equals(device)) {
      boolean withinStartGrace =
          userStartedWorkout
              && workoutStartedAtMs > 0
              && SystemClock.elapsedRealtime() - workoutStartedAtMs < 5000;
      if (!withinStartGrace) {
        workoutActive = false;
        userStartedWorkout = false;
      }
    }
    if (confirmedControl == null && userStartedWorkout) {
      lastSportPacketMs = SystemClock.elapsedRealtime();
      emitLiveWorkoutUpdate(data);
    }
    if (wasActive && !workoutActive) {
      handler.removeCallbacks(workoutTelemetryPoll);
      workoutLastRunState = "FINISHED";
      if (workoutHeartActive) {
        workoutHeartActive = false;
        workoutHeartTicket++;
        stopHeartInternal(null, true);
      }
    }
    if (!workoutActive || !wasActive || "START".equals(confirmedControl)) {
      preferences.saveBackgroundWorkout(workoutActive ? workoutSport : null);
      armWorkoutExpiry();
    }
    if (workoutActive && !wasActive) BandCompanionSetup.observeIfAssociated(context);
    updateBackgroundPolicy();
  }

  static synchronized BandConnectionManager get(Context context) {
    if (instance == null) instance = new BandConnectionManager(context.getApplicationContext());
    return instance;
  }

  private BandConnectionManager(Context context) {
    this.context = context;
    features = new BandFeatures(context, handler, this::emit);
    preferences = new BandPreferences(context);
    workoutSport = preferences.backgroundWorkout();
    workoutActive = workoutSport != null;
    userStartedWorkout = workoutActive;
    armWorkoutExpiry();
    wellnessOutbox = new WellnessOutbox(context, preferences);
    rawUploads = new RawUploadQueue(context, preferences);
    IntentFilter filter = new IntentFilter(BluetoothAdapter.ACTION_STATE_CHANGED);
    filter.addAction(BluetoothDevice.ACTION_ACL_DISCONNECTED);
    BroadcastReceiver bluetooth = new BroadcastReceiver() {
      @Override public void onReceive(Context c, Intent intent) {
        handler.post(() -> {
          if (BluetoothDevice.ACTION_ACL_DISCONNECTED.equals(intent.getAction())) {
            BluetoothDevice lost = intent.getParcelableExtra(BluetoothDevice.EXTRA_DEVICE);
            if (lost != null && address != null && lost.getAddress().equalsIgnoreCase(address)) {
              int lostGeneration = generation;
              // Allow Android's GATT state to settle; this is one event-driven check, not polling.
              handler.postDelayed(() -> {
                if (!BandConnectionPolicy.currentDisconnect(lostGeneration, generation, lost.getAddress(), address)) return;
                BluetoothManager manager = (BluetoothManager) context.getSystemService(Context.BLUETOOTH_SERVICE);
                try {
                  if (manager == null || manager.getConnectionState(lost, BluetoothProfile.GATT) != BluetoothProfile.STATE_CONNECTED) reset("Band powered off or moved out of range");
                } catch (SecurityException ignored) { reset("Band connection lost"); }
              }, 500);
            }
            return;
          }
          int state = intent.getIntExtra(BluetoothAdapter.EXTRA_STATE, BluetoothAdapter.ERROR);
          if (state == BluetoothAdapter.STATE_OFF) {
            cancelRetry();
            reset("Bluetooth is off");
            updateBackgroundPolicy();
          } else if (state == BluetoothAdapter.STATE_ON) {
            retryAttempt = 0;
            retriesPaused = false;
            resumeConnection();
          }
        });
      }
    };
    if (Build.VERSION.SDK_INT >= 33) context.registerReceiver(bluetooth, filter, Context.RECEIVER_EXPORTED);
    else context.registerReceiver(bluetooth, filter);
  }

  void attach(ReactApplicationContext context) {
    handler.post(() -> bridge = new java.lang.ref.WeakReference<>(context));
  }

  VPOperateManager diagnosticSdk() {
    return sdk;
  }

  Handler diagnosticHandler() {
    return handler;
  }

  String diagnosticAddress() {
    return address;
  }

  boolean diagnosticReady() {
    return ready;
  }

  int diagnosticGeneration() { return generation; }

  String diagnosticWearCapability() {
    return authenticatedData == null ? "UNKNOWN" : String.valueOf(authenticatedData.getWearDetectFunction());
  }

  boolean acquireWearDiagnostic() {
    if (!ready || pending != null || measuring || stopping || disconnecting || sendingAlert || workoutActive || wearDiagnosticActive) return false;
    wearDiagnosticActive = true;
    return true;
  }

  void releaseWearDiagnostic() { wearDiagnosticActive = false; }

  void detach(ReactApplicationContext context) {
    handler.post(() -> {
      if (bridge.get() != context) return;
      bridge.clear();
      onHostPause();
      // Do not retain a dead React bridge through a transfer's promise.
      if (pending != null) {
        pending.reject("BRIDGE_CLOSED", "The app screen closed; native transfer is finishing.");
        pending = silentPromise();
      }
    });
  }

  private void emit(String type, WritableMap data) {
    if (!data.hasKey("address") && address != null) data.putString("address", address);
    if (type.equals("deviceFeature") && data.hasKey("kind") && "bandActivity".equals(data.getString("kind")) && data.hasKey("data")) {
      ReadableMap report = data.getMap("data");
      if (report != null && report.hasKey("label")) {
        reportedBandActivity = report.getString("label");
        reportedBandActivityAt = System.currentTimeMillis();
        emitBandStatus();
      }
    }
    if (type.equals("deviceFeature") && data.hasKey("kind") && "workout".equals(data.getString("kind")) && data.hasKey("data")) {
      updateWorkout(data.getMap("data"), null);
    }
    ReactApplicationContext current = bridge.get();
    if (current == null || !current.hasActiveReactInstance()) return;
    data.putString("type", type);
    current.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter.class).emit("BandEvent", data);
  }

  private String reportedBandActivity;
  private long reportedBandActivityAt;

  private WritableMap bandStatusSnapshot() {
    WritableMap status = Arguments.createMap();
    status.putBoolean("connected", ready);
    status.putString("address", address);
    status.putInt("generation", generation);
    status.putString("activityLabel", reportedBandActivity);
    status.putDouble("activityAt", reportedBandActivityAt);
    return status;
  }

  private void emitBandStatus() { emit("bandStatus", bandStatusSnapshot()); }

  /** Local snapshot only: no sensor activation or Bluetooth reads. */
  public void getBandStatus(Promise promise) {
    handler.post(() -> promise.resolve(bandStatusSnapshot()));
  }

  /** One optional workout-state read per visible sync; never a recurring poll. */
  public void refreshBandStatus(Promise promise) {
    enqueueBle(promise, () -> {
      if (!features.canReadActivityState() || userStartedWorkout || workoutActive) {
        promise.resolve(bandStatusSnapshot());
        handler.post(this::drainBleQueue);
        return;
      }
      if (!begin(promise, true, 4000)) return;
      final int token = generation, request = operation;
      // An unsupported status read must not tear down an otherwise working band.
      handler.removeCallbacks(timeout);
      timeout = () -> { if (token == generation && request == operation && pending != null) finish(bandStatusSnapshot()); };
      handler.postDelayed(timeout, 4000);
      try {
        sdk.readSportModelState(code -> handler.post(() -> {
          if (token == generation && request == operation && pending != null && code != Code.REQUEST_SUCCESS)
            finish(bandStatusSnapshot());
        }), new ISportModelStateListener() {
          private void report(SportModelStateData data) {
            handler.post(() -> {
              if (token != generation || !ready) return;
              WritableMap detail = Arguments.createMap();
              if (data != null) {
                if (data.getDeviceStauts() != null) detail.putString("deviceStauts", data.getDeviceStauts().name());
                if (data.getOprateStauts() != null) detail.putString("oprateStauts", data.getOprateStauts().name());
              } else detail.putString("oprateStauts", "CLOSE_SUCCESS");
              WritableMap event = Arguments.createMap();
              event.putString("kind", "workout");
              event.putMap("data", detail);
              emit("deviceFeature", event);
              if (request == operation && pending != null) finish(bandStatusSnapshot());
            });
          }
          @Override public void onSportModelStateChange(SportModelStateData data) { report(data); }
          @Override public void onSportStopped() { report(null); }
        });
      } catch (Exception | LinkageError unsupported) { finish(bandStatusSnapshot()); }
    });
  }

  private void emitRawEvent(String eventName, WritableMap data) {
    ReactApplicationContext current = bridge.get();
    if (current == null || !current.hasActiveReactInstance()) return;
    current.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter.class).emit(eventName, data);
  }

  private static double readNum(ReadableMap m, String key) {
    if (m == null || !m.hasKey(key) || m.getType(key) != ReadableType.Number) return -1;
    double v = m.getDouble(key);
    return Double.isFinite(v) && v >= 0 && v != 65535 && v != 0xffffffffL ? v : -1;
  }

  private void emitLiveWorkoutUpdate(ReadableMap sportData) {
    if (!userStartedWorkout && sportData == null) return;
    WritableMap out = Arguments.createMap();
    out.putString("address", address);
    if (sportData != null && (readNum(sportData, "heartRate") >= 0 || readNum(sportData, "distance") >= 0
        || readNum(sportData, "stepCount") >= 0 || readNum(sportData, "calories") >= 0)) {
      workoutMetricAt = System.currentTimeMillis();
      if (readNum(sportData, "distance") >= 0 || readNum(sportData, "stepCount") >= 0 || readNum(sportData, "calories") >= 0)
        directWorkoutMetricAt = workoutMetricAt;
      if (readNum(sportData, "heartRate") >= 25 && readNum(sportData, "heartRate") <= 240) {
        if (workoutHeartAt == 0) android.util.Log.i("PulseBand", "Workout heart sample received: sport report");
        workoutLatestHr = (int) readNum(sportData, "heartRate");
      }
      if (readNum(sportData, "distance") >= 0) workoutLatestDistM = readNum(sportData, "distance");
      if (readNum(sportData, "stepCount") >= 0) workoutLatestSteps = Math.max(workoutLatestSteps,
          (int) directWorkoutSteps.update((long) readNum(sportData, "stepCount")));
      if (readNum(sportData, "calories") >= 0) {
        workoutLatestKcal = Math.max(workoutLatestKcal, reportedWorkoutEnergy.update(readNum(sportData, "calories") / 1000));
        workoutEnergyFromDaily = false;
      }
      if (readNum(sportData, "stepCount") >= 0) workoutMovementAt = workoutMetricAt;
      if (readNum(sportData, "heartRate") >= 25 && readNum(sportData, "heartRate") <= 240) workoutHeartAt = workoutMetricAt;
    }
    out.putDouble("measuredAt", workoutMetricAt);
    out.putDouble("movementMeasuredAt", workoutMovementAt);
    out.putDouble("heartMeasuredAt", workoutHeartAt);
    out.putBoolean("clockOnly", workoutMetricAt <= workoutEmittedAt);
    workoutEmittedAt = workoutMetricAt;
    if (workoutSport != null) out.putString("sportType", workoutSport);
    String runState =
        sportData != null && sportData.hasKey("runState")
            ? sportData.getString("runState")
            : workoutLastRunState;
    if (runState != null && !runState.isEmpty()) {
      workoutLastRunState = runState;
      out.putString("runState", runState);
    }
    double dur = readNum(sportData, "sportDuration");
    if (dur < 0) dur = readNum(sportData, "sportTime");
    if (dur <= 0 && workoutStartedAtMs > 0) {
      long nowMs = SystemClock.elapsedRealtime();
      long pausedMs = workoutPausedTotalMs + (workoutPausedAtMs > 0 ? Math.max(0, nowMs - workoutPausedAtMs) : 0);
      dur = Math.max(0, (nowMs - workoutStartedAtMs - pausedMs) / 1000.0);
    }
    if (dur >= 0) out.putDouble("durationSeconds", dur);

    double steps = workoutLatestSteps;
    boolean footSport = WorkoutTelemetryPolicy.isFootSport(workoutSport);
    if (steps >= 0 && (sportData != null || footSport)) out.putInt("steps", (int) Math.round(steps));

    double dist = readNum(sportData, "distance");
    if (dist < 0 && workoutLatestDistM >= 0) dist = workoutLatestDistM;
    if (dist >= 0 && (sportData != null || footSport || workoutCountersAreSessionTotals)) out.putDouble("distanceMeters", dist);

    double kcal = workoutLatestKcal;
    if (kcal >= 0) out.putDouble("calories", kcal);
    out.putString("energySource", workoutEnergyFromDaily ? "daily_counter_change" : "workout");

    double pace = readNum(sportData, "pace");
    double speedMh = readNum(sportData, "speed");
    double speedKmh = speedMh >= 0 ? speedMh / 1000.0 : (pace > 0 ? 3600.0 / pace : -1);
    if (speedKmh >= 0) out.putDouble("speedKmh", speedKmh);
    if (pace > 0) out.putDouble("pace", pace);

    double hr = readNum(sportData, "heartRate");
    int bpm = (hr >= 25 && hr <= 240) ? (int) Math.round(hr) : workoutLatestHr;
    if (bpm > 0 && bpm <= 240) out.putInt("heartRateBpm", bpm);

    if (sportData != null && sportData.hasKey("gpsSignal")) {
      out.putString("gpsSignal", String.valueOf(sportData.getString("gpsSignal")));
    }
    emitRawEvent("VeepooLiveWorkoutUpdate", out);
  }

  private void consumeWorkoutHeart(ReadableMap data, String source) {
    if (!workoutActive && !userStartedWorkout) return;
    double bpm = readNum(data, "heartRate");
    if (bpm < 25 || bpm > 240) return;
    WritableMap reading = Arguments.createMap();
    reading.putDouble("heartRate", bpm);
    android.util.Log.i("PulseBand", "Workout telemetry heart accepted: source=" + source);
    emitLiveWorkoutUpdate(reading);
  }

  /** Measurement support is independent of which start/stop protocol the band uses. */
  private void readWorkoutTelemetry() {
    if (!begin(silentPromise(), true, 4000)) return;
    final int token = generation, sessionId = workoutSessionId, request = operation;
    handler.removeCallbacks(timeout);
    timeout = () -> {
      if (token == generation && sessionId == workoutSessionId && request == operation && pending != null) {
        workoutReadProbe.miss();
        android.util.Log.i("PulseBand", "Workout telemetry read: no reply; bounded probe");
        finish(null);
      }
    };
    handler.postDelayed(timeout, 4000);
    try {
      sdk.readSportControlInfo(code -> handler.post(() -> {
        if (token == generation && sessionId == workoutSessionId && request == operation
            && pending != null && code != Code.REQUEST_SUCCESS) {
          workoutReadProbe.miss();
          finish(null);
        }
      }), com.veepoo.protocol.model.enums.ESportType.valueOf(workoutSport), new ISportControlOptListener() {
        @Override public void onSportControlOptFail() {
          handler.post(() -> {
            if (token == generation && sessionId == workoutSessionId && request == operation && pending != null) {
              workoutReadProbe.miss();
              finish(null);
            }
          });
        }
        @Override public void onSportControlOptSuccess() { /* ACK is not a sensor reading. */ }
        @Override public void onSportControlDataChange(SportControlDataInfo data) {
          handler.post(() -> {
            if (token != generation || sessionId != workoutSessionId || workoutStartedAtMs == 0 || (!workoutActive && !userStartedWorkout)
                || request < workoutTelemetryRequest || data == null) return;
            workoutTelemetryRequest = request;
            workoutReadProbe.reply();
            boolean valid = data.getHeartRate() >= 25 && data.getHeartRate() <= 240;
            android.util.Log.i("PulseBand", "Workout telemetry reply: heart=" + (valid ? "valid" : "unavailable")
                + " control=" + (legacyWorkoutSession ? "legacy" : "modern"));
            WritableMap reading = BandFeatures.snapshot(data);
            if (legacyWorkoutSession) consumeWorkoutHeart(reading, "measurement read");
            else {
              reading.putString("runState", workoutLastRunState);
              emitLiveWorkoutUpdate(reading);
            }
            if (request == operation && pending != null) finish(null);
          });
        }
      });
    } catch (Exception | LinkageError unavailable) {
      if (token == generation && sessionId == workoutSessionId && request == operation && pending != null) {
        workoutReadProbe.miss();
        finish(null);
      }
    }
  }

  private void startWorkoutSessionTelemetry(String control) {
    if ("START".equals(control)) {
      legacyWorkoutSession = !features.supportsSportStatus();
      workoutReadProbe = new WorkoutTelemetryPolicy.ReadProbe();
      workoutTelemetryRequest = 0;
      workoutStartedAtMs = SystemClock.elapsedRealtime();
      workoutPausedAtMs = 0;
      workoutPausedTotalMs = 0;
      workoutLatestHr = 0;
      workoutBaselineSteps = -1;
      workoutLatestSteps = 0;
      dailyWorkoutSteps = new WorkoutTelemetryPolicy.Counter();
      directWorkoutSteps = new WorkoutTelemetryPolicy.Counter();
      workoutBaselineDistKm = -1;
      workoutLatestDistM = -1;
      workoutBaselineKcal = -1;
      workoutLatestKcal = 0;
      counterWorkoutEnergy = new WorkoutTelemetryPolicy.AmountCounter();
      reportedWorkoutEnergy = new WorkoutTelemetryPolicy.AmountCounter();
      workoutMetricAt = workoutMovementAt = workoutHeartAt = workoutEmittedAt = 0;
      workoutHeartAttempts = 0;
      workoutHeartStartedAt = 0;
      workoutManualHeartAt = 0;
      workoutHeartTicket++;
      directWorkoutMetricAt = 0;
      workoutEnergyFromDaily = false;
      workoutCountersAreSessionTotals = false;
      workoutLastRunState = "RUNNING";
      workoutPollTick = 0;
      lastSportPacketMs = 0;
      emitLiveWorkoutUpdate(null);
      handler.removeCallbacks(workoutTelemetryPoll);
      handler.postDelayed(this::startWorkoutHeart, 1200);
      handler.postDelayed(workoutTelemetryPoll, 500);
    } else if ("PAUSE".equals(control)) {
      workoutPausedAtMs = SystemClock.elapsedRealtime();
      workoutLastRunState = "PAUSED";
      handler.removeCallbacks(workoutTelemetryPoll);
      if (workoutHeartActive) { workoutHeartActive = false; stopHeartInternal(null, true); }
      emitLiveWorkoutUpdate(null);
    } else if ("RESUME".equals(control)) {
      workoutHeartAttempts = 0;
      if (workoutPausedAtMs > 0) {
        workoutPausedTotalMs += Math.max(0, SystemClock.elapsedRealtime() - workoutPausedAtMs);
        workoutPausedAtMs = 0;
      }
      workoutLastRunState = "RUNNING";
      emitLiveWorkoutUpdate(null);
      handler.removeCallbacks(workoutTelemetryPoll);
      handler.postDelayed(this::startWorkoutHeart, 1000);
      handler.postDelayed(workoutTelemetryPoll, 1500);
    } else if ("STOP".equals(control)) {
      if (workoutHeartActive) { workoutHeartActive = false; stopHeartInternal(null, true); }
      stopWorkoutTelemetryState();
      stopLocationWatchInternal();
    }
  }

  private void stopWorkoutTelemetryState() {
    handler.removeCallbacks(workoutTelemetryPoll);
    workoutHeartActive = false;
    workoutLastRunState = "FINISHED";
    workoutStartedAtMs = 0;
    workoutPausedAtMs = 0;
    workoutPausedTotalMs = 0;
    workoutBaselineSteps = -1;
    workoutBaselineDistKm = -1;
    workoutBaselineKcal = -1;
  }

  private void startWorkoutHeart() {
    if (!foreground || !ready || !initialized || !userStartedWorkout || !workoutActive || "PAUSED".equals(workoutLastRunState) || workoutHeartActive || measuring || pending != null
        || !workoutReadProbe.manualFallback()
        || !WorkoutTelemetryPolicy.mayStartHeart(System.currentTimeMillis(), workoutHeartStartedAt, workoutHeartAt, workoutHeartAttempts)) return;
    if (!begin(silentPromise(), true, 4000)) return;
    final int request = operation;
    handler.removeCallbacks(timeout);
    // A missing write ACK must not discard later measurement callbacks. The
    // sample watchdog below owns sensor cleanup and the bounded retry budget.
    timeout = () -> { if (request == operation && pending != null) finish(null); };
    handler.postDelayed(timeout, 4000);
    workoutHeartAttempts++;
    workoutHeartStartedAt = System.currentTimeMillis();
    workoutManualHeartAt = 0;
    final int heartTicket = ++workoutHeartTicket;
    workoutHeartActive = true;
    final int token = generation;
    try {
      sdk.startDetectHeart(
          code ->
              handler.post(
                  () -> {
                    if (token != generation || heartTicket != workoutHeartTicket || !workoutHeartActive) return;
                    android.util.Log.i("PulseBand", "Workout manual heart write: code=" + code);
                    if (code != Code.REQUEST_SUCCESS) {
                      workoutHeartActive = false;
                      android.util.Log.w("PulseBand", "Workout startDetectHeart write code=" + code);
                    }
                    if (request == operation && pending != null) finish(null);
                  }),
          data ->
              handler.post(
                  () -> {
                    if (token != generation || heartTicket != workoutHeartTicket || !userStartedWorkout || !workoutHeartActive || data == null) return;
                    int bpm = data.getData();
                    android.util.Log.i("PulseBand", "Workout manual heart callback: status=" + data.getHeartStatus()
                        + " valid=" + WorkoutTelemetryPolicy.validHeart(bpm, String.valueOf(data.getHeartStatus())));
                    if (WorkoutTelemetryPolicy.validHeart(bpm, String.valueOf(data.getHeartStatus()))) {
                      if (workoutHeartAt == 0) android.util.Log.i("PulseBand", "Workout heart sample received: live sensor");
                      workoutLatestHr = bpm;
                      workoutMetricAt = workoutHeartAt = System.currentTimeMillis();
                      workoutManualHeartAt = workoutHeartAt;
                      emitLiveWorkoutUpdate(null);
                    }
                  }));
    } catch (Exception e) {
      workoutHeartActive = false;
      if (request == operation && pending != null) finish(null);
    }
  }

  private void stopStalledWorkoutHeart() {
    if (!begin(silentPromise(), true, 4000)) return;
    final int token = generation, request = operation;
    workoutHeartActive = false;
    workoutHeartTicket++;
    handler.removeCallbacks(timeout);
    timeout = () -> { if (token == generation && request == operation && pending != null) finish(null); };
    handler.postDelayed(timeout, 4000);
    android.util.Log.i("PulseBand", "Workout heart stream stalled; bounded recovery attempt=" + workoutHeartAttempts);
    try {
      sdk.stopDetectHeart(code -> handler.post(() -> {
        if (token == generation && request == operation && pending != null) finish(null);
      }));
    } catch (Exception ignored) { if (request == operation && pending != null) finish(null); }
  }

  private void pollWorkoutTelemetry() {
    if (!foreground || !ready || !initialized || !userStartedWorkout || !workoutActive || "PAUSED".equals(workoutLastRunState)) {
      return;
    }
    final int token = generation;
    final int sessionId = workoutSessionId;
    workoutPollTick++;
    if (pending == null && !measuring && workoutHeartActive
        && WorkoutTelemetryPolicy.staleHeart(System.currentTimeMillis(), workoutHeartStartedAt, workoutManualHeartAt)) {
      // An ACK is not a measurement. Stop our stalled sensor before any bounded retry.
      stopStalledWorkoutHeart();
      handler.postDelayed(workoutTelemetryPoll, 5000);
      return;
    }
    if (workoutPollTick > 1 && pending == null && !measuring && !workoutHeartActive && workoutReadProbe.manualFallback()
        && WorkoutTelemetryPolicy.mayStartHeart(System.currentTimeMillis(), workoutHeartStartedAt, workoutHeartAt, workoutHeartAttempts)) {
      startWorkoutHeart();
      handler.postDelayed(workoutTelemetryPoll, 5000);
      return;
    }
    if (pending == null && !measuring && !stopping) {
      if (workoutReadProbe.canRead() && workoutSport != null && workoutPollTick % 2 == 0
          && SystemClock.elapsedRealtime() - lastSportPacketMs >= 7000) {
        readWorkoutTelemetry();
        handler.postDelayed(workoutTelemetryPoll, 5000);
        return;
      }
      if (!begin(silentPromise(), true, 4000)) { handler.postDelayed(workoutTelemetryPoll, 5000); return; }
      final int request = operation;
      handler.removeCallbacks(timeout);
      timeout = () -> { if (token == generation && request == operation && pending != null) finish(null); };
      handler.postDelayed(timeout, 4000);
      try {
        sdk.readSportStep(
            code -> handler.post(() -> { if (token == generation && request == operation && pending != null && code != Code.REQUEST_SUCCESS) finish(null); }),
            new ISportDataListener() {
              @Override
              public void onSportDataChange(SportData data) {
                handler.post(
                    () -> {
                      if (token != generation || sessionId != workoutSessionId || !userStartedWorkout || !workoutActive || data == null
                          || request < workoutCounterRequest) return;
                      workoutCounterRequest = request;
                      if (workoutBaselineSteps < 0) {
                        workoutBaselineSteps = data.getStep();
                        workoutBaselineDistKm = data.getDis();
                        workoutBaselineKcal = data.getKcal();
                      }
                      if (System.currentTimeMillis() - directWorkoutMetricAt > 15000) {
                        boolean sessionTotals = data.getCalcType() == 2;
                        workoutCountersAreSessionTotals = sessionTotals;
                        workoutLatestSteps = Math.max(workoutLatestSteps, (int) dailyWorkoutSteps.update(data.getStep()));
                        workoutLatestDistM = Math.max(0.0, (data.getDis() - (sessionTotals ? 0 : workoutBaselineDistKm)) * 1000.0);
                        workoutLatestKcal = Math.max(workoutLatestKcal, counterWorkoutEnergy.update(data.getKcal()));
                        workoutEnergyFromDaily = !sessionTotals;
                        workoutMetricAt = workoutMovementAt = System.currentTimeMillis();
                      }
                      emitLiveWorkoutUpdate(null);
                      if (request == operation && pending != null) finish(null);
                      if (!workoutHeartActive)
                        handler.postDelayed(BandConnectionManager.this::startWorkoutHeart, 300);
                    });
              }
            });
      } catch (Exception ignored) { if (request == operation && pending != null) finish(null); }
    } else {
      emitLiveWorkoutUpdate(null);
    }
    handler.postDelayed(workoutTelemetryPoll, 5000);
  }

  public void startLocationWatch(double intervalMs, Promise promise) {
    handler.post(
        () -> {
          if (context.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION)
                  != PackageManager.PERMISSION_GRANTED
              && context.checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION)
                  != PackageManager.PERMISSION_GRANTED) {
            promise.reject("PERMISSION", "Location permission is required for outdoor GPS.");
            return;
          }
          LocationManager lm =
              (LocationManager) context.getSystemService(Context.LOCATION_SERVICE);
          if (lm == null) {
            promise.reject("UNAVAILABLE", "Location service is unavailable.");
            return;
          }
          stopLocationWatchInternal();
          workoutLocationManager = lm;
          long minTime = Math.max(1000L, Math.min(5000L, (long) intervalMs));
          workoutLocationListener =
              new LocationListener() {
                @Override
                public void onLocationChanged(Location loc) {
                  emitLocationUpdate(loc);
                }

                @Override public void onStatusChanged(String provider, int status, Bundle extras) {}
                @Override public void onProviderEnabled(String provider) {}
                @Override public void onProviderDisabled(String provider) {}
              };
          boolean requested = false;
          try {
            if (lm.isProviderEnabled(LocationManager.GPS_PROVIDER)) {
              lm.requestLocationUpdates(
                  LocationManager.GPS_PROVIDER, minTime, 0f, workoutLocationListener, Looper.getMainLooper());
              requested = true;
              Location lastGps = lm.getLastKnownLocation(LocationManager.GPS_PROVIDER);
              if (lastGps != null && System.currentTimeMillis() - lastGps.getTime() < 30000) {
                emitLocationUpdate(lastGps);
              }
            }
            if (lm.isProviderEnabled(LocationManager.NETWORK_PROVIDER)) {
              lm.requestLocationUpdates(
                  LocationManager.NETWORK_PROVIDER, Math.max(2000L, minTime), 0f, workoutLocationListener, Looper.getMainLooper());
              requested = true;
            }
          } catch (SecurityException se) {
            stopLocationWatchInternal();
            promise.reject("PERMISSION", "Location permission denied.");
            return;
          }
          if (!requested) {
            stopLocationWatchInternal();
            promise.reject("UNAVAILABLE", "Enable phone Location / GPS to record outdoor routes.");
            return;
          }
          promise.resolve(null);
        });
  }

  public void stopLocationWatch(Promise promise) {
    handler.post(
        () -> {
          stopLocationWatchInternal();
          promise.resolve(null);
        });
  }

  private void stopLocationWatchInternal() {
    if (workoutLocationManager != null && workoutLocationListener != null) {
      try {
        workoutLocationManager.removeUpdates(workoutLocationListener);
      } catch (Exception ignored) {
      }
    }
    workoutLocationListener = null;
    workoutLocationManager = null;
  }

  private void emitLocationUpdate(Location loc) {
    if (loc == null) return;
    WritableMap m = Arguments.createMap();
    m.putDouble("latitude", loc.getLatitude());
    m.putDouble("longitude", loc.getLongitude());
    if (loc.hasSpeed()) m.putDouble("speedMps", loc.getSpeed());
    if (loc.hasAccuracy()) m.putDouble("accuracyMeters", loc.getAccuracy());
    m.putDouble("timestampMs", loc.getTime() > 0 ? loc.getTime() : System.currentTimeMillis());
    m.putString("provider", loc.getProvider() == null ? "unknown" : loc.getProvider());
    emit("gpsLocation", m);
  }

  private void state(String value) {
    if (connectionInProgress) connectionPhase = value;
    WritableMap m = Arguments.createMap();
    m.putString("state", value);
    if (address != null) m.putString("address", address);
    android.util.Log.i("PulseBand", "Connection state: " + value);
    emit("state", m);
    emitBandStatus();
    if (service != null && serviceRequested) service.showState(ready, retriesPaused, workoutActive, preferences.callAlerts());
  }

  private void error(String message) {
    WritableMap m = Arguments.createMap();
    m.putString("message", message);
    emit("error", m);
  }

  private void prepare() {
    Context c = context;
    String[] permissions =
        Build.VERSION.SDK_INT >= 31
            ? new String[] {
              Manifest.permission.BLUETOOTH_SCAN, Manifest.permission.BLUETOOTH_CONNECT
            }
            : new String[] {Manifest.permission.ACCESS_FINE_LOCATION};
    for (String permission : permissions)
      if (c.checkSelfPermission(permission) != PackageManager.PERMISSION_GRANTED)
        throw new IllegalStateException(
            "Bluetooth permissions are required. Grant access in Android Settings.");
    BluetoothManager manager = (BluetoothManager) c.getSystemService(Context.BLUETOOTH_SERVICE);
    if (manager == null || manager.getAdapter() == null)
      throw new IllegalStateException("This phone does not support Bluetooth.");
    if (!manager.getAdapter().isEnabled())
      throw new IllegalStateException("Turn on Bluetooth, then try again.");
    if (Build.VERSION.SDK_INT < 31) {
      LocationManager location = (LocationManager) c.getSystemService(Context.LOCATION_SERVICE);
      if (!location.isProviderEnabled(LocationManager.GPS_PROVIDER)
          && !location.isProviderEnabled(LocationManager.NETWORK_PROVIDER))
        throw new IllegalStateException(
            "Turn on Location for Bluetooth scanning on Android 11 and earlier.");
    }
    // React Native creates modules on a worker thread. The SDK's listener owns
    // a Handler, so construct it here, on the main looper, after permissions.
    if (sdk == null) sdk = VPOperateManager.getInstance();
    if (transport == null) transport = new com.inuker.bluetooth.library.BluetoothClient(c);
    if (!initialized) {
      sdk.init(c);
      sdk.setDeviceShowConfirm(false);
      initialized = true;
    }
    // Reconnection has one owner: this manager's bounded, address-scoped policy.
    sdk.setAutoConnectBTBySdk(false);
  }

  private boolean begin(Promise promise, boolean requiresReady, int milliseconds) {
    try {
      prepare();
    } catch (Exception e) {
      promise.reject("BLUETOOTH", e.getMessage());
      return false;
    }
    if (pending != null || sendingAlert || stopping || disconnecting || (measuring && requiresReady)
        || (wearDiagnosticActive && requiresReady)) {
      promise.reject("BUSY", "Wait for the current operation to finish.");
      return false;
    }
    if (requiresReady && !ready) {
      promise.reject("DISCONNECTED", "Connect your band first.");
      return false;
    }
    pending = promise;
    operation++;
    timeout =
        () -> {
          fail("TIMEOUT", connectionInProgress
              ? "Band connection timed out during " + connectionPhase + ". Disconnect the band from other phones or apps and retry."
              : "The band did not respond. Reconnect and try again.");
          reset("Connection timed out");
        };
    handler.postDelayed(timeout, milliseconds);
    return true;
  }

  private void finish(Object value) {
    if (pending == null) return;
    Promise p = pending;
    pending = null;
    handler.removeCallbacks(timeout);
    syncProgress();
    p.resolve(value);
    updateBackgroundPolicy();
    drainAlerts();
    handler.post(this::drainBleQueue);
  }

  private void fail(String code, String message) {
    if (pending == null) return;
    Promise p = pending;
    pending = null;
    handler.removeCallbacks(timeout);
    if (connectionInProgress) {
      retriesPaused = true;
      connectionInProgress = false;
    }
    android.util.Log.w("PulseBand", "Request failed: " + code + " " + message);
    p.reject(code, message);
    if (code.equals("AUTH") || code.equals("SAVED_STATE")) retriesPaused = true;
    handler.post(() -> { updateBackgroundPolicy(); drainAlerts(); drainBleQueue(); });
  }

  private void reset(String message) {
    // Invalidate first: stopping a sensor or closing GATT can synchronously deliver old callbacks.
    generation++;
    if (ready && SystemClock.elapsedRealtime() - connectedAt >= 300_000) retryAttempt = 0;
    transfers.clear();
    handler.removeCallbacks(transferExpiry);
    alerts.clear();
    while (!bleQueue.isEmpty()) {
      QueuedBleTask queued = bleQueue.poll();
      if (queued != null) queued.promise.reject("DISCONNECTED", message);
    }
    sendingAlert = false;
    if (alertTimeout != null) handler.removeCallbacks(alertTimeout);
    alertTimeout = null;
    authenticatedData = null;
    functionReady = false;
    wearDiagnosticActive = false;
    reportedBandActivity = null;
    reportedBandActivityAt = 0;
    features.reset();
    sleepHistoryDays = 3;
    ready = false;
    measuring = false;
    stopping = false;
    userStartedWorkout = false;
    stopWorkoutTelemetryState();
    stopLocationWatchInternal();
    handler.removeCallbacks(measurementLimit);
    fail("DISCONNECTED", message);
    String previousAddress = address;
    if (previousAddress != null) releasingAddress = previousAddress;
    address = null;
    if (initialized) {
      if (previousAddress != null)
        sdk.unregisterConnectStatusListener(previousAddress, connectionListener);
      try {
        sdk.stopScanDevice();
        // disconnectWatch schedules a delayed disconnect using the SDK's mutable
        // current address. A new selection within 500ms would disconnect the NEW
        // band and leave the old transport open. Always close the captured MAC.
        if (previousAddress != null && transport != null) transport.disconnect(previousAddress);
      } catch (Exception ignored) {
      }
    }
    address = null;
    scanning = false;
    state("disconnected");
    if (widgetRefresh.active()) completeWidgetRefresh(widgetRefresh.ticket(), "Band disconnected · tap refresh to try again", true);
    scheduleReconnect();
    updateBackgroundPolicy();
  }

  private void stopScan() {
    if (initialized && scanning) sdk.stopScanDevice();
    scanning = false;
  }

  public void scan(Promise promise) {
    handler.post(
        () -> {
          try {
            prepare();
            // A user search takes ownership from retries, including an in-flight reconnect.
            explicitStop = true;
            retriesPaused = true;
            cancelRetry();
            if (pending != null || ready || address != null || measuring || stopping) reset("Searching for another band");
            stopScan();
            scanning = true;
            final int scanToken = ++generation;
            final java.util.Map<String, String> scanNames = new java.util.HashMap<>();
            sdk.startScanDevice(
                12,
                new SearchResponse() {
                  public void onSearchStarted() {
                    handler.post(() -> { if (scanning && scanToken == generation) state("scanning"); });
                  }

                  public void onDeviceFounded(SearchResult result) {
                    handler.post(
                        () -> {
                          if (!scanning || scanToken != generation) return;
                          WritableMap m = Arguments.createMap();
                          String mac = result.device.getAddress();
                          m.putString("address", mac);
                          String name = scanNames.get(mac);
                          if (name == null) {
                            name = preferences.savedBandName(mac);
                            scanNames.put(mac, name);
                          }
                          m.putString("name", BandScanName.resolve(name, result.scanRecord, result.device.getName()));
                          m.putInt("rssi", result.rssi);
                          emit("device", m);
                        });
                  }

                  public void onSearchStopped() {
                    handler.post(
                        () -> {
                          if (scanning && scanToken == generation) {
                            scanning = false;
                            state("disconnected");
                          }
                        });
                  }

                  public void onSearchCanceled() {
                    onSearchStopped();
                  }
                });
            promise.resolve(null);
          } catch (Exception e) {
            scanning = false;
            promise.reject("SCAN", e.getMessage());
          }
        });
  }

  public void connect(String mac, String password, Promise promise) {
    handler.post(
        () -> {
          try {
          if (!BluetoothAdapter.checkBluetoothAddress(mac) || !password.matches("[0-9]{4}")) {
            promise.reject("INPUT", "Use a valid band address and a four-digit password.");
            return;
          }
          if (ready && mac.equals(address)) {
            promise.resolve(null);
            return;
          }
          cancelRetry();
          // An explicit selection supersedes an automatic attempt for the previous band.
          selectedAddress = mac;
          BandCompanionSetup.stopObserving(context);
          explicitStop = true;
          if (address != null || pending != null) reset("Switching band connection");
          state("releasing");
          afterTransportReleased(mac, releasingAddress, generation, SystemClock.elapsedRealtime() + 3000, promise, () -> {
          if (!begin(promise, false, 35000)) return;
          connectionInProgress = true;
          releasingAddress = null;
          explicitStop = false;
          retriesPaused = false;
          cancelRetry();
          stopScan();
          address = mac;
          final int token = ++generation;
          authenticatedData = null;
          functionReady = false;
          state("connecting");
          connectionListener = new IABleConnectStatusListener() {
            @Override public void onConnectStatusChanged(String eventMac, int status) {
              handler.post(() -> {
                if (status == Constants.STATUS_DISCONNECTED && BandConnectionPolicy.currentDisconnect(token, generation, eventMac, address)) reset("Band disconnected");
              });
            }
          };
          sdk.registerConnectStatusListener(mac, connectionListener);
          sdk.connectDevice(
              mac,
              (code, profile, ota) ->
                  handler.post(
                      () -> {
                        if (token != generation) return;
                        if (code != Code.REQUEST_SUCCESS || ota) {
                          fail(
                              "CONNECT",
                              ota
                                  ? "Band is in firmware recovery mode."
                                  : "Could not connect to the band.");
                          reset("Connection failed");
                        } else if (!ready && connectionPhase.equals("connecting")) state("enabling");
                      }),
              code ->
                  handler.post(
                      () -> {
                        if (token != generation) return;
                        if (code != Code.REQUEST_SUCCESS) {
                          fail("NOTIFY", "Could not enable band notifications.");
                          reset("Notifications failed");
                          return;
                        }
                        state("authenticating");
                        try {
                        sdk.confirmDevicePwd(
                            write ->
                                handler.post(
                                    () -> {
                                      if (token == generation && write != Code.REQUEST_SUCCESS) {
                                        fail("AUTH", "Password request failed.");
                                        reset("Authentication failed");
                                      }
                                    }),
                            new IPwdDataListener() {
                              public void onPwdDataChange(PwdData data) {
                                handler.post(
                                    () -> {
                                      if (token != generation) return;
                                      if (data.getmStatus() != EPwdStatus.CHECK_SUCCESS
                                          && data.getmStatus()
                                              != EPwdStatus.CHECK_AND_TIME_SUCCESS) {
                                        fail(
                                            "AUTH",
                                            "Band rejected the password. Try its configured"
                                                + " four-digit code.");
                                        reset("Authentication failed");
                                        return;
                                      }
                                      authenticatedData = data;
                                      completeAuthentication(token, mac, password);
                                    });
                              }

                              public void onConnectionConfirmTimeout() {
                                handler.post(
                                    () -> {
                                      if (token == generation) {
                                        fail("AUTH", "Band confirmation timed out.");
                                        reset("Authentication timed out");
                                      }
                                    });
                              }
                            },
                            new IDeviceFuctionDataListener() {
                              public void onFunctionSupportDataChange(
                                  FunctionDeviceSupportData data) {
                                handler.post(
                                    () -> {
                                      if (token == generation && data.getWathcDay() > 0)
                                        sleepHistoryDays = Math.min(7, data.getWathcDay());
                                      if (token == generation)
                                        features.setHistoryDays(data.getWathcDay());
                                      if (token == generation) {
                                        features.setHeartSupport(data.getHeartDetect());
                                        functionReady = true;
                                        completeAuthentication(token, mac, password);
                                      }
                                    });
                              }

                              public void onDeviceFunctionPackage1Report(
                                  DeviceFunctionPackage1 data) {}

                              public void onDeviceFunctionPackage2Report(
                                  DeviceFunctionPackage2 data) {}

                              public void onDeviceFunctionPackage3Report(
                                  DeviceFunctionPackage3 data) {}

                              public void onDeviceFunctionPackage4Report(
                                  DeviceFunctionPackage4 data) {}

                              public void onDeviceFunctionPackage5Report(
                                  DeviceFunctionPackage5 data) {}
                            },
                            new ISocialMsgDataListener() {
                              public void onSocialMsgSupportDataChange(
                                  FunctionSocailMsgData data) {}

                              public void onSocialMsgSupportDataChange2(
                                  FunctionSocailMsgData data) {}
                            },
                            data -> {},
                            password,
                            true);
                        } catch (Exception failure) {
                          fail("AUTH", "Could not verify the band. Retry the connection.");
                          reset("Authentication failed");
                        }
                      }));
          });
          } catch (Exception failure) {
            connectionStartFailed(promise);
          }
        });
  }

  private void connectionStartFailed(Promise promise) {
    if (pending == promise) fail("CONNECT", "Could not start the Bluetooth connection. Check Nearby devices permission and retry.");
    else promise.reject("CONNECT", "Could not start the Bluetooth connection. Check Nearby devices permission and retry.");
    explicitStop = true;
    retriesPaused = true;
    reset("Connection failed");
  }

  public void cancelConnectionAttempt(String mac, Promise promise) {
    handler.post(() -> {
      if (BandConnectionPolicy.mayCancelConnection(selectedAddress, mac)) {
        explicitStop = true;
        retriesPaused = true;
        cancelRetry();
        reset("Connection attempt cancelled. Retry when ready.");
        updateBackgroundPolicy();
      }
      promise.resolve(null);
    });
  }

  private void afterTransportReleased(String selected, String previous, int selectionGeneration,
      long deadline, Promise promise, Runnable connect) {
    if (selectionGeneration != generation || !selected.equals(selectedAddress)) {
      promise.reject("SUPERSEDED", "Another band was selected.");
      return;
    }
    boolean released = previous == null || transport == null;
    if (!released) {
      try { released = transport.getConnectStatus(previous) == BluetoothProfile.STATE_DISCONNECTED; }
      catch (Exception ignored) { released = false; }
    }
    if (!released && SystemClock.elapsedRealtime() < deadline) {
      handler.postDelayed(() -> afterTransportReleased(selected, previous, selectionGeneration, deadline, promise, connect), 100);
      return;
    }
    if (!released) {
      promise.reject("RELEASING", "The previous band's connection is still closing. Try connecting again in a moment.");
      return;
    }
    try { connect.run(); }
    catch (Exception failure) { connectionStartFailed(promise); }
  }

  private void completeAuthentication(int token, String mac, String password) {
    if (token != generation || ready || authenticatedData == null || !functionReady) return;
    ready = true;
    connectionInProgress = false;
    try {
      if (!widgetConnection) preferences.rememberConnection(mac, password, resolvedDeviceName(mac));
    } catch (Exception storage) {
      error("Connected, but this phone could not remember the band.");
    }
    WritableMap m = Arguments.createMap();
    m.putString("firmware", authenticatedData.getDeviceVersion());
    m.putString("deviceTestVersion", String.valueOf(authenticatedData.getDeviceTestVersion()));
    m.putInt("deviceNumber", authenticatedData.getDeviceNumber());
    emit("info", m);
    android.util.Log.i(
        "PulseBand",
        "Band ready: deviceNumber="
            + authenticatedData.getDeviceNumber()
            + " firmware="
            + authenticatedData.getDeviceVersion());
    state("connected");
    connectedAt = SystemClock.elapsedRealtime();
    retriesPaused = false;
    if (preferences.callAlerts() || workoutActive) BandCompanionSetup.observeIfAssociated(context);
    registerCallReceiver();
    try { features.capabilities(sdk); } catch (Exception ignored) {}
    finish(null);
    if (workoutActive && workoutSport != null && !foreground) {
      handler.post(() -> {
        if (!ready || pending != null || !workoutActive) return;
        WritableMap options = Arguments.createMap();
        options.putString("sport", workoutSport);
        options.putString("control", "READ");
        deviceCommand("workout", options, silentPromise());
      });
    }
  }

  private String resolvedDeviceName(String mac) {
    try {
      BluetoothManager manager =
          (BluetoothManager)
              context.getSystemService(Context.BLUETOOTH_SERVICE);
      BluetoothAdapter adapter = manager == null ? null : manager.getAdapter();
      if (adapter != null && mac != null) {
        String bleName = adapter.getRemoteDevice(mac).getName();
        if (bleName != null && !bleName.trim().isEmpty()) return bleName.trim();
      }
    } catch (SecurityException ignored) {
    } catch (Exception ignored) {
    }
    String cached =
        com.veepoo.protocol.shareprence.VpSpGetUtil.getVpSpVariInstance(
                context)
            .getDeviceName();
    return cached == null ? "" : cached.trim();
  }

  public void getHealthCache(String mac, Promise promise) {
    healthStorage.execute(
        () -> {
          try {
            if (!BluetoothAdapter.checkBluetoothAddress(mac))
              throw new Exception("Invalid band address");
            WritableMap cached = preferences.healthCache(mac);
            android.util.Log.i(
                "PulseBand",
                "Health cache restored: " + (cached == null ? "empty" : "saved data available"));
            promise.resolve(cached);
          } catch (Exception e) {
            promise.reject("HEALTH_STORAGE", e.getMessage());
          }
        });
  }

  public void enqueueWellness(String owner, String json, Promise promise) {
    healthStorage.execute(
        () -> {
          try {
            promise.resolve(wellnessOutbox.enqueue(owner, json));
          } catch (Exception e) {
            promise.reject("WELLNESS_STORAGE", e.getMessage());
          }
        });
  }

  public void peekWellness(String owner, Promise promise) {
    healthStorage.execute(
        () -> {
          try {
            promise.resolve(wellnessOutbox.peek(owner));
          } catch (Exception e) {
            promise.reject("WELLNESS_STORAGE", e.getMessage());
          }
        });
  }

  public void acknowledgeWellness(String owner, String json, Promise promise) {
    healthStorage.execute(
        () -> {
          try {
            wellnessOutbox.acknowledge(owner, json);
            promise.resolve(null);
          } catch (Exception e) {
            promise.reject("WELLNESS_STORAGE", e.getMessage());
          }
        });
  }

  public void pendingWellness(String owner, Promise promise) {
    healthStorage.execute(
        () -> {
          try {
            promise.resolve(wellnessOutbox.pending(owner));
          } catch (Exception e) {
            promise.reject("WELLNESS_STORAGE", e.getMessage());
          }
        });
  }

  public void discardWellness(String owner, String device, Promise promise) {
    healthStorage.execute(
        () -> {
          try {
            wellnessOutbox.discard(owner, device);
            rawUploads.discard(owner, device);
            promise.resolve(null);
          } catch (Exception e) {
            promise.reject("WELLNESS_STORAGE", e.getMessage());
          }
        });
  }

  private void rawStorage(Promise promise, java.util.concurrent.Callable<Object> operation) {
    healthStorage.execute(() -> {
      try { promise.resolve(operation.call()); }
      catch (Exception failure) { promise.reject("RAW_UPLOAD_STORAGE", failure.getMessage()); }
    });
  }
  public void enqueueRawUpload(String owner, String json, Promise promise) { rawStorage(promise, () -> rawUploads.enqueue(owner, json)); }
  public void peekRawUpload(String owner, Promise promise) { rawStorage(promise, () -> rawUploads.peek(owner)); }
  public void pendingRawUploads(String owner, Promise promise) { rawStorage(promise, () -> rawUploads.pending(owner)); }
  public void acknowledgeRawUpload(String owner, double id, Promise promise) { rawStorage(promise, () -> { rawUploads.acknowledge(owner, id); return null; }); }
  public void getCapturedRawAt(String owner, String device, Promise promise) { rawStorage(promise, () -> rawUploads.capturedAt(owner, device)); }

  public void getStepValidationTests(String mac, Promise promise) {
    healthStorage.execute(
        () -> {
          try {
            if (!BluetoothAdapter.checkBluetoothAddress(mac))
              throw new Exception("Invalid band address");
            promise.resolve(preferences.stepValidationTests(mac));
          } catch (Exception error) {
            promise.reject("STEP_TEST_STORAGE", error.getMessage());
          }
        });
  }

  public void saveStepValidationTests(String mac, String json, Promise promise) {
    healthStorage.execute(
        () -> {
          try {
            if (!BluetoothAdapter.checkBluetoothAddress(mac))
              throw new Exception("Invalid band address");
            preferences.saveStepValidationTests(mac, json);
            promise.resolve(null);
          } catch (Exception error) {
            promise.reject("STEP_TEST_STORAGE", error.getMessage());
          }
        });
  }

  public void requestHomeWidget(Promise promise) {
    handler.post(
        () -> {
          try {
            android.appwidget.AppWidgetManager manager =
                android.appwidget.AppWidgetManager.getInstance(context);
            if (Build.VERSION.SDK_INT < 26 || !manager.isRequestPinAppWidgetSupported()) {
              promise.resolve(false);
              return;
            }
            promise.resolve(
                manager.requestPinAppWidget(
                    new android.content.ComponentName(
                        context, PulseBandWidget.class),
                    null,
                    null));
          } catch (Exception error) {
            promise.reject("WIDGET", "Open your home screen's Widgets menu and choose Weave Band.");
          }
        });
  }

  public void saveHealthCache(String mac, ReadableMap snapshot, Promise promise) {
    final JSONObject copy = new JSONObject(snapshot.toHashMap());
    healthStorage.execute(
        () -> {
          try {
            if (!mac.equals(preferences.address()))
              throw new Exception("The paired band changed; sync was stopped");
            preferences.saveHealthCache(mac, copy);
            try {
              PulseBandWidget.updateAsync(context);
            } catch (Exception ignored) {
              /* Widget failure must not invalidate a saved batch. */
            }
            JSONObject datasets = copy.optJSONObject("datasets");
            StringBuilder counts = new StringBuilder("Health cache committed:");
            if (datasets != null) {
              java.util.Iterator<String> keys = datasets.keys();
              while (keys.hasNext()) {
                String key = keys.next();
                JSONArray rows = datasets.optJSONArray(key);
                if (rows != null) counts.append(' ').append(key).append('=').append(rows.length());
              }
            }
            counts.append(" hasSuccessfulSync=").append(copy.has("lastSuccessAt"));
            android.util.Log.i("PulseBand", counts.toString());
            promise.resolve(null);
          } catch (Exception e) {
            promise.reject("HEALTH_STORAGE", e.getMessage());
          }
        });
  }

  public void readBattery(Promise promise) {
    handler.post(
        () -> {
          if (!begin(promise, true, 12000)) return;
          final int token = generation, request = operation;
          sdk.readBattery(
              code ->
                  handler.post(
                      () -> {
                        if (token == generation
                            && request == operation
                            && code != Code.REQUEST_SUCCESS)
                          fail("WRITE", "Battery request failed.");
                      }),
              data ->
                  handler.post(
                      () -> {
                        if (token != generation || request != operation) return;
                        WritableMap m = Arguments.createMap();
                        m.putBoolean("isPercent", data.isPercent());
                        m.putInt(
                            "value",
                            data.isPercent() ? data.getBatteryPercent() : data.getBatteryLevel());
                        m.putInt("powerMode", data.getPowerModel());
                        m.putBoolean("low", data.isLowBattery());
                        if (data.isPercent())
                          m.putArray(
                              "history",
                              batteryHistory(data.getBatteryPercent(), data.getPowerModel()));
                        finish(m);
                      }));
        });
  }

  private WritableArray batteryHistory(int percent, int mode) {
    WritableArray result = Arguments.createArray();
    if (address == null || percent < 0 || percent > 100 || mode < 0 || mode > 3) return result;
    android.content.SharedPreferences preferences =
        context
            .getSharedPreferences("battery_discharge", Context.MODE_PRIVATE);
    long now = System.currentTimeMillis();
    boolean charging = mode == 1 || mode == 3;
    try {
      JSONArray stored = new JSONArray(preferences.getString(address, "[]"));
      JSONArray next = new JSONArray();
      JSONObject previous = stored.length() > 0 ? stored.getJSONObject(stored.length() - 1) : null;
      boolean restart =
          charging
              || (previous != null
                  && (previous.optBoolean("charging")
                      || percent > previous.optInt("percent")
                      || now <= previous.optLong("at")));
      if (!restart)
        for (int i = Math.max(0, stored.length() - 95); i < stored.length(); i++) {
          JSONObject sample = stored.getJSONObject(i);
          if (sample.optLong("at") >= now - 7L * 24 * 60 * 60 * 1000) next.put(sample);
        }
      if (restart
          || previous == null
          || percent != previous.optInt("percent")
          || now - previous.optLong("at") >= 30L * 60 * 1000) {
        JSONObject sample = new JSONObject();
        sample.put("at", now);
        sample.put("percent", percent);
        sample.put("charging", charging);
        next.put(sample);
      }
      preferences.edit().putString(address, next.toString()).apply();
      for (int i = 0; i < next.length(); i++) {
        JSONObject sample = next.getJSONObject(i);
        WritableMap item = Arguments.createMap();
        item.putDouble("at", sample.getLong("at"));
        item.putInt("percent", sample.getInt("percent"));
        item.putBoolean("charging", sample.getBoolean("charging"));
        result.pushMap(item);
      }
    } catch (Exception ignored) {
      preferences.edit().remove(address).apply();
    }
    return result;
  }

  /** Extended commands use the same guard, timeout, and session identity as core commands. */
  private final java.util.ArrayDeque<QueuedBleTask> bleQueue = new java.util.ArrayDeque<>();

  private static final class QueuedBleTask {
    final Promise promise;
    final Runnable run;
    QueuedBleTask(Promise promise, Runnable run) {
      this.promise = promise;
      this.run = run;
    }
  }

  private void enqueueBle(Promise promise, Runnable task) {
    handler.post(
        () -> {
          if (!ready) {
            promise.reject("DISCONNECTED", "Connect your band first.");
            return;
          }
          if (pending == null && !sendingAlert && !stopping && !disconnecting && !measuring) {
            task.run();
          } else {
            bleQueue.add(new QueuedBleTask(promise, task));
          }
        });
  }

  private void drainBleQueue() {
    if (pending != null || sendingAlert || stopping || disconnecting || measuring) return;
    QueuedBleTask next = bleQueue.poll();
    if (next == null) return;
    if (!ready) {
      next.promise.reject("DISCONNECTED", "Band disconnected");
      drainBleQueue();
      return;
    }
    next.run.run();
  }

  public void getWorkoutFavourites(String scope, Promise promise) {
    healthStorage.execute(() -> {
      try { promise.resolve(preferences.workoutFavourites(scope)); }
      catch (Exception error) { promise.reject("FAVOURITES", "Workout favourites could not be loaded."); }
    });
  }

  public void saveWorkoutFavourites(String scope, ReadableArray items, Promise promise) {
    healthStorage.execute(() -> {
      try { preferences.saveWorkoutFavourites(scope, items); promise.resolve(null); }
      catch (Exception error) { promise.reject("FAVOURITES", "Workout favourites could not be saved."); }
    });
  }

  public void getFeatures(Promise promise) {
    handler.post(
        () -> {
          if (!ready) {
            promise.reject("DISCONNECTED", "Connect your band first.");
            return;
          }
          try {
            WritableMap capabilities = features.capabilities(sdk);
            capabilities.putString("sdkVersion", "2.3.95.15");
            if (authenticatedData != null) {
              capabilities.putString("firmware", authenticatedData.getDeviceVersion());
              capabilities.putString("deviceTestVersion", String.valueOf(authenticatedData.getDeviceTestVersion()));
              capabilities.putInt("deviceNumber", authenticatedData.getDeviceNumber());
            }
            android.util.Log.i(
                "PulseBand",
                "History capabilities: protocol="
                    + capabilities.getInt("originProtocolVersion")
                    + " days="
                    + capabilities.getInt("historyDays")
                    + " hrvHistory="
                    + capabilities.getBoolean("hrvHistory")
                    + " oxygenHistory="
                    + capabilities.getBoolean("oxygenHistory")
                    + " temperatureHistory="
                    + capabilities.getBoolean("temperatureHistory")
                    + " manualHistory="
                    + capabilities.getBoolean("manualHistory"));
            try {
              preferences.capabilities(address, capabilities);
            } catch (Exception ignored) {
            }
            promise.resolve(capabilities);
          } catch (Exception e) {
            promise.reject("FEATURES", e.getMessage());
          }
        });
  }

  public void deviceCommand(String action, ReadableMap options, Promise promise) {
    handler.post(
        () -> {
          if (action.equals("workout") && pending != null) {
            bleQueue.add(new QueuedBleTask(promise, () -> deviceCommand(action, options, promise)));
            return;
          }
          final boolean liveRead = action.equals("workout") && options != null && options.hasKey("control") && "READ".equals(options.getString("control"));
          int deadline =
              liveRead ? 4000 : action.equals("measure") ? 90000 : action.endsWith("History") || action.equals("rawOriginData") ? 60000 : 12000;
          if (!begin(promise, true, deadline)) return;
          if (liveRead) {
            handler.removeCallbacks(timeout);
            timeout = () -> fail("LIVE_READ", "Waiting for a workout update from the band.");
            handler.postDelayed(timeout, 4000);
          }
          android.util.Log.i("PulseBand", "Command: " + action);
          if (action.equals("workout") && options != null && options.hasKey("control")) {
            String ctrl = options.getString("control");
            if ("START".equals(ctrl)) workoutSessionId++;
            if ("START".equals(ctrl) || "RESUME".equals(ctrl) || "PAUSE".equals(ctrl)) {
              userStartedWorkout = true;
            } else if ("STOP".equals(ctrl)) {
              userStartedWorkout = false;
            }
          }
          FeatureRequest request = new FeatureRequest(generation, operation, action, options);
          try {
            features.execute(sdk, action, options, request);
          } catch (Exception e) {
            request.reject("Could not complete request: " + e.getMessage());
          }
        });
  }

  final class FeatureRequest {
    final int token, request;
    final int workoutSession = workoutSessionId;

    final String action;
    final ReadableMap options;

    FeatureRequest(int token, int request, String action, ReadableMap options) {
      this.action = action;
      this.options = options;
      this.token = token;
      this.request = request;
    }

    boolean current() {
      return token == generation && request == operation && pending != null;
    }

    boolean sameWorkoutSession() {
      return token == generation && workoutSession == workoutSessionId && ready;
    }

    boolean workoutRecording() {
      return userStartedWorkout && workoutActive;
    }

    void reportWorkout(ReadableMap data) {
      if (!sameWorkoutSession() || !workoutRecording()) return;
      WritableMap event = Arguments.createMap();
      event.putString("kind", "workout");
      WritableMap copy = Arguments.createMap();
      copy.merge(data);
      event.putMap("data", copy);
      emit("deviceFeature", event);
    }

    void post(Runnable callback) {
      handler.post(
          () -> {
            if (current()) {
              try {
                callback.run();
              } catch (Exception e) {
                reject("Could not process the band response: " + e.getMessage());
              }
            }
          });
    }

    void resolve(Object result) {
      if (current()) {
        if (action.equals("workout") && result instanceof ReadableMap) {
          if (options.hasKey("sport")) workoutSport = options.getString("sport");
          String ctrl = options.getString("control");
          if ("START".equals(ctrl)) startWorkoutSessionTelemetry(ctrl);
          updateWorkout((ReadableMap) result, ctrl);
          if ("STOP".equals(ctrl)) emitLiveWorkoutUpdate((ReadableMap) result);
          if ("START".equals(ctrl)) {
            if (readNum((ReadableMap) result, "stepCount") >= 0)
              directWorkoutSteps.update((long) readNum((ReadableMap) result, "stepCount"));
            emitLiveWorkoutUpdate((ReadableMap) result);
          } else if ("PAUSE".equals(ctrl) || "RESUME".equals(ctrl) || "STOP".equals(ctrl)) {
            startWorkoutSessionTelemetry(ctrl);
          } else {
            emitLiveWorkoutUpdate((ReadableMap) result);
          }
        }
        try {
          preferences.confirmed(address, action, options, result);
          if (action.equals("renameBand") || action.equals("profile")) PulseBandWidget.updateAsync(context);
        } catch (Exception storage) {
          error("The band saved this setting, but the phone could not retain a copy.");
        }
        finish(result);
      }
    }

    void reject(String message) {
      if (!current()) return;
      if (action.equals("workout") && options != null && options.hasKey("control")
          && "START".equals(options.getString("control")) && !workoutActive) userStartedWorkout = false;
      if (features.isMeasuring()) {
        features.stop(
            code ->
                post(
                    () -> {
                      fail("DEVICE", message);
                      if (code != Code.REQUEST_SUCCESS) reset("Could not stop measurement");
                    }));
      } else fail("DEVICE", message);
    }

    void measurementStopFailed() {
      if (!current()) return;
      fail("STOP", "The band did not confirm measurement stop. Reconnecting is required.");
      reset("Measurement stop failed");
    }

    void write(int code) {
      post(
          () -> {
            if (code != Code.REQUEST_SUCCESS) reject("The band rejected the request.");
          });
    }

    void progress(String kind, int value) {
      if (!current()) return;
      syncProgress();
      WritableMap data = Arguments.createMap();
      data.putString("kind", kind);
      data.putInt("progress", Math.max(0, Math.min(100, value)));
      emit("featureProgress", data);
    }
  }

  public void cancelDeviceMeasurement(Promise promise) {
    handler.post(
        () -> {
          if (!features.isMeasuring()) {
            promise.resolve(null);
            return;
          }
          fail("CANCELLED", "Measurement stopped.");
          stopping = true;
          final int token = generation;
          Runnable limit =
              () -> {
                if (token == generation && stopping) {
                  promise.reject("TIMEOUT", "The band did not confirm measurement stop.");
                  reset("Stop request timed out");
                }
              };
          handler.postDelayed(limit, 10000);
          features.stop(
              code ->
                  handler.post(
                      () -> {
                        handler.removeCallbacks(limit);
                        if (token != generation) {
                          promise.reject("DISCONNECTED", "Band disconnected");
                          return;
                        }
                        stopping = false;
                        if (code == Code.REQUEST_SUCCESS) promise.resolve(null);
                        else {
                          promise.reject("WRITE", "Could not stop the measurement.");
                          reset("Stop failed");
                        }
                      }));
        });
  }

  public void readActivity(Promise promise) {
    handler.post(
        () -> {
          if (!begin(promise, true, 12000)) return;
          final int token = generation, request = operation;
          sdk.readSportStep(
              code ->
                  handler.post(
                      () -> {
                        if (token == generation
                            && request == operation
                            && code != Code.REQUEST_SUCCESS)
                          fail("WRITE", "Activity request failed.");
                      }),
              data ->
                  handler.post(
                      () -> {
                        if (token != generation || request != operation) return;
                        WritableMap m = Arguments.createMap();
                        m.putDouble("steps", data.getStep());
                        m.putDouble("recordedAt", System.currentTimeMillis());
                        m.putString("address", address);
                        m.putInt("calcType", data.getCalcType());
                        m.putInt("triaxialX", data.getTriaxialX());
                        m.putInt("triaxialY", data.getTriaxialY());
                        m.putInt("triaxialZ", data.getTriaxialZ());
                        if (authenticatedData != null) {
                          m.putString("firmware", authenticatedData.getDeviceVersion());
                          m.putString("deviceTestVersion", String.valueOf(authenticatedData.getDeviceTestVersion()));
                          m.putInt("deviceNumber", authenticatedData.getDeviceNumber());
                        }
                        m.putDouble("distance", data.getDis());
                        m.putDouble("calories", data.getKcal());
                        finish(m);
                      }));
        });
  }

  private static String sleepClock(TimeData time) {
    if (time == null
        || time.getHour() < 0
        || time.getHour() > 23
        || time.getMinute() < 0
        || time.getMinute() > 59) return null;
    return String.format(Locale.US, "%02d:%02d", time.getHour(), time.getMinute());
  }

  public void readSleep(Promise promise) {
    readSleepWindow(-1, promise);
  }

  public void readSleepDay(double day, Promise promise) {
    if (!Double.isFinite(day) || day != Math.floor(day) || day < 0 || day >= sleepHistoryDays) {
      promise.reject("INPUT", "Sleep day is outside band retention");
      return;
    }
    readSleepWindow((int) day, promise);
  }

  private void readSleepWindow(int selectedDay, Promise promise) {
    readSleepWindow(selectedDay, sleepHistoryDays, false, promise);
  }

  public void readSharedSleepHistory(double days, Promise promise) {
    if (!Double.isFinite(days) || days < 1 || days > 7 || days != Math.floor(days)) {
      promise.reject("INPUT", "Use a valid sleep history window."); return;
    }
    readSleepWindow(-1, (int) days, true, promise);
  }

  private void readSleepWindow(int selectedDay, int requestedDays, boolean shared, Promise promise) {
    handler.post(
        () -> {
          if (!begin(promise, true, 30000)) return;
          final int token = generation, request = operation, days = Math.max(1, Math.min(sleepHistoryDays, requestedDays));
          final LinkedHashMap<String, WritableMap> records = new LinkedHashMap<>();
          final LinkedHashMap<String, WritableMap> rawSessions = new LinkedHashMap<>();
          final boolean[] truncated = {false};
          final int[] lastProgress = {-1};
          try {
            sdk.readSleepDataBySetting(
                code ->
                    handler.post(
                        () -> {
                          if (token == generation
                              && request == operation
                              && code != Code.REQUEST_SUCCESS)
                            fail(
                                "SLEEP",
                                "The band could not read sleep records. Try syncing again.");
                        }),
                new ISleepDataListener() {
                  private boolean current() {
                    return token == generation && request == operation && pending != null;
                  }

                  @Override
                  public void onSleepDataChange(String day, SleepData data) {
                    handler.post(
                        () -> {
                          if (!current() || data == null || data.getAllSleepTime() <= 0) return;
                          String start = sleepClock(data.getSleepDown()),
                              end = sleepClock(data.getSleepUp());
                          String date = data.getDate() == null ? "" : data.getDate();
                          int offset = 0;
                          try {
                            offset = Integer.parseInt(day);
                          } catch (Exception ignored) {
                          }
                          String id = date + "|" + day + "|" + start + "|" + end;
                          if (!records.containsKey(id) && records.size() >= 128) {
                            truncated[0] = true;
                            return;
                          }
                          WritableMap record = Arguments.createMap();
                          record.putString("id", id);
                          record.putString("date", date);
                          RecordedTime.sleep(record, date, start, end);
                          record.putInt("dayOffset", Math.max(0, offset));
                          record.putString("start", start);
                          record.putString("end", end);
                          record.putInt("totalMinutes", Math.max(0, data.getAllSleepTime()));
                          record.putInt("deepMinutes", Math.max(0, data.getDeepSleepTime()));
                          record.putInt("lightMinutes", Math.max(0, data.getLowSleepTime()));
                          record.putInt("wakeCount", Math.max(0, data.getWakeCount()));
                          record.putInt("quality", data.getSleepQulity());
                          if (data instanceof SleepPrecisionData) {
                            SleepPrecisionData precise = (SleepPrecisionData) data;
                            String line = data.getSleepLine();
                            if (line != null && line.matches("[0-4]{1,2880}")) {
                              record.putString("stageLine", line);
                              record.putInt("stageSeconds", 60);
                              record.putString("stageFormat", "precision");
                            }
                            record.putInt("awakeMinutes", Math.max(0, precise.getGetUpDuration()));
                          } else {
                            String line = data.getSleepLine();
                            if (line != null && line.matches("[0-2]{1,576}")) {
                              record.putString("stageLine", line);
                              record.putInt("stageSeconds", 300);
                              record.putString("stageFormat", "standard");
                            }
                          }
                          records.put(id, record);
                          if (shared) {
                            WritableMap session = sharedSleepSession(data, address);
                            if (session != null) rawSessions.put(session.getString("sessionId"), session);
                          }
                        });
                  }

                  @Override
                  public void onSleepProgress(float value) {
                    handler.post(
                        () -> {
                          if (!current()) return;
                          int percent = Math.max(0, Math.min(100, Math.round(value * 100)));
                          if (percent <= lastProgress[0]) return;
                          lastProgress[0] = percent;
                          syncProgress();
                          WritableMap m = Arguments.createMap();
                          m.putInt("progress", percent);
                          emit("sleepProgress", m);
                        });
                  }

                  @Override
                  public void onSleepProgressDetail(String day, int packageNumber) {}

                  @Override
                  public void onReadSleepComplete() {
                    handler.post(
                        () -> {
                          if (!current()) return;
                          WritableArray list = Arguments.createArray();
                          for (WritableMap record : records.values()) list.pushMap(record);
                          WritableMap result = Arguments.createMap();
                          result.putArray("records", list);
                          result.putInt("days", days);
                          result.putBoolean("truncated", truncated[0]);
                          if (shared) {
                            WritableMap snapshot = Arguments.createMap();
                            WritableArray sessions = Arguments.createArray();
                            for (WritableMap session : rawSessions.values()) sessions.pushMap(session);
                            snapshot.putMap("sleep", result);
                            snapshot.putArray("sleepSessions", sessions);
                            finish(snapshot);
                          } else finish(result);
                        });
                  }
                },
                new ReadSleepSetting(Math.max(0, selectedDay), selectedDay >= 0, days));
          } catch (Exception e) {
            fail("SLEEP", "Could not read sleep history: " + e.getMessage());
          }
        });
  }

  private static WritableMap sharedSleepSession(SleepData data, String device) {
    WritableMap anchored = Arguments.createMap();
    RecordedTime.sleep(anchored, data.getDate(), sleepClock(data.getSleepDown()), sleepClock(data.getSleepUp()));
    if (!anchored.hasKey("startAtUtc") || !anchored.hasKey("endAtUtc")) return null;
    String start = anchored.getString("startAtUtc"), end = anchored.getString("endAtUtc");
    try {
      java.text.SimpleDateFormat format = new java.text.SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US);
      format.setTimeZone(java.util.TimeZone.getTimeZone("UTC"));
      format.setLenient(false);
      long startMs = format.parse(start).getTime(), endMs = format.parse(end).getTime();
      if (endMs <= startMs) return null;
      boolean precision = data instanceof SleepPrecisionData;
      int minutes = precision ? ((SleepPrecisionData) data).getOnePointDuration() : 5;
      WritableArray intervals = Arguments.createArray();
      for (SleepHistoryData.Segment point : SleepHistoryData.segments(startMs, endMs, data.getSleepLine(), precision, Math.max(1, minutes) * 60)) {
        WritableMap interval = Arguments.createMap();
        interval.putString("startTime", RecordedTime.iso(point.start));
        interval.putString("endTime", RecordedTime.iso(point.end));
        interval.putString("stage", point.stage);
        intervals.pushMap(interval);
      }
      WritableMap session = Arguments.createMap();
      if (intervals.size() == 0) return null;
      session.putString("sessionId", device + "_" + start + "_" + end);
      session.putString("sessionStartTime", start);
      session.putString("sessionEndTime", end);
      session.putArray("intervals", intervals);
      return session;
    } catch (Exception invalid) { return null; }
  }

  private final Runnable measurementLimit = () -> stopHeartInternal(null);

  public void startHeart(Promise promise) {
    handler.post(
        () -> {
          if (!begin(promise, true, 12000)) return;
          final int token = generation, request = operation;
          measuring = true;
          sdk.startDetectHeart(
              code ->
                  handler.post(
                      () -> {
                        if (token != generation || request != operation || !measuring) return;
                        if (code != Code.REQUEST_SUCCESS) {
                          measuring = false;
                          fail("WRITE", "Heart-rate measurement could not start.");
                        } else {
                          finish(null);
                          handler.postDelayed(measurementLimit, 60000);
                        }
                      }),
              data ->
                  handler.post(
                      () -> {
                        if (token != generation || !measuring) return;
                        WritableMap m = Arguments.createMap();
                        m.putInt("bpm", data.getData());
                        m.putString("status", data.getHeartStatus().name());
                        emit("heart", m);
                      }));
        });
  }

  private void stopHeartInternal(Promise promise) {
    stopHeartInternal(promise, false);
  }

  private void stopHeartInternal(Promise promise, boolean force) {
    handler.removeCallbacks(measurementLimit);
    if (!measuring && !force) {
      if (promise != null) promise.resolve(null);
      return;
    }
    if (!measuring) {
      workoutHeartActive = false;
      if (ready && initialized) {
        try {
          sdk.stopDetectHeart(
              code ->
                  android.util.Log.i(
                      "PulseBand", "Force stopDetectHeart response code=" + code));
        } catch (Exception ignored) {
        }
      }
      if (promise != null) promise.resolve(null);
      return;
    }
    // Cancelling a start request must not leave its promise unresolved.
    fail("CANCELLED", "Heart-rate measurement stopped.");
    measuring = false;
    stopping = true;
    final int token = generation;
    final Runnable stopTimeout =
        () -> {
          if (token == generation && stopping) {
            if (promise != null) promise.reject("TIMEOUT", "Stop request timed out.");
            reset("Stop request timed out");
          }
        };
    handler.postDelayed(stopTimeout, 10000);
    sdk.stopDetectHeart(
        code ->
            handler.post(
                () -> {
                  handler.removeCallbacks(stopTimeout);
                  if (token != generation) return;
                  stopping = false;
                  if (promise != null) {
                    if (code == Code.REQUEST_SUCCESS) promise.resolve(null);
                    else
                      promise.reject("WRITE", "Could not stop measurement. Disconnect the band.");
                  }
                }));
    WritableMap m = Arguments.createMap();
    m.putBoolean("measuring", false);
    emit("measurement", m);
  }

  private void stopAllSensorsInternal(boolean stopSport, Runnable afterStop) {
    if (!ready || !initialized) {
      stopHeartInternal(null, false);
      stopLocationWatchInternal();
      if (afterStop != null) afterStop.run();
      return;
    }
    if (stopSport || !userStartedWorkout) {
      stopWorkoutTelemetryState();
      stopLocationWatchInternal();
    }
    final int token = generation;
    final java.util.concurrent.atomic.AtomicBoolean done =
        new java.util.concurrent.atomic.AtomicBoolean(false);
    Runnable finishStep =
        () -> {
          if (done.compareAndSet(false, true) && afterStop != null) afterStop.run();
        };
    if (afterStop != null) handler.postDelayed(finishStep, 700);
    stopHeartInternal(null, true);
    if (features.isMeasuring()) features.stop(code -> {});
    if (stopSport || !userStartedWorkout) {
      features.stopSportModel(
          workoutSport,
          code ->
              handler.post(
                  () -> {
                    if (token == generation) finishStep.run();
                  }));
    } else {
      finishStep.run();
    }
  }

  public void stopSensors(boolean includeSport, Promise promise) {
    enqueueBle(
        promise,
        () -> {
          if (!ready || !initialized) {
            promise.resolve(null);
            handler.post(this::drainBleQueue);
            return;
          }
          stopAllSensorsInternal(
              includeSport,
              () -> {
                promise.resolve(null);
                handler.post(this::drainBleQueue);
              });
        });
  }

  public void stopHeart(Promise promise) {
    handler.post(() -> stopHeartInternal(promise));
  }

  public void getRememberedBand(Promise promise) {
    handler.post(
        () -> {
          try {
            promise.resolve(preferences.publicState(ready, address));
          } catch (Exception storage) {
            promise.reject(
                "SAVED_STATE",
                "Saved band settings could not be restored. Select your band again.");
          }
        });
  }

  public void reconnectRememberedBand(Promise promise) {
    handler.post(
        () -> {
          try {
            String mac = preferences.address();
            if (mac == null) {
              promise.reject("NO_SAVED_BAND", "Connect a band first.");
              return;
            }
            connect(mac, preferences.password(), promise);
          } catch (Exception storage) {
            promise.reject(
                "SAVED_STATE", "Saved connection could not be restored. Select your band again.");
          }
        });
  }

  public void closeConnection(Promise promise) {
    handler.post(
        () -> {
          stopHeartInternal(null);
          onHostPause();
          promise.resolve(null);
        });
  }

  public void disconnect(Promise promise) {
    handler.post(
        () -> {
          if (disconnecting) {
            promise.reject("BUSY", "The band is still being released from Bluetooth.");
            return;
          }
          disconnecting = true;
          explicitStop = true;
          if (widgetRefresh.active()) completeWidgetRefresh(widgetRefresh.ticket(), "Band disconnected", false);
          workoutActive = false;
          userStartedWorkout = false;
          workoutSport = null;
          preferences.saveBackgroundWorkout(null);
          handler.removeCallbacks(workoutExpiry);
          cancelRetry();
          BandCompanionSetup.stopObserving(context);
          final String mac = address != null ? address : preferences.address();
          try {
            preferences.setAutoReconnect(false);
          } catch (Exception storage) {
            error(
                "The band will disconnect, but automatic reconnection could not be disabled in"
                    + " storage.");
          }
          stopAllSensorsInternal(
              true,
              () -> {
                // Releasing the app's BLE link does not require deleting Android's pairing.
                reset("Disconnected");
                updateBackgroundPolicy();
                finishDisconnect(mac, promise, System.currentTimeMillis() + 5000);
              });
        });
  }

  private void finishDisconnect(String mac, Promise promise, long deadline) {
    try {
      BluetoothManager manager =
          (BluetoothManager)
              context.getSystemService(Context.BLUETOOTH_SERVICE);
      BluetoothAdapter adapter = manager == null ? null : manager.getAdapter();
      BluetoothDevice device = adapter != null && mac != null ? adapter.getRemoteDevice(mac) : null;
      boolean released =
          device == null
              || !adapter.isEnabled()
              || manager.getConnectionState(device, BluetoothProfile.GATT)
                  == BluetoothProfile.STATE_DISCONNECTED;
      if (!released && System.currentTimeMillis() < deadline) {
        handler.postDelayed(() -> finishDisconnect(mac, promise, deadline), 250);
        return;
      }
      WritableMap result = Arguments.createMap();
      result.putBoolean("manualForgetRequired", false);
      result.putBoolean("released", released);
      disconnecting = false;
      promise.resolve(result);
    } catch (Exception restricted) {
      WritableMap result = Arguments.createMap();
      result.putBoolean("manualForgetRequired", false);
      result.putBoolean("released", false);
      disconnecting = false;
      promise.resolve(result);
    }
  }

  public void openBluetoothSettings(Promise promise) {
    try {
      context
          .startActivity(
              new android.content.Intent(android.provider.Settings.ACTION_BLUETOOTH_SETTINGS)
                  .addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK));
      promise.resolve(null);
    } catch (Exception e) {
      promise.reject(
          "BLUETOOTH_SETTINGS", "Open Android Settings → Bluetooth and unpair your band.");
    }
  }

  public void getAccountState(Promise promise) {
    try {
      promise.resolve(preferences.readAccount());
    } catch (Exception e) {
      promise.resolve(null);
    }
  }

  void getWellnessScores(String owner, String device, Promise promise) {
    healthStorage.execute(() -> {
      try { promise.resolve(preferences.getWellnessScores(owner, device)); }
      catch (Exception unavailable) { promise.reject("SCORE_CACHE", "Saved scores could not be read."); }
    });
  }

  void saveWellnessScores(String owner, String device, String json, Promise promise) {
    healthStorage.execute(() -> {
      try { preferences.saveWellnessScores(owner, device, json); promise.resolve(null); }
      catch (Exception unavailable) { promise.reject("SCORE_CACHE", "Scores could not be saved offline."); }
    });
  }

  public void setAccountState(String json, Promise promise) {
    try {
      preferences.writeAccount(json);
      handler.post(() -> {
        if (!hasAccount()) {
          explicitStop = true;
          if (widgetRefresh.active()) completeWidgetRefresh(widgetRefresh.ticket(), "Sign in to refresh steps", false);
          workoutActive = false;
          workoutSport = null;
          preferences.saveBackgroundWorkout(null);
          handler.removeCallbacks(workoutExpiry);
          cancelRetry();
          BandCompanionSetup.stopObserving(context);
          stopHeartInternal(null);
          reset("Signed out");
        } else explicitStop = false;
        updateBackgroundPolicy();
      });
      promise.resolve(null);
    } catch (Exception e) {
      promise.reject("ACCOUNT_STORAGE", e.getMessage());
    }
  }

  private void registerCallReceiver() {
    if (phoneReceiver != null || !preferences.callAlerts()) return;
    if (context.checkSelfPermission(Manifest.permission.READ_PHONE_STATE)
        != PackageManager.PERMISSION_GRANTED) return;
    phoneReceiver =
        new BroadcastReceiver() {
          @Override
          public void onReceive(Context context, Intent intent) {
            if (!ready || !preferences.callAlerts()) return;
            String state = intent.getStringExtra(TelephonyManager.EXTRA_STATE);
            if (TelephonyManager.EXTRA_STATE_RINGING.equals(state)) {
              String number = intent.getStringExtra(TelephonyManager.EXTRA_INCOMING_NUMBER);
              queueAlert(done -> features.sendCallAlert("Incoming call", number, done));
            } else if (TelephonyManager.EXTRA_STATE_OFFHOOK.equals(state)
                || TelephonyManager.EXTRA_STATE_IDLE.equals(state)) {
              queueAlert(done -> features.clearCallAlert(done));
            }
          }
        };
    IntentFilter filter = new IntentFilter(TelephonyManager.ACTION_PHONE_STATE_CHANGED);
    if (Build.VERSION.SDK_INT >= 33) {
      context
          .registerReceiver(phoneReceiver, filter, Context.RECEIVER_EXPORTED);
    } else {
      context.registerReceiver(phoneReceiver, filter);
    }
  }

  private void unregisterCallReceiver() {
    if (phoneReceiver != null) {
      try {
        context.unregisterReceiver(phoneReceiver);
      } catch (Exception ignored) {
      }
      phoneReceiver = null;
    }
  }

  void onMessageNotification(ESocailMsg type, String title, String body) {
    handler.post(
        () -> {
          if (!ready || !preferences.callAlerts()) return;
          if (type == ESocailMsg.SMS) queueAlert(done -> features.sendSmsAlert(title, body, done));
          else queueAlert(done -> features.sendSocialAlert(type, title, body, done));
        });
  }

  public void isNotificationAccessEnabled(Promise promise) {
    try {
      String flat =
          Settings.Secure.getString(
              context.getContentResolver(), "enabled_notification_listeners");
      String pkg = context.getPackageName();
      promise.resolve(flat != null && flat.contains(pkg));
    } catch (Exception e) {
      promise.resolve(false);
    }
  }

  public void openNotificationAccessSettings(Promise promise) {
    try {
      context
          .startActivity(
              new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS)
                  .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
      promise.resolve(null);
    } catch (Exception e) {
      promise.reject("NOTIFICATION_ACCESS", "Open Android Settings → Notification access.");
    }
  }

  public void getCallAlertsEnabled(Promise promise) {
    promise.resolve(preferences.callAlerts());
  }

  public void setCallAlertsEnabled(boolean enabled, Promise promise) {
    handler.post(
        () -> {
          try {
            preferences.setCallAlerts(enabled);
            if (enabled) registerCallReceiver();
            else { unregisterCallReceiver(); alerts.clear(); }
            if (enabled) BandCompanionSetup.observeIfAssociated(context);
            retriesPaused = false;
            retryAttempt = 0;
            resumeConnection();
            promise.resolve(enabled);
          } catch (Exception e) {
            promise.reject("CALL_ALERTS", e.getMessage());
          }
        });
  }

  public void authenticateAndGetCapabilities(String password, Promise promise) {
    enqueueBle(
        promise,
        () -> {
          if (!ready || address == null) {
            promise.reject("DISCONNECTED", "Connect your band first.");
            return;
          }
          String pwd = password == null ? "" : password.trim();
          if (pwd.isEmpty()) {
            resolveCapabilitiesPayload(promise);
            return;
          }
          if (!pwd.matches("[0-9]{4}")) {
            promise.reject("INPUT", "Use a four-digit band password.");
            return;
          }
          if (!begin(promise, true, 15000)) return;
          final int token = generation, request = operation;
          final PwdData[] pwdBox = {authenticatedData};
          final boolean[] fnDone = {false};
          Runnable maybeFinish =
              () -> {
                if (token != generation || request != operation || pending == null) return;
                if (pwdBox[0] != null && fnDone[0]) {
                  authenticatedData = pwdBox[0];
                  finish(buildCapabilitiesPayload());
                }
              };
          sdk.confirmDevicePwd(
              write ->
                  handler.post(
                      () -> {
                        if (token == generation && request == operation && write != Code.REQUEST_SUCCESS)
                          fail("AUTH", "Password request failed.");
                      }),
              new IPwdDataListener() {
                public void onPwdDataChange(PwdData data) {
                  handler.post(
                      () -> {
                        if (token != generation || request != operation || pending == null) return;
                        if (data.getmStatus() != EPwdStatus.CHECK_SUCCESS
                            && data.getmStatus() != EPwdStatus.CHECK_AND_TIME_SUCCESS) {
                          fail("AUTH", "Band rejected the password.");
                          return;
                        }
                        pwdBox[0] = data;
                        maybeFinish.run();
                      });
                }

                public void onConnectionConfirmTimeout() {
                  handler.post(
                      () -> {
                        if (token == generation && request == operation)
                          fail("AUTH", "Band confirmation timed out.");
                      });
                }
              },
              new IDeviceFuctionDataListener() {
                public void onFunctionSupportDataChange(FunctionDeviceSupportData data) {
                  handler.post(
                      () -> {
                        if (token != generation || request != operation) return;
                        if (data.getWathcDay() > 0) sleepHistoryDays = Math.min(7, data.getWathcDay());
                        features.setHistoryDays(data.getWathcDay());
                        features.setHeartSupport(data.getHeartDetect());
                        fnDone[0] = true;
                        maybeFinish.run();
                      });
                }
                public void onDeviceFunctionPackage1Report(DeviceFunctionPackage1 d) {}
                public void onDeviceFunctionPackage2Report(DeviceFunctionPackage2 d) {}
                public void onDeviceFunctionPackage3Report(DeviceFunctionPackage3 d) {}
                public void onDeviceFunctionPackage4Report(DeviceFunctionPackage4 d) {}
                public void onDeviceFunctionPackage5Report(DeviceFunctionPackage5 d) {}
              },
              new ISocialMsgDataListener() {
                public void onSocialMsgSupportDataChange(FunctionSocailMsgData d) {}
                public void onSocialMsgSupportDataChange2(FunctionSocailMsgData d) {}
              },
              d -> {},
              pwd,
              true);
        });
  }

  private WritableMap buildCapabilitiesPayload() {
    WritableMap caps = features.capabilities(sdk);
    String name = resolvedDeviceName(address);
    caps.putBoolean("authenticated", true);
    caps.putString("deviceId", address == null ? "" : address);
    caps.putString("deviceName", name);
    caps.putString("deviceModel", features.resolveDeviceModel(name));
    caps.putString("sdkVersion", "2.3.95.15");
    if (authenticatedData != null) {
      caps.putString("firmware", authenticatedData.getDeviceVersion());
      caps.putString("deviceTestVersion", String.valueOf(authenticatedData.getDeviceTestVersion()));
      caps.putInt("deviceNumber", authenticatedData.getDeviceNumber());
    }
    return caps;
  }

  private void resolveCapabilitiesPayload(Promise promise) {
    try {
      WritableMap caps = buildCapabilitiesPayload();
      try { preferences.capabilities(address, caps); } catch (Exception ignored) {}
      promise.resolve(caps);
      handler.post(this::drainBleQueue);
    } catch (Exception e) {
      promise.reject("FEATURES", e.getMessage());
      handler.post(this::drainBleQueue);
    }
  }

  public void enableContinuousTracking(Promise promise) {
    enqueueBle(promise, () -> deviceCommand("enableContinuousTracking", Arguments.createMap(), promise));
  }

  private long lastRrProbeAt;

  /** Reads existing storage only. No sensor settings, streams, or retries are enabled. */
  public void readRrHistory(double requestedDay, double requestedPosition, Promise promise) {
    if (!Double.isFinite(requestedDay) || requestedDay != Math.rint(requestedDay)
        || requestedDay < 0 || requestedDay > 2 || !Double.isFinite(requestedPosition)
        || requestedPosition != Math.rint(requestedPosition) || requestedPosition < 0 || requestedPosition > 1440) {
      promise.reject("RR_ARGUMENT", "Choose today, yesterday, or the day before and a block from 0 to 1440.");
      return;
    }
    final long queuedAt = SystemClock.elapsedRealtime();
    enqueueBle(promise, () -> {
      long now = SystemClock.elapsedRealtime();
      if (!foreground || now - queuedAt > 15000) {
        promise.reject("RR_NOT_VISIBLE", "Keep the app open and wait for the current sync to finish before testing RR history.");
        handler.post(this::drainBleQueue);
        return;
      }
      if (lastRrProbeAt != 0 && now - lastRrProbeAt < 30000) {
        promise.reject("RR_COOLDOWN", "Wait 30 seconds between one-shot RR reads.");
        handler.post(this::drainBleQueue);
        return;
      }
      if (!begin(promise, true, 20000)) return;
      lastRrProbeAt = now;
      final int token = generation, request = operation;
      final long started = now;
      final com.veepoo.protocol.model.DayState day = com.veepoo.protocol.model.DayState.values()[(int) requestedDay];
      final LinkedHashMap<String, RRIntervalData> blocks = new LinkedHashMap<>();
      final int[] samples = {0};
      final boolean[] capped = {false};
      final Runnable complete = () -> {
        if (token != generation || request != operation || pending == null) return;
        WritableMap result = Arguments.createMap();
        WritableArray records = Arguments.createArray();
        for (RRIntervalData block : blocks.values()) {
          WritableMap row = Arguments.createMap();
          row.putInt("blockNumber", block.getBlockNumber());
          row.putInt("totalBlocks", block.getTotalBlock());
          row.putInt("dayState", block.getDayState());
          RecordedTime.local(row, block.getDate());
          WritableArray values = Arguments.createArray();
          if (block.getData() != null) for (int value : block.getData()) values.pushInt(value);
          row.putArray("rawIntervals", values);
          records.pushMap(row);
        }
        result.putString("firmware", authenticatedData == null ? "unknown" : authenticatedData.getDeviceVersion());
        result.putInt("deviceNumber", authenticatedData == null ? 0 : authenticatedData.getDeviceNumber());
        result.putString("requestedDay", day.name());
        result.putInt("position", (int) requestedPosition);
        result.putString("unit", "unverified-sdk-unit");
        result.putBoolean("complete", !capped[0]);
        result.putDouble("elapsedMs", SystemClock.elapsedRealtime() - started);
        result.putArray("blocks", records);
        blocks.clear();
        finish(result);
        if (capped[0]) reset("RR history read stopped at its safety limit");
      };
      // Preserve any partial packets while ending the radio transfer at 20s.
      // Reset invalidates late callbacks and cancels the vendor operation.
      handler.removeCallbacks(timeout);
      timeout = () -> { capped[0] = true; complete.run(); };
      handler.postDelayed(timeout, 20000);
      IRRIntervalProgressListener listener = new IRRIntervalProgressListener() {
        private void accept(RRIntervalData row) {
          if (row == null || capped[0]) return;
          String key = row.getBlockNumber() + ":" + String.valueOf(row.getDate());
          if (blocks.containsKey(key)) return;
          int count = row.getData() == null ? 0 : row.getData().length;
          if (blocks.size() >= 1440 || count > 600 || samples[0] + count > 86400) {
            capped[0] = true;
            return;
          }
          blocks.put(key, row);
          samples[0] += count;
        }
        @Override public void onReadRRIntervalProgressChanged(float progress, RRIntervalData row) {
          handler.post(() -> {
            if (token != generation || request != operation || pending == null) return;
            accept(row);
            if (capped[0]) complete.run();
          });
        }
        @Override public void onReadRRIntervalComplete(com.veepoo.protocol.model.DayState returnedDay, java.util.List<RRIntervalData> rows) {
          handler.post(() -> {
            if (token != generation || request != operation || pending == null || returnedDay != day) return;
            if (rows != null) for (RRIntervalData row : rows) accept(row);
            complete.run();
          });
        }
      };
      try {
        sdk.readRRIntervalByDay(code -> handler.post(() -> {
          if (token == generation && request == operation && pending != null && code != Code.REQUEST_SUCCESS)
            fail("RR_WRITE", "RR-history request was not accepted (code " + code + ").");
        }), listener, day, (int) requestedPosition);
      } catch (Exception error) {
        fail("RR_HISTORY", "The SDK could not read RR history: " + error.getMessage());
      }
    });
  }

  public void syncRawOriginData(double days, Promise promise) {
    enqueueBle(
        promise,
        () -> {
          WritableMap options = Arguments.createMap();
          options.putDouble("days", Double.isFinite(days) && days > 0 ? days : sleepHistoryDays);
          deviceCommand("rawOriginData", options, promise);
        });
  }

  public void syncRawSleepData(double days, Promise promise) {
    enqueueBle(
        promise,
        () -> {
          if (!begin(promise, true, 30000)) return;
          final int token = generation, request = operation;
          final int requested = Double.isFinite(days) && days > 0 ? (int) days : sleepHistoryDays;
          final int clampedDays = Math.max(1, Math.min(sleepHistoryDays, requested));
          final LinkedHashMap<String, WritableMap> sessionsById = new LinkedHashMap<>();
          final String deviceKey = address == null || address.isEmpty() ? "band" : address;
          try {
            sdk.readSleepDataBySetting(
                code ->
                    handler.post(
                        () -> {
                          if (token == generation && request == operation && code != Code.REQUEST_SUCCESS)
                            fail("SLEEP", "The band could not read raw sleep records.");
                        }),
                new ISleepDataListener() {
                  private boolean current() {
                    return token == generation && request == operation && pending != null;
                  }

                  @Override
                  public void onSleepDataChange(String day, SleepData data) {
                    handler.post(
                        () -> {
                          if (!current() || data == null || data.getAllSleepTime() <= 0) return;
                          String start = sleepClock(data.getSleepDown());
                          String end = sleepClock(data.getSleepUp());
                          String date = data.getDate() == null ? "" : data.getDate();

                          WritableMap anchored = Arguments.createMap();
                          RecordedTime.sleep(anchored, date, start, end);
                          if (!anchored.hasKey("startAtUtc") || !anchored.hasKey("endAtUtc")) return;
                          String sessionStartTime = anchored.getString("startAtUtc");
                          String sessionEndTime = anchored.getString("endAtUtc");
                          String sessionId = deviceKey + "_" + sessionStartTime + "_" + sessionEndTime;
                          if (sessionsById.containsKey(sessionId) || sessionsById.size() >= 128) return;

                          long startMs;
                          long endMs;
                          try {
                            java.text.SimpleDateFormat fmt = new java.text.SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US);
                            fmt.setTimeZone(java.util.TimeZone.getTimeZone("UTC"));
                            startMs = fmt.parse(sessionStartTime).getTime();
                            endMs = fmt.parse(sessionEndTime).getTime();
                          } catch (Exception e) {
                            return;
                          }
                          if (endMs <= startMs) return;

                          WritableArray sessionIntervals = Arguments.createArray();
                          String line = data.getSleepLine();
                          boolean precision = data instanceof SleepPrecisionData;
                          long stepMs = 300000L;
                          if (precision) {
                            int pointMin = ((SleepPrecisionData) data).getOnePointDuration();
                            stepMs = (pointMin > 0 ? pointMin : 1) * 60000L;
                          }
                          if (line != null && !line.isEmpty()) {
                            String currentStage = null;
                            long segStartMs = startMs;
                            int maxSteps = (int) Math.min(line.length(), Math.ceil((double) (endMs - startMs) / stepMs));
                            for (int i = 0; i < maxSteps; i++) {
                              char c = line.charAt(i);
                              String stage;
                              if (precision) {
                                stage = c == '0' ? "deep" : c == '1' ? "light" : c == '2' ? "rem" : "awake";
                              } else {
                                stage = c == '0' ? "light" : c == '1' ? "deep" : "awake";
                              }
                              if (currentStage == null) {
                                currentStage = stage;
                                segStartMs = startMs + i * stepMs;
                              } else if (!currentStage.equals(stage)) {
                                long segEndMs = Math.min(endMs, startMs + i * stepMs);
                                if (segEndMs > segStartMs) {
                                  WritableMap item = Arguments.createMap();
                                  item.putString("startTime", RecordedTime.iso(segStartMs));
                                  item.putString("endTime", RecordedTime.iso(segEndMs));
                                  item.putString("stage", currentStage);
                                  sessionIntervals.pushMap(item);
                                }
                                currentStage = stage;
                                segStartMs = startMs + i * stepMs;
                              }
                            }
                            if (currentStage != null) {
                              long segEndMs = Math.min(endMs, startMs + maxSteps * stepMs);
                              if (segEndMs > segStartMs) {
                                WritableMap item = Arguments.createMap();
                                item.putString("startTime", RecordedTime.iso(segStartMs));
                                item.putString("endTime", RecordedTime.iso(segEndMs));
                                item.putString("stage", currentStage);
                                sessionIntervals.pushMap(item);
                              }
                            }
                          } else {
                            WritableMap item = Arguments.createMap();
                            item.putString("startTime", sessionStartTime);
                            item.putString("endTime", sessionEndTime);
                            item.putString("stage", "light");
                            sessionIntervals.pushMap(item);
                          }

                          WritableMap session = Arguments.createMap();
                          session.putString("sessionId", sessionId);
                          session.putString("sessionStartTime", sessionStartTime);
                          session.putString("sessionEndTime", sessionEndTime);
                          session.putArray("intervals", sessionIntervals);
                          sessionsById.put(sessionId, session);
                        });
                  }

                  @Override public void onSleepProgress(float value) {}
                  @Override public void onSleepProgressDetail(String day, int packageNumber) {}

                  @Override
                  public void onReadSleepComplete() {
                    handler.post(
                        () -> {
                          if (!current()) return;
                          WritableArray out = Arguments.createArray();
                          WritableArray emitted = Arguments.createArray();
                          for (WritableMap row : sessionsById.values()) {
                            WritableMap copy = Arguments.createMap();
                            copy.merge(row);
                            out.pushMap(row);
                            emitted.pushMap(copy);
                          }
                          WritableMap event = Arguments.createMap();
                          event.putArray("sessions", emitted);
                          emit("rawSleepData", event);
                          finish(out);
                        });
                  }
                },
                new ReadSleepSetting(0, false, clampedDays));
          } catch (Exception e) {
            fail("SLEEP", "Could not read raw sleep history: " + e.getMessage());
          }
        });
  }

  public void readSportGpsData(Promise promise) {
    enqueueBle(promise, () -> deviceCommand("workoutHistory", Arguments.createMap(), promise));
  }

  public void startEcgStream(Promise promise) {
    enqueueBle(
        promise,
        () -> {
          WritableMap opts = Arguments.createMap();
          opts.putString("kind", "ecg");
          deviceCommand("measure", opts, promise);
        });
  }

  public void getLastSyncedTimestamp(String mac, Promise promise) {
    healthStorage.execute(
        () -> {
          try {
            promise.resolve(preferences.getLastSyncedTimestamp(mac));
          } catch (Exception e) {
            promise.reject("SYNC_STORAGE", e.getMessage());
          }
        });
  }

  public void setLastSyncedTimestamp(String mac, String isoTimestamp, Promise promise) {
    healthStorage.execute(
        () -> {
          try {
            preferences.setLastSyncedTimestamp(mac, isoTimestamp);
            promise.resolve(null);
          } catch (Exception e) {
            promise.reject("SYNC_STORAGE", e.getMessage());
          }
        });
  }

  void onHostResume() {
    handler.post(() -> {
      foreground = true;
      transfers.setForeground(true, SystemClock.elapsedRealtime());
      syncProgress();
      android.util.Log.i("PulseBand", "App foreground: connected=" + ready + " syncing=" + !transfers.isEmpty());
      if (userStartedWorkout && workoutActive && !"PAUSED".equals(workoutLastRunState)) {
        workoutHeartAttempts = 0;
        handler.removeCallbacks(workoutTelemetryPoll);
        handler.postDelayed(workoutTelemetryPoll, 500);
        handler.postDelayed(this::startWorkoutHeart, 1000);
      }
      retriesPaused = false;
      retryAttempt = 0;
      registerCallReceiver();
      if (preferences.callAlerts() && preferences.autoReconnect() && hasAccount()) BandCompanionSetup.observeIfAssociated(context);
      updateBackgroundPolicy();
      if (canReconnect() && BandConnectionPolicy.foregroundReconnect(ready, pending != null, scanning, disconnecting)) {
        cancelRetry();
        reconnectRememberedBand(silentPromise());
      } else scheduleReconnect();
    });
  }

  void onHostPause() {
    handler.post(() -> {
      foreground = false;
      transfers.setForeground(false, SystemClock.elapsedRealtime());
      syncProgress();
      handler.removeCallbacks(workoutTelemetryPoll);
      if (workoutHeartActive) { workoutHeartActive = false; stopHeartInternal(null, true); }
      stopScan();
      boolean transferring = !transfers.isEmpty() || (pending != null && !features.isMeasuring());
      android.util.Log.i("PulseBand", "App background: transfer=" + transferring + " service=" + serviceRequested);
      if (BandConnectionPolicy.stopSensorsOnPause(userStartedWorkout, transferring)) {
        stopHeartInternal(null, true);
        stopLocationWatchInternal();
      }
      if (features.isMeasuring() && !transferring) {
        features.stop(code -> {});
        reset("Measurement interrupted in background");
      }
      updateBackgroundPolicy();
    });
  }

  void onHostDestroy() {
    handler.post(() -> {
      stopLocationWatchInternal();
      onHostPause();
    });
  }
}
