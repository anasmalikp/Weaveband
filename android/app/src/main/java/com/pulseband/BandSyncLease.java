package com.pulseband;

import java.util.HashSet;
import java.util.Set;

/** One active sync session: progress renews idle time, never its absolute budget. */
final class BandSyncLease {
  static final long IDLE_MS = 180_000;
  static final long MAX_MS = 900_000;
  private final Set<Integer> tokens = new HashSet<>();
  private long startedAt, lastProgress;

  boolean isEmpty() { return tokens.isEmpty(); }
  void add(int token, long now) {
    if (isEmpty()) startedAt = lastProgress = now;
    tokens.add(token);
  }
  void remove(int token) { tokens.remove(token); }
  void clear() { tokens.clear(); }
  void progress(long now) {
    if (!isEmpty() && remaining(now) > 0) lastProgress = Math.max(lastProgress, now);
  }
  long remaining(long now) {
    if (isEmpty()) return 0;
    return Math.max(0, Math.min(IDLE_MS - Math.max(0, now - lastProgress), MAX_MS - Math.max(0, now - startedAt)));
  }
}
