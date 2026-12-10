package com.pulseband;

import com.veepoo.protocol.model.enums.EFunctionStatus;
import com.veepoo.protocol.model.settings.CustomSettingData;

/** Preserve confirmed auto-detect fields when the SDK returns a partial snapshot. */
final class AutoDetectState {
  static boolean supports(CustomSettingData data, String key) {
    EFunctionStatus status;
    switch (key) {
      case "heart":
        status = data.getAutoHeartDetect();
        break;
      case "bp":
        status = data.getAutoBpDetect();
        break;
      case "hrv":
        status = data.getAutoHrv();
        break;
      case "temperature":
        status = data.getAutoTemperatureDetect();
        break;
      case "stress":
        status = data.getStressDetect();
        break;
      case "glucose":
        status = data.getBloodGlucoseDetection();
        break;
      case "bloodComponents":
        status = data.getBloodComponentDetect();
        break;
      case "fallDetection":
        status = data.getFallDetection();
        break;
      default:
        return false;
    }
    return status != null && status.isHaveFunction();
  }

  private static boolean missing(EFunctionStatus value) {
    return value == null || value == EFunctionStatus.UNKONW;
  }

  static CustomSettingData merge(CustomSettingData previous, CustomSettingData next) {
    if (previous == null) return next;
    if (missing(next.getAutoHeartDetect())) {
      next.setAutoHeartDetect(previous.getAutoHeartDetect());
      next.setOpenAutoHeartDetect(previous.isOpenAutoHeartDetect());
    }
    if (missing(next.getAutoBpDetect())) {
      next.setAutoBpDetect(previous.getAutoBpDetect());
      next.setOpenAutoBpDetect(previous.isOpenAutoBpDetect());
    }
    if (missing(next.getAutoHrv())) next.setAutoHrv(previous.getAutoHrv());
    if (missing(next.getAutoTemperatureDetect()))
      next.setAutoTemperatureDetect(previous.getAutoTemperatureDetect());
    if (missing(next.getStressDetect())) next.setStressDetect(previous.getStressDetect());
    if (missing(next.getBloodGlucoseDetection()))
      next.setBloodGlucoseDetection(previous.getBloodGlucoseDetection());
    if (missing(next.getBloodComponentDetect()))
      next.setBloodComponentDetect(previous.getBloodComponentDetect());
    if (missing(next.getFallDetection()))
      next.setFallDetection(previous.getFallDetection());
    return next;
  }
}
