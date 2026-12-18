package com.pulseband;

import android.app.Instrumentation;
import android.content.Intent;
import android.os.Bundle;
import android.os.SystemClock;
import com.facebook.react.bridge.Promise;
import com.facebook.react.bridge.WritableMap;
import java.lang.reflect.Proxy;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;
import org.json.JSONObject;

/** ADB-only, explicitly invoked hardware test. No runner, receiver or UI in the app APK. */
public final class RrHistoryInstrumentation extends Instrumentation {
  private Bundle arguments;

  @Override public void onCreate(Bundle args) {
    super.onCreate(args);
    arguments = args == null ? new Bundle() : args;
    start();
  }

  @Override public void onStart() {
    Bundle output = new Bundle();
    try {
      int day = Integer.parseInt(arguments.getString("day", "0"));
      int position = Integer.parseInt(arguments.getString("position", "1"));
      Bundle stage = new Bundle();
      stage.putString("stage", "opening_app");
      sendStatus(0, stage);
      // startActivitySync can wait indefinitely for an animated React Native
      // screen to become idle. The probe has its own bounded connection wait.
      getTargetContext().startActivity(new Intent().setClassName("com.weaveband", "com.pulseband.MainActivity")
          .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
      stage.putString("stage", "waiting_for_saved_band_connection");
      sendStatus(0, stage);
      BandConnectionManager manager = BandConnectionManager.get(getTargetContext());
      long deadline = SystemClock.elapsedRealtime() + 90000;
      // Only DISCONNECTED is retried while the app restores its normal saved connection.
      // The first accepted BLE command is the only RR-history request made by this run.
      JSONObject report;
      while (true) {
        CompletableFuture<JSONObject> response = new CompletableFuture<>();
        Promise promise = (Promise) Proxy.newProxyInstance(Promise.class.getClassLoader(), new Class<?>[] {Promise.class}, (proxy, method, args) -> {
          if (method.getName().equals("resolve")) {
            response.complete(new JSONObject(((WritableMap) args[0]).toHashMap()));
          } else if (method.getName().equals("reject")) {
            JSONObject failure = new JSONObject();
            failure.put("error", String.valueOf(args[0]));
            failure.put("message", args.length > 1 ? String.valueOf(args[1]) : "");
            response.complete(failure);
          }
          return null;
        });
        manager.readRrHistory(day, position, promise);
        report = response.get(60, TimeUnit.SECONDS);
        String code = report.optString("error");
        if (!("DISCONNECTED".equals(code) || "RR_NOT_VISIBLE".equals(code) || "BUSY".equals(code))
            || SystemClock.elapsedRealtime() >= deadline) break;
        SystemClock.sleep(1000);
      }
      java.io.File directory = getTargetContext().getExternalFilesDir(null);
      if (directory == null) throw new IllegalStateException("App-specific test storage is unavailable.");
      java.io.File file = new java.io.File(directory, "rr-history-day" + day + "-p" + position + ".json");
      try (java.io.FileOutputStream stream = new java.io.FileOutputStream(file)) {
        stream.write(report.toString().getBytes(java.nio.charset.StandardCharsets.UTF_8));
      }
      // Keep raw health samples out of logcat and the instrumentation Binder result.
      report.remove("blocks");
      report.put("reportFile", file.getAbsolutePath());
      output.putString("rrReport", report.toString());
      finish(report.has("error") ? 1 : -1, output);
    } catch (Exception error) {
      output.putString("error", error.toString());
      finish(1, output);
    }
  }
}
