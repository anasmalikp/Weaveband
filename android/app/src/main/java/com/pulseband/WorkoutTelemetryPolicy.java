package com.pulseband;

/** Session counters never alter the band's daily counter. No SDK/Android dependencies. */
final class WorkoutTelemetryPolicy {
  static final class Counter {
    private long previous = -1, total;
    long update(long value) {
      if (value < 0 || value == 65535 || value == 0xffffffffL) return total;
      if (previous >= 0 && value >= previous) total += value - previous;
      previous = value;
      return total;
    }
  }

  static boolean validHeart(int bpm, String status) {
    return bpm >= 25 && bpm <= 240
        && ("STATE_HEART_NORMAL".equals(status) || "STATE_HEART_DETECT".equals(status));
  }

  static boolean staleHeart(long now, long started, long measured) {
    return started > 0 && (measured >= started
        ? now - measured >= 25000 : now - started >= 45000);
  }

  static boolean mayStartHeart(long now, long lastStart, long measured, int attempts) {
    return attempts < 3 && (lastStart == 0 || now - lastStart >= 30000)
        && (measured == 0 || now - measured >= 15000);
  }
}
