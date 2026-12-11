package com.pulseband;

import android.app.Activity;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.le.ScanFilter;
import android.bluetooth.le.ScanResult;
import android.companion.*;
import android.content.Context;
import android.content.Intent;
import android.content.IntentSender;
import android.os.Build;
import com.facebook.react.bridge.Promise;

/** Explicit system consent, filtered to the already saved band. API 31+ presence support. */
@SuppressWarnings("deprecation")
final class BandCompanionSetup {
  private static final int REQUEST = 2402;
  private static Promise pending;
  private static String requestedAddress;
  private static String observedAddress;

  static void request(Activity activity, Promise promise) {
    if (Build.VERSION.SDK_INT < 31) { promise.resolve(false); return; }
    if (activity == null) { promise.reject("COMPANION", "Open the app before setting up background reconnection."); return; }
    if (!activity.getPackageManager().hasSystemFeature(android.content.pm.PackageManager.FEATURE_COMPANION_DEVICE_SETUP)) { promise.resolve(false); return; }
    if (pending != null) { promise.reject("BUSY", "Complete the band permission dialog first."); return; }
    String mac = new BandPreferences(activity).address();
    if (mac == null) { promise.reject("COMPANION", "Connect your band first."); return; }
    CompanionDeviceManager manager = activity.getSystemService(CompanionDeviceManager.class);
    if (manager == null) { promise.resolve(false); return; }
    if (observeIfAssociated(activity)) { promise.resolve(true); return; }
    pending = promise;
    requestedAddress = mac;
    AssociationRequest request = new AssociationRequest.Builder()
        .addDeviceFilter(new BluetoothLeDeviceFilter.Builder()
            .setScanFilter(new ScanFilter.Builder().setDeviceAddress(mac).build()).build())
        .setSingleDevice(true).build();
    try {
      manager.associate(request, new CompanionDeviceManager.Callback() {
        @Override public void onDeviceFound(IntentSender sender) {
          if (pending != promise) return;
          try { activity.startIntentSenderForResult(sender, REQUEST, null, 0, 0, 0); }
          catch (Exception error) { fail("Could not open the band permission dialog."); }
        }
        @Override public void onFailure(CharSequence error) {
          if (pending == promise) fail("Band setup did not finish. Keep the band nearby and try again.");
        }
      }, new android.os.Handler(android.os.Looper.getMainLooper()));
    } catch (Exception error) { fail("Background reconnection setup is unavailable on this phone."); }
  }

  static void result(Context context, int request, int result, Intent intent) {
    if (request != REQUEST || pending == null) return;
    Promise promise = pending;
    String expected = requestedAddress;
    pending = null;
    requestedAddress = null;
    if (result != Activity.RESULT_OK) { promise.resolve(false); return; }
    try {
      Object device = intent == null ? null : intent.getParcelableExtra(CompanionDeviceManager.EXTRA_DEVICE);
      String mac = device instanceof ScanResult ? ((ScanResult) device).getDevice().getAddress()
          : device instanceof BluetoothDevice ? ((BluetoothDevice) device).getAddress() : expected;
      if (expected == null || !expected.equalsIgnoreCase(mac)
          || !expected.equalsIgnoreCase(String.valueOf(new BandPreferences(context).address()))) {
        promise.reject("COMPANION", "The selected device does not match your saved band.");
        return;
      }
      promise.resolve(observeIfAssociated(context));
    } catch (Exception unavailable) { promise.reject("COMPANION", "Could not enable band presence detection."); }
  }

  static boolean observeIfAssociated(Context context) {
    if (Build.VERSION.SDK_INT < 31) return false;
    if (!context.getPackageManager().hasSystemFeature(android.content.pm.PackageManager.FEATURE_COMPANION_DEVICE_SETUP)) return false;
    String mac = new BandPreferences(context).address();
    if (mac == null) return false;
    if (mac.equalsIgnoreCase(observedAddress)) return true;
    try {
      CompanionDeviceManager manager = context.getSystemService(CompanionDeviceManager.class);
      if (manager == null) return false;
      for (String associated : manager.getAssociations()) {
        if (mac.equalsIgnoreCase(associated)) {
          manager.startObservingDevicePresence(associated);
          observedAddress = associated;
          return true;
        }
      }
    } catch (Exception unavailable) { android.util.Log.w("PulseBand", "Companion presence unavailable"); }
    return false;
  }

  static void stopObserving(Context context) {
    if (Build.VERSION.SDK_INT < 31) return;
    if (!context.getPackageManager().hasSystemFeature(android.content.pm.PackageManager.FEATURE_COMPANION_DEVICE_SETUP)) return;
    String mac = observedAddress;
    if (mac == null) return;
    try {
      CompanionDeviceManager manager = context.getSystemService(CompanionDeviceManager.class);
      if (manager != null) manager.stopObservingDevicePresence(mac);
    } catch (Exception ignored) {}
    observedAddress = null;
  }

  static void cancel() { if (pending != null) fail("The app closed before setup finished."); }
  private static void fail(String message) {
    Promise promise = pending;
    pending = null;
    requestedAddress = null;
    if (promise != null) promise.reject("COMPANION", message);
  }
}
