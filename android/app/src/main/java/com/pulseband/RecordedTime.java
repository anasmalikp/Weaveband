package com.pulseband;

import com.facebook.react.bridge.WritableMap;
import com.veepoo.protocol.model.datas.TimeData;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.TimeZone;

/** Pins an epoch at receipt. The vendor's historical local time has no zone identifier. */
final class RecordedTime {
  static void local(WritableMap target, TimeData time) {
    if (time == null) return;
    try {
      String source = time.getDateForDb() + " " + time.getClockAndSecond();
      SimpleDateFormat format = new SimpleDateFormat("yyyy-MM-dd HH:mm:ss", Locale.US);
      format.setLenient(false);
      Date date = format.parse(source);
      if (date == null) return;
      epoch(target, date.getTime(), "phone-zone-at-receipt");
      target.putString("sourceLocal", source);
    } catch (Exception ignored) {
      /* Unusable dates are excluded by the normalization layer. */
    }
  }

  static void epoch(WritableMap target, long at, String confidence) {
    target.putString("recordedAtUtc", iso(at));
    target.putInt("utcOffsetMinutes", TimeZone.getDefault().getOffset(at) / 60000);
    target.putString("timestampConfidence", confidence);
    target.putString("capturedAtUtc", iso(System.currentTimeMillis()));
  }

  static String iso(long at) {
    SimpleDateFormat format = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US);
    format.setTimeZone(TimeZone.getTimeZone("UTC"));
    return format.format(new Date(at));
  }

  static void sleep(WritableMap target, String date, String start, String end) {
    if (date == null || start == null || end == null) return;
    try {
      SimpleDateFormat format = new SimpleDateFormat("yyyy-MM-dd HH:mm", Locale.US);
      format.setLenient(false);
      Date finish = format.parse(date + " " + end);
      Date begin = format.parse(date + " " + start);
      if (finish == null || begin == null) return;
      // Vendor sleep date is the wake date; a later start clock belongs to the previous day.
      if (!begin.before(finish)) {
        java.util.Calendar calendar = java.util.Calendar.getInstance();
        calendar.setTime(begin);
        calendar.add(java.util.Calendar.DAY_OF_YEAR, -1);
        begin = calendar.getTime();
      }
      epoch(target, finish.getTime(), "phone-zone-at-receipt");
      target.putString("startAtUtc", iso(begin.getTime()));
      target.putString("endAtUtc", iso(finish.getTime()));
      target.putString("sourceLocal", date + " " + start + "/" + end);
    } catch (Exception ignored) {
    }
  }
}
