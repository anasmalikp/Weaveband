package com.pulseband;

/** A widget tap owns one finite request. Repeated taps never queue more radio work. */
final class WidgetRefreshPolicy {
  static final long TIMEOUT_MS = 55_000;
  private static final long COOLDOWN_MS = 10_000;
  private long lastStart = -1;
  private int ticket;
  private boolean active;

  boolean start(long now) {
    if (active || (lastStart >= 0 && now - lastStart < COOLDOWN_MS)) return false;
    lastStart = now;
    active = true;
    ticket++;
    return true;
  }

  int ticket() { return ticket; }
  boolean active() { return active; }
  boolean current(int request) { return active && request == ticket; }
  boolean finish(int request) {
    if (!current(request)) return false;
    active = false;
    return true;
  }
}
