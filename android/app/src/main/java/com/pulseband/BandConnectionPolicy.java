package com.pulseband;

/** Pure policy: no wake locks, alarms, scans, or recurring idle work. */
final class BandConnectionPolicy {
  static boolean mayReconnectTo(String savedMac, String selectedMac) {
    return savedMac != null && (selectedMac == null || savedMac.equalsIgnoreCase(selectedMac));
  }
  static boolean currentDisconnect(int eventGeneration, int currentGeneration, String eventMac, String currentMac) {
    return eventGeneration == currentGeneration && eventMac != null && currentMac != null && eventMac.equalsIgnoreCase(currentMac);
  }
  static boolean mayCancelConnection(String selectedMac, String requestedMac) {
    return selectedMac != null && requestedMac != null && selectedMac.equalsIgnoreCase(requestedMac);
  }
  private static final long[] RETRY_DELAYS = {5_000, 30_000, 120_000};

  static long retryDelay(int attempt) {
    return attempt >= 0 && attempt < RETRY_DELAYS.length ? RETRY_DELAYS[attempt] : -1;
  }

  static boolean retain(boolean alerts, boolean workout, boolean transfer) {
    return alerts || workout || transfer;
  }

  static boolean stopSensorsOnPause(boolean userWorkout, boolean transferOrCommand) {
    return !userWorkout && !transferOrCommand;
  }

  static boolean foregroundReconnect(boolean ready, boolean pending, boolean scanning, boolean disconnecting) {
    return !ready && !pending && !scanning && !disconnecting;
  }
}
