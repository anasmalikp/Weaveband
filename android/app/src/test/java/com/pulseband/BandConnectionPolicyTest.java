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
    for (int mask = 0; mask < 16; mask++) {
      boolean alerts = (mask & 1) != 0;
      boolean workout = (mask & 2) != 0;
      boolean foreground = (mask & 4) != 0;
      boolean transfer = (mask & 8) != 0;
      boolean held = BandConnectionPolicy.retain(alerts, workout, foreground, transfer);
      if (alerts || workout) assert held : "User-enabled alerts and workouts retain the link";
      if (!alerts && !workout && !transfer) assert !held : "Idle viewing must not retain a background link";
      if (!alerts && !workout && transfer) assert held != foreground : "A transfer only needs an extra owner when leaving the screen";
    }
    long total = 0, previous = 0;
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
    System.out.println("Connection policy passed: 16 lifecycle combinations, finite retries, increasing delays, no idle retention.");
  }
}
