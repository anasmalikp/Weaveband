package com.pulseband;

import android.bluetooth.BluetoothGatt;
import android.bluetooth.BluetoothGattCharacteristic;
import android.bluetooth.BluetoothGattService;
import android.os.Handler;
import android.os.SystemClock;
import com.facebook.react.bridge.*;
import com.facebook.react.modules.core.DeviceEventManagerModule;
import com.inuker.bluetooth.library.Code;
import com.inuker.bluetooth.library.connect.response.BleNotifyResponse;
import com.veepoo.protocol.VPOperateManager;
import com.veepoo.protocol.listener.base.IBleNotifyResponse;
import com.veepoo.protocol.listener.base.IBleWriteResponse;
import com.veepoo.protocol.listener.data.IECGDetectListener;
import com.veepoo.protocol.listener.data.IHeartDataListener;
import com.veepoo.protocol.listener.data.ILightDataCallBack;
import com.veepoo.protocol.listener.data.IPPGRealTimeTransmissionListener;
import com.veepoo.protocol.listener.data.ISpo2hDataListener;
import com.veepoo.protocol.model.datas.AccelerationData;
import com.veepoo.protocol.model.datas.EcgDetectInfo;
import com.veepoo.protocol.model.datas.EcgDetectResult;
import com.veepoo.protocol.model.datas.EcgDetectState;
import com.veepoo.protocol.model.datas.EcgDiagnosis;
import com.veepoo.protocol.model.datas.HeartData;
import com.veepoo.protocol.model.datas.Spo2hData;
import com.veepoo.protocol.shareprence.VpSpGetUtil;
import java.util.List;
import java.util.Locale;
import java.util.UUID;

/** Isolated diagnostic harness for raw Veepoo PPG/ECG/ACC/GATT packet inspection. */
public final class VeepooRawTestModule extends ReactContextBaseJavaModule {
  private static final String EVENT_NAME = "VeepooRawTestEvent";
  private static final long AUTO_STOP_MS = 60_000L;

  private final BandConnectionManager manager;
  private String activeMode;
  private int sessionToken;
  private Runnable autoStopRunnable;
  private IECGDetectListener activeEcgListener;
  private ISpo2hDataListener activeSpo2Listener;

  VeepooRawTestModule(ReactApplicationContext context) {
    super(context);
    this.manager = BandConnectionManager.get(context);
  }

  @Override
  public String getName() {
    return "VeepooRawTest";
  }

  @ReactMethod
  public void addListener(String name) {}

  @ReactMethod
  public void removeListeners(double count) {}

  @ReactMethod
  public void getDiagnosticInfo(Promise promise) {
    Handler handler = manager.diagnosticHandler();
    handler.post(
        () -> {
          try {
            WritableMap info = Arguments.createMap();
            boolean ready = manager.diagnosticReady();
            VPOperateManager sdk = manager.diagnosticSdk();
            info.putBoolean("connected", ready);
            info.putString("address", manager.diagnosticAddress() == null ? "" : manager.diagnosticAddress());
            VpSpGetUtil sp = VpSpGetUtil.getVpSpVariInstance(getReactApplicationContext());
            info.putInt("originProtocolVersion", sp.getOriginProtocolVersion());
            info.putBoolean("ecgSupported", sp.isSupportECG());
            info.putBoolean("fiveMinHeartSupported", sp.isSupportFivemiuteHeart());
            info.putBoolean("spo2Supported", sp.isSupportSpo2h());
            info.putBoolean("tempSupported", sp.isSupportReadTempture());
            info.putBoolean("sportModelSupported", sp.isSupportSportModel());
            info.putInt("mtu", sdk != null && ready ? sdk.getCurrentMtu() : 0);

            WritableArray servicesArr = Arguments.createArray();
            if (sdk != null && ready) {
              try {
                BluetoothGatt gatt = sdk.getCurrentConnectGatt();
                if (gatt != null) {
                  for (BluetoothGattService svc : gatt.getServices()) {
                    WritableMap svcMap = Arguments.createMap();
                    svcMap.putString("uuid", svc.getUuid().toString());
                    WritableArray charsArr = Arguments.createArray();
                    for (BluetoothGattCharacteristic ch : svc.getCharacteristics()) {
                      WritableMap chMap = Arguments.createMap();
                      chMap.putString("uuid", ch.getUuid().toString());
                      chMap.putInt("properties", ch.getProperties());
                      chMap.putString("flags", describeProperties(ch.getProperties()));
                      charsArr.pushMap(chMap);
                    }
                    svcMap.putArray("characteristics", charsArr);
                    servicesArr.pushMap(svcMap);
                  }
                }
              } catch (SecurityException ignored) {
              }
            }
            info.putArray("gattServices", servicesArr);
            promise.resolve(info);
          } catch (Exception e) {
            promise.reject("DIAG_INFO", e.getMessage());
          }
        });
  }

  @ReactMethod
  public void startRawDiagnosticStream(String mode, Promise promise) {
    Handler handler = manager.diagnosticHandler();
    handler.post(
        () -> {
          VPOperateManager sdk = manager.diagnosticSdk();
          if (sdk == null || !manager.diagnosticReady()) {
            promise.reject("DISCONNECTED", "Connect your band before starting raw diagnostics.");
            return;
          }
          if (!"live_heart".equals(mode)
              && !"ppg_realtime".equals(mode)
              && !"spo2_ppg".equals(mode)
              && !"live_ecg_ppg".equals(mode)
              && !"gatt_sniffer".equals(mode)) {
            promise.reject(
                "INVALID_MODE",
                "Mode must be live_heart, ppg_realtime, spo2_ppg, live_ecg_ppg, or gatt_sniffer.");
            return;
          }

          stopInternal(sdk, handler);
          final int token = ++sessionToken;
          activeMode = mode;

          autoStopRunnable =
              () -> {
                if (token == sessionToken && activeMode != null) {
                  WritableMap note = baseEvent("status", mode, "autoStopTimer");
                  note.putString("message", "60s safety timeout reached; restored low-power idle.");
                  emit(note);
                  stopInternal(sdk, handler);
                }
              };
          handler.postDelayed(autoStopRunnable, AUTO_STOP_MS);

          if ("live_heart".equals(mode)) {
            startLiveHeartDiagnostic(sdk, handler, token, promise);
          } else if ("ppg_realtime".equals(mode)) {
            startPpgRealTimeOnly(sdk, handler, token, promise);
          } else if ("spo2_ppg".equals(mode)) {
            startSpo2PpgOnly(sdk, handler, token, promise);
          } else if ("live_ecg_ppg".equals(mode)) {
            startLiveEcgPpgDiagnostic(sdk, handler, token, promise);
          } else {
            startGattSnifferDiagnostic(sdk, handler, token, promise);
          }
        });
  }

  @ReactMethod
  public void stopRawDiagnosticStream(Promise promise) {
    Handler handler = manager.diagnosticHandler();
    handler.post(
        () -> {
          stopInternal(manager.diagnosticSdk(), handler);
          promise.resolve(null);
        });
  }

  private void startLiveHeartDiagnostic(
      VPOperateManager sdk, Handler handler, int token, Promise promise) {
    sdk.startDetectHeart(
        writeCode(handler, token, "live_heart", "startDetectHeartWrite"),
        data -> {
          if (data == null) return;
          handler.post(
              () -> {
                if (token != sessionToken) return;
                WritableMap ev = baseEvent("packet", "live_heart", "startDetectHeart");
                ev.putInt("bpm", data.getData());
                ev.putString("heartStatus", String.valueOf(data.getHeartStatus()));
                emit(ev);
              });
        });
    WritableMap res = Arguments.createMap();
    res.putString("mode", "live_heart");
    res.putBoolean("started", true);
    promise.resolve(res);
  }

  private void startPpgRealTimeOnly(
      VPOperateManager sdk, Handler handler, int token, Promise promise) {
    IPPGRealTimeTransmissionListener ppgListener =
        new IPPGRealTimeTransmissionListener() {
          @Override
          public void onDeviceRequestPPGRealTimeTransfer(boolean accepted) {
            handler.post(
                () -> {
                  if (token != sessionToken) return;
                  WritableMap ev = baseEvent("status", "ppg_realtime", "ppgRealTimeDevice");
                  ev.putBoolean("accepted", accepted);
                  emit(ev);
                });
          }

          @Override
          public void onAppRequestPPGRealTimeTransfer(boolean accepted) {
            handler.post(
                () -> {
                  if (token != sessionToken) return;
                  WritableMap ev = baseEvent("status", "ppg_realtime", "ppgRealTimeApp");
                  ev.putBoolean("accepted", accepted);
                  emit(ev);
                });
          }

          @Override
          public void onGreenLightDataReport(List<Integer> values) {
            if (values == null) return;
            handler.post(
                () -> {
                  if (token != sessionToken) return;
                  WritableMap ev = baseEvent("packet", "ppg_realtime", "ppgRealTimeGreen");
                  WritableArray arr = Arguments.createArray();
                  for (Integer v : values) if (v != null) arr.pushInt(v);
                  ev.putArray("samples", arr);
                  emit(ev);
                });
          }

          @Override
          public void onAccelerationDataReport(List<AccelerationData> accList) {
            if (accList == null) return;
            handler.post(
                () -> {
                  if (token != sessionToken) return;
                  WritableMap ev = baseEvent("packet", "ppg_realtime", "ppgRealTimeAcc");
                  WritableArray arr = Arguments.createArray();
                  for (AccelerationData a : accList) {
                    if (a == null) continue;
                    WritableMap xyz = Arguments.createMap();
                    xyz.putInt("x", a.getX());
                    xyz.putInt("y", a.getY());
                    xyz.putInt("z", a.getZ());
                    arr.pushMap(xyz);
                  }
                  ev.putArray("acc", arr);
                  emit(ev);
                });
          }
        };
    sdk.addDevicePPGRealTimeTransferListener(ppgListener);
    sdk.startPPGRealTimeTransmission(
        writeCode(handler, token, "ppg_realtime", "startPPGRealTimeTransmission"), ppgListener);
    WritableMap res = Arguments.createMap();
    res.putString("mode", "ppg_realtime");
    res.putBoolean("started", true);
    promise.resolve(res);
  }

  private void startSpo2PpgOnly(
      VPOperateManager sdk, Handler handler, int token, Promise promise) {
    activeSpo2Listener =
        data -> {
          if (data == null) return;
          handler.post(
              () -> {
                if (token != sessionToken) return;
                WritableMap ev = baseEvent("packet", "spo2_ppg", "spo2Probe");
                ev.putInt("spo2", data.getValue());
                ev.putInt("bpm", data.getRateValue());
                emit(ev);
              });
        };
    sdk.startDetectSPO2H(
        writeCode(handler, token, "spo2_ppg", "startDetectSPO2HWrite"),
        activeSpo2Listener,
        data -> {
          if (data == null) return;
          handler.post(
              () -> {
                if (token != sessionToken) return;
                WritableMap ev = baseEvent("packet", "spo2_ppg", "spo2GreenLight");
                WritableArray arr = Arguments.createArray();
                for (int v : data) arr.pushInt(v);
                ev.putArray("samples", arr);
                emit(ev);
              });
        });
    WritableMap res = Arguments.createMap();
    res.putString("mode", "spo2_ppg");
    res.putBoolean("started", true);
    promise.resolve(res);
  }

  private void startLiveEcgPpgDiagnostic(
      VPOperateManager sdk, Handler handler, int token, Promise promise) {
    activeEcgListener =
        new IECGDetectListener() {
          @Override
          public void onEcgDetectInfoChange(EcgDetectInfo info) {
            handler.post(
                () -> {
                  if (token != sessionToken || info == null) return;
                  WritableMap ev = baseEvent("status", "live_ecg_ppg", "ecgInfo");
                  ev.putInt("frequency", info.getFrequency());
                  ev.putInt("drawFrequency", info.getDrawFrequency());
                  emit(ev);
                });
          }

          @Override
          public void onEcgDetectStateChange(EcgDetectState state) {
            handler.post(
                () -> {
                  if (token != sessionToken || state == null) return;
                  WritableMap ev = baseEvent("packet", "live_ecg_ppg", "ecgState");
                  ev.putInt("hr", state.getHr1());
                  ev.putInt("hrv", state.getHrv());
                  ev.putInt("rr1", state.getRr1());
                  ev.putInt("rr2", state.getRr2());
                  ev.putInt("pwv", state.getPwv());
                  ev.putInt("wear", state.getWear());
                  ev.putInt("progress", state.getProgress());
                  ev.putString("deviceState", String.valueOf(state.getDeviceState()));
                  emit(ev);
                });
          }

          @Override
          public void onEcgADCChange(int[] data, int[] power) {
            if (data == null) return;
            handler.post(
                () -> {
                  if (token != sessionToken) return;
                  WritableMap ev = baseEvent("packet", "live_ecg_ppg", "ecgAdc");
                  WritableArray arr = Arguments.createArray();
                  for (int v : data) arr.pushInt(v);
                  ev.putArray("samples", arr);
                  if (power != null) {
                    WritableArray pArr = Arguments.createArray();
                    for (int p : power) pArr.pushInt(p);
                    ev.putArray("power", pArr);
                  }
                  emit(ev);
                });
          }

          @Override
          public void onEcgDetectResultChange(EcgDetectResult result) {
            handler.post(
                () -> {
                  if (token != sessionToken || result == null) return;
                  WritableMap ev = baseEvent("status", "live_ecg_ppg", "ecgResult");
                  ev.putBoolean("success", result.isSuccess());
                  ev.putInt("aveHeart", result.getAveHeart());
                  ev.putInt("aveHrv", result.getAveHrv());
                  emit(ev);
                });
          }

          @Override
          public void onEcgDetectDiagnosisChange(EcgDiagnosis diagnosis) {
            handler.post(
                () -> {
                  if (token != sessionToken || diagnosis == null) return;
                  WritableMap ev = baseEvent("status", "live_ecg_ppg", "ecgDiagnosis");
                  ev.putBoolean("success", diagnosis.isSuccess());
                  ev.putInt("heartRate", diagnosis.getHeartRate());
                  ev.putInt("hrv", diagnosis.getHrv());
                  emit(ev);
                });
          }
        };

    sdk.startDetectECG(
        writeCode(handler, token, "live_ecg_ppg", "startDetectECG"), true, activeEcgListener);
    WritableMap res = Arguments.createMap();
    res.putString("mode", "live_ecg_ppg");
    res.putBoolean("started", true);
    promise.resolve(res);
  }

  private void startGattSnifferDiagnostic(
      VPOperateManager sdk, Handler handler, int token, Promise promise) {
    sdk.listenDeviceCallbackData(
        new IBleNotifyResponse() {
          @Override
          public void onNotify(UUID service, UUID character, byte[] value) {
            if (value == null) return;
            byte[] copy = java.util.Arrays.copyOf(value, value.length);
            handler.post(
                () -> {
                  if (token != sessionToken) return;
                  WritableMap ev = baseEvent("packet", "gatt_sniffer", "gattNotify");
                  ev.putString("serviceUuid", service == null ? "" : service.toString());
                  ev.putString("characteristicUuid", character == null ? "" : character.toString());
                  ev.putInt("byteLength", copy.length);
                  ev.putString("hex", toHex(copy));
                  WritableArray bytesArr = Arguments.createArray();
                  for (byte b : copy) bytesArr.pushInt(b & 0xFF);
                  ev.putArray("bytes", bytesArr);
                  emit(ev);
                });
          }
        });

    sdk.setOnUIDataNotify(
        new BleNotifyResponse() {
          @Override
          public void onNotify(UUID service, UUID character, byte[] value) {
            if (value == null) return;
            byte[] copy = java.util.Arrays.copyOf(value, value.length);
            handler.post(
                () -> {
                  if (token != sessionToken) return;
                  WritableMap ev = baseEvent("packet", "gatt_sniffer", "uiDataNotify");
                  ev.putString("serviceUuid", service == null ? "" : service.toString());
                  ev.putString("characteristicUuid", character == null ? "" : character.toString());
                  ev.putInt("byteLength", copy.length);
                  ev.putString("hex", toHex(copy));
                  emit(ev);
                });
          }

          @Override
          public void onResponse(int code) {}
        });

    // Trigger live heart so the band generates BLE notifications to sniff
    sdk.startDetectHeart(
        (IBleWriteResponse) code -> {},
        data -> {
          if (data == null) return;
          handler.post(
              () -> {
                if (token != sessionToken) return;
                WritableMap ev = baseEvent("packet", "gatt_sniffer", "heartSample");
                ev.putInt("bpm", data.getData());
                emit(ev);
              });
        });

    WritableMap res = Arguments.createMap();
    res.putString("mode", "gatt_sniffer");
    res.putBoolean("started", true);
    promise.resolve(res);
  }

  private void stopInternal(VPOperateManager sdk, Handler handler) {
    sessionToken++;
    String wasMode = activeMode;
    activeMode = null;
    if (autoStopRunnable != null) {
      handler.removeCallbacks(autoStopRunnable);
      autoStopRunnable = null;
    }
    if (sdk != null && wasMode != null) {
      try {
        sdk.stopPPGRealTimeTransmission(code -> {});
      } catch (Exception ignored) {
      }
      try {
        sdk.stopDetectHeart((IBleWriteResponse) code -> {});
      } catch (Exception ignored) {
      }
      if (activeSpo2Listener != null) {
        try {
          sdk.stopDetectSPO2H((IBleWriteResponse) code -> {}, activeSpo2Listener);
        } catch (Exception ignored) {
        }
        activeSpo2Listener = null;
      }
      if (activeEcgListener != null) {
        try {
          sdk.stopDetectECG(code -> {}, true, activeEcgListener);
        } catch (Exception ignored) {
        }
        activeEcgListener = null;
      }
      try {
        sdk.listenDeviceCallbackData(null);
      } catch (Exception ignored) {
      }
      try {
        sdk.setOnUIDataNotify(null);
      } catch (Exception ignored) {
      }
    }
  }

  private IBleWriteResponse writeCode(Handler handler, int token, String mode, String source) {
    return code ->
        handler.post(
            () -> {
              if (token != sessionToken) return;
              WritableMap ev = baseEvent(code == Code.REQUEST_SUCCESS ? "status" : "error", mode, source);
              ev.putInt("code", code);
              emit(ev);
            });
  }

  private static WritableMap baseEvent(String event, String mode, String source) {
    WritableMap map = Arguments.createMap();
    map.putString("event", event);
    map.putString("mode", mode);
    map.putString("source", source);
    map.putDouble("elapsedNanos", (double) SystemClock.elapsedRealtimeNanos());
    map.putDouble("timestampMs", (double) System.currentTimeMillis());
    return map;
  }

  private void emit(WritableMap payload) {
    ReactApplicationContext ctx = getReactApplicationContext();
    if (ctx != null && ctx.hasActiveReactInstance()) {
      ctx.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter.class)
          .emit(EVENT_NAME, payload);
    }
  }

  private static String toHex(byte[] bytes) {
    StringBuilder sb = new StringBuilder(bytes.length * 3);
    for (int i = 0; i < bytes.length; i++) {
      if (i > 0) sb.append(' ');
      sb.append(String.format(Locale.US, "%02X", bytes[i] & 0xFF));
    }
    return sb.toString();
  }

  private static String describeProperties(int props) {
    StringBuilder sb = new StringBuilder();
    if ((props & BluetoothGattCharacteristic.PROPERTY_READ) != 0) sb.append("READ ");
    if ((props & BluetoothGattCharacteristic.PROPERTY_WRITE) != 0) sb.append("WRITE ");
    if ((props & BluetoothGattCharacteristic.PROPERTY_WRITE_NO_RESPONSE) != 0) sb.append("WRITE_NR ");
    if ((props & BluetoothGattCharacteristic.PROPERTY_NOTIFY) != 0) sb.append("NOTIFY ");
    if ((props & BluetoothGattCharacteristic.PROPERTY_INDICATE) != 0) sb.append("INDICATE ");
    return sb.toString().trim();
  }
}
