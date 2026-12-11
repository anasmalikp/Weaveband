package com.pulseband;

import android.Manifest;
import android.bluetooth.*;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageManager;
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
  private static boolean initialized;
  private boolean ready, scanning, measuring;
  private String address;
  private String selectedAddress;
  private int generation, operation;
  private boolean stopping;
  private boolean disconnecting;
  private int sleepHistoryDays = 3;
  private Promise pending;
  private Runnable timeout;
  private IABleConnectStatusListener connectionListener;
  private final BandFeatures features;
  private final BandPreferences preferences;
  private final WellnessOutbox wellnessOutbox;
  private final java.util.concurrent.ExecutorService healthStorage =
      java.util.concurrent.Executors.newSingleThreadExecutor();
  private PwdData authenticatedData;
  private boolean functionReady;
  private BroadcastReceiver phoneReceiver;

  private static BandConnectionManager instance;
  private final Context context;
  private java.lang.ref.WeakReference<ReactApplicationContext> bridge = new java.lang.ref.WeakReference<>(null);
  private boolean foreground, workoutActive, retriesPaused, explicitStop;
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
  private final java.util.Set<Integer> transfers = new java.util.HashSet<>();
  private final Runnable transferExpiry = this::expireTransfers;

  private void expireTransfers() {
    transfers.clear();
    updateBackgroundPolicy();
  }

  void beginBackgroundTransfer(Promise promise) {
    handler.post(() -> {
      if (!ready) { promise.resolve(null); return; }
      int token = ++nextTransfer;
      if (transfers.isEmpty()) handler.postDelayed(transferExpiry, 180_000);
      transfers.add(token);
      promise.resolve(token);
    });
  }

  void endBackgroundTransfer(double token, Promise promise) {
    handler.post(() -> {
      transfers.remove((int) token);
      if (transfers.isEmpty()) handler.removeCallbacks(transferExpiry);
      updateBackgroundPolicy();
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
    return hasAccount() && (widgetRefresh.active() || (!explicitStop && preferences.autoReconnect()
        && BandConnectionPolicy.retain(preferences.callAlerts(), workoutActive, foreground, pending != null || !transfers.isEmpty())));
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
      workoutSport = null;
      preferences.saveBackgroundWorkout(null);
      handler.removeCallbacks(workoutExpiry);
      cancelRetry();
      BandCompanionSetup.stopObserving(context);
      try { preferences.setAutoReconnect(false); } catch (Exception ignored) {}
      stopHeartInternal(null);
      reset("Background connection stopped by user");
      updateBackgroundPolicy();
    });
  }

  private void updateWorkout(ReadableMap data, String confirmedControl) {
    if (data == null) return;
    boolean wasActive = workoutActive;
    String state = data.hasKey("runState") ? data.getString("runState") : "";
    String legacy = data.hasKey("oprateStauts") ? data.getString("oprateStauts") : "";
    String device = data.hasKey("deviceStauts") ? data.getString("deviceStauts") : "";
    if ("FINISHED".equals(state) || "NOT_STARTED".equals(state) || "CLOSE_SUCCESS".equals(legacy)
        || "DEVICE_FREE".equals(device) || (data.hasKey("stopped") && data.getBoolean("stopped"))) {
      workoutActive = false;
    } else if ("RUNNING".equals(state) || "RESUMING".equals(state) || "PAUSED".equals(state)
        || "OPEN_SUCCESS".equals(legacy) || "DEVICE_HAD_START_BEFORE".equals(device)) {
      workoutActive = true;
    } else if ("STOP".equals(confirmedControl)) workoutActive = false;
    else if ("START".equals(confirmedControl) || "RESUME".equals(confirmedControl) || "PAUSE".equals(confirmedControl)) workoutActive = true;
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
    armWorkoutExpiry();
    wellnessOutbox = new WellnessOutbox(context, preferences);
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
    if (type.equals("deviceFeature") && data.hasKey("kind") && "workout".equals(data.getString("kind")) && data.hasKey("data")) {
      updateWorkout(data.getMap("data"), null);
    }
    ReactApplicationContext current = bridge.get();
    if (current == null || !current.hasActiveReactInstance()) return;
    data.putString("type", type);
    current.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter.class).emit("BandEvent", data);
  }

  private void state(String value) {
    WritableMap m = Arguments.createMap();
    m.putString("state", value);
    if (address != null) m.putString("address", address);
    android.util.Log.i("PulseBand", "Connection state: " + value);
    emit("state", m);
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
    if (!initialized) {
      sdk.init(c);
      sdk.setDeviceShowConfirm(false);
      initialized = true;
    }
  }

  private boolean begin(Promise promise, boolean requiresReady, int milliseconds) {
    try {
      prepare();
    } catch (Exception e) {
      promise.reject("BLUETOOTH", e.getMessage());
      return false;
    }
    if (pending != null || sendingAlert || stopping || disconnecting || (measuring && requiresReady)) {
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
          fail("TIMEOUT", "The band did not respond. Reconnect and try again.");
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
    features.reset();
    sleepHistoryDays = 3;
    ready = false;
    measuring = false;
    stopping = false;
    handler.removeCallbacks(measurementLimit);
    fail("DISCONNECTED", message);
    String previousAddress = address;
    address = null;
    if (initialized) {
      if (previousAddress != null)
        sdk.unregisterConnectStatusListener(previousAddress, connectionListener);
      try {
        sdk.stopScanDevice();
        sdk.disconnectWatch(code -> {});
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
          explicitStop = true;
          if (address != null || pending != null) reset("Switching band connection");
          if (!begin(promise, false, 35000)) return;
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
                        }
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
                      }));
        });
  }

  private void completeAuthentication(int token, String mac, String password) {
    if (token != generation || ready || authenticatedData == null || !functionReady) return;
    ready = true;
    try {
      if (!widgetConnection) preferences.rememberConnection(mac, password, resolvedDeviceName(mac));
    } catch (Exception storage) {
      error("Connected, but this phone could not remember the band.");
    }
    WritableMap m = Arguments.createMap();
    m.putString("firmware", authenticatedData.getDeviceVersion());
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
            promise.resolve(null);
          } catch (Exception e) {
            promise.reject("WELLNESS_STORAGE", e.getMessage());
          }
        });
  }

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
          int deadline =
              action.equals("measure") ? 90000 : action.endsWith("History") ? 60000 : 12000;
          if (!begin(promise, true, deadline)) return;
          android.util.Log.i("PulseBand", "Command: " + action);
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
          updateWorkout((ReadableMap) result, options.getString("control"));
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
    handler.post(
        () -> {
          if (!begin(promise, true, 30000)) return;
          final int token = generation, request = operation, days = sleepHistoryDays;
          final LinkedHashMap<String, WritableMap> records = new LinkedHashMap<>();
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
                          finish(result);
                        });
                  }
                },
                new ReadSleepSetting(Math.max(0, selectedDay), selectedDay >= 0, days));
          } catch (Exception e) {
            fail("SLEEP", "Could not read sleep history: " + e.getMessage());
          }
        });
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
    handler.removeCallbacks(measurementLimit);
    if (!measuring) {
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
          workoutSport = null;
          preferences.saveBackgroundWorkout(null);
          handler.removeCallbacks(workoutExpiry);
          cancelRetry();
          BandCompanionSetup.stopObserving(context);
          final String mac = address != null ? address : preferences.address();
          stopHeartInternal(null);
          try {
            preferences.setAutoReconnect(false);
          } catch (Exception storage) {
            error(
                "The band will disconnect, but automatic reconnection could not be disabled in"
                    + " storage.");
          }
          // Releasing the app's BLE link does not require deleting Android's pairing.
          reset("Disconnected");
          updateBackgroundPolicy();
          finishDisconnect(mac, promise, System.currentTimeMillis() + 5000);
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
    caps.putBoolean("authenticated", true);
    caps.putString("deviceId", address == null ? "" : address);
    caps.putString("deviceName", resolvedDeviceName(address));
    caps.putString("sdkVersion", "2.3.95.15");
    if (authenticatedData != null) {
      caps.putString("firmware", authenticatedData.getDeviceVersion());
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
          final java.util.List<WritableMap> intervals = new java.util.ArrayList<>();
          final LinkedHashMap<String, Boolean> seenSessions = new LinkedHashMap<>();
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
                          String key = date + "|" + start + "|" + end;
                          if (seenSessions.containsKey(key)) return;
                          seenSessions.put(key, true);

                          WritableMap anchored = Arguments.createMap();
                          RecordedTime.sleep(anchored, date, start, end);
                          if (!anchored.hasKey("startAtUtc") || !anchored.hasKey("endAtUtc")) return;
                          long startMs;
                          try {
                            java.text.SimpleDateFormat fmt = new java.text.SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US);
                            fmt.setTimeZone(java.util.TimeZone.getTimeZone("UTC"));
                            startMs = fmt.parse(anchored.getString("startAtUtc")).getTime();
                          } catch (Exception e) {
                            return;
                          }
                          String line = data.getSleepLine();
                          boolean precision = data instanceof SleepPrecisionData;
                          long stepMs = precision ? 60000L : 300000L;
                          if (line != null && !line.isEmpty() && intervals.size() < 20000) {
                            String currentStage = null;
                            long segStartMs = startMs;
                            for (int i = 0; i < line.length(); i++) {
                              char c = line.charAt(i);
                              String stage = precision
                                  ? (c == '0' ? "deep" : c == '1' ? "light" : c == '2' ? "rem" : "awake")
                                  : (c == '0' ? "light" : c == '1' ? "deep" : "awake");
                              if (currentStage == null) {
                                currentStage = stage;
                                segStartMs = startMs + i * stepMs;
                              } else if (!currentStage.equals(stage)) {
                                WritableMap item = Arguments.createMap();
                                item.putString("startTime", RecordedTime.iso(segStartMs));
                                item.putString("endTime", RecordedTime.iso(startMs + i * stepMs));
                                item.putString("stage", currentStage);
                                intervals.add(item);
                                currentStage = stage;
                                segStartMs = startMs + i * stepMs;
                              }
                            }
                            if (currentStage != null) {
                              WritableMap item = Arguments.createMap();
                              item.putString("startTime", RecordedTime.iso(segStartMs));
                              item.putString("endTime", RecordedTime.iso(startMs + line.length() * stepMs));
                              item.putString("stage", currentStage);
                              intervals.add(item);
                            }
                          } else {
                            WritableMap item = Arguments.createMap();
                            item.putString("startTime", anchored.getString("startAtUtc"));
                            item.putString("endTime", anchored.getString("endAtUtc"));
                            item.putString("stage", "light");
                            intervals.add(item);
                          }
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
                          for (WritableMap row : intervals) {
                            WritableMap copy = Arguments.createMap();
                            copy.merge(row);
                            out.pushMap(row);
                            emitted.pushMap(copy);
                          }
                          WritableMap event = Arguments.createMap();
                          event.putArray("intervals", emitted);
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
      retriesPaused = false;
      retryAttempt = 0;
      registerCallReceiver();
      if (preferences.callAlerts() && preferences.autoReconnect() && hasAccount()) BandCompanionSetup.observeIfAssociated(context);
      resumeConnection();
    });
  }

  void onHostPause() {
    handler.post(() -> {
      foreground = false;
      stopScan();
      stopHeartInternal(null);
      if (features.isMeasuring()) {
        features.stop(code -> {});
        reset("Measurement interrupted in background");
      }
      updateBackgroundPolicy();
    });
  }
}
