package com.pulseband;

import android.app.KeyguardManager;
import android.app.Notification;
import android.media.AudioManager;
import android.os.Bundle;
import android.os.PowerManager;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;
import com.veepoo.protocol.model.enums.ESocailMsg;
import java.lang.ref.WeakReference;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Set;

/** Forwards WhatsApp and SMS notifications to the connected band as single-buzz alerts. */
public final class PulseNotificationService extends NotificationListenerService {
  private static final Set<String> WHATSAPP_PACKAGES =
      new HashSet<>(Arrays.asList("com.whatsapp", "com.whatsapp.w4b"));
  private static final Set<String> SMS_PACKAGES =
      new HashSet<>(
          Arrays.asList(
              "com.google.android.apps.messaging",
              "com.samsung.android.messaging",
              "com.android.mms",
              "com.android.messaging"));
  private static volatile WeakReference<BandModule> activeModule = new WeakReference<>(null);
  private String lastKey = "";
  private long lastAt;

  static void attach(BandModule module) {
    activeModule = new WeakReference<>(module);
  }

  static void detach(BandModule module) {
    if (activeModule.get() == module) activeModule = new WeakReference<>(null);
  }

  @Override
  public void onNotificationPosted(StatusBarNotification sbn) {
    if (sbn == null || isUserOnPhone()) return;
    Notification n = sbn.getNotification();
    if (n == null || (n.flags & Notification.FLAG_GROUP_SUMMARY) != 0) return;

    String pkg = sbn.getPackageName();
    ESocailMsg msgType = null;
    if (WHATSAPP_PACKAGES.contains(pkg)) {
      msgType = ESocailMsg.WHATS;
    } else if (SMS_PACKAGES.contains(pkg) || Notification.CATEGORY_MESSAGE.equals(n.category)) {
      msgType = ESocailMsg.SMS;
    }
    if (msgType == null) return;

    Bundle extras = n.extras;
    String title = extras == null ? "" : String.valueOf(extras.getCharSequence(Notification.EXTRA_TITLE, ""));
    String body = extras == null ? "" : String.valueOf(extras.getCharSequence(Notification.EXTRA_TEXT, ""));
    if (title.isEmpty() && body.isEmpty()) return;

    String fingerprint = pkg + "|" + title + "|" + body;
    long now = System.currentTimeMillis();
    if (fingerprint.equals(lastKey) && now - lastAt < 2500) return;
    lastKey = fingerprint;
    lastAt = now;

    BandModule module = activeModule.get();
    if (module != null) {
      module.onMessageNotification(msgType, title, body);
    }
  }

  /** Skip watch vibration while the phone is unlocked and in use, or during an active call. */
  private boolean isUserOnPhone() {
    PowerManager pm = (PowerManager) getSystemService(POWER_SERVICE);
    KeyguardManager km = (KeyguardManager) getSystemService(KEYGUARD_SERVICE);
    if (pm != null && km != null && pm.isInteractive() && !km.isKeyguardLocked()) {
      return true;
    }
    AudioManager am = (AudioManager) getSystemService(AUDIO_SERVICE);
    if (am != null) {
      int mode = am.getMode();
      return mode == AudioManager.MODE_IN_CALL || mode == AudioManager.MODE_IN_COMMUNICATION;
    }
    return false;
  }
}
