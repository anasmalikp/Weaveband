package com.pulseband;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.RectF;
import android.widget.RemoteViews;
import java.text.NumberFormat;
import java.text.SimpleDateFormat;
import java.util.Calendar;
import java.util.Date;
import java.util.Iterator;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import org.json.JSONObject;

/** Cached-data widget: no BLE requests, polling, React runtime or background sync service. */
public final class PulseBandWidget extends AppWidgetProvider {
  private static final ExecutorService STORAGE = Executors.newSingleThreadExecutor();

  @Override
  public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
    final PendingResult result = goAsync();
    STORAGE.execute(
        () -> {
          try {
            updateAll(context.getApplicationContext());
          } finally {
            result.finish();
          }
        });
  }

  static void updateAll(Context context) {
    AppWidgetManager manager = AppWidgetManager.getInstance(context);
    int[] ids = manager.getAppWidgetIds(new ComponentName(context, PulseBandWidget.class));
    if (ids.length == 0) return;
    RemoteViews view = new RemoteViews(context.getPackageName(), R.layout.health_widget);
    Intent launch =
        new Intent(context, MainActivity.class)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
    view.setOnClickPendingIntent(
        R.id.health_widget_root,
        PendingIntent.getActivity(
            context,
            700,
            launch,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));
    view.setImageViewBitmap(R.id.widget_steps_ring, ring(context, 0, "#82ADFF", "↗"));
    view.setImageViewBitmap(R.id.widget_heart_ring, ring(context, 0, "#FF829B", "♥"));
    view.setImageViewBitmap(R.id.widget_sleep_ring, ring(context, 0, "#B2A0FF", "☾"));
    try {
      BandPreferences preferences = new BandPreferences(context);
      String address = preferences.address();
      JSONObject cache = address == null ? null : preferences.healthSnapshot(address);
      if (cache != null) {
        JSONObject profile = preferences.widgetProfile(address);
        JSONObject activity = cache.optJSONObject("activity");
        long activityAt = cache.optLong("activityAt");
        if (activity != null && activity.has("steps")) {
          int steps = Math.max(0, activity.optInt("steps"));
          view.setTextViewText(R.id.widget_steps, NumberFormat.getIntegerInstance().format(steps));
          view.setTextViewText(R.id.widget_steps_date, date(activityAt, "MMM d"));
          double goal = profile == null ? 0 : profile.optDouble("steps", 0);
          view.setImageViewBitmap(
              R.id.widget_steps_ring, ring(context, goal > 0 ? steps / goal : 0, "#82ADFF", "↗"));
        }
        JSONObject datasets = cache.optJSONObject("datasets");
        long pulseAt = 0;
        int bpm = 0;
        JSONObject sleep = null;
        long sleepAt = 0;
        Calendar earliest = Calendar.getInstance();
        earliest.set(Calendar.HOUR_OF_DAY, 0);
        earliest.set(Calendar.MINUTE, 0);
        earliest.set(Calendar.SECOND, 0);
        earliest.set(Calendar.MILLISECOND, 0);
        earliest.add(Calendar.DAY_OF_YEAR, -6);
        if (datasets != null) {
          Iterator<String> keys = datasets.keys();
          while (keys.hasNext()) {
            String key = keys.next();
            JSONArray records = datasets.optJSONArray(key);
            if (records == null) continue;
            for (int index = 0; index < records.length(); index++) {
              JSONObject record = records.optJSONObject(index);
              if (record == null) continue;
              if (key.equals("sleep")) {
                // SDK sleep dates identify the recorded night; its start clock may
                // belong to the previous evening. Rank nights by date, not that clock.
                long at = parse(record.optString("date") + " 00:00");
                if (at >= earliest.getTimeInMillis()
                    && at <= System.currentTimeMillis()
                    && (at > sleepAt
                        || (at == sleepAt
                            && sleep != null
                            && record.optInt("totalMinutes") > sleep.optInt("totalMinutes")))
                    && record.optInt("totalMinutes") > 0) {
                  sleep = record;
                  sleepAt = at;
                }
                continue;
              }
              JSONObject values = record.optJSONObject("values");
              if (values == null) values = record;
              int value = values.optInt("heartRate");
              long at = record.optLong("timeStamp", record.optLong("timestamp")) * 1000;
              if (at <= 0) at = parse(record.optString("date") + " " + record.optString("clock"));
              if (value > 0
                  && value < 255
                  && sameDay(at)
                  && at <= System.currentTimeMillis()
                  && at > pulseAt) {
                pulseAt = at;
                bpm = value;
              }
            }
          }
        }
        if (bpm > 0) {
          view.setTextViewText(R.id.widget_heart, String.valueOf(bpm));
          view.setTextViewText(R.id.widget_heart_date, date(pulseAt, "MMM d HH:mm"));
          // The heart has no goal: its ring is decorative rather than a health score.
          view.setImageViewBitmap(R.id.widget_heart_ring, ring(context, 1, "#FF829B", "♥"));
        }
        if (sleep != null) {
          int minutes = sleep.optInt("totalMinutes");
          view.setTextViewText(R.id.widget_sleep, (minutes / 60) + "h " + (minutes % 60) + "m");
          view.setTextViewText(R.id.widget_sleep_date, date(sleepAt, "MMM d"));
          double goal = profile == null ? 0 : profile.optDouble("sleep", 0);
          view.setImageViewBitmap(
              R.id.widget_sleep_ring, ring(context, goal > 0 ? minutes / goal : 0, "#B2A0FF", "☾"));
        }
        long success = cache.optLong("lastSuccessAt");
        view.setTextViewText(
            R.id.widget_sync,
            success > 0
                ? "Synced " + date(success, "MMM d · HH:mm") + "  ·  Tap to open"
                : "Saved readings · Tap to open and sync");
      }
    } catch (Exception unavailable) {
      view.setTextViewText(R.id.widget_sync, "Open Weave Band to access saved readings");
    }
    for (int id : ids) manager.updateAppWidget(id, view);
  }

  private static boolean sameDay(long at) {
    return at > 0 && date(at, "yyyy-MM-dd").equals(date(System.currentTimeMillis(), "yyyy-MM-dd"));
  }

  private static String date(long at, String format) {
    return at > 0
        ? new SimpleDateFormat(format, Locale.getDefault()).format(new Date(at))
        : "Not synced";
  }

  private static long parse(String value) {
    try {
      SimpleDateFormat format =
          new SimpleDateFormat(
              value.length() > 16 ? "yyyy-MM-dd HH:mm:ss" : "yyyy-MM-dd HH:mm", Locale.US);
      format.setLenient(false);
      Date parsed = format.parse(value);
      return parsed == null ? 0 : parsed.getTime();
    } catch (Exception ignored) {
      return 0;
    }
  }

  private static Bitmap ring(Context context, double progress, String color, String symbol) {
    int size = Math.round(48 * context.getResources().getDisplayMetrics().density);
    Bitmap bitmap = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
    Canvas canvas = new Canvas(bitmap);
    canvas.scale(size / 64f, size / 64f);
    Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
    paint.setStyle(Paint.Style.STROKE);
    paint.setStrokeWidth(5);
    paint.setStrokeCap(Paint.Cap.ROUND);
    RectF arc = new RectF(5, 5, 59, 59);
    paint.setColor(Color.parseColor("#30394C"));
    canvas.drawOval(arc, paint);
    paint.setColor(Color.parseColor(color));
    if (Double.isFinite(progress) && progress > 0)
      canvas.drawArc(arc, -90, (float) (360 * Math.min(1, progress)), false, paint);
    paint.setStyle(Paint.Style.FILL);
    paint.setTextSize(25);
    paint.setTextAlign(Paint.Align.CENTER);
    canvas.drawText(symbol, 32, 32 - (paint.ascent() + paint.descent()) / 2, paint);
    return bitmap;
  }
}
