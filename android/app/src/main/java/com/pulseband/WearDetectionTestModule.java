package com.pulseband;

import android.os.Bundle;
import android.os.Handler;
import android.os.SystemClock;
import android.util.Log;
import com.facebook.react.bridge.*;
import com.facebook.react.modules.core.DeviceEventManagerModule;
import com.inuker.bluetooth.library.Code;
import com.veepoo.protocol.VPOperateManager;
import com.veepoo.protocol.listener.data.IYM23ProWearReportListener;
import com.veepoo.protocol.model.datas.YM23ProWearReportData;
import com.veepoo.protocol.model.enums.EYM23ProOptStatus;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;

/** Foreground-only, connected wear-report probe. Unknown never means removed. */
public final class WearDetectionTestModule extends ReactContextBaseJavaModule implements LifecycleEventListener {
  private static final String EVENT = "WearDetectionTestEvent";
  private static final IYM23ProWearReportListener IGNORE_REPORTS = new IYM23ProWearReportListener() {
    @Override public void onYM23ProWearReportOpenResult(EYM23ProOptStatus status) {}
    @Override public void onYM23ProWearReportCloseResult(EYM23ProOptStatus status) {}
    @Override public void onYM23ProWearReport(YM23ProWearReportData data) {}
  };
  private final BandConnectionManager manager;
  private final Handler handler;
  private final Map<String, Bundle> records = new LinkedHashMap<>();
  private String activeAddress;
  private int connectionGeneration, session;
  private long startedAt;
  private Runnable monitor, ackTimeout;

  WearDetectionTestModule(ReactApplicationContext context) {
    super(context);
    manager = BandConnectionManager.get(context);
    handler = manager.diagnosticHandler();
    context.addLifecycleEventListener(this);
  }

  @Override public String getName() { return "WearDetectionTest"; }
  @ReactMethod public void addListener(String event) {}
  @ReactMethod public void removeListeners(double count) {}

  private String connectedAddress() {
    String mac = manager.diagnosticAddress();
    return manager.diagnosticReady() && mac != null ? mac.toLowerCase(Locale.ROOT) : "";
  }

  private Bundle record(String address) {
    Bundle value = records.get(address);
    if (value == null) {
      if (records.size() >= 8) records.remove(records.keySet().iterator().next());
      value = new Bundle();
      value.putString("address", address);
      value.putString("capability", "UNKNOWN");
      value.putString("liveSupport", "not_tested");
      value.putString("wearState", "unknown");
      value.putString("detail", "Connect this band and start the test.");
      records.put(address, value);
    }
    return value;
  }

  private WritableMap snapshot() {
    String connected = connectedAddress();
    if (!connected.isEmpty()) record(connected).putString("capability", manager.diagnosticWearCapability());
    WritableMap result = Arguments.createMap();
    result.putString("connectedAddress", connected);
    WritableArray list = Arguments.createArray();
    for (Bundle value : records.values()) list.pushMap(Arguments.fromBundle(new Bundle(value)));
    result.putArray("records", list);
    return result;
  }

  private void emit() {
    ReactApplicationContext context = getReactApplicationContext();
    if (context.hasActiveReactInstance())
      context.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter.class).emit(EVENT, snapshot());
  }

  @ReactMethod public void getSnapshot(Promise promise) {
    handler.post(() -> { checkConnection(); promise.resolve(snapshot()); });
  }

  private boolean current(int token) {
    return activeAddress != null && token == session && manager.diagnosticReady()
        && connectionGeneration == manager.diagnosticGeneration() && activeAddress.equals(connectedAddress());
  }

  @ReactMethod public void startTest(Promise promise) {
    handler.post(() -> {
      if (activeAddress != null) {
        promise.reject("BUSY", "Stop the current wear test first.");
        return;
      }
      String address = connectedAddress();
      if (address.isEmpty()) {
        promise.reject("DISCONNECTED", "Connect and authenticate a band on the Band page first.");
        return;
      }
      if (!manager.acquireWearDiagnostic()) {
        promise.reject("BUSY", "Wait for syncing or measurements to finish, then retry.");
        return;
      }
      activeAddress = address;
      connectionGeneration = manager.diagnosticGeneration();
      final int token = ++session;
      startedAt = SystemClock.elapsedRealtime();
      Bundle value = record(address);
      value.putString("capability", manager.diagnosticWearCapability());
      value.putString("liveSupport", "checking");
      value.putString("wearState", "unknown");
      value.putString("lastWearState", "unknown");
      value.putString("detail", "Request sent. Waiting for the band's wear-report response.");
      value.putBoolean("active", true);
      value.putInt("onCount", 0);
      value.putInt("offCount", 0);
      value.putInt("transitions", 0);
      value.putDouble("lastReportAt", 0);
      try {
        manager.diagnosticSdk().openYM23ProWearReport(new IYM23ProWearReportListener() {
          @Override public void onYM23ProWearReportOpenResult(EYM23ProOptStatus status) {
            handler.post(() -> {
              if (!current(token)) return;
              if (ackTimeout != null) handler.removeCallbacks(ackTimeout);
              String result = String.valueOf(status);
              Log.i("WearDetectionTest", address + " open=" + result);
              if ("SUCCESS".equals(result)) {
                value.putString("liveSupport", "supported");
                value.putString("detail", "Live reporting enabled. Waiting for an actual wear-state report.");
                emit();
              } else {
                value.putString("liveSupport", "UNSUPPORT".equals(result) ? "unsupported" : "failed");
                finish("Band response: " + result + ". Standard wear capability is shown separately.", true);
              }
            });
          }
          @Override public void onYM23ProWearReportCloseResult(EYM23ProOptStatus status) {}
          @Override public void onYM23ProWearReport(YM23ProWearReportData data) {
            handler.post(() -> {
              if (!current(token) || data == null) return;
              if (ackTimeout != null) handler.removeCallbacks(ackTimeout);
              String raw = String.valueOf(data.getWearState());
              String state = "WEARED".equals(raw) ? "on_wrist" : "NOT_WEAR".equals(raw) ? "off_wrist" : "unknown";
              String previous = value.getString("lastWearState", "unknown");
              if (!"unknown".equals(state) && !state.equals(previous)) {
                String counter = "on_wrist".equals(state) ? "onCount" : "offCount";
                value.putInt(counter, value.getInt(counter) + 1);
                if (!"unknown".equals(previous)) value.putInt("transitions", value.getInt("transitions") + 1);
                value.putString("lastWearState", state);
              }
              value.putString("liveSupport", "supported");
              value.putString("wearState", state);
              value.putDouble("lastReportAt", System.currentTimeMillis());
              value.putString("detail", "Device report: " + raw + ". Remove and replace the band to verify both directions.");
              Log.i("WearDetectionTest", address + " wear=" + raw + " transitions=" + value.getInt("transitions"));
              emit();
            });
          }
        }, code -> handler.post(() -> {
          if (!current(token) || code == Code.REQUEST_SUCCESS) return;
          value.putString("liveSupport", "write_failed");
          finish("Could not send the request (code " + code + "). Support remains unconfirmed.", true);
        }));
        ackTimeout = () -> {
          if (!current(token) || !"checking".equals(value.getString("liveSupport"))) return;
          value.putString("liveSupport", "no_response");
          finish("No response in 12 seconds. This does not prove the band is unsupported or off-wrist.", true);
        };
        handler.postDelayed(ackTimeout, 12000);
        monitor = new Runnable() {
          @Override public void run() {
            if (token != session || activeAddress == null) return;
            if (!current(token)) { finish("Connection changed. Reconnect and start a new test.", false); return; }
            if (SystemClock.elapsedRealtime() - startedAt >= 180000) {
              finish("Three-minute test finished. Start again if more time is needed.", true);
              return;
            }
            handler.postDelayed(this, 500);
          }
        };
        handler.postDelayed(monitor, 500);
        emit();
        promise.resolve(snapshot());
      } catch (Exception error) {
        value.putString("liveSupport", "failed");
        finish("Could not start the wear-report test: " + error.getClass().getSimpleName(), true);
        promise.reject("WEAR_TEST", "Could not start the wear-report test.");
      }
    });
  }

  private void checkConnection() {
    if (activeAddress != null && !current(session)) finish("Connection changed. Start a new test after reconnecting.", false);
  }

  private void finish(String detail, boolean closeDevice) {
    if (activeAddress == null) return;
    boolean sameConnection = current(session);
    Bundle value = record(activeAddress);
    if ("checking".equals(value.getString("liveSupport"))) value.putString("liveSupport", "interrupted");
    value.putBoolean("active", false);
    value.putString("wearState", "unknown");
    value.putString("detail", detail);
    ++session;
    if (monitor != null) handler.removeCallbacks(monitor);
    if (ackTimeout != null) handler.removeCallbacks(ackTimeout);
    if (closeDevice && sameConnection) {
      VPOperateManager sdk = manager.diagnosticSdk();
      // The SDK silently skips close commands when the listener is null.
      try { sdk.closeYM23ProWearReport(IGNORE_REPORTS, code -> {}); } catch (Exception ignored) {}
    }
    activeAddress = null;
    manager.releaseWearDiagnostic();
    emit();
  }

  @ReactMethod public void stopTest(Promise promise) {
    handler.post(() -> { finish("Test stopped. Last observations are retained below.", true); promise.resolve(snapshot()); });
  }
  @Override public void onHostResume() {}
  @Override public void onHostPause() { handler.post(() -> finish("App left the foreground. Start again to resume live reports.", true)); }
  @Override public void onHostDestroy() { handler.post(() -> finish("App closed.", true)); }
  @Override public void invalidate() {
    handler.post(() -> finish("Test module closed.", true));
    getReactApplicationContext().removeLifecycleEventListener(this);
    super.invalidate();
  }
}
