package com.pulseband;

public final class WorkoutHeartHistoryTest {
  public static void main(String[] args) {
    WorkoutHeartHistory history = new WorkoutHeartHistory();
    history.add("session-a", 1, 100);
    history.add("session-a", 2, 140);
    history.add("session-a", 2, 140);
    history.add("session-a", 3, 0);
    history.add("session-a", 4, 255);
    history.add("session-b", 1, 180);
    history.add(null, 1, 100);
    assert history.points("session-a").size() == 2;
    assert history.average("session-a") == 120;
    assert history.maximum("session-a") == 140;
    assert history.average("session-b") == 180;
    assert history.average("missing") == 0;
    history.add("session-a", 1, 120);
    assert history.points("session-a").size() == 2;
    assert history.average("session-a") == 130;
    System.out.println("Workout heart history checks passed");
  }
}
