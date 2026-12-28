package com.pulseband;

import java.util.function.BooleanSupplier;
import java.util.function.Consumer;

/** BLE command completion and the lifetime of its measurement stream are independent. */
final class WorkoutReportRouter<T> {
  private final BooleanSupplier sameSession, commandOpen, recording;
  private final Consumer<T> resolve, report;

  WorkoutReportRouter(BooleanSupplier sameSession, BooleanSupplier commandOpen,
      BooleanSupplier recording, Consumer<T> resolve, Consumer<T> report) {
    this.sameSession = sameSession;
    this.commandOpen = commandOpen;
    this.recording = recording;
    this.resolve = resolve;
    this.report = report;
  }

  void deliver(T data) {
    if (!sameSession.getAsBoolean()) return;
    if (commandOpen.getAsBoolean()) resolve.accept(data);
    else if (recording.getAsBoolean()) report.accept(data);
  }
}
