package com.pulseband;

import android.os.Handler;
import android.os.SystemClock;
import com.facebook.react.bridge.*;
import com.veepoo.protocol.VPOperateManager;
import com.veepoo.protocol.listener.data.IECGDetectListener;
import com.veepoo.protocol.model.datas.*;
import com.veepoo.protocol.model.enums.EDeviceStatus;
import java.util.ArrayList;
import java.util.List;
import java.util.function.BiConsumer;
import java.util.function.IntConsumer;

/** User-started ECG. Bounded previews and an explicit full ADC archive; no guessed voltage gain. */
final class EcgRecording implements IECGDetectListener {
  private static final int MAX_SAMPLES = 30000;
  private final VPOperateManager sdk;
  private final Handler handler;
  private final BandConnectionManager.FeatureRequest request;
  private final BiConsumer<String, WritableMap> emit;
  private final BiConsumer<WritableMap, String> complete;
  private final List<Integer> samples = new ArrayList<>();
  private final long started = SystemClock.elapsedRealtime();
  private final long startedAt = System.currentTimeMillis();
  private WritableMap vendorClassification;
  private long lastPacket;
  private int frequency, drawFrequency, heartRate, hrv, progress, validSamples;
  private String state = "contact";
  private boolean terminal, contactConfirmed;
  private final Runnable limit = () -> finish(null);

  EcgRecording(
      VPOperateManager sdk,
      Handler handler,
      BandConnectionManager.FeatureRequest request,
      BiConsumer<String, WritableMap> emit,
      BiConsumer<WritableMap, String> complete) {
    this.sdk = sdk;
    this.handler = handler;
    this.request = request;
    this.emit = emit;
    this.complete = complete;
  }

  void start() {
    // Initialize JNI before asking the band to start. A missing/incompatible binary
    // must reject the request rather than escape as an Error on the main thread.
    try {
      Class.forName("com.vp.cso.hrvreport.JNIChange");
      handler.postDelayed(limit, 60000);
      sdk.startDetectECG(request::write, true, this);
    } catch (LinkageError | ClassNotFoundException error) {
      terminal = true;
      handler.removeCallbacks(limit);
      throw new IllegalStateException(
          "ECG software could not load on this phone. Please install the latest app build.", error);
    }
  }

  void stop(IntConsumer done) {
    terminal = true;
    handler.removeCallbacks(limit);
    boolean[] confirmed = {false};
    Runnable deadline =
        () -> {
          if (!confirmed[0]) {
            confirmed[0] = true;
            done.accept(-1);
          }
        };
    handler.postDelayed(deadline, 10000);
    sdk.stopDetectECG(
        code ->
            handler.post(
                () -> {
                  if (confirmed[0]) return;
                  confirmed[0] = true;
                  handler.removeCallbacks(deadline);
                  done.accept(code);
                }),
        true,
        this);
  }

  @Override
  public void onEcgDetectInfoChange(EcgDetectInfo info) {
    request.post(
        () -> {
          if (terminal || info == null) return;
          frequency = Math.max(0, info.getFrequency());
          drawFrequency = Math.max(0, info.getDrawFrequency());
          packet(true);
        });
  }

  @Override
  public void onEcgDetectStateChange(EcgDetectState data) {
    request.post(
        () -> {
          if (terminal || data == null) return;
          EDeviceStatus status = data.getDeviceState();
          if (data.getWear() == 1 || status == EDeviceStatus.UNPASS_WEAR) {
            finish(
                "Electrode contact was not confirmed. Adjust contact as instructed by your band and"
                    + " try again.");
            return;
          }
          if (data.getDataType() == 3) {
            finish("The band could not complete the ECG recording.");
            return;
          }
          if (data.getWear() == 0) contactConfirmed = true;
          if (status == EDeviceStatus.CHARGING || status == EDeviceStatus.CHARG_LOW) {
            finish("ECG is unavailable while charging or with a low battery.");
            return;
          }
          if (status == EDeviceStatus.BUSY || String.valueOf(status).startsWith("DETECT_")) {
            finish("The band is busy. Stop other measurements and try again.");
            return;
          }
          state = status == EDeviceStatus.UNPASS_WEAR ? "contact" : "recording";
          if (data.getHr1() > 0 && data.getHr1() < 255) heartRate = data.getHr1();
          if (data.getHrv() > 0 && data.getHrv() < 255) hrv = data.getHrv();
          if (data.getProgress() >= 0 && data.getProgress() <= 100) progress = data.getProgress();
          request.progress("ecg", progress);
          packet(true);
          if (status == EDeviceStatus.FINISH || progress >= 100 || data.getDataType() == 4)
            finish(null);
        });
  }

  @Override
  public void onEcgADCChange(int[] data, int[] power) {
    if (data == null) return;
    int[] copy = java.util.Arrays.copyOf(data, Math.min(data.length, 4096));
    request.post(
        () -> {
          if (terminal) return;
          for (int value : copy) {
            if (samples.size() >= MAX_SAMPLES) break;
            samples.add(value);
            if (value != Integer.MAX_VALUE) validSamples++;
          }
          packet(false);
          if (samples.size() >= MAX_SAMPLES) finish(null);
        });
  }

  @Override
  public void onEcgDetectResultChange(EcgDetectResult result) {
    request.post(
        () -> {
          if (terminal || result == null) return;
          if (!result.isSuccess()) {
            finish("The band could not complete the ECG recording.");
            return;
          }
          contactConfirmed = true;
          if (result.getAveHeart() > 0 && result.getAveHeart() < 255)
            heartRate = result.getAveHeart();
          if (result.getAveHrv() > 0 && result.getAveHrv() < 255) hrv = result.getAveHrv();
          finish(null);
        });
  }

  @Override
  public void onEcgDetectDiagnosisChange(EcgDiagnosis result) {
    request.post(
        () -> {
          if (terminal || result == null) return;
          if (!result.isSuccess()) {
            finish("The band could not complete the ECG recording.");
            return;
          }
          contactConfirmed = true;
          vendorClassification = Arguments.createMap();
          vendorClassification.putInt("type", result.getType());
          vendorClassification.putInt("state", result.getState());
          WritableArray codes = Arguments.createArray();
          if (result.getDiseaseResult() != null)
            for (int code : result.getDiseaseResult()) codes.pushInt(code);
          vendorClassification.putArray("uninterpretedCodes", codes);
          if (result.getHeartRate() > 0 && result.getHeartRate() < 255)
            heartRate = result.getHeartRate();
          if (result.getHrv() > 0 && result.getHrv() < 255) hrv = result.getHrv();
          // Do not turn vendor risk/classification fields into a clinical interpretation.
          finish(null);
        });
  }

  private void packet(boolean force) {
    if (terminal || !request.current()) return;
    long now = SystemClock.elapsedRealtime();
    if (!force && now - lastPacket < 100) return;
    lastPacket = now;
    WritableMap value = summary();
    value.putString("state", state);
    value.putArray(
        "samples", waveform(samples.subList(Math.max(0, samples.size() - 600), samples.size())));
    emit.accept("ecgData", value);
  }

  private WritableMap summary() {
    WritableMap value = Arguments.createMap();
    value.putString("kind", "ecg");
    value.putDouble(
        "sessionId",
        request.options.hasKey("sessionId") ? request.options.getDouble("sessionId") : 0);
    value.putInt("progress", progress);
    value.putInt("sampleRate", frequency);
    value.putInt("drawFrequency", drawFrequency);
    value.putInt("sampleCount", validSamples);
    value.putInt("sampleEnd", samples.size());
    value.putDouble("durationSeconds", (SystemClock.elapsedRealtime() - started) / 1000.0);
    if (heartRate > 0) value.putInt("heartRate", heartRate);
    if (hrv > 0) value.putInt("hrv", hrv);
    return value;
  }

  private void finish(String error) {
    if (terminal || !request.current()) return;
    terminal = true;
    handler.removeCallbacks(limit);
    if (error == null && (validSamples < 2 || !contactConfirmed))
      error =
          "No ECG signal with confirmed contact was received. Check the electrodes and try again.";
    WritableMap value = summary();
    value.putDouble("recordedAt", startedAt);
    RecordedTime.epoch(value, startedAt, "phone-receipt");
    WritableArray archive = Arguments.createArray();
    for (int sample : samples) {
      if (sample == Integer.MAX_VALUE) archive.pushNull();
      else archive.pushInt(sample);
    }
    value.putArray("rawAdc", archive);
    value.putString("amplitudeUnit", "adc");
    value.putBoolean("microvoltGainVerified", false);
    if (vendorClassification != null) value.putMap("vendorClassification", vendorClassification);
    value.putArray("samples", waveform(samples));
    complete.accept(error == null ? value : null, error);
  }

  /** Preserve extrema in time order; invalid ADC samples create visible gaps. */
  private static WritableArray waveform(List<Integer> values) {
    WritableArray result = Arguments.createArray();
    if (values.size() <= 600) {
      for (int value : values) {
        if (value == Integer.MAX_VALUE) result.pushNull();
        else result.pushInt(value);
      }
      return result;
    }
    for (int bucket = 0; bucket < 300; bucket++) {
      int start = bucket * values.size() / 300, end = (bucket + 1) * values.size() / 300;
      int minIndex = start, maxIndex = start;
      boolean gap = false;
      for (int i = start; i < end; i++) {
        int value = values.get(i);
        if (value == Integer.MAX_VALUE) {
          gap = true;
          break;
        }
        if (value < values.get(minIndex)) minIndex = i;
        if (value > values.get(maxIndex)) maxIndex = i;
      }
      if (gap) {
        result.pushNull();
        continue;
      }
      result.pushInt(values.get(Math.min(minIndex, maxIndex)));
      if (minIndex != maxIndex) result.pushInt(values.get(Math.max(minIndex, maxIndex)));
    }
    return result;
  }
}
