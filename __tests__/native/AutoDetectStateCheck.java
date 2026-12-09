package com.pulseband;

import com.veepoo.protocol.model.enums.EFunctionStatus;
import com.veepoo.protocol.model.settings.CustomSettingData;

/** Runs against the shipped SDK models, without an Android runtime. */
public final class AutoDetectStateCheck {
  public static void main(String[] args) {
    CustomSettingData previous = new CustomSettingData();
    previous.setAutoHeartDetect(EFunctionStatus.SUPPORT);
    previous.setOpenAutoHeartDetect(true);
    previous.setAutoHrv(EFunctionStatus.SUPPORT_CLOSE);
    CustomSettingData partial = new CustomSettingData();
    partial.setAutoHeartDetect(EFunctionStatus.UNKONW);
    partial.setAutoHrv(EFunctionStatus.SUPPORT_OPEN);
    CustomSettingData merged = AutoDetectState.merge(previous, partial);
    check(merged.isOpenAutoHeartDetect(), "Partial reply lost enabled heart monitoring");
    check(AutoDetectState.supports(merged, "heart"), "Partial reply lost capability");
    check(merged.getAutoHrv() == EFunctionStatus.SUPPORT_OPEN, "Fresh status was ignored");
    check(previous.getAutoHrv() == EFunctionStatus.SUPPORT_CLOSE, "Previous snapshot mutated");
    CustomSettingData unsupported = new CustomSettingData();
    unsupported.setAutoHeartDetect(EFunctionStatus.UNSUPPORT);
    AutoDetectState.merge(previous, unsupported);
    check(!AutoDetectState.supports(unsupported, "heart"), "Unsupported feature remained writable");
    check(
        !AutoDetectState.supports(new CustomSettingData(), "heart"),
        "Unknown feature became writable");
    System.out.println("SDK auto-detect merge checks passed");
  }

  private static void check(boolean condition, String message) {
    if (!condition) throw new AssertionError(message);
  }
}
