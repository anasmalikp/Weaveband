package com.pulseband;

public final class HistoryReadCacheTest {
  public static void main(String[] args) {
    HistoryReadCache<String> cache = new HistoryReadCache<>();
    assert cache.get(0) == null;
    long generation = cache.generation();
    assert cache.save("[]", generation, 1000); // Empty is a successful snapshot too.
    for (int i = 0; i < 30; i++) assert "[]".equals(cache.get(1000 + i * 1000));
    assert cache.get(1000 + HistoryReadCache.MAX_AGE_MS - 1) != null;
    assert cache.get(1000 + HistoryReadCache.MAX_AGE_MS) == null;
    assert cache.get(999) == null; // Clock/reset safety.
    cache.invalidate(); // Reconnect, switch band, force refresh, workout START/STOP.
    assert cache.get(2000) == null;
    assert !cache.save("stale in-flight result", generation, 2000);
    assert cache.save("new workout", cache.generation(), 2000);
    assert "new workout".equals(cache.get(2000));
    cache.invalidate(); // A failed forced read must not keep the old snapshot fresh.
    assert cache.get(2000) == null;
    assert !cache.save(null, cache.generation(), 2000);
    System.out.println("History cache passed: reuse, empty history, expiry, invalidation and stale completion.");
  }
}
