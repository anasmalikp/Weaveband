package com.pulseband;

public final class WorkoutTelemetryPolicyTest {
  public static void main(String[] args) {
    assert WorkoutTelemetryPolicy.isFootSport("INDOOR_WALK");
    assert WorkoutTelemetryPolicy.isFootSport("TrailRunning");
    assert !WorkoutTelemetryPolicy.isFootSport("WEIGHTLIFTING");
    assert !WorkoutTelemetryPolicy.isFootSport("ROWING_MACHINE");
    WorkoutTelemetryPolicy.Counter daily = new WorkoutTelemetryPolicy.Counter();
    WorkoutTelemetryPolicy.Counter direct = new WorkoutTelemetryPolicy.Counter();
    assert daily.update(4321) == 0;
    assert direct.update(4325) == 0;
    assert daily.update(4341) == 20;
    assert daily.update(4341) == 20;
    assert direct.update(4335) == 10;
    assert Math.max(daily.update(4351), direct.update(4340)) == 30;
    assert daily.update(0) == 30;
    assert daily.update(12) == 42;
    assert daily.update(65535) == 42;
    assert new WorkoutTelemetryPolicy.Counter().update(9000) == 0;
    WorkoutTelemetryPolicy.AmountCounter energy = new WorkoutTelemetryPolicy.AmountCounter();
    assert energy.update(88.5) == 0;
    assert Math.abs(energy.update(90.0) - 1.5) < 0.0001;
    assert Math.abs(energy.update(90.0) - 1.5) < 0.0001;
    assert Math.abs(energy.update(0) - 1.5) < 0.0001;
    assert Math.abs(energy.update(2) - 3.5) < 0.0001;
    assert Math.abs(energy.update(Double.NaN) - 3.5) < 0.0001;
    assert new WorkoutTelemetryPolicy.AmountCounter().update(90.0) == 0;
    assert WorkoutTelemetryPolicy.validHeart(82, "STATE_HEART_DETECT");
    assert !WorkoutTelemetryPolicy.validHeart(82, "STATE_HEART_WEAR_ERROR");
    assert !WorkoutTelemetryPolicy.validHeart(0, "STATE_HEART_NORMAL");
    assert !WorkoutTelemetryPolicy.staleHeart(26000, 1000, 0);
    assert WorkoutTelemetryPolicy.staleHeart(46000, 1000, 0);
    assert !WorkoutTelemetryPolicy.staleHeart(26000, 1000, 24000);
    assert !WorkoutTelemetryPolicy.mayStartHeart(5000, 1000, 0, 1);
    assert WorkoutTelemetryPolicy.mayStartHeart(32000, 1000, 0, 1);
    assert !WorkoutTelemetryPolicy.mayStartHeart(99000, 1000, 0, 3);
    assert !WorkoutTelemetryPolicy.mayStartHeart(32000, 1000, 30000, 1);
    WorkoutTelemetryPolicy.ReadProbe probe = new WorkoutTelemetryPolicy.ReadProbe();
    assert probe.canRead() && !probe.manualFallback();
    probe.miss();
    assert probe.canRead();
    probe.miss();
    assert !probe.canRead() && probe.manualFallback();
    probe.reply();
    assert probe.canRead() && !probe.manualFallback();
    System.out.println("Workout telemetry policy checks passed");
  }
}
