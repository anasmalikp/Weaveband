package com.pulseband;

/** Plain-JVM checks for radio-work deduplication, cooldown, and stale completion safety. */
public final class WidgetRefreshPolicyTest {
  public static void main(String[] args) {
    WidgetRefreshPolicy policy = new WidgetRefreshPolicy();
    assert policy.start(0);
    int first = policy.ticket();
    assert policy.active();
    assert !policy.start(100_000) : "Even delayed duplicate taps cannot overlap an active read";
    assert !policy.finish(first + 1) : "An unrelated result cannot release the current request";
    assert policy.active();
    assert policy.finish(first);
    assert !policy.active();
    assert !policy.start(9_999) : "Repeated taps must respect the cooldown after a fast response";
    assert policy.start(10_000);
    int second = policy.ticket();
    assert second != first;
    assert !policy.current(first);
    assert !policy.finish(first) : "A late old callback cannot finish a newer refresh";
    assert policy.current(second);
    assert policy.finish(second);
    assert !policy.finish(second) : "A completion is consumed exactly once";
    assert policy.start(20_000);
    assert WidgetRefreshPolicy.TIMEOUT_MS < 60_000 : "A widget refresh cannot keep the service alive indefinitely";
    System.out.println("Widget refresh policy passed: no overlap, cooldown, stale callbacks, single completion, finite deadline.");
  }
}
