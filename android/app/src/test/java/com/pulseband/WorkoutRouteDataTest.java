package com.pulseband;

public final class WorkoutRouteDataTest {
  public static void main(String[] args) {
    WorkoutRouteData routes = new WorkoutRouteData();
    routes.add("first", 2, true, new double[] {25.2, Double.NaN, 25.21}, new double[] {51.5, 51.51, 51.52}, new int[] {1,2,3}, null);
    routes.add("first", 1, true, new double[] {25.1}, new double[] {51.4}, null, null);
    assert routes.points("first").size() == 3;
    assert routes.points("first").get(0).minute == 1 : "Out-of-order packets are sorted";
    assert routes.points("first").get(2).breakBefore : "An invalid coordinate creates a break";
    assert routes.points("first").get(2).signal == 3 : "Filtering must not shift signal metadata";
    routes.add("first", 1, true, new double[] {40}, new double[] {60}, null, null);
    assert routes.points("first").size() == 3 : "Repeated chunks are deduplicated";
    assert routes.points("other-workout").isEmpty() : "Never mix workouts or band sessions";
    routes.add("non-gps", 1, false, new double[] {25}, new double[] {51}, null, null);
    assert routes.points("non-gps").isEmpty();
    routes.add("mismatch", 1, true, new double[] {25,26}, new double[] {51}, null, null);
    assert routes.points("mismatch").isEmpty() : "Unequal coordinate arrays cannot be safely paired";
    routes.add("invalid", 1, true, new double[] {0,91,25}, new double[] {0,51,181}, null, null);
    assert routes.points("invalid").isEmpty();
    double[] lat = new double[12000], lng = new double[12000];
    java.util.Arrays.fill(lat,25); java.util.Arrays.fill(lng,51);
    routes.add("long", 1, true, lat, lng, null, null);
    assert routes.points("long").size() == 10000;
    assert routes.truncated("long") : "Bounded imports must disclose partial routes";
    System.out.println("Workout routes passed: identity, ordering, duplicate packets, gaps, validation, signal alignment and bounded imports.");
  }
}
