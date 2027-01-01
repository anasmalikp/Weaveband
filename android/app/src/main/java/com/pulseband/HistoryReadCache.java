package com.pulseband;

/** One connection-scoped snapshot. No timers, polling, sensors or disk writes. */
final class HistoryReadCache<T> {
  static final long MAX_AGE_MS = 5 * 60 * 1000;
  private T value;
  private long savedAt = -1;
  private long generation;

  long generation() { return generation; }

  T get(long now) {
    return value != null && savedAt >= 0 && now >= savedAt && now - savedAt < MAX_AGE_MS
        ? value : null;
  }

  void invalidate() { value = null; savedAt = -1; generation++; }

  boolean save(T snapshot, long startedGeneration, long now) {
    if (snapshot == null || startedGeneration != generation || now < 0) return false;
    value = snapshot;
    savedAt = now;
    return true;
  }
}
