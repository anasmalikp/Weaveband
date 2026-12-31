package com.pulseband;

/** Runs on a plain JVM with assertions enabled; no device or SDK mocks needed. */
public final class BandConnectionPolicyTest {
  public static void main(String[] args) {
    assert BandConnectionPolicy.mayCancelConnection("AA:BB", "aa:bb");
    assert !BandConnectionPolicy.mayCancelConnection("AA:BB", "11:22") : "Old cleanup cannot close a newly selected band";
    assert !BandConnectionPolicy.mayCancelConnection(null, "AA:BB");
    assert !BandConnectionPolicy.mayCancelConnection("AA:BB", null);
    assert BandConnectionPolicy.mayReconnectTo("AA:BB", null);
    assert BandConnectionPolicy.mayReconnectTo("AA:BB", "aa:bb");
    assert !BandConnectionPolicy.mayReconnectTo("AA:BB", "11:22") : "A failed new-band selection must not reconnect the old saved band";
    assert !BandConnectionPolicy.mayReconnectTo(null, null);
    assert BandConnectionPolicy.currentDisconnect(2, 2, "aa:bb:cc:dd:ee:ff", "AA:BB:CC:DD:EE:FF");
    assert !BandConnectionPolicy.currentDisconnect(1, 2, "AA:BB:CC:DD:EE:FF", "AA:BB:CC:DD:EE:FF") : "A stale callback cannot disconnect a newer session for the same band";
    assert !BandConnectionPolicy.currentDisconnect(2, 2, "AA:BB:CC:DD:EE:FF", "11:22:33:44:55:66") : "The previous band cannot disconnect a new band";
    assert !BandConnectionPolicy.currentDisconnect(2, 2, null, null);
    for (int mask = 0; mask < 8; mask++) {
      boolean alerts = (mask & 1) != 0;
      boolean workout = (mask & 2) != 0;
      boolean transfer = (mask & 4) != 0;
      boolean held = BandConnectionPolicy.retain(alerts, workout, transfer);
      if (alerts || workout) assert held : "User-enabled alerts and workouts retain the link";
      if (!alerts && !workout && !transfer) assert !held : "Idle viewing must not retain a background link";
      if (transfer) assert held : "Protect sync while visible, before lock-screen background restrictions";
      boolean userWorkout = (mask & 1) != 0;
      boolean command = (mask & 2) != 0;
      assert BandConnectionPolicy.stopSensorsOnPause(userWorkout, transfer || command) == (mask == 0)
          : "Screen lock cannot inject stop commands into a sync, command or workout";
    }
    long total = 0, previous = 0;
    for (int mask = 0; mask < 16; mask++) {
      assert BandConnectionPolicy.foregroundReconnect((mask & 1) != 0, (mask & 2) != 0, (mask & 4) != 0, (mask & 8) != 0) == (mask == 0)
          : "App resume reconnects promptly without interrupting an existing operation";
    }
    int attempts = 0;
    for (int i = 0; i < 1000; i++) {
      long delay = BandConnectionPolicy.retryDelay(i);
      if (delay < 0) {
        assert i >= 3 : "Allow the bounded transient-failure retries";
        continue;
      }
      assert delay > previous : "Retries must back off";
      previous = delay;
      total += delay;
      attempts++;
    }
    assert attempts == 3 : "Never repeat reconnection indefinitely";
    assert total <= 180_000 : "Backoff budget must remain bounded";
    assert BandConnectionPolicy.retryDelay(-1) == -1;
    System.out.println("Connection policy passed: proactive sync protection, safe screen lock, finite retries, no idle retention.");
  }
}
