package com.pulseband;

import java.util.*;

/** Session-scoped, bounded history assembler. Never manufactures coordinates or sample timestamps. */
final class WorkoutRouteData {
  static final int MAX_POINTS = 10000;
  static final class Point {
    final double latitude, longitude;
    final int minute, index;
    final Integer signal, sportState;
    final boolean breakBefore;
    Point(double latitude, double longitude, int minute, int index, Integer signal, Integer sportState, boolean breakBefore) {
      this.latitude = latitude; this.longitude = longitude; this.minute = minute; this.index = index;
      this.signal = signal; this.sportState = sportState; this.breakBefore = breakBefore;
    }
  }
  private final Map<String, TreeMap<Integer, List<Point>>> sessions = new HashMap<>();
  private final Set<String> truncated = new HashSet<>();
  private int total;

  void add(String key, int minute, boolean hasGps, double[] latitudes, double[] longitudes, int[] signals, int[] states) {
    if (key == null || !hasGps || minute < 0 || latitudes == null || longitudes == null || latitudes.length != longitudes.length) return;
    TreeMap<Integer, List<Point>> chunks = sessions.get(key);
    if (chunks == null) {
      if (sessions.size() >= 128) return;
      chunks = new TreeMap<>(); sessions.put(key, chunks);
    }
    if (chunks.containsKey(minute)) return; // Repeated packets must not duplicate route points.
    int count = 0;
    for (List<Point> chunk : chunks.values()) count += chunk.size();
    List<Point> points = new ArrayList<>();
    boolean gap = true;
    for (int i = 0; i < latitudes.length; i++) {
      double lat = latitudes[i], lng = longitudes[i];
      if (!Double.isFinite(lat) || !Double.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180 || (lat == 0 && lng == 0)) { gap = true; continue; }
      if (count + points.size() >= MAX_POINTS || total >= 30000) { truncated.add(key); break; }
      points.add(new Point(lat, lng, minute, i, signals != null && i < signals.length ? signals[i] : null,
          states != null && i < states.length ? states[i] : null, gap));
      gap = false;
      total++;
    }
    chunks.put(minute, points);
  }
  List<Point> points(String key) {
    List<Point> result = new ArrayList<>();
    TreeMap<Integer, List<Point>> chunks = sessions.get(key);
    if (chunks != null) for (List<Point> chunk : chunks.values()) result.addAll(chunk);
    return result;
  }
  boolean truncated(String key) { return truncated.contains(key); }
}
