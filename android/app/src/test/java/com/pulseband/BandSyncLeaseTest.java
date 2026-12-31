package com.pulseband;

public final class BandSyncLeaseTest {
  public static void main(String[] args) {
    BandSyncLease lease = new BandSyncLease();
    assert lease.isEmpty();
    assert lease.remaining(0) == 0;
    lease.setForeground(false, 0);
    lease.add(1, 0);
    assert lease.remaining(0) == BandSyncLease.IDLE_MS;
    lease.progress(120_000);
    assert lease.remaining(240_000) == 60_000 : "A progressing sync survives the old fixed three-minute limit";
    lease.add(2, 240_000);
    lease.remove(1);
    assert !lease.isEmpty() : "Connection-to-sync handoff keeps protection";
    lease.remove(1);
    assert !lease.isEmpty() : "Late completion cannot release another owner";
    lease.progress(250_000);
    assert lease.remaining(400_000) == 30_000;
    lease.progress(440_000);
    assert lease.remaining(440_000) == 0 : "Expired idle lease cannot be revived by a late packet";
    lease.clear();
    lease.add(3, 1_000_000);
    for (long now = 1_060_000; now < 1_900_000; now += 60_000) lease.progress(now);
    assert lease.remaining(1_900_000) == 0 : "Continuous packets cannot exceed the absolute battery budget";
    lease.add(4, 1_900_000);
    assert lease.remaining(1_900_000) == 0 : "Adding another owner cannot extend the absolute deadline";
    lease.clear();
    lease.add(5, 2_000_000);
    assert lease.remaining(2_000_000) == BandSyncLease.IDLE_MS : "A new sync gets a fresh bounded budget";
    lease.remove(5);
    assert lease.isEmpty();

    BandSyncLease visible = new BandSyncLease();
    visible.add(1, 0);
    assert visible.remaining(3_600_000) == -1 : "Foreground sync cannot hit a background limit, even without percentage callbacks";
    visible.setForeground(false, 3_600_000);
    assert visible.remaining(3_600_000) == BandSyncLease.IDLE_MS : "Foreground time does not spend the background budget";
    visible.progress(3_720_000);
    visible.setForeground(true, 3_750_000);
    assert visible.remaining(7_200_000) == -1 : "Unlock removes the background expiry timer";
    visible.setForeground(false, 7_200_000);
    assert visible.remaining(7_200_000) == BandSyncLease.IDLE_MS;
    for (long now = 7_260_000; now < 7_950_000; now += 60_000) visible.progress(now);
    assert visible.remaining(7_950_000) == 0 : "Only actual background time accumulates toward the absolute cap across locks";
    visible.setForeground(true, 7_950_000);
    assert visible.remaining(8_000_000) == -1 : "A delayed background callback cannot interrupt a now-visible sync";
    System.out.println("Sync lease passed: foreground exemption, background-only budget, unlock, progress renewal, idle expiry, handoff and stale completion.");
  }
}
