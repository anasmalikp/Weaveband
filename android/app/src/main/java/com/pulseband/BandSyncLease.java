package com.pulseband;

import java.util.HashSet;
import java.util.Set;

/** Bounds background time only. Visible sync relies on individual command deadlines. */
final class BandSyncLease {
  static final long IDLE_MS = 180_000;
  static final long MAX_MS = 900_000;
  private final Set<Integer> tokens = new HashSet<>();
  private boolean foreground = true;
  private long backgroundSince, backgroundSpent, lastProgress;

  void setForeground(boolean visible, long now) {
    if (foreground == visible) return;
    if (visible) {
      backgroundSpent = backgroundTime(now);
      lastProgress = backgroundSpent;
    } else backgroundSince = now;
    foreground = visible;
  }

  private long backgroundTime(long now) {
    return backgroundSpent + (foreground ? 0 : Math.max(0, now - backgroundSince));
  }

  boolean isEmpty() { return tokens.isEmpty(); }
  void add(int token, long now) {
    if (isEmpty()) {
      backgroundSince = now;
      backgroundSpent = lastProgress = 0;
    }
    tokens.add(token);
  }
  void remove(int token) { tokens.remove(token); }
  void clear() { tokens.clear(); }
  void progress(long now) {
    if (!isEmpty() && (foreground || remaining(now) > 0)) lastProgress = backgroundTime(now);
  }
  long remaining(long now) {
    if (isEmpty()) return 0;
    if (foreground) return -1; // No background-expiry timer while the app is visible.
    long elapsed = backgroundTime(now);
    return Math.max(0, Math.min(IDLE_MS - Math.max(0, elapsed - lastProgress), MAX_MS - elapsed));
  }
}
