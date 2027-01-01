package com.pulseband;

import java.util.List;

public final class SleepHistoryDataTest {
  public static void main(String[] args) {
    List<SleepHistoryData.Segment> standard = SleepHistoryData.segments(0, 1_800_000, "001122", false, 300);
    assert standard.size() == 3;
    assert standard.get(0).stage.equals("light") && standard.get(0).end == 600_000;
    assert standard.get(1).stage.equals("deep") && standard.get(2).stage.equals("awake");
    List<SleepHistoryData.Segment> precise = SleepHistoryData.segments(0, 360_000, "001234", true, 60);
    assert precise.size() == 4;
    assert precise.get(0).stage.equals("deep") && precise.get(0).end == 120_000;
    assert precise.get(1).stage.equals("light") && precise.get(2).stage.equals("rem");
    assert precise.get(3).stage.equals("awake") && precise.get(3).end == 360_000;
    assert SleepHistoryData.segments(0, 360_000, null, true, 60).isEmpty() : "Missing stages cannot become fabricated light sleep";
    List<SleepHistoryData.Segment> shortLine = SleepHistoryData.segments(0, 360_000, "0", true, 60);
    assert shortLine.get(0).end == 60_000 : "Missing tails stay unknown";
    List<SleepHistoryData.Segment> gap = SleepHistoryData.segments(0, 360_000, "0?0", true, 60);
    assert gap.size() == 2 && gap.get(1).start == 120_000 : "Invalid samples do not bridge missing stages";
    assert SleepHistoryData.segments(0, 90_000, "11", true, 60).get(0).end == 90_000;
    assert SleepHistoryData.segments(0, 240_000, "01", true, 120).get(0).end == 120_000;
    System.out.println("Shared sleep decoding passed: SDK codes, duration, gaps, clipping and no invented stages.");
  }
}
