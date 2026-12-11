package com.pulseband;

import android.companion.CompanionDeviceService;

/** Android delivers presence events; the app does not run a repeated discovery scan. */
@SuppressWarnings("deprecation")
public final class BandCompanionService extends CompanionDeviceService {
  @Override public void onDeviceAppeared(String address) {
    BandConnectionManager.get(this).companionAppeared(address);
  }

  @Override public void onDeviceDisappeared(String address) {
    BandConnectionManager.get(this).companionDisappeared(address);
  }
}
