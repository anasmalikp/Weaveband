package com.pulseband;

import android.Manifest;
import android.bluetooth.*;
import android.content.Context;
import android.content.pm.PackageManager;
import android.location.LocationManager;
import android.os.*;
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
import com.veepoo.protocol.model.settings.ReadSleepSetting;
import java.util.LinkedHashMap;
import java.util.Locale;
import org.json.JSONArray;
import org.json.JSONObject;

/** All state and SDK access is confined to the main looper. One command at a time. */
public final class BandModule extends ReactContextBaseJavaModule implements LifecycleEventListener {
  private final Handler handler = new Handler(Looper.getMainLooper());
  private VPOperateManager sdk;
  private static boolean initialized;
  private boolean ready, scanning, measuring, invalid;
  private String address;
  private int generation, operation;
  private boolean stopping;
  private int sleepHistoryDays = 3;
  private Promise pending;
  private Runnable timeout;
  private IABleConnectStatusListener connectionListener;
  private final BandFeatures features;
  private final BandPreferences preferences;

  BandModule(ReactApplicationContext context) {
    super(context);
    features = new BandFeatures(context, handler, this::emit);
    preferences = new BandPreferences(context);
    context.addLifecycleEventListener(this);
  }

  @Override
  public String getName() {
    return "Band";
  }

  @Override
  public java.util.Map<String, Object> getConstants() {
    java.util.Map<String, Object> constants = new java.util.HashMap<>();
    constants.put("appVersionName", BuildConfig.VERSION_NAME);
    constants.put("appVersionCode", BuildConfig.VERSION_CODE);
    return constants;
  }

  @ReactMethod
  public void addListener(String name) {}

  @ReactMethod
  public void removeListeners(double count) {}

  private void emit(String type, WritableMap data) {
    if (invalid || !getReactApplicationContext().hasActiveReactInstance()) return;
    data.putString("type", type);
    getReactApplicationContext()
        .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter.class)
        .emit("BandEvent", data);
  }

  private void state(String value) {
    WritableMap m = Arguments.createMap();
    m.putString("state", value);
    android.util.Log.i("PulseBand", "Connection state: " + value);
    emit("state", m);
  }

  private void error(String message) {
    WritableMap m = Arguments.createMap();
    m.putString("message", message);
    emit("error", m);
  }

  private void prepare() {
    Context c = getReactApplicationContext();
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
    if (connectionListener == null) {
      connectionListener =
          new IABleConnectStatusListener() {
            @Override
            public void onConnectStatusChanged(String mac, int status) {
              handler.post(
                  () -> {
                    if (mac.equals(address) && status == Constants.STATUS_DISCONNECTED)
                      reset("Band disconnected");
                  });
            }
          };
    }
  }

  private boolean begin(Promise promise, boolean requiresReady, int milliseconds) {
    try {
      prepare();
    } catch (Exception e) {
      promise.reject("BLUETOOTH", e.getMessage());
      return false;
    }
    if (pending != null || stopping || (measuring && requiresReady)) {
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
  }

  private void fail(String code, String message) {
    if (pending == null) return;
    Promise p = pending;
    pending = null;
    handler.removeCallbacks(timeout);
    android.util.Log.w("PulseBand", "Request failed: " + code + " " + message);
    p.reject(code, message);
  }

  private void reset(String message) {
    features.reset();
    sleepHistoryDays = 3;
    generation++;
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
  }

  private void stopScan() {
    if (initialized && scanning) sdk.stopScanDevice();
    scanning = false;
  }

  @ReactMethod
  public void scan(Promise promise) {
    handler.post(
        () -> {
          try {
            prepare();
            if (pending != null || measuring || stopping || ready) {
              promise.reject("BUSY", "Disconnect before scanning for another band.");
              return;
            }
            stopScan();
            scanning = true;
            sdk.startScanDevice(
                12,
                new SearchResponse() {
                  public void onSearchStarted() {
                    handler.post(() -> state("scanning"));
                  }

                  public void onDeviceFounded(SearchResult result) {
                    handler.post(
                        () -> {
                          if (!scanning) return;
                          WritableMap m = Arguments.createMap();
                          m.putString("address", result.device.getAddress());
                          m.putString("name", result.device.getName());
                          m.putInt("rssi", result.rssi);
                          emit("device", m);
                        });
                  }

                  public void onSearchStopped() {
                    handler.post(
                        () -> {
                          if (scanning) {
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

  @ReactMethod
  public void connect(String mac, String password, Promise promise) {
    handler.post(
        () -> {
          if (!BluetoothAdapter.checkBluetoothAddress(mac) || !password.matches("[0-9]{4}")) {
            promise.reject("INPUT", "Use a valid band address and a four-digit password.");
            return;
          }
          if (ready) {
            promise.reject("BUSY", "Disconnect the current band first.");
            return;
          }
          if (!begin(promise, false, 35000)) return;
          stopScan();
          address = mac;
          final int token = ++generation;
          state("connecting");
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
                                      ready = true;
                                      try {
                                        preferences.rememberConnection(mac, password);
                                      } catch (Exception storage) {
                                        error(
                                            "Connected, but this phone could not remember the"
                                                + " band.");
                                      }
                                      WritableMap m = Arguments.createMap();
                                      m.putString("firmware", data.getDeviceVersion());
                                      m.putInt("deviceNumber", data.getDeviceNumber());
                                      emit("info", m);
                                      state("connected");
                                      finish(null);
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

  @ReactMethod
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
        getReactApplicationContext()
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
  @ReactMethod
  public void getFeatures(Promise promise) {
    handler.post(
        () -> {
          if (!ready) {
            promise.reject("DISCONNECTED", "Connect your band first.");
            return;
          }
          try {
            WritableMap capabilities = features.capabilities(sdk);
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

  @ReactMethod
  public void deviceCommand(String action, ReadableMap options, Promise promise) {
    handler.post(
        () -> {
          int deadline =
              action.equals("measure") ? 90000 : action.endsWith("History") ? 20000 : 12000;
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
        try {
          preferences.confirmed(address, action, options, result);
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

  @ReactMethod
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

  @ReactMethod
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

  @ReactMethod
  public void readSleep(Promise promise) {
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
                new ReadSleepSetting(0, false, days));
          } catch (Exception e) {
            fail("SLEEP", "Could not read sleep history: " + e.getMessage());
          }
        });
  }

  private final Runnable measurementLimit = () -> stopHeartInternal(null);

  @ReactMethod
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

  @ReactMethod
  public void stopHeart(Promise promise) {
    handler.post(() -> stopHeartInternal(promise));
  }

  @ReactMethod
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

  @ReactMethod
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

  @ReactMethod
  public void closeConnection(Promise promise) {
    handler.post(
        () -> {
          stopHeartInternal(null);
          reset("App closed");
          promise.resolve(null);
        });
  }

  @ReactMethod
  public void disconnect(Promise promise) {
    handler.post(
        () -> {
          stopHeartInternal(null);
          try {
            preferences.setAutoReconnect(false);
          } catch (Exception ignored) {
          }
          reset("Disconnected");
          promise.resolve(null);
        });
  }

  @Override
  public void onHostResume() {}

  @Override
  public void onHostPause() {
    handler.post(
        () -> {
          stopScan();
          stopHeartInternal(null);
          if (features.isMeasuring()) {
            features.stop(code -> {});
            reset("Measurement interrupted in background");
          }
        });
  }

  @Override
  public void onHostDestroy() {
    handler.post(
        () -> {
          stopHeartInternal(null);
          reset("App closed");
        });
  }

  @Override
  public void invalidate() {
    handler.post(
        () -> {
          stopHeartInternal(null);
          reset("Bridge closed");
          invalid = true;
          handler.removeCallbacksAndMessages(null);
        });
    getReactApplicationContext().removeLifecycleEventListener(this);
    super.invalidate();
  }
}
