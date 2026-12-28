package com.pulseband;

import java.util.LinkedHashMap;
import java.util.Map;
import java.util.TreeMap;

/** Per-minute band readings, keyed to the same header identity as workout GPS. */
final class WorkoutHeartHistory {
  private final Map<String, TreeMap<Integer, Integer>> records = new LinkedHashMap<>();
  void add(String key, int minute, int bpm) {
    if (key == null || minute < 0 || minute > 1440 || bpm < 25 || bpm > 240) return;
    records.computeIfAbsent(key, ignored -> new TreeMap<>()).put(minute, bpm);
  }
  Map<Integer, Integer> points(String key) {
    TreeMap<Integer, Integer> values = records.get(key);
    return values == null ? java.util.Collections.emptyMap() : values;
  }
  int average(String key) {
    Map<Integer, Integer> values = points(key);
    if (values.isEmpty()) return 0;
    long sum = 0;
    for (int bpm : values.values()) sum += bpm;
    return (int) Math.round((double) sum / values.size());
  }
  int maximum(String key) {
    int maximum = 0;
    for (int bpm : points(key).values()) maximum = Math.max(maximum, bpm);
    return maximum;
  }
}
