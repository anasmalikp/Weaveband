package com.pulseband;

import android.content.Context;
import android.os.Handler;
import com.facebook.react.bridge.*;
import com.inuker.bluetooth.library.Code;
import com.veepoo.protocol.VPOperateManager;
import com.veepoo.protocol.listener.IHealthRemindListener;
import com.veepoo.protocol.listener.data.*;
import com.veepoo.protocol.model.datas.*;
import com.veepoo.protocol.model.enums.*;
import com.veepoo.protocol.model.settings.*;
import com.veepoo.protocol.shareprence.VpSpGetUtil;
import java.lang.reflect.Method;
import java.lang.reflect.Proxy;
import java.util.*;
import java.util.function.BiConsumer;
import java.util.function.IntConsumer;

/** Model features, with bounded transfers and no raw waveform collection. */
final class BandFeatures {
  private final Context context;
  private final Handler handler;
  private final BiConsumer<String, WritableMap> emit;
  private VPOperateManager sdk;
  private VpSpGetUtil support;
  private int epoch;
  private boolean attached;
  private int historyDays = 3;
  private com.veepoo.protocol.model.enums.EFunctionStatus heartSupport;
  private Boolean workoutGps;
  private final HistoryReadCache<List<Object>> workoutHistoryCache = new HistoryReadCache<>();

  void setHeartSupport(com.veepoo.protocol.model.enums.EFunctionStatus value) {
    heartSupport = value;
  }

  void setHistoryDays(int days) {
    if (days > 0) historyDays = Math.min(7, days);
  }

  boolean canReadActivityState() { return support != null && support.isSupportAppOpenSport(); }

  private java.util.function.Consumer<IntConsumer> stopMeasurement;
  private BandConnectionManager.FeatureRequest safetyRequest, eventRequest;
  private boolean requestedSafety;
  private final Map<String, AutoMeasureData> auto = new LinkedHashMap<>();
  private CustomSettingData customSetting;
  private final Map<String, HealthRemind> reminders = new LinkedHashMap<>();
  private final Map<Integer, Contact> contacts = new LinkedHashMap<>();

  BandFeatures(Context context, Handler handler, BiConsumer<String, WritableMap> emit) {
    this.context = context;
    this.handler = handler;
    this.emit = emit;
  }

  boolean isMeasuring() {
    return stopMeasurement != null;
  }

  void stop(IntConsumer done) {
    java.util.function.Consumer<IntConsumer> stop = stopMeasurement;
    stopMeasurement = null;
    try {
      if (stop == null) done.accept(Code.REQUEST_SUCCESS);
      else stop.accept(done);
    } catch (Exception | LinkageError e) {
      done.accept(-1);
    }
  }

  boolean supportsSportStatus() {
    return support != null && support.isSupportSportStatus();
  }

  String resolveDeviceModel(String deviceName) {
    String lower = deviceName == null ? "" : deviceName.toLowerCase(Locale.US);
    if (lower.contains("vigor")) return "vigor";
    if (lower.contains("vanta")) return "vanta";
    if (lower.contains("vitro")) return "vitro";
    if (support != null) {
      boolean hasEcg = support.isSupportECG();
      boolean hasTemp = support.isSupportReadTempture();
      boolean hasGps = support.isSupoortAGPS() || Boolean.TRUE.equals(workoutGps)
          || (support.isSupportSportModel() && !hasEcg && !hasTemp);
      if (hasGps && !hasEcg) return "vigor";
    }
    return "vitro";
  }

  void stopSportModel(String sportName, IntConsumer done) {
    if (sdk == null || support == null) {
      done.accept(Code.REQUEST_SUCCESS);
      return;
    }
    java.util.concurrent.atomic.AtomicBoolean finished =
        new java.util.concurrent.atomic.AtomicBoolean(false);
    Runnable completeSuccess =
        () -> {
          if (finished.compareAndSet(false, true)) done.accept(Code.REQUEST_SUCCESS);
        };
    Runnable timeout =
        () -> {
          if (finished.compareAndSet(false, true)) done.accept(-1);
        };
    handler.postDelayed(timeout, 1500);
    try {
      if (support.isSupportSportStatus()) {
        ESportType type = ESportType.OUTDOOR_RUNNING;
        if (sportName != null && !sportName.isEmpty()) {
          try {
            type = ESportType.valueOf(sportName);
          } catch (IllegalArgumentException ignored) {
          }
        }
        ISportControlOptListener l =
            listener(
                ISportControlOptListener.class,
                (name, args) ->
                    handler.post(
                        () -> {
                          handler.removeCallbacks(timeout);
                          if (name.equals("onSportControlOptFail")) {
                            if (finished.compareAndSet(false, true)) done.accept(-1);
                          } else {
                            completeSuccess.run();
                          }
                        }));
        sdk.setSportControlInfo(
            code ->
                handler.post(
                    () -> {
                      if (code != Code.REQUEST_SUCCESS) {
                        handler.removeCallbacks(timeout);
                        if (finished.compareAndSet(false, true)) done.accept(code);
                      }
                    }),
            ESportControlType.STOP,
            type,
            l);
      } else if (support.isSupportAppOpenSport()) {
        ISportModelStateListener l =
            listener(
                ISportModelStateListener.class,
                (name, args) ->
                    handler.post(
                        () -> {
                          handler.removeCallbacks(timeout);
                          if (name.toLowerCase(Locale.US).contains("fail")) {
                            if (finished.compareAndSet(false, true)) done.accept(-1);
                          } else {
                            completeSuccess.run();
                          }
                        }));
        sdk.stopSportModel(
            code ->
                handler.post(
                    () -> {
                      if (code != Code.REQUEST_SUCCESS) {
                        handler.removeCallbacks(timeout);
                        if (finished.compareAndSet(false, true)) done.accept(code);
                      }
                    }),
            l);
      } else {
        handler.removeCallbacks(timeout);
        completeSuccess.run();
      }
    } catch (Exception | LinkageError e) {
      handler.removeCallbacks(timeout);
      if (finished.compareAndSet(false, true)) done.accept(-1);
    }
  }

  void reset() {
    workoutHistoryCache.invalidate();
    epoch++;
    attached = false;
    if (isMeasuring()) stop(code -> {});
    auto.clear();
    customSetting = null;
    reminders.clear();
    contacts.clear();
    safetyRequest = null;
    eventRequest = null;
    historyDays = 3;
    heartSupport = null;
    workoutGps = null;
  }

  WritableMap capabilities(VPOperateManager manager) {
    sdk = manager;
    support = VpSpGetUtil.getVpSpVariInstance(context);
    WritableMap m = Arguments.createMap();
    m.putBoolean("oxygen", support.isSupportSpo2h());
    if (heartSupport == null || heartSupport == EFunctionStatus.UNKONW) m.putNull("heart");
    else m.putBoolean("heart", heartSupport.isHaveFunction());
    m.putBoolean("fiveMinuteHeart", support.isSupportFivemiuteHeart());
    m.putString("hrvMetric", "sdk-unspecified");
    m.putString("temperatureDataUnit", "unknown");
    m.putBoolean("bloodPressure", support.isSupportBp());
    m.putBoolean("temperature", support.isSupportReadTempture());
    m.putBoolean("temperatureFunction", support.isSupportReadTempture());
    m.putBoolean("temperatureMeasure", support.isSupportCheckTemptureByApp());
    m.putBoolean("hrv", support.isSupportHRV());
    m.putBoolean("hrvFunction", support.isSupportHRV() || support.isSupportAllDayHRV());
    m.putBoolean("hrvHistory", support.isSupportAllDayHRV());
    m.putBoolean("oxygenHistory", support.supportSpo2hAllDay());
    m.putBoolean("temperatureHistory", support.isSupportReadTempture());
    m.putBoolean("hrvMeasure", support.isSupportHrvAppDetect());
    m.putBoolean("ecgDevice", support.isSupportECG());
    m.putBoolean("ecgMultiLead", support.isSupportEcgMultiLead());
    m.putBoolean("ecg", support.isSupportECG());
    m.putBoolean("stress", support.isSupportStress());
    m.putBoolean("glucose", support.isSupportBloodGlucose());
    m.putBoolean("glucoseMeasure", support.isSupportBloodGlucoseDetect());
    m.putBoolean("bloodComponents", support.isSupportBloodComponent());
    m.putBoolean("bloodComponentsMeasure", support.isSupportBloodComponentDetect());
    m.putBoolean("bodyComposition", support.isSupportBodyComponent());
    m.putInt("bandNameMaxBytes", support.getCPUType() == 1 ? 18 : 8);
    m.putBoolean("autoMonitoring", support.isSupportAutoMeasure());
    m.putBoolean("manualHistory", support.isSupportReadDeviceManual());
    m.putBoolean("workouts", support.isSupportSportModel());
    m.putBoolean("sportModel", support.isSupportSportModel());
    m.putBoolean("multipleSportModes", support.isSupportMultSportModel());
    // The SDK enum is a cross-device catalog, not this band's supported count.
    m.putNull("bandSportModeCount");
    m.putBoolean("agps", support.isSupoortAGPS());
    if (workoutGps == null) m.putNull("workoutGps");
    else m.putBoolean("workoutGps", workoutGps);
    m.putBoolean("workoutControl", support.isSupportSportStatus());
    m.putBoolean("legacyWorkoutControl", support.isSupportAppOpenSport());
    m.putBoolean("reminders", support.isSupportHealthRemind());
    m.putBoolean("heartAlert", support.isSupportHeartwaring());
    m.putBoolean("women", support.isSupportWomenSetting());
    m.putBoolean("findBand", support.isSupportFindDeviceByPhone());
    m.putBoolean("safety", support.isSupportSafetyProtection());
    m.putBoolean("fallDetection", support.isSupportFallDetection());
    m.putBoolean("events", support.isSupportRemindEvent());
    m.putBoolean("contacts", support.isSupportContactFunction());
    m.putBoolean("sosContacts", support.isSupportSOSContactFunction());
    m.putBoolean("precisionSleep", support.isSupportPreciseSleep());
    m.putInt("historyDays", historyDays);
    m.putInt("originProtocolVersion", support.getOriginProtocolVersion());
    m.putInt("cpuType", support.getCPUType());
    m.putBoolean("singleDayHistory", true);
    attach();
    return m;
  }

  // Listeners keep the connection epoch, independent of individual request lifetimes.
  private void attach() {
    if (attached) return;
    attached = true;
    int session = epoch;
    BiConsumer<String, Object> report =
        (kind, value) ->
            handler.post(
                () -> {
                  if (session != epoch) return;
                  if (kind.equals("workout")) workoutHistoryCache.invalidate();
                  WritableMap event = Arguments.createMap();
                  event.putString("kind", kind);
                  if (kind.equals("bandActivity") && value instanceof Map) {
                    WritableMap activity = Arguments.createMap();
                    Object label = ((Map<?, ?>) value).get("label");
                    if (label instanceof String) activity.putString("label", (String) label);
                    event.putMap("data", activity);
                  } else event.putMap("data", snapshot(value));
                  emit.accept("deviceFeature", event);
                });
    sdk.settingSOSListener(() -> report.accept("sos", null));
    // Register passive listeners only. Never enable sensors or raw transmission here.
    sdk.addPPGTestSwitchStatusListener(new IPPGSwitchOperaterListener() {
      private void status(PPGSwitchStatus value) {
        if (value == null) return;
        report.accept("bandActivity", Collections.singletonMap("label",
            value == PPGSwitchStatus.ALL_OFF ? "Optical measurement mode off" : "Optical measurement mode on"));
      }
      @Override public void onPPGSwitchStatusRead(PPGSwitchStatus value) { status(value); }
      @Override public void onPPGSwitchStatusSetting(PPGSwitchStatus value) { status(value); }
      @Override public void onPPGSwitchStatusReport(PPGSwitchStatus value) { status(value); }
    });
    sdk.setECGAutoReportListener(new IECGAutoReportListener() {
      private long lastSignalAt;
      @Override public void onECGAutoReport(int value, TimeData date) {
        report.accept("bandActivity", Collections.singletonMap("label", "ECG result received from band"));
      }
      @Override public void onECGDataReport(int[] samples) {
        long now = android.os.SystemClock.elapsedRealtime();
        if (samples != null && samples.length > 0 && now - lastSignalAt >= 5000) {
          lastSignalAt = now;
          report.accept("bandActivity", Collections.singletonMap("label", "ECG signal reported by band"));
        }
      }
    });
    sdk.settingFindPhoneListener(
        new IFindPhonelistener() {
          @Override
          public void findPhone() {
            report.accept("buttonEvent", Collections.singletonMap("action", "findPhone"));
          }

          @Override
          public void deviceFindingCYPhone() {
            report.accept("buttonEvent", Collections.singletonMap("action", "findPhone"));
          }
        });
    sdk.settingDeviceControlPhone(
        listener(
            IDeviceControlPhoneModelState.class,
            (name, args) ->
                report.accept("buttonEvent", Collections.singletonMap("action", name))));
    // Listener registration is local. Capability packets can arrive after attach().
    sdk.setSportControlReportListener(
        data -> {
          android.util.Log.i(
              "PulseBand",
              "Unsolicited sportControl packet: " + (data == null ? "null" : data.toString()));
          report.accept("workout", data);
        });
    sdk.setNewSportDataReportListener(
        listener(
            ISportModelStateListener.class,
            (name, args) -> {
              android.util.Log.i(
                  "PulseBand",
                  "Unsolicited sportState packet: method="
                      + name
                      + " payload="
                      + (args.length > 0 && args[0] != null ? args[0].toString() : "none"));
              if (name.equals("onSportModelStateChange") && args.length > 0)
                report.accept("workout", args[0]);
              else if (name.equals("onSportStopped")) {
                SportModelStateData stopped = new SportModelStateData();
                stopped.setOprateStauts(ECheckWear.CLOSE_SUCCESS);
                report.accept("workout", stopped);
              }
            }));
    if (support.isSupportRemindEvent())
      sdk.setReminderEventReportListener(
          listener(
              IRemindEventListener.class,
              (name, args) -> {
                if (name.equals("onRemindEventRead"))
                  handler.post(
                      () -> {
                        if (session == epoch && eventRequest != null && eventRequest.current()) {
                          eventRequest.resolve(records("safetyEvent", (List<?>) args[0]));
                          eventRequest = null;
                        }
                      });
                if (name.equals("onRemindEventReport")
                    && args.length > 0
                    && args[0] instanceof List)
                  for (Object item : (List<?>) args[0]) report.accept("safetyEvent", item);
              }));
    if (support.isSupportSafetyProtection()) {
      sdk.addGnssLocationOptListener(
          listener(
              IGNSSOptListener.class,
              (name, args) -> {
                if (name.equals("onDeviceGNSSOptReport")) report.accept("location", args[1]);
              }));
      sdk.addSafetyProtectionOptListener(
          listener(
              ISafetyProtectionOptListener.class,
              (name, args) -> {
                WritableMap data = Arguments.createMap();
                data.putString("status", name);
                if (args.length > 0) data.putString("value", String.valueOf(args[0]));
                handler.post(
                    () -> {
                      if (session == epoch) {
                        WritableMap event = Arguments.createMap();
                        event.putString("kind", "safety");
                        event.putMap("data", data);
                        emit.accept("deviceFeature", event);
                        if (safetyRequest != null && safetyRequest.current()) {
                          if (name.equals("onPhoneSafetyProtectionStartError")) {
                            safetyRequest.reject(
                                "The band could not start safety mode: " + args[0]);
                            safetyRequest = null;
                          } else if (args.length > 0
                              && args[0] instanceof Boolean
                              && (Boolean) args[0] == requestedSafety) {
                            WritableMap result = Arguments.createMap();
                            result.putBoolean("enabled", requestedSafety);
                            safetyRequest.resolve(result);
                            safetyRequest = null;
                          }
                        }
                      }
                    });
              }));
    }
  }

  void execute(
      VPOperateManager manager, String action, ReadableMap options, BandConnectionManager.FeatureRequest r) {
    capabilities(manager);
    switch (action) {
      case "renameBand":
        renameBand(options, r);
        break;
      case "measure":
        measure(options.getString("kind"), r);
        break;
      case "heartHistory":
        daily(r, false, options);
        break;
      case "dailyHistory":
        daily(r, false, options);
        break;
      case "rawOriginData":
        rawOriginData(options, r);
        break;
      case "sharedOriginHistory":
        rawOriginData(options, r, true);
        break;
      case "enableContinuousTracking":
        enableContinuousTracking(r);
        break;
      case "metricHistory":
        metricHistory(options.getString("kind"), options, r);
        break;
      case "manualHistory":
        manual(r);
        break;
      case "bodyHistory":
        require(support.isSupportBodyComponent());
        sdk.readBodyComponentData(
            r::write, list -> r.post(() -> r.resolve(records("bodyComposition", list))));
        break;
      case "workoutHistory":
        workouts(r);
        break;
      case "workout":
        if (options != null && options.hasKey("control")
            && ("START".equals(options.getString("control")) || "STOP".equals(options.getString("control")))) {
          workoutHistoryCache.invalidate();
        }
        workout(options, r);
        break;
      case "readAuto":
        autoSettings(null, r);
        break;
      case "setAuto":
        autoSettings(options, r);
        break;
      case "readCustomAuto":
        customAutoSettings(null, r);
        break;
      case "setCustomAuto":
        customAutoSettings(options, r);
        break;
      case "readSpo2Auto":
        spo2AutoSettings(null, r);
        break;
      case "setSpo2Auto":
        spo2AutoSettings(options, r);
        break;
      case "readReminders":
        reminderSettings(null, r);
        break;
      case "setReminder":
        reminderSettings(options, r);
        break;
      case "readHeartAlert":
        require(support.isSupportHeartwaring());
        sdk.readHeartWarning(r::write, data -> r.post(() -> r.resolve(snapshot(data))));
        break;
      case "setHeartAlert":
        require(support.isSupportHeartwaring());
        int high = options.getInt("high"), low = options.getInt("low");
        if (low < 30 || high > 220 || low >= high)
          throw new IllegalArgumentException(
              "Use heart-rate limits between 30 and 220, with low below high.");
        sdk.settingHeartWarning(
            r::write,
            data ->
                r.post(
                    () -> {
                      if (String.valueOf(data.getStatus()).contains("SUCCESS"))
                        r.resolve(snapshot(data));
                      else r.reject("The band did not confirm the heart-rate alert setting.");
                    }),
            new HeartWaringSetting(high, low, options.getBoolean("enabled")));
        break;
      case "readWomen":
        women(null, r);
        break;
      case "profile":
        int height = options.getInt("height"),
            weight = options.getInt("weight"),
            age = options.getInt("age"),
            steps = options.getInt("steps"),
            sleep = options.getInt("sleep");
        if (height < 30
            || height > 250
            || weight < 10
            || weight > 250
            || age < 1
            || age > 120
            || steps < 100
            || steps > 60000
            || sleep < 60
            || sleep > 1440)
          throw new IllegalArgumentException("Check the profile and goal values.");
        sdk.syncPersonInfo(
            r::write,
            state ->
                r.post(
                    () -> {
                      if (state == EOprateStauts.OPRATE_SUCCESS) r.resolve(null);
                      else r.reject("Profile settings were not confirmed.");
                    }),
            new PersonInfoData(
                options.getBoolean("male") ? ESex.MAN : ESex.WOMEN,
                height,
                weight,
                age,
                steps,
                sleep));
        break;
      case "setWomen":
        women(options, r);
        break;
      case "find":
        find(options.getBoolean("enabled"), r);
        break;
      case "readContacts":
        contact(null, r);
        break;
      case "addContact":
        addContact(options, r);
        break;
      case "deleteContact":
        deleteContact(options, r);
        break;
      case "setSOSContact":
        contact(options, r);
        break;
      case "location":
        require(support.isSupportSafetyProtection());
        sdk.requestGnssLocationData(
            EGnssOptType.SAFETY_PROTECTION,
            code ->
                r.post(
                    () -> {
                      if (code == Code.REQUEST_SUCCESS) r.resolve(null);
                      else r.reject("Location request failed.");
                    }));
        break;
      case "safety":
        require(support.isSupportSafetyProtection());
        safetyRequest = r;
        requestedSafety = options.getBoolean("enabled");
        if (options.getBoolean("enabled")) sdk.startSafetyProtection(r::write);
        else sdk.stopSafetyProtection(r::write);
        // Resolve on the device's explicit safety callback, not the Bluetooth write
        // acknowledgement.
        break;
      case "events":
        require(support.isSupportRemindEvent());
        eventRequest = r;
        sdk.readHistoricalDataReminderEvents(r::write, ERemindEvent.ALL, 0);
        break;
      case "enableCallAlerts":
        enableCallAlerts(options.getBoolean("enabled"), r);
        break;
      default:
        throw new IllegalArgumentException("Unknown device action.");
    }
  }

  void sendCallAlert(String name, String number, IntConsumer done) {
    if (sdk == null) { done.accept(-1); return; }
    String label = (name == null || name.isEmpty()) ? "Incoming call" : name;
    String phone = (number == null || number.isEmpty()) ? "Call" : number;
    sdk.sendSocialMsgContent(done::accept, new ContentPhoneSetting(ESocailMsg.PHONE, label, phone));
  }

  void clearCallAlert(IntConsumer done) {
    if (sdk == null) { done.accept(-1); return; }
    sdk.offhookOrIdlePhone(done::accept);
  }

  void sendSmsAlert(String sender, String body, IntConsumer done) {
    if (sdk == null) { done.accept(-1); return; }
    String who = (sender == null || sender.isEmpty()) ? "Message" : sender;
    String text = (body == null || body.isEmpty()) ? "New message" : body;
    sdk.sendSocialMsgContent(done::accept, new ContentSmsSetting(ESocailMsg.SMS, who, who, text));
  }

  void sendSocialAlert(ESocailMsg app, String title, String body, IntConsumer done) {
    if (sdk == null) { done.accept(-1); return; }
    String who = (title == null || title.isEmpty()) ? "Notification" : title;
    String text = (body == null || body.isEmpty()) ? "New message" : body;
    sdk.sendSocialMsgContent(done::accept, new ContentSocailSetting(app, who, text));
  }

  private void enableCallAlerts(boolean enabled, BandConnectionManager.FeatureRequest r) {
    sdk.readSocialMsg(
        r::write,
        new ISocialMsgDataListener() {
          @Override
          public void onSocialMsgSupportDataChange(FunctionSocailMsgData data) {
            FunctionSocailMsgData next = data == null ? new FunctionSocailMsgData() : data;
            EFunctionStatus state =
                enabled ? EFunctionStatus.SUPPORT_OPEN : EFunctionStatus.SUPPORT_CLOSE;
            next.setPhone(state);
            next.setMsg(state);
            next.setWhats(state);
            sdk.settingSocialMsg(
                code ->
                    r.post(
                        () -> {
                          if (code == Code.REQUEST_SUCCESS) r.resolve(enabled);
                          else r.reject("Band did not confirm phone call alert setting.");
                        }),
                new ISocialMsgDataListener() {
                  @Override
                  public void onSocialMsgSupportDataChange(FunctionSocailMsgData d) {}

                  @Override
                  public void onSocialMsgSupportDataChange2(FunctionSocailMsgData d) {}
                },
                next);
          }

          @Override
          public void onSocialMsgSupportDataChange2(FunctionSocailMsgData data) {
            onSocialMsgSupportDataChange(data);
          }
        });
  }

  private void measure(String kind, BandConnectionManager.FeatureRequest r) {
    if (kind.equals("ecg")) {
      require(support.isSupportECG());
      EcgRecording ecg =
          new EcgRecording(
              sdk, handler, r, emit, (value, error) -> completeMeasurement(r, value, error));
      stopMeasurement = ecg::stop;
      ecg.start();
      return;
    }
    final int[] bodyContactLosses = {0};
    BiConsumer<String, Object[]> callback =
        (name, args) ->
            r.post(
                () -> {
                  if (name.equals("onDetectError")
                      && args.length > 1
                      && (args[1] == EBloodGlucoseStatus.ENABLE
                          || args[1] == EBloodGlucoseStatus.DETECTING)) return;
                  if (name.contains("Failed") || name.equals("onDetectError")) {
                    completeMeasurement(
                        r, null, "Measurement failed. Check the fit, keep still, and try again.");
                    return;
                  }
                  WritableMap value = null;
                  if (name.equals("onSpO2HADataChange")) {
                    Spo2hData d = (Spo2hData) args[0];
                    if (d.getSpState() == ESPO2HStatus.NOT_SUPPORT) {
                      completeMeasurement(r, null, "Blood oxygen is not supported.");
                      return;
                    }
                    r.progress(kind, d.getCheckingProgress());
                    if (d.getDeviceState() == EDeviceStatus.UNPASS_WEAR
                        || d.getDeviceState() == EDeviceStatus.CHARG_LOW
                        || d.getDeviceState() == EDeviceStatus.CHARGING
                        || d.getDeviceState() == EDeviceStatus.BUSY) {
                      completeMeasurement(
                          r,
                          null,
                          "Blood oxygen could not be measured. Check fit and battery, and stop"
                              + " other measurements.");
                      return;
                    }
                    if ((d.getDeviceState() == EDeviceStatus.FREE
                            || d.getDeviceState() == EDeviceStatus.FINISH)
                        && d.getValue() > 0
                        && d.getValue() <= 100) value = numbers("oxygen", d.getValue());
                  } else if (name.equals("onDataChange") && args[0] instanceof BpData) {
                    BpData d = (BpData) args[0];
                    r.progress(kind, d.getProgress());
                    if (d.getStatus() != EBPDetectStatus.STATE_BP_NORMAL) {
                      completeMeasurement(
                          r, null, "Band could not measure blood pressure. Check fit and battery.");
                      return;
                    }
                    if (d.getHighPressure() > 0
                        && d.getLowPressure() > 0
                        && (!d.isHaveProgress() || d.getProgress() >= 100)) {
                      value = numbers("systolic", d.getHighPressure());
                      value.putDouble("diastolic", d.getLowPressure());
                    }
                  } else if (name.equals("onDataChange") && args[0] instanceof TemptureDetectData) {
                    TemptureDetectData d = (TemptureDetectData) args[0];
                    r.progress(kind, d.getProgress());
                    if (d.getOprate() == 0
                        || (d.getDeviceState() != 0 && d.getDeviceState() != 7)) {
                      completeMeasurement(
                          r,
                          null,
                          "Temperature measurement is unavailable. Check the band's sensor and"
                              + " battery.");
                      return;
                    }
                    if (d.getProgress() >= 100 && d.getTempture() > 0 && d.getTempture() < 60) {
                      value = numbers("temperature", d.getTempture());
                      if (d.getTemptureBase() > 0 && d.getTemptureBase() < 60)
                        value.putDouble("surfaceTemperature", d.getTemptureBase());
                    }
                  } else if (name.equals("onHrvDetect")) {
                    int n = (Integer) args[0];
                    if (n > 0 && n < 255) value = numbers("hrv", n);
                  } else if (name.equals("onDetectSuccess") && args[0] instanceof Integer) {
                    value = numbers("stress", (Integer) args[0]);
                  } else if (name.equals("onDetectSuccess") || name.equals("onDetectComplete")) {
                    value = snapshot(args[0]);
                  } else if (name.equals("onBloodGlucoseDetect")) {
                    r.progress(kind, (Integer) args[0]);
                    if ((Integer) args[0] >= 100) {
                      float n = (Float) args[1];
                      value = Arguments.createMap();
                      if (support.isSupportBloodGlucoseRiskAssessment()) {
                        if (args[2] != EBloodGlucoseRiskLevel.NONE)
                          value.putString("glucoseRisk", String.valueOf(args[2]));
                      } else if (n > 0 && n < 100) value.putDouble("glucose", n);
                    }
                  } else if (name.equals("onDetecting")
                      && args.length > 0
                      && args[0] instanceof Integer) {
                    r.progress(kind, (Integer) args[0]);
                    if (kind.equals("bodyComposition") && args.length > 1 && args[1] instanceof Integer) {
                      boolean contact = ((Integer) args[1]) == 0;
                      WritableMap event = Arguments.createMap();
                      event.putString("kind", kind);
                      event.putBoolean("contact", contact);
                      emit.accept("featureContact", event);
                      bodyContactLosses[0] = contact ? 0 : bodyContactLosses[0] + 1;
                      if (bodyContactLosses[0] >= 4) {
                        completeMeasurement(r, null, "Contact was lost. Touch the second button gently and try again.");
                        return;
                      }
                    }
                  } else if (name.equals("onDetectStop")
                      || name.equals("onBloodGlucoseStopDetect")) {
                    completeMeasurement(
                        r, null, "The band stopped without returning a valid result.");
                    return;
                  }
                  if (value != null && value.toHashMap().size() > 0) {
                    value.putString("kind", kind);
                    value.putDouble("recordedAt", System.currentTimeMillis());
                    completeMeasurement(r, value, null);
                  }
                });
    switch (kind) {
      case "oxygen":
        require(support.isSupportSpo2h());
        ISpo2hDataListener oxygen = listener(ISpo2hDataListener.class, callback);
        stopMeasurement = done -> sdk.stopDetectSPO2H(done::accept, oxygen);
        sdk.startDetectSPO2H(r::write, oxygen);
        break;
      case "bloodPressure":
        require(support.isSupportBp());
        stopMeasurement =
            done -> sdk.stopDetectBP(done::accept, EBPDetectModel.DETECT_MODEL_PUBLIC);
        sdk.startDetectBP(
            r::write,
            listener(IBPDetectDataListener.class, callback),
            EBPDetectModel.DETECT_MODEL_PUBLIC);
        break;
      case "temperature":
        require(support.isSupportCheckTemptureByApp());
        ITemptureDetectDataListener temperature =
            listener(ITemptureDetectDataListener.class, callback);
        stopMeasurement = done -> sdk.stopDetectTempture(done::accept, temperature);
        sdk.startDetectTempture(r::write, temperature);
        break;
      case "hrv":
        require(support.isSupportHrvAppDetect());
        IHrvDetectListener hrv = listener(IHrvDetectListener.class, callback);
        stopMeasurement = done -> sdk.stopDetectHrv(done::accept, hrv);
        sdk.startDetectHrv(r::write, hrv);
        break;
      case "stress":
        require(support.isSupportStress());
        stopMeasurement = done -> sdk.stopDetectPressure(done::accept);
        sdk.startDetectPressure(r::write, listener(IPressureDetectListener.class, callback));
        break;
      case "glucose":
        require(support.isSupportBloodGlucoseDetect());
        IBloodGlucoseChangeListener glucose = listener(IBloodGlucoseChangeListener.class, callback);
        stopMeasurement = done -> sdk.stopBloodGlucoseDetect(done::accept, glucose);
        sdk.startBloodGlucoseDetect(r::write, glucose);
        break;
      case "bloodComponents":
        require(support.isSupportBloodComponentDetect());
        stopMeasurement = done -> sdk.stopDetectBloodComponent(done::accept);
        sdk.startDetectBloodComponent(
            r::write, false, listener(IBloodComponentDetectListener.class, callback));
        break;
      case "bodyComposition":
        require(support.isSupportBodyComponent());
        stopMeasurement = done -> sdk.stopDetectBodyComponent(done::accept);
        sdk.startDetectBodyComponent(
            r::write, listener(IBodyComponentDetectListener.class, callback));
        break;
      default:
        throw new IllegalArgumentException("Unsupported measurement.");
    }
  }

  private void completeMeasurement(BandConnectionManager.FeatureRequest r, WritableMap value, String error) {
    if (!isMeasuring()) return;
    stop(
        code ->
            r.post(
                () -> {
                  if (code != Code.REQUEST_SUCCESS) r.measurementStopFailed();
                  else if (error != null) r.reject(error);
                  else r.resolve(value);
                }));
  }

  private ReadOriginSetting historySetting(ReadableMap options) {
    boolean oneDay = options.hasKey("day");
    int day = oneDay ? options.getInt("day") : 0;
    if (day < 0 || day >= historyDays)
      throw new IllegalArgumentException("History day is outside band retention");
    return new ReadOriginSetting(day, 1, oneDay, historyDays);
  }

  private void metricHistory(String kind, ReadableMap options, BandConnectionManager.FeatureRequest r) {
    List<WritableMap> result = new ArrayList<>();
    BiConsumer<String, Object[]> cb =
        (name, args) ->
            r.post(
                () -> {
                  if (name.equals("onReadTimeout")) r.reject("History transfer timed out.");
                  else if (name.equals("onReadOriginProgress"))
                    r.progress("history", Math.round((Float) args[0] * 100));
                  else if (name.equals("onReadOriginComplete")) r.resolve(array(result));
                  else if (name.equals("onHRVOriginListener")) {
                    HRVOriginData d = (HRVOriginData) args[0];
                    if (d.getHrvValue() > 0 && d.getHrvValue() < 255)
                      add(result, kind, d.getmTime(), numbers("hrv", d.getHrvValue()));
                  } else if (name.equals("onSpo2hOriginListener")) {
                    Spo2hOriginData d = (Spo2hOriginData) args[0];
                    if (d.getOxygenValue() > 0 && d.getOxygenValue() <= 100)
                      add(result, kind, d.getmTime(), numbers("oxygen", d.getOxygenValue()));
                  } else if (name.equals("onTemptureDataListDataChange"))
                    for (Object item : (List<?>) args[0]) {
                      TemptureData d = (TemptureData) item;
                      WritableMap v = Arguments.createMap();
                      positive(v, "temperature", d.getTempture(), 60);
                      positive(v, "surfaceTemperature", d.getBaseTempture(), 60);
                      if (!v.toHashMap().isEmpty()) add(result, kind, d.getmTime(), v);
                    }
                });
    ReadOriginSetting setting = historySetting(options);
    switch (kind) {
      case "hrv":
        require(support.isSupportHRV());
        sdk.readHRVOriginBySetting(r::write, listener(IHRVOriginDataListener.class, cb), setting);
        break;
      case "oxygen":
        require(support.isSupportSpo2h());
        sdk.readSpo2hOriginBySetting(
            r::write, listener(ISpo2hOriginDataListener.class, cb), setting);
        break;
      case "temperature":
        require(support.isSupportReadTempture());
        sdk.readTemptureDataBySetting(r::write, listener(ITemptureDataListener.class, cb), setting);
        break;
      default:
        throw new IllegalArgumentException("Unsupported history type.");
    }
  }

  private void daily(BandConnectionManager.FeatureRequest r, boolean heartOnly, ReadableMap options) {
    List<WritableMap> result = new ArrayList<>();
    BiConsumer<String, Object[]> cb =
        (name, args) ->
            r.post(
                () -> {
                  if (name.equals("onReadTimeout")) {
                    r.reject("Health history transfer timed out.");
                    return;
                  }
                  if (name.equals("onReadOriginProgress"))
                    r.progress("history", Math.round((Float) args[0] * 100));
                  if (name.equals("onOringinFiveMinuteDataChange"))
                    addDailyRecord(result, (OriginData) args[0], heartOnly);
                  if (name.equals("onOriginFiveMinuteListDataChange"))
                    for (Object item : (List<?>) args[0])
                      addDailyRecord(result, (OriginData) item, heartOnly);
                  if (!heartOnly && name.equals("onOriginHRVOriginListDataChange"))
                    for (Object item : (List<?>) args[0]) {
                      HRVOriginData d = (HRVOriginData) item;
                      if (d.getHrvValue() > 0 && d.getHrvValue() < 255)
                        add(result, "hrv", d.getmTime(), numbers("hrv", d.getHrvValue()));
                    }
                  if (!heartOnly && name.equals("onOriginSpo2OriginListDataChange"))
                    for (Object item : (List<?>) args[0]) {
                      Spo2hOriginData d = (Spo2hOriginData) item;
                      if (d.getOxygenValue() > 0 && d.getOxygenValue() <= 100)
                        add(result, "oxygen", d.getmTime(), numbers("oxygen", d.getOxygenValue()));
                    }
                  if (name.equals("onReadOriginComplete")) r.resolve(array(result));
                });
    int version = support.getOriginProtocolVersion();
    IOriginProgressListener l =
        version == 3 || version == 5
            ? listener(IOriginData3Listener.class, cb)
            : listener(IOriginDataListener.class, cb);
    sdk.readOriginDataBySetting(r::write, l, historySetting(options));
  }

  private static void addDailyRecord(List<WritableMap> result, OriginData data, boolean heartOnly) {
    if (!heartOnly) {
      addDaily(result, data);
      return;
    }
    WritableMap values = Arguments.createMap();
    positive(values, "heartRate", data.getRateValue(), 254);
    if (data instanceof OriginData3) last(values, "heartRate", ((OriginData3) data).getPpgs(), 254);
    if (values.hasKey("heartRate")) add(result, "heartRate", data.getmTime(), values);
  }

  private static void addDaily(List<WritableMap> result, OriginData d) {
    WritableMap v = Arguments.createMap();
    if (d.getStepValue() >= 0) v.putInt("steps", d.getStepValue());
    if (d.getDisValue() >= 0) v.putDouble("distance", d.getDisValue());
    if (d.getCalValue() >= 0) v.putDouble("calories", d.getCalValue());
    positive(v, "heartRate", d.getRateValue(), 254);
    positive(v, "systolic", d.getHighValue(), 300);
    positive(v, "diastolic", d.getLowValue(), 200);
    positive(v, "temperature", d.getTemperature(), 60);
    positive(v, "surfaceTemperature", d.getBaseTemperature(), 60);
    if (d instanceof OriginData3) {
      OriginData3 a = (OriginData3) d;
      last(v, "heartRate", a.getPpgs(), 254);
      last(v, "oxygen", a.getOxygens(), 100);
      positive(v, "glucose", a.getBloodGlucose(), 100);
      positive(v, "stress", a.getPressure(), 100);
      if (a.getBloodComponent() != null)
        v.putMap("bloodComponents", snapshot(a.getBloodComponent()));
    }
    if (!v.toHashMap().isEmpty()) add(result, "daily", d.getmTime(), v);
  }

  /** Reads raw 5-minute origin blocks (HR, HRV, SpO2, steps, calories, skin temp) over N days. */
  private void rawOriginData(ReadableMap options, BandConnectionManager.FeatureRequest r) {
    rawOriginData(options, r, false);
  }

  private void rawOriginData(ReadableMap options, BandConnectionManager.FeatureRequest r, boolean shared) {
    int requestedDays = options != null && options.hasKey("days") ? (int) options.getDouble("days") : historyDays;
    int clampedDays = Math.max(1, Math.min(historyDays, requestedDays));
    Map<String, WritableMap> blocksByTs = new LinkedHashMap<>();
    List<WritableMap> daily = new ArrayList<>();
    BiConsumer<String, Object[]> cb =
        (name, args) ->
            r.post(
                () -> {
                  if (name.equals("onReadTimeout")) {
                    r.reject("Raw origin data transfer timed out.");
                    return;
                  }
                  if (name.equals("onReadOriginProgress")) {
                    r.progress("rawOrigin", Math.round((Float) args[0] * 100));
                    return;
                  }
                  if (name.equals("onOringinFiveMinuteDataChange")) {
                    mergeRawOriginBlock(blocksByTs, (OriginData) args[0]);
                    if (shared) addDailyRecord(daily, (OriginData) args[0], false);
                  } else if (name.equals("onOriginFiveMinuteListDataChange")) {
                    for (Object item : (List<?>) args[0]) {
                      mergeRawOriginBlock(blocksByTs, (OriginData) item);
                      if (shared) addDailyRecord(daily, (OriginData) item, false);
                    }
                  } else if (name.equals("onOriginHRVOriginListDataChange")) {
                    for (Object item : (List<?>) args[0]) {
                      HRVOriginData d = (HRVOriginData) item;
                      if (d != null && d.getHrvValue() > 0 && d.getHrvValue() < 255) {
                        if (shared) add(daily, "hrv", d.getmTime(), numbers("hrv", d.getHrvValue()));
                        WritableMap block = rawBlockForTime(blocksByTs, d.getmTime());
                        if (block != null) block.putDouble("hrvMs", d.getHrvValue());
                      }
                    }
                  } else if (name.equals("onOriginSpo2OriginListDataChange")) {
                    for (Object item : (List<?>) args[0]) {
                      Spo2hOriginData d = (Spo2hOriginData) item;
                      if (d != null && d.getOxygenValue() > 0 && d.getOxygenValue() <= 100) {
                        if (shared) add(daily, "oxygen", d.getmTime(), numbers("oxygen", d.getOxygenValue()));
                        WritableMap block = rawBlockForTime(blocksByTs, d.getmTime());
                        if (block != null) block.putDouble("spo2Percent", d.getOxygenValue());
                      }
                    }
                  } else if (name.equals("onTemptureDataListDataChange") && shared) {
                    for (Object item : (List<?>) args[0]) {
                      TemptureData d = (TemptureData) item;
                      WritableMap values = Arguments.createMap();
                      positive(values, "temperature", d.getTempture(), 60);
                      positive(values, "surfaceTemperature", d.getBaseTempture(), 60);
                      if (!values.toHashMap().isEmpty()) add(daily, "temperature", d.getmTime(), values);
                      WritableMap block = rawBlockForTime(blocksByTs, d.getmTime());
                      if (block != null && d.getTempture() > 0 && d.getTempture() < 60)
                        block.putDouble("skinTempCelsius", d.getTempture());
                    }
                  } else if (name.equals("onReadOriginComplete")) {
                    WritableArray out = Arguments.createArray();
                    WritableArray emitted = Arguments.createArray();
                    for (WritableMap block : blocksByTs.values()) {
                      WritableMap copy = Arguments.createMap();
                      copy.merge(block);
                      out.pushMap(block);
                      emitted.pushMap(copy);
                    }
                    WritableMap event = Arguments.createMap();
                    event.putArray("blocks", emitted);
                    emit.accept("rawOriginData", event);
                    if (shared) {
                      WritableMap snapshot = Arguments.createMap();
                      snapshot.putArray("daily", array(daily));
                      snapshot.putArray("originBlocks", out);
                      snapshot.putInt("days", clampedDays);
                      r.resolve(snapshot);
                    } else r.resolve(out);
                  }
                });
    int version = support.getOriginProtocolVersion();
    IOriginProgressListener l =
        version == 3 || version == 5
            ? listener(IOriginData3Listener.class, cb)
            : listener(IOriginDataListener.class, cb);
    sdk.readOriginDataBySetting(r::write, l, new ReadOriginSetting(0, 1, false, clampedDays));
  }

  private static WritableMap rawBlockForTime(Map<String, WritableMap> blocksByTs, TimeData time) {
    if (time == null || blocksByTs.size() >= 20000) return null;
    WritableMap temp = Arguments.createMap();
    RecordedTime.local(temp, time);
    if (!temp.hasKey("recordedAtUtc")) return null;
    String ts = temp.getString("recordedAtUtc");
    WritableMap existing = blocksByTs.get(ts);
    if (existing != null) return existing;
    WritableMap block = Arguments.createMap();
    block.putString("timestamp", ts);
    blocksByTs.put(ts, block);
    return block;
  }

  private static void mergeRawOriginBlock(Map<String, WritableMap> blocksByTs, OriginData d) {
    if (d == null) return;
    WritableMap block = rawBlockForTime(blocksByTs, d.getmTime());
    if (block == null) return;
    if (d.getRateValue() > 0 && d.getRateValue() <= 240) block.putDouble("heartRateBpm", d.getRateValue());
    if (d.getStepValue() >= 0) block.putInt("steps", d.getStepValue());
    if (d.getCalValue() >= 0) block.putDouble("calories", d.getCalValue());
    if (d.getTemperature() > 15 && d.getTemperature() <= 45) block.putDouble("skinTempCelsius", d.getTemperature());
    else if (d.getBaseTemperature() > 15 && d.getBaseTemperature() <= 45) block.putDouble("skinTempCelsius", d.getBaseTemperature());
    if (d instanceof OriginData3) {
      OriginData3 a = (OriginData3) d;
      if (a.getPpgs() != null) {
        for (int i = a.getPpgs().length - 1; i >= 0; i--) {
          if (a.getPpgs()[i] > 0 && a.getPpgs()[i] <= 240) { block.putDouble("heartRateBpm", a.getPpgs()[i]); break; }
        }
      }
      if (a.getOxygens() != null) {
        for (int i = a.getOxygens().length - 1; i >= 0; i--) {
          if (a.getOxygens()[i] >= 50 && a.getOxygens()[i] <= 100) { block.putDouble("spo2Percent", a.getOxygens()[i]); break; }
        }
      }
    }
  }

  /** Sequentially enables 24/7 5-min HR, overnight HRV/SpO2, and auto temperature when supported. */
  private void enableContinuousTracking(BandConnectionManager.FeatureRequest r) {
    sdk.readCustomSetting(
        r::write,
        data ->
            r.post(
                () -> {
                  if (data == null || data.getStatus() == ECustomStatus.FAIL) {
                    r.reject("Band custom monitoring settings were not returned.");
                    return;
                  }
                  customSetting = AutoDetectState.merge(customSetting, data);
                  CustomSetting next = new CustomSetting(customSetting);
                  boolean hrSupported = customSetting.getAutoHeartDetect() != null && customSetting.getAutoHeartDetect().isHaveFunction();
                  if (hrSupported) next.setOpenAutoHeartDetect(true);
                  boolean hrvSupported = AutoDetectState.supports(customSetting, "hrv");
                  if (hrvSupported) next.setIsOpenAutoHRV(EFunctionStatus.SUPPORT_OPEN);
                  boolean tempSupported = support.isSupportReadTempture() && AutoDetectState.supports(customSetting, "temperature");
                  if (tempSupported) next.setIsOpenAutoTemperatureDetect(EFunctionStatus.SUPPORT_OPEN);

                  sdk.changeCustomSetting(
                      r::write,
                      changed ->
                          r.post(
                              () -> {
                                if (changed == null || changed.getStatus() == ECustomStatus.FAIL) {
                                  r.reject("Band did not confirm continuous tracking settings.");
                                  return;
                                }
                                WritableMap summary = Arguments.createMap();
                                summary.putBoolean("heart5Min", hrSupported);
                                summary.putBoolean("hrv", hrvSupported);
                                summary.putBoolean("temperature", tempSupported);
                                if (!support.isSupportSpo2h()) {
                                  summary.putBoolean("spo2Night", false);
                                  r.resolve(summary);
                                  return;
                                }
                                sdk.settingSpo2hAutoDetect(
                                    r::write,
                                    spo2 ->
                                        r.post(
                                            () -> {
                                              boolean ok = spo2 != null
                                                  && spo2.getOprateResult() != EAllSetStatus.OPEN_FAIL
                                                  && spo2.getOprateResult() != EAllSetStatus.SETTING_FAIL;
                                              summary.putBoolean("spo2Night", ok && spo2.getOprateResult() != EAllSetStatus.UNSUPPORT);
                                              r.resolve(summary);
                                            }),
                                    new AllSetSetting(EAllSetType.SPO2H_NIGHT_AUTO_DETECT, 0, 0, 8, 0, 1, 1));
                              }),
                      next);
                }));
  }

  private void manual(BandConnectionManager.FeatureRequest r) {
    require(support.isSupportReadDeviceManual());
    List<WritableMap> result = new ArrayList<>();
    sdk.readDeviceManualData(
        r::write,
        0,
        Collections.singletonList(DeviceManualDataType.ALL),
        Collections.singletonList(DeviceManualDataType.ALL),
        listener(
            IDeviceManualDetectDataListener.class,
            (name, args) ->
                r.post(
                    () -> {
                      if (name.equals("onReadFail")) r.reject("Could not read saved measurements.");
                      else if (name.equals("onReadComplete")) r.resolve(array(result));
                      else if (name.equals("onReadProgress"))
                        r.progress("history", Math.round((Float) args[0] * 100));
                      else if (args.length > 0 && args[0] instanceof List)
                        for (Object data : (List<?>) args[0]) {
                          if (result.size() >= 20000)
                            throw new IllegalStateException(
                                "Manual history exceeded safe batch size");
                          WritableMap record = snapshot(data);
                          record.putString("kind", name);
                          if (!record.hasKey("timeStamp") || record.getDouble("timeStamp") <= 0)
                            throw new IllegalStateException(
                                "Manual record has no recording timestamp");
                          TimeData time =
                              TimeData.getTimeBeanByTimestampSecond(
                                  (int) record.getDouble("timeStamp"));
                          record.putString("date", time.getDateForDb());
                          record.putString("clock", time.getClockAndSecond());
                          RecordedTime.epoch(
                              record, (long) record.getDouble("timeStamp") * 1000, "sdk-epoch");
                          WritableMap values = snapshot(data);
                          alias(values, "bloodGlucoseValue", "glucose");
                          alias(values, "bloodGlucose", "glucose");
                          alias(values, "bloodOxygenValue", "oxygen");
                          alias(values, "bloodOxygen", "oxygen");
                          alias(values, "pressure", "stress");
                          if (name.equals("onBloodComponentManualDataChange")) {
                            WritableMap nested = Arguments.createMap();
                            nested.putMap("bloodComponents", values);
                            record.putMap("values", nested);
                          } else record.putMap("values", values);
                          result.add(record);
                        }
                    })));
  }

  private static void alias(WritableMap values, String from, String to) {
    if (!values.hasKey(to) && values.hasKey(from) && values.getType(from) == ReadableType.Number)
      values.putDouble(to, values.getDouble(from));
  }

  private void workouts(BandConnectionManager.FeatureRequest r) {
    require(support.isSupportSportModel());
    boolean force = r.options != null && r.options.hasKey("force") && r.options.getBoolean("force");
    if (force) workoutHistoryCache.invalidate();
    List<Object> cached = workoutHistoryCache.get(android.os.SystemClock.elapsedRealtime());
    if (cached != null) {
      r.resolve(Arguments.makeNativeArray(cached));
      return;
    }
    final long cacheGeneration = workoutHistoryCache.generation();
    List<WritableMap> result = new ArrayList<>();
    Map<String, WritableMap> gpsHeaders = new LinkedHashMap<>();
    Map<String, WritableMap> workoutHeaders = new LinkedHashMap<>();
    WorkoutHeartHistory hearts = new WorkoutHeartHistory();
    WorkoutRouteData routes = new WorkoutRouteData();
    sdk.readSportModelOrigin(
        r::write,
        listener(
            ISportModelOriginListener.class,
            (name, args) ->
                r.post(
                    () -> {
                      if (name.equals("onReadOriginComplete")) {
                        if (workoutGps == null && !result.isEmpty()) workoutGps = false;
                        for (Map.Entry<String, WritableMap> entry : workoutHeaders.entrySet()) {
                          String key = entry.getKey();
                          WritableMap header = entry.getValue();
                          WritableArray readings = Arguments.createArray();
                          WritableArray minutes = Arguments.createArray();
                          for (Map.Entry<Integer, Integer> heart : hearts.points(key).entrySet()) {
                            readings.pushInt(heart.getValue());
                            WritableMap point = Arguments.createMap();
                            point.putInt("minute", heart.getKey());
                            point.putInt("bpm", heart.getValue());
                            minutes.pushMap(point);
                          }
                          if (readings.size() > 0) {
                            header.putArray("heartRateSamples", readings);
                            header.putArray("heartRatePoints", minutes);
                            if (!validWorkoutHeart(header, "avgHeartRate") && !validWorkoutHeart(header, "averRate")) {
                              header.putInt("avgHeartRate", hearts.average(key));
                              header.putString("heartRateSummarySource", "recorded_minutes");
                            }
                            if (!validWorkoutHeart(header, "maxHeartRate")) header.putInt("maxHeartRate", hearts.maximum(key));
                          }
                        }
                        for (Map.Entry<String, WritableMap> header : gpsHeaders.entrySet()) {
                          WritableArray points = Arguments.createArray();
                          for (WorkoutRouteData.Point point : routes.points(header.getKey())) {
                            WritableMap p = Arguments.createMap();
                            p.putDouble("latitude", point.latitude); p.putDouble("longitude", point.longitude);
                            p.putInt("minute", point.minute); p.putInt("index", point.index);
                            p.putBoolean("breakBefore", point.breakBefore);
                            if (point.signal != null) p.putInt("signal", point.signal);
                            if (point.sportState != null) p.putInt("sportState", point.sportState);
                            points.pushMap(p);
                          }
                          header.getValue().putArray("route", points);
                          header.getValue().putBoolean("routeTruncated", routes.truncated(header.getKey()));
                        }
                        WritableArray snapshot = array(result);
                        workoutHistoryCache.save(snapshot.toArrayList(), cacheGeneration, android.os.SystemClock.elapsedRealtime());
                        r.resolve(snapshot);
                      }
                      else if (name.equals("onItemChangeListListener") && args.length > 0 && args[0] instanceof List) {
                        for (Object value : (List<?>) args[0]) {
                          if (!(value instanceof SportModelOriginItemData)) continue;
                          SportModelOriginItemData item = (SportModelOriginItemData) value;
                          hearts.add(workoutKey(item.getDate(), item.getStartTime(), item.getCrc()), item.getMinute(), item.getRate());
                          routes.add(workoutKey(item.getDate(), item.getStartTime(), item.getCrc()), item.getMinute(), item.isHasGpsInfo(),
                              item.getLatArray(), item.getLngArray(), item.getSignalArray(), item.getSportStateArray());
                        }
                      }
                      else if (name.equals("onReadOriginProgress"))
                        r.progress("workouts", Math.round((Float) args[0] * 100));
                      else if ((name.equals("onHeadChangeListListener")
                              || name.equals("onGPSWatchSportModeHeadChange"))
                          && result.size() < 128) {
                        WritableMap record = snapshot(args[0]);
                        record.putBoolean(
                            "gpsFormat", name.equals("onGPSWatchSportModeHeadChange"));
                        String headDate;
                        TimeData headStart;
                        int sportId;
                        if (name.equals("onGPSWatchSportModeHeadChange")) {
                          workoutGps = true;
                          SportModelGPSWatchOriginHeadData head = (SportModelGPSWatchOriginHeadData) args[0];
                          headDate = head.getDate();
                          headStart = head.getStartTime();
                          sportId = head.getSportType();
                          String key = workoutKey(headDate, headStart, head.getCrc());
                          if (key != null) gpsHeaders.put(key, record);
                        } else {
                          SportModelOriginHeadData head = (SportModelOriginHeadData) args[0];
                          headDate = head.getDate();
                          headStart = head.getStartTime();
                          sportId = head.getSportType();
                        }
                        stampWorkoutTime(record, headDate, headStart);
                        int crc = name.equals("onGPSWatchSportModeHeadChange")
                            ? ((SportModelGPSWatchOriginHeadData) args[0]).getCrc()
                            : ((SportModelOriginHeadData) args[0]).getCrc();
                        String headerKey = workoutKey(headDate, headStart, crc);
                        if (headerKey != null) workoutHeaders.put(headerKey, record);
                        ESportType sportType = ESportType.getSportType(sportId);
                        if (sportType != null) record.putString("sportKey", sportType.name());
                        result.add(record);
                      }
                    })));
  }

  private static boolean validWorkoutHeart(ReadableMap record, String key) {
    return record.hasKey(key) && record.getType(key) == ReadableType.Number
        && record.getDouble(key) >= 25 && record.getDouble(key) <= 240;
  }

  private static void stampWorkoutTime(WritableMap record, String date, TimeData start) {
    if (start != null && start.getYear() > 0) {
      RecordedTime.local(record, start);
    }
    if (!record.hasKey("recordedAtUtc") && date != null && !date.isEmpty() && start != null) {
      try {
        String clock =
            String.format(
                Locale.US, "%02d:%02d:%02d", start.getHour(), start.getMinute(), start.getSecond());
        java.text.SimpleDateFormat format =
            new java.text.SimpleDateFormat("yyyy-MM-dd HH:mm:ss", Locale.US);
        format.setLenient(false);
        Date parsed = format.parse(date + " " + clock);
        if (parsed != null) {
          RecordedTime.epoch(record, parsed.getTime(), "phone-zone-at-receipt");
          record.putString("sourceLocal", date + " " + clock);
        }
      } catch (Exception ignored) {
      }
    }
  }

  private static String workoutKey(String date, TimeData start, int crc) {
    if (date == null || date.isEmpty() || start == null) return null;
    return date + "|" + start.getHour() + ":" + start.getMinute() + ":" + start.getSecond() + "|" + crc;
  }

  private void workout(ReadableMap o, BandConnectionManager.FeatureRequest r) {
    ESportType type = ESportType.valueOf(o.getString("sport"));
    String control = o.getString("control");
    if (support.isSupportSportStatus()) {
      final int callEpoch = epoch;
      WorkoutReportRouter<ReadableMap> reports = new WorkoutReportRouter<>(
          () -> callEpoch == epoch && r.sameWorkoutSession(), r::current,
          r::workoutRecording, r::resolve, r::reportWorkout);
      ISportControlOptListener l =
          listener(
              ISportControlOptListener.class,
              (name, args) ->
                  handler.post(
                      () -> {
                        if (callEpoch != epoch || !r.sameWorkoutSession()) return;
                        if (name.equals("onSportControlDataChange") && args.length > 0 && args[0] != null) {
                          reports.deliver(snapshot(args[0]));
                          return;
                        }
                        if (!r.current()) return;
                        if (name.equals("onSportControlOptFail"))
                          r.reject("The band could not change workout state.");
                        if (name.equals("onSportControlOptSuccess")) {
                          if (control.equals("READ")) return;
                          WritableMap m = Arguments.createMap();
                          m.putString("control", control);
                          m.putString("sportType", type.name());
                          if ("START".equals(control) || "RESUME".equals(control)) {
                            m.putString("runState", "RUNNING");
                          } else if ("PAUSE".equals(control)) {
                            m.putString("runState", "PAUSED");
                          } else if ("STOP".equals(control)) {
                            m.putString("runState", "FINISHED");
                          }
                          r.resolve(m);
                        }
                      }));
      if (control.equals("READ")) sdk.readSportControlInfo(r::write, type, l);
      else sdk.setSportControlInfo(r::write, ESportControlType.valueOf(control), type, l);
    } else {
      require(support.isSupportAppOpenSport());
      final int callEpoch = epoch;
      final boolean[] retriedAfterReset = {false};
      final ISportModelStateListener[] holder = new ISportModelStateListener[1];
      holder[0] =
          listener(
              ISportModelStateListener.class,
              (name, args) ->
                  handler.post(
                      () -> {
                        if (!r.current()) {
                          // Preserve unsolicited updates after this command resolves, since SDK keeps a single listener.
                          if (callEpoch == epoch && r.sameWorkoutSession() && r.workoutRecording()) {
                            if (name.equals("onSportModelStateChange") && args.length > 0) {
                              WritableMap ev = Arguments.createMap();
                              ev.putString("kind", "workout");
                              ev.putMap("data", snapshot(args[0]));
                              emit.accept("deviceFeature", ev);
                            } else if (name.equals("onSportStopped")) {
                              SportModelStateData stopped = new SportModelStateData();
                              stopped.setOprateStauts(ECheckWear.CLOSE_SUCCESS);
                              WritableMap ev = Arguments.createMap();
                              ev.putString("kind", "workout");
                              ev.putMap("data", snapshot(stopped));
                              emit.accept("deviceFeature", ev);
                            }
                          }
                          return;
                        }
                        if (name.equals("onSportModelStateChange")) {
                          SportModelStateData data = (SportModelStateData) args[0];
                          String status = String.valueOf(data.getOprateStauts());
                          if ("START".equals(control)
                              && status.endsWith("FAIL")
                              && data.getDeviceStauts() == ESportModelStateStauts.DEVICE_HAD_START_BEFORE
                              && !retriedAfterReset[0]) {
                            retriedAfterReset[0] = true;
                            sdk.stopSportModel(
                                code -> {},
                                listener(
                                    ISportModelStateListener.class,
                                    (sName, sArgs) ->
                                        r.post(
                                            () -> {
                                              if (support.isSupportMultSportModel())
                                                sdk.startMultSportModel(r::write, holder[0], type);
                                              else sdk.startSportModel(r::write, holder[0]);
                                            })));
                            return;
                          }
                          if (status.endsWith("FAIL")) {
                            r.reject("Workout control was rejected by the band.");
                            return;
                          }
                          WritableMap m = snapshot(data);
                          if ("START".equals(control)) android.util.Log.i("PulseBand", "Workout start acknowledged: requested="
                              + type.name() + " reportedMode=" + data.getSportModeType());
                          m.putString("control", control);
                          m.putString("sportType", type.name());
                          if ("START".equals(control) || "RESUME".equals(control)) {
                            m.putString("runState", "RUNNING");
                          } else if ("STOP".equals(control) || "CLOSE_SUCCESS".equals(status)) {
                            m.putString("runState", "FINISHED");
                          }
                          r.resolve(m);
                        } else if (name.equals("onSportStopped")) {
                          WritableMap data = Arguments.createMap();
                          data.putBoolean("stopped", true);
                          data.putString("runState", "FINISHED");
                          data.putString("sportType", type.name());
                          r.resolve(data);
                        } else if (name.toLowerCase(Locale.US).contains("fail")) {
                          r.reject("Workout control was rejected by the band.");
                        }
                      }));
      if (control.equals("START")) {
        if (support.isSupportMultSportModel()) sdk.startMultSportModel(r::write, holder[0], type);
        else sdk.startSportModel(r::write, holder[0]);
      } else if (control.equals("STOP")) {
        sdk.stopSportModel(r::write, holder[0]);
      } else if (control.equals("READ")) {
        sdk.readSportModelState(r::write, holder[0]);
      } else {
        throw new IllegalArgumentException("Pause and resume are not supported by this firmware.");
      }
    }
  }

  private void autoSettings(ReadableMap o, BandConnectionManager.FeatureRequest r) {
    require(support.isSupportAutoMeasure());
    IAutoMeasureSettingDataListener l =
        listener(
            IAutoMeasureSettingDataListener.class,
            (name, args) ->
                r.post(
                    () -> {
                      if (name.equals("onSettingDataChange")) {
                        auto.clear();
                        for (Object item : (List<?>) args[0]) {
                          AutoMeasureData d = (AutoMeasureData) item;
                          auto.put(d.getFunType().name(), d);
                        }
                        r.resolve(records("auto", new ArrayList<>(auto.values())));
                      } else if (name.equals("onSettingDataChangeFail"))
                        r.reject("Automatic monitoring settings were not confirmed.");
                      else if (name.equals("onSettingDataChangeSuccess") && o != null)
                        r.resolve(null);
                    }));
    if (o == null) {
      sdk.readAutoMeasureSettingData(r::write, l);
      return;
    }
    AutoMeasureData old = auto.get(o.getString("kind"));
    if (old == null) throw new IllegalArgumentException("Read monitoring settings before editing.");
    AutoMeasureData d = new AutoMeasureData();
    d.setProtocolType(old.getProtocolType());
    d.setFunType(old.getFunType());
    d.setSwitchOpen(o.getBoolean("enabled"));
    d.setStepUnit(old.getStepUnit());
    d.setSlotModify(old.isSlotModify());
    d.setIntervalModify(old.isIntervalModify());
    d.setSupportStartMinute(old.getSupportStartMinute());
    d.setSupportEndMinute(old.getSupportEndMinute());
    d.setCurrentStartMinute(old.getCurrentStartMinute());
    d.setCurrentEndMinute(old.getCurrentEndMinute());
    d.setMeasureInterval(old.getMeasureInterval());
    d.setSensitivity(old.getSensitivity());
    d.setLowOxygenAlertSwitch(old.getLowOxygenAlertSwitch());
    if (o.hasKey("interval") && old.isIntervalModify()) {
      int interval = o.getInt("interval");
      if (interval < Math.max(1, old.getStepUnit())
          || interval > 1440
          || (old.getStepUnit() > 0 && interval % old.getStepUnit() != 0))
        throw new IllegalArgumentException("Interval must match the band's supported minute step.");
      d.setMeasureInterval(interval);
    }
    if (o.hasKey("lowOxygenAlert") && old.getLowOxygenAlertSwitch() >= 0)
      d.setLowOxygenAlertSwitch(o.getBoolean("lowOxygenAlert") ? 1 : 0);
    sdk.setAutoMeasureSettingData(r::write, d, l);
  }

  private static WritableMap customEntry(EFunctionStatus status, boolean open) {
    WritableMap m = Arguments.createMap();
    if (status == null || status == EFunctionStatus.UNKONW) {
      m.putBoolean("known", false);
      return m;
    }
    m.putBoolean("known", true);
    m.putBoolean("supported", status != null && status.isHaveFunction());
    m.putBoolean("enabled", status != null && status.isHaveFunction() && open);
    return m;
  }

  private static WritableMap customMap(CustomSettingData d) {
    WritableMap m = Arguments.createMap();
    m.putMap("heart", customEntry(d.getAutoHeartDetect(), d.isOpenAutoHeartDetect()));
    m.putMap("bp", customEntry(d.getAutoBpDetect(), d.isOpenAutoBpDetect()));
    m.putMap("hrv", customEntry(d.getAutoHrv(), d.getAutoHrv() != null && d.getAutoHrv().isOpen()));
    m.putMap(
        "temperature",
        customEntry(
            d.getAutoTemperatureDetect(),
            d.getAutoTemperatureDetect() != null && d.getAutoTemperatureDetect().isOpen()));
    m.putMap(
        "stress",
        customEntry(
            d.getStressDetect(), d.getStressDetect() != null && d.getStressDetect().isOpen()));
    m.putMap(
        "glucose",
        customEntry(
            d.getBloodGlucoseDetection(),
            d.getBloodGlucoseDetection() != null && d.getBloodGlucoseDetection().isOpen()));
    m.putMap(
        "bloodComponents",
        customEntry(
            d.getBloodComponentDetect(),
            d.getBloodComponentDetect() != null && d.getBloodComponentDetect().isOpen()));
    m.putMap(
        "fallDetection",
        customEntry(
            d.getFallDetection(), d.getFallDetection() != null && d.getFallDetection().isOpen()));
    return m;
  }

  private static EFunctionStatus toggleStatus(EFunctionStatus current, boolean enabled) {
    if (current == null || !current.isHaveFunction()) return current;
    return enabled ? EFunctionStatus.SUPPORT_OPEN : EFunctionStatus.SUPPORT_CLOSE;
  }

  private void customAutoSettings(ReadableMap o, BandConnectionManager.FeatureRequest r) {
    if (o == null) {
      sdk.readCustomSetting(
          r::write,
          data ->
              r.post(
                  () -> {
                    if (data == null || data.getStatus() == ECustomStatus.FAIL) {
                      r.reject("Band custom monitoring settings were not returned.");
                      return;
                    }
                    customSetting = AutoDetectState.merge(customSetting, data);
                    r.resolve(customMap(customSetting));
                  }));
      return;
    }
    if (customSetting == null)
      throw new IllegalArgumentException("Read custom monitoring settings before editing.");
    for (String key :
        new String[] {
          "heart",
          "bp",
          "hrv",
          "temperature",
          "stress",
          "glucose",
          "bloodComponents",
          "fallDetection"
        })
      if (o.hasKey(key) && !AutoDetectState.supports(customSetting, key))
        throw new IllegalArgumentException(
            "Refresh band settings before changing this sensor; its current availability is not"
                + " confirmed.");
    CustomSetting next = new CustomSetting(customSetting);
    if (o.hasKey("heart")
        && customSetting.getAutoHeartDetect() != null
        && customSetting.getAutoHeartDetect().isHaveFunction())
      next.setOpenAutoHeartDetect(o.getBoolean("heart"));
    if (o.hasKey("bp")
        && customSetting.getAutoBpDetect() != null
        && customSetting.getAutoBpDetect().isHaveFunction())
      next.setOpenAutoBpDetect(o.getBoolean("bp"));
    if (o.hasKey("hrv"))
      next.setIsOpenAutoHRV(toggleStatus(customSetting.getAutoHrv(), o.getBoolean("hrv")));
    if (o.hasKey("temperature"))
      next.setIsOpenAutoTemperatureDetect(
          toggleStatus(customSetting.getAutoTemperatureDetect(), o.getBoolean("temperature")));
    if (o.hasKey("stress"))
      next.setStressDetect(toggleStatus(customSetting.getStressDetect(), o.getBoolean("stress")));
    if (o.hasKey("glucose"))
      next.setIsOpenBloodGlucoseDetect(
          toggleStatus(customSetting.getBloodGlucoseDetection(), o.getBoolean("glucose")));
    if (o.hasKey("bloodComponents"))
      next.setIsOpenBloodComponentDetect(
          toggleStatus(customSetting.getBloodComponentDetect(), o.getBoolean("bloodComponents")));
    if (o.hasKey("fallDetection"))
      next.setFallDetection(
          toggleStatus(customSetting.getFallDetection(), o.getBoolean("fallDetection")));
    sdk.changeCustomSetting(
        r::write,
        data ->
            r.post(
                () -> {
                  if (data == null || data.getStatus() == ECustomStatus.FAIL) {
                    r.reject("Band did not confirm custom monitoring settings.");
                    return;
                  }
                  if (o.hasKey("heart")
                      && customSetting.getAutoHeartDetect() != null
                      && customSetting.getAutoHeartDetect().isHaveFunction())
                    customSetting.setOpenAutoHeartDetect(o.getBoolean("heart"));
                  if (o.hasKey("bp")
                      && customSetting.getAutoBpDetect() != null
                      && customSetting.getAutoBpDetect().isHaveFunction())
                    customSetting.setOpenAutoBpDetect(o.getBoolean("bp"));
                  if (o.hasKey("hrv"))
                    customSetting.setAutoHrv(
                        toggleStatus(customSetting.getAutoHrv(), o.getBoolean("hrv")));
                  if (o.hasKey("temperature"))
                    customSetting.setAutoTemperatureDetect(
                        toggleStatus(
                            customSetting.getAutoTemperatureDetect(), o.getBoolean("temperature")));
                  if (o.hasKey("stress"))
                    customSetting.setStressDetect(
                        toggleStatus(customSetting.getStressDetect(), o.getBoolean("stress")));
                  if (o.hasKey("glucose"))
                    customSetting.setBloodGlucoseDetection(
                        toggleStatus(
                            customSetting.getBloodGlucoseDetection(), o.getBoolean("glucose")));
                  if (o.hasKey("bloodComponents"))
                    customSetting.setBloodComponentDetect(
                        toggleStatus(
                            customSetting.getBloodComponentDetect(),
                            o.getBoolean("bloodComponents")));
                  if (o.hasKey("fallDetection"))
                    customSetting.setFallDetection(
                        toggleStatus(
                            customSetting.getFallDetection(), o.getBoolean("fallDetection")));
                  r.resolve(customMap(customSetting));
                }),
        next);
  }

  private static WritableMap spo2AutoMap(AllSetData d) {
    WritableMap m = Arguments.createMap();
    EAllSetStatus st = d.getOprateResult();
    m.putBoolean("supported", st != EAllSetStatus.UNSUPPORT);
    m.putBoolean("enabled", d.getIsOpen() == 1 || d.getOpenState() == 1);
    m.putInt("startHour", d.getStartHour());
    m.putInt("startMinute", d.getStartMinute());
    m.putInt("endHour", d.getEndHour());
    m.putInt("endMinute", d.getEndMinute());
    return m;
  }

  private void spo2AutoSettings(ReadableMap o, BandConnectionManager.FeatureRequest r) {
    IAllSetDataListener l =
        data ->
            r.post(
                () -> {
                  if (data == null) {
                    r.reject("SpO2 auto-monitoring settings were not returned.");
                    return;
                  }
                  EAllSetStatus st = data.getOprateResult();
                  if (st == null
                      || st == EAllSetStatus.OPEN_FAIL
                      || st == EAllSetStatus.CLOSE_FAIL
                      || st == EAllSetStatus.SETTING_FAIL
                      || (o != null && st == EAllSetStatus.UNSUPPORT)) {
                    r.reject("Band did not confirm SpO2 auto-monitoring settings.");
                    return;
                  }
                  r.resolve(spo2AutoMap(data));
                });
    if (o == null) {
      sdk.readSpo2hAutoDetect(r::write, l);
      return;
    }
    int startHour = o.hasKey("startHour") ? o.getInt("startHour") : 0;
    int startMinute = o.hasKey("startMinute") ? o.getInt("startMinute") : 0;
    int endHour = o.hasKey("endHour") ? o.getInt("endHour") : 23;
    int endMinute = o.hasKey("endMinute") ? o.getInt("endMinute") : 59;
    boolean enabled = o.getBoolean("enabled");
    sdk.settingSpo2hAutoDetect(
        r::write,
        l,
        new AllSetSetting(
            EAllSetType.SPO2H_NIGHT_AUTO_DETECT,
            startHour,
            startMinute,
            endHour,
            endMinute,
            1,
            enabled ? 1 : 0));
  }

  private void renameBand(ReadableMap options, BandConnectionManager.FeatureRequest r) {
    String name =
        options.hasKey("name") && !options.isNull("name") ? options.getString("name").trim() : "";
    int maxBytes = support.getCPUType() == 1 ? 18 : 8;
    if (name.isEmpty()
        || name.codePoints()
            .anyMatch(c -> Character.isISOControl(c) || (c >= 0xD800 && c <= 0xDFFF)))
      throw new IllegalArgumentException("Enter a band name without control characters.");
    if (name.getBytes(java.nio.charset.StandardCharsets.UTF_8).length > maxBytes)
      throw new IllegalArgumentException(
          "This band allows at most " + maxBytes + " UTF-8 bytes. Use a shorter name.");
    sdk.bleDeviceRename(
        name,
        new IDeviceRenameListener() {
          @Override
          public void onDeviceRenameSuccess(String confirmed) {
            r.post(
                () -> {
                  if (confirmed == null || confirmed.trim().isEmpty()) {
                    r.reject("The band did not confirm its new Bluetooth name.");
                    return;
                  }
                  WritableMap value = Arguments.createMap();
                  value.putString("bandName", confirmed);
                  r.resolve(value);
                });
          }

          @Override
          public void onDeviceRenameFail(ERenameError error, String attempted) {
            r.post(
                () ->
                    r.reject(
                        error == ERenameError.LENGTH_1_8_ERROR
                            ? "This band accepts names up to 8 UTF-8 bytes. Use a shorter name."
                            : error == ERenameError.LENGTH_1_18_ERROR
                                ? "This band accepts names up to 18 UTF-8 bytes. Use a shorter"
                                    + " name."
                                : error == ERenameError.LENGTH_0_ERROR
                                    ? "Enter a band name."
                                    : "The band did not accept the new Bluetooth name. Its firmware"
                                        + " may not support renaming."));
          }
        },
        r::write);
  }

  private void reminderSettings(ReadableMap o, BandConnectionManager.FeatureRequest r) {
    require(support.isSupportHealthRemind());
    IHealthRemindListener l =
        listener(
            IHealthRemindListener.class,
            (name, args) ->
                r.post(
                    () -> {
                      if (name.equals("functionNotSupport") || name.contains("Failed")) {
                        r.reject("Reminder settings are unavailable or were rejected.");
                        return;
                      }
                      if ((name.equals("onHealthRemindRead") || name.equals("onHealthRemindReport"))
                          && args[0] != null) {
                        HealthRemind d = (HealthRemind) args[0];
                        reminders.put(d.getRemindType().name(), d);
                      }
                      if (name.equals("onHealthRemindReadingComplete"))
                        r.resolve(records("reminder", new ArrayList<>(reminders.values())));
                      if (name.equals("onHealthRemindSettingSuccess")) r.resolve(snapshot(args[0]));
                    }));
    if (o == null) {
      reminders.clear();
      sdk.readHealthRemind(HealthRemindType.ALL, l, r::write);
      return;
    }
    HealthRemind old = reminders.get(o.getString("kind"));
    if (old == null) throw new IllegalArgumentException("Read supported reminders before editing.");
    int start = o.getInt("start"), end = o.getInt("end"), interval = o.getInt("interval");
    if (start < 0 || start >= 1440 || end <= start || end >= 1440 || interval < 1 || interval > 255)
      throw new IllegalArgumentException(
          "Choose a same-day time window and an interval of 1–255 minutes.");
    sdk.settingHealthRemind(
        new HealthRemind(
            old.getRemindType(),
            new TimeData(start / 60, start % 60),
            new TimeData(end / 60, end % 60),
            interval,
            o.getBoolean("enabled")),
        l,
        r::write);
  }

  private void women(ReadableMap o, BandConnectionManager.FeatureRequest r) {
    require(support.isSupportWomenSetting());
    IWomenDataListener l =
        data ->
            r.post(
                () -> {
                  if (data.getOprateStatus() == EWomenOprateStatus.READ_SUCCESS
                      || data.getOprateStatus() == EWomenOprateStatus.SETTING_SUCCESS)
                    r.resolve(
                        data.getWomenSetting() == null ? null : snapshot(data.getWomenSetting()));
                  else r.reject("Cycle settings were not confirmed by the band.");
                });
    if (o == null) {
      sdk.readWomenState(r::write, l);
      return;
    }
    int period = o.getInt("period"), cycle = o.getInt("cycle");
    String[] date = o.getString("date").split("-");
    if (date.length != 3 || period < 1 || period > 15 || cycle < 15 || cycle > 60)
      throw new IllegalArgumentException("Check the date, period length, and cycle length.");
    Calendar cal = Calendar.getInstance();
    cal.setLenient(false);
    cal.set(Integer.parseInt(date[0]), Integer.parseInt(date[1]) - 1, Integer.parseInt(date[2]));
    cal.getTime();
    sdk.settingWomenState(
        r::write,
        l,
        new WomenSetting(
            o.getBoolean("enabled") ? EWomenStatus.MENES : EWomenStatus.NONE,
            period,
            cycle,
            new TimeData(
                Integer.parseInt(date[0]), Integer.parseInt(date[1]), Integer.parseInt(date[2]))));
  }

  private void find(boolean enabled, BandConnectionManager.FeatureRequest r) {
    require(support.isSupportFindDeviceByPhone());
    IFindDevicelistener l =
        listener(
            IFindDevicelistener.class,
            (name, args) ->
                r.post(
                    () -> {
                      if (name.equals("unSupportFindDeviceByPhone"))
                        r.reject("Find band is not supported.");
                      else r.resolve(null);
                    }));
    if (enabled) sdk.startFindDeviceByPhone(r::write, l);
    else sdk.stopFindDeviceByPhone(r::write, l);
  }

  private void contact(ReadableMap o, BandConnectionManager.FeatureRequest r) {
    require(support.isSupportContactFunction());
    IContactOptListener l =
        listener(
            IContactOptListener.class,
            (name, args) ->
                r.post(
                    () -> {
                      if (name.equals("onContactReadSuccess")) {
                        contacts.clear();
                        for (Object c : (List<?>) args[0])
                          contacts.put(((Contact) c).getContactID(), (Contact) c);
                        r.resolve(records("contact", new ArrayList<>(contacts.values())));
                      } else if (name.equals("onContactOptSuccess")) r.resolve(null);
                      else if (name.contains("Failed"))
                        r.reject("The band could not update emergency contacts.");
                      else if (name.equals("onContactReadASSameCRC"))
                        r.resolve(records("contact", new ArrayList<>(contacts.values())));
                    }));
    if (o == null) {
      sdk.readContact(0, l, r::write);
      return;
    }
    require(support.isSupportSOSContactFunction());
    Contact c = contacts.get(o.getInt("id"));
    if (c == null)
      throw new IllegalArgumentException("Read contacts and select an existing contact first.");
    sdk.setContactSOSState(o.getBoolean("enabled"), c, l, r::write);
  }

  private void addContact(ReadableMap o, BandConnectionManager.FeatureRequest r) {
    require(support.isSupportContactFunction());
    String name = o != null && o.hasKey("name") ? String.valueOf(o.getString("name")).trim() : "";
    String phone =
        o != null && o.hasKey("phoneNumber")
            ? String.valueOf(o.getString("phoneNumber")).trim()
            : "";
    if (name.isEmpty() || phone.isEmpty())
      throw new IllegalArgumentException("Enter both contact name and phone number.");
    int nextId = 1;
    for (Integer id : contacts.keySet()) {
      if (id != null && id >= nextId) nextId = id + 1;
    }
    boolean sos =
        support.isSupportSOSContactFunction() && (!o.hasKey("sos") || o.getBoolean("sos"));
    Contact c = new Contact(nextId, name, phone, sos, support.isSupportSOSContactFunction());
    IContactOptListener l =
        listener(
            IContactOptListener.class,
            (nameCb, args) ->
                r.post(
                    () -> {
                      if (nameCb.equals("onContactOptSuccess")) {
                        contacts.put(c.getContactID(), c);
                        r.resolve(records("contact", new ArrayList<>(contacts.values())));
                      } else if (nameCb.contains("Failed")) {
                        r.reject("The band could not add this emergency contact.");
                      }
                    }));
    sdk.addContact(c, l, r::write);
  }

  private void deleteContact(ReadableMap o, BandConnectionManager.FeatureRequest r) {
    require(support.isSupportContactFunction());
    int id = o != null && o.hasKey("id") ? o.getInt("id") : -1;
    Contact c = contacts.get(id);
    if (c == null)
      throw new IllegalArgumentException("Read contacts and select an existing contact first.");
    IContactOptListener l =
        listener(
            IContactOptListener.class,
            (nameCb, args) ->
                r.post(
                    () -> {
                      if (nameCb.equals("onContactOptSuccess")) {
                        contacts.remove(id);
                        r.resolve(records("contact", new ArrayList<>(contacts.values())));
                      } else if (nameCb.contains("Failed")) {
                        r.reject("The band could not delete this contact.");
                      }
                    }));
    sdk.deleteContact(c, l, r::write);
  }

  private static void require(boolean supported) {
    if (!supported)
      throw new IllegalArgumentException(
          "This feature is not reported as supported by the connected band.");
  }

  /** SDK listener interfaces often have many optional callbacks; route them on the host looper. */
  private static <T> T listener(Class<T> type, BiConsumer<String, Object[]> callback) {
    return type.cast(
        Proxy.newProxyInstance(
            type.getClassLoader(),
            new Class<?>[] {type},
            (proxy, method, args) -> {
              if (method.getDeclaringClass() == Object.class) {
                if (method.getName().equals("hashCode")) return System.identityHashCode(proxy);
                if (method.getName().equals("equals")) return proxy == args[0];
                return type.getSimpleName();
              }
              callback.accept(method.getName(), args == null ? new Object[0] : args);
              return null;
            }));
  }

  // Generic records exclude raw arrays. User-started ECG previews use EcgRecording's bounded
  // channel.
  private static final String[] FIELDS =
      ("TimeStamp,Timestamp,TimeBean,StartTime,StopTime,Date,Clock,Year,Month,Day,Hour,Minute,Second,"
           + "HeartRate,Heart,Rate,Oxygen,BloodOxygen,BloodOxygenValue,BloodGlucose,BloodGlucoseValue,Risk,Pressure,Stress,Hrv,HrvValue,BodyTemperature,Temperature,BaseTemperature,Tempture,HighValue,LowValue,"
           + "Systolic,Diastolic,HighPressure,LowPressure,Value,TestStatus,ResultCredibility,"
           + "UricAcid,TCHO,TAG,HDL,LDL,BMI,BodyFatRate,FatRate,FFM,MuscleRate,MuscleMass,SubcutaneousFat,BodyWater,WaterContent,"
           + "SkeletalMuscleRate,BoneMass,ProteinProportion,ProteinMass,BasalMetabolicRate,BloodComponent,BloodComponents,BodyComponent,"
           + "SportType,SportTime,SportDuration,StepCount,Distance,Kcals,Calories,PauseCount,PauseTime,AverRate,AvgHeartRate,PeisuFormat,OxSportDuration,"
           + "RunState,DeviceState,OpCode,Pace,Speed,GpsSignal,GnssSport,DeviceStauts,OprateStauts,SportModeType,HasGpsInfo,HeartHigh,HeartLow,Open,Status,FunType,SwitchOpen,StepUnit,SlotModify,IntervalModify,MeasureInterval,"
           + "CurrentStartMinute,CurrentEndMinute,LowOxygenAlertSwitch,RemindType,EndTime,Interval,WomenStatus,MenseLength,MenesInterval,MenesLasterday,"
           + "ContactID,Name,PhoneNumber,SettingSOS,SupportSOS,State,Latitude,Longitude,Altitude,RemindEvent,SportStatus,Attitude")
          .split(",");

  static WritableMap snapshot(Object value) {
    return snapshot(value, 0);
  }

  private static WritableMap snapshot(Object value, int depth) {
    WritableMap result = Arguments.createMap();
    if (value == null || depth > 3) return result;
    for (String field : FIELDS) {
      Object v = null;
      try {
        Method getter;
        try {
          getter = value.getClass().getMethod("get" + field);
        } catch (NoSuchMethodException e) {
          try {
            getter = value.getClass().getMethod("is" + field);
          } catch (NoSuchMethodException notBoolean) {
            getter =
                value
                    .getClass()
                    .getMethod("get" + Character.toLowerCase(field.charAt(0)) + field.substring(1));
          }
        }
        v = getter.invoke(value);
      } catch (Exception ignored) {
        continue;
      }
      String key = Character.toLowerCase(field.charAt(0)) + field.substring(1);
      if (v instanceof Boolean) result.putBoolean(key, (Boolean) v);
      else if (v instanceof Number) {
        double n = ((Number) v).doubleValue();
        if (Double.isFinite(n)) result.putDouble(key, n);
      } else if (v instanceof int[]
          && (field.equals("Rate") || field.equals("Hrv") || field.equals("Oxygen")))
        last(
            result,
            field.equals("Rate") ? "heartRate" : field.equals("Oxygen") ? "oxygen" : "hrv",
            (int[]) v,
            field.equals("Oxygen") ? 100 : 254);
      else if (v instanceof String || v instanceof Enum<?>)
        result.putString(key, v instanceof Enum<?> ? ((Enum<?>) v).name() : (String) v);
      else if (v != null && v.getClass().getName().startsWith("com.veepoo.protocol.model."))
        result.putMap(key, snapshot(v, depth + 1));
    }
    return result;
  }

  private static WritableMap numbers(String key, double value) {
    WritableMap m = Arguments.createMap();
    m.putDouble(key, value);
    return m;
  }

  private static void positive(WritableMap m, String key, double n, double max) {
    if (Double.isFinite(n) && n > 0 && n <= max) m.putDouble(key, n);
  }

  private static void last(WritableMap m, String key, int[] values, int max) {
    if (values == null) return;
    for (int i = values.length - 1; i >= 0; i--)
      if (values[i] > 0 && values[i] <= max) {
        m.putInt(key, values[i]);
        return;
      }
  }

  private static void add(List<WritableMap> list, String kind, TimeData time, WritableMap values) {
    if (list.size() >= 20000)
      throw new IllegalStateException(
          "History exceeded the safe batch size; sync was not completed");
    WritableMap m = Arguments.createMap();
    m.putString("kind", kind);
    m.putMap("values", values);
    if (time != null) {
      RecordedTime.local(m, time);
      m.putString("date", time.getDateForDb());
      m.putString("clock", time.getClock());
    }
    list.add(m);
  }

  private static WritableArray records(String kind, List<?> values) {
    WritableArray a = Arguments.createArray();
    if (values == null) return a;
    for (Object value : values.subList(0, Math.min(2500, values.size()))) {
      WritableMap m = snapshot(value);
      m.putString("kind", kind);
      a.pushMap(m);
    }
    return a;
  }

  private static WritableArray array(List<WritableMap> values) {
    WritableArray a = Arguments.createArray();
    for (WritableMap v : values) a.pushMap(v);
    return a;
  }
}
