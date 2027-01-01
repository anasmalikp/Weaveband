package com.pulseband;

import com.facebook.react.bridge.*;

/** React Native facade. The application-scoped manager owns the SDK and connection. */
public final class BandModule extends ReactContextBaseJavaModule implements LifecycleEventListener {
  private final BandConnectionManager manager;
  private final ActivityEventListener companionResult = new BaseActivityEventListener() {
    @Override public void onActivityResult(android.app.Activity activity, int request, int result, android.content.Intent data) {
      BandCompanionSetup.result(getReactApplicationContext(), request, result, data);
    }
  };

  BandModule(ReactApplicationContext context) {
    super(context);
    manager = BandConnectionManager.get(context);
    manager.attach(context);
    context.addLifecycleEventListener(this);
    context.addActivityEventListener(companionResult);
  }
  @Override public String getName() { return "Band"; }
  @Override public java.util.Map<String, Object> getConstants() {
    java.util.Map<String, Object> values = new java.util.HashMap<>();
    values.put("appVersionName", BuildConfig.VERSION_NAME);
    values.put("appVersionCode", BuildConfig.VERSION_CODE);
    values.put("nativeReconnectManaged", true);
    values.put("nativeWorkoutTelemetry", true);
    values.put("companionPresenceSupported", android.os.Build.VERSION.SDK_INT >= 31);
    return values;
  }
  @ReactMethod public void addListener(String name) {}
  @ReactMethod public void removeListeners(double count) {}
  @ReactMethod public void getBandStatus(Promise promise) { manager.getBandStatus(promise); }
  @ReactMethod public void getWorkoutFavourites(String scope, Promise promise) { manager.getWorkoutFavourites(scope, promise); }
  @ReactMethod public void saveWorkoutFavourites(String scope, ReadableArray items, Promise promise) { manager.saveWorkoutFavourites(scope, items, promise); }
  @ReactMethod public void refreshBandStatus(Promise promise) { manager.refreshBandStatus(promise); }
  @ReactMethod public void enqueueRawUpload(String owner, String json, Promise promise) { manager.enqueueRawUpload(owner, json, promise); }
  @ReactMethod public void peekRawUpload(String owner, Promise promise) { manager.peekRawUpload(owner, promise); }
  @ReactMethod public void pendingRawUploads(String owner, Promise promise) { manager.pendingRawUploads(owner, promise); }
  @ReactMethod public void acknowledgeRawUpload(String owner, double id, Promise promise) { manager.acknowledgeRawUpload(owner, id, promise); }
  @ReactMethod public void getCapturedRawAt(String owner, String device, Promise promise) { manager.getCapturedRawAt(owner, device, promise); }
  @ReactMethod public void getWellnessScores(String owner, String device, Promise promise) { manager.getWellnessScores(owner, device, promise); }
  @ReactMethod public void saveWellnessScores(String owner, String device, String json, Promise promise) { manager.saveWellnessScores(owner, device, json, promise); }
  @ReactMethod public void beginBackgroundTransfer(Promise promise) { manager.beginBackgroundTransfer(promise); }
  @ReactMethod public void endBackgroundTransfer(double token, Promise promise) { manager.endBackgroundTransfer(token, promise); }
  @ReactMethod public void requestCompanionAssociation(Promise promise) {
    new android.os.Handler(android.os.Looper.getMainLooper()).post(() ->
        BandCompanionSetup.request(getReactApplicationContext().getCurrentActivity(), promise));
  }

  @ReactMethod
  public void scan(Promise promise) {
    manager.scan(promise);
  }

  @ReactMethod
  public void connect(String mac, String password, Promise promise) {
    manager.connect(mac, password, promise);
  }

  @ReactMethod
  public void cancelConnectionAttempt(String mac, Promise promise) {
    manager.cancelConnectionAttempt(mac, promise);
  }

  @ReactMethod
  public void getHealthCache(String mac, Promise promise) {
    manager.getHealthCache(mac, promise);
  }

  @ReactMethod
  public void enqueueWellness(String owner, String json, Promise promise) {
    manager.enqueueWellness(owner, json, promise);
  }

  @ReactMethod
  public void peekWellness(String owner, Promise promise) {
    manager.peekWellness(owner, promise);
  }

  @ReactMethod
  public void acknowledgeWellness(String owner, String json, Promise promise) {
    manager.acknowledgeWellness(owner, json, promise);
  }

  @ReactMethod
  public void pendingWellness(String owner, Promise promise) {
    manager.pendingWellness(owner, promise);
  }

  @ReactMethod
  public void discardWellness(String owner, String device, Promise promise) {
    manager.discardWellness(owner, device, promise);
  }

  @ReactMethod
  public void getStepValidationTests(String mac, Promise promise) {
    manager.getStepValidationTests(mac, promise);
  }

  @ReactMethod
  public void saveStepValidationTests(String mac, String json, Promise promise) {
    manager.saveStepValidationTests(mac, json, promise);
  }

  @ReactMethod
  public void requestHomeWidget(Promise promise) {
    manager.requestHomeWidget(promise);
  }

  @ReactMethod
  public void saveHealthCache(String mac, ReadableMap snapshot, Promise promise) {
    manager.saveHealthCache(mac, snapshot, promise);
  }

  @ReactMethod
  public void readBattery(Promise promise) {
    manager.readBattery(promise);
  }

  @ReactMethod
  public void getFeatures(Promise promise) {
    manager.getFeatures(promise);
  }

  @ReactMethod
  public void deviceCommand(String action, ReadableMap options, Promise promise) {
    manager.deviceCommand(action, options, promise);
  }

  @ReactMethod
  public void cancelDeviceMeasurement(Promise promise) {
    manager.cancelDeviceMeasurement(promise);
  }

  @ReactMethod
  public void readActivity(Promise promise) {
    manager.readActivity(promise);
  }

  @ReactMethod
  public void readSleep(Promise promise) {
    manager.readSleep(promise);
  }

  @ReactMethod public void readSharedSleepHistory(double days, Promise promise) {
    manager.readSharedSleepHistory(days, promise);
  }

  @ReactMethod
  public void readSleepDay(double day, Promise promise) {
    manager.readSleepDay(day, promise);
  }

  @ReactMethod
  public void startHeart(Promise promise) {
    manager.startHeart(promise);
  }

  @ReactMethod
  public void stopHeart(Promise promise) {
    manager.stopHeart(promise);
  }

  @ReactMethod
  public void stopSensors(boolean includeSport, Promise promise) {
    manager.stopSensors(includeSport, promise);
  }

  @ReactMethod
  public void startLocationWatch(double intervalMs, Promise promise) {
    manager.startLocationWatch(intervalMs, promise);
  }

  @ReactMethod
  public void stopLocationWatch(Promise promise) {
    manager.stopLocationWatch(promise);
  }

  @ReactMethod
  public void getRememberedBand(Promise promise) {
    manager.getRememberedBand(promise);
  }

  @ReactMethod
  public void reconnectRememberedBand(Promise promise) {
    manager.reconnectRememberedBand(promise);
  }

  @ReactMethod
  public void closeConnection(Promise promise) {
    manager.closeConnection(promise);
  }

  @ReactMethod
  public void disconnect(Promise promise) {
    manager.disconnect(promise);
  }

  @ReactMethod
  public void openBluetoothSettings(Promise promise) {
    manager.openBluetoothSettings(promise);
  }

  @ReactMethod
  public void getAccountState(Promise promise) {
    manager.getAccountState(promise);
  }

  @ReactMethod
  public void setAccountState(String json, Promise promise) {
    manager.setAccountState(json, promise);
  }

  @ReactMethod
  public void isNotificationAccessEnabled(Promise promise) {
    manager.isNotificationAccessEnabled(promise);
  }

  @ReactMethod
  public void openNotificationAccessSettings(Promise promise) {
    manager.openNotificationAccessSettings(promise);
  }

  @ReactMethod
  public void getCallAlertsEnabled(Promise promise) {
    manager.getCallAlertsEnabled(promise);
  }

  @ReactMethod
  public void setCallAlertsEnabled(boolean enabled, Promise promise) {
    manager.setCallAlertsEnabled(enabled, promise);
  }

  @ReactMethod
  public void authenticateAndGetCapabilities(String password, Promise promise) {
    manager.authenticateAndGetCapabilities(password, promise);
  }

  @ReactMethod
  public void enableContinuousTracking(Promise promise) {
    manager.enableContinuousTracking(promise);
  }

  @ReactMethod
  public void syncRawOriginData(double days, Promise promise) {
    manager.syncRawOriginData(days, promise);
  }

  @ReactMethod
  public void syncRawSleepData(double days, Promise promise) {
    manager.syncRawSleepData(days, promise);
  }

  @ReactMethod
  public void readSportGpsData(Promise promise) {
    manager.readSportGpsData(promise);
  }

  /** Explicit one-shot history read; never called by periodic sync. */
  @ReactMethod
  public void readRrHistory(double day, double position, Promise promise) {
    manager.readRrHistory(day, position, promise);
  }

  @ReactMethod
  public void startEcgStream(Promise promise) {
    manager.startEcgStream(promise);
  }

  @ReactMethod
  public void getLastSyncedTimestamp(String mac, Promise promise) {
    manager.getLastSyncedTimestamp(mac, promise);
  }

  @ReactMethod
  public void setLastSyncedTimestamp(String mac, String isoTimestamp, Promise promise) {
    manager.setLastSyncedTimestamp(mac, isoTimestamp, promise);
  }

  @Override public void onHostResume() { manager.onHostResume(); }
  @Override public void onHostPause() { manager.onHostPause(); }
  @Override public void onHostDestroy() { manager.onHostDestroy(); }
  @Override public void invalidate() {
    manager.detach(getReactApplicationContext());
    getReactApplicationContext().removeLifecycleEventListener(this);
    getReactApplicationContext().removeActivityEventListener(companionResult);
    BandCompanionSetup.cancel();
    super.invalidate();
  }
}
