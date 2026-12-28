package com.pulseband;

import java.util.ArrayList;
import java.util.List;

public final class WorkoutReportRouterTest {
  public static void main(String[] args) {
    boolean[] same = {true}, open = {true}, active = {true};
    List<String> commands = new ArrayList<>(), readings = new ArrayList<>();
    WorkoutReportRouter<String> router = new WorkoutReportRouter<>(
        () -> same[0], () -> open[0], () -> active[0],
        value -> { commands.add(value); open[0] = false; }, readings::add);
    router.deliver("start acknowledgment");
    router.deliver("heart and energy after acknowledgment");
    router.deliver("next reading");
    assert commands.size() == 1;
    assert readings.size() == 2 : "live data must survive command completion";
    // A read deadline can expire while the same workout remains active.
    open[0] = true;
    open[0] = false;
    router.deliver("late read");
    assert readings.size() == 3;
    active[0] = false;
    router.deliver("after stop");
    assert readings.size() == 3;
    active[0] = true;
    same[0] = false;
    open[0] = true;
    router.deliver("previous band or previous session");
    assert commands.size() == 1 && readings.size() == 3;
    System.out.println("Workout callback lifetime checks passed");
  }
}
