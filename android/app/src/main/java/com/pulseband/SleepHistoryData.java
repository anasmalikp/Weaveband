package com.pulseband;

import java.util.ArrayList;
import java.util.List;

/** Decodes only recorded stage samples; missing tails and lines remain unknown. */
final class SleepHistoryData {
  static final class Segment {
    final long start, end;
    final String stage;
    Segment(long start, long end, String stage) { this.start = start; this.end = end; this.stage = stage; }
  }
  static List<Segment> segments(long start, long end, String line, boolean precision, int seconds) {
    List<Segment> result = new ArrayList<>();
    if (end <= start || line == null || seconds <= 0 || line.length() > 2880) return result;
    long step = seconds * 1000L;
    for (int index = 0; index < line.length() && start + index * step < end; index++) {
      char code = line.charAt(index);
      if (code < '0' || code > (precision ? '4' : '2')) continue;
      String stage = precision
          ? code == '0' ? "deep" : code == '1' ? "light" : code == '2' ? "rem" : "awake"
          : code == '0' ? "light" : code == '1' ? "deep" : "awake";
      long at = start + index * step, until = Math.min(end, at + step);
      Segment previous = result.isEmpty() ? null : result.get(result.size() - 1);
      if (previous != null && previous.stage.equals(stage) && previous.end == at)
        result.set(result.size() - 1, new Segment(previous.start, until, stage));
      else result.add(new Segment(at, until, stage));
    }
    return result;
  }
}
