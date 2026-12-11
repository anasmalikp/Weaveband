package com.pulseband;

import android.app.*;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;

/** Keeps only the native BLE owner alive. No polling loop or wake lock. */
public final class BandConnectionService extends Service {
  private static final String CHANNEL = "band_connection";
  private static final int NOTIFICATION = 2401;
  private static final String STOP = "com.weaveband.STOP_BACKGROUND_CONNECTION";
  static final String WIDGET_REFRESH = "com.weaveband.REFRESH_WIDGET_STEPS";
  private String previousText;
  private boolean available;

  static boolean start(Context context) {
    try {
      Intent intent = new Intent(context, BandConnectionService.class);
      if (Build.VERSION.SDK_INT >= 26) context.startForegroundService(intent);
      else context.startService(intent);
      return true;
    } catch (RuntimeException restricted) {
      android.util.Log.w("PulseBand", "Background service start restricted", restricted);
      return false;
    }
  }

  @Override public void onCreate() {
    super.onCreate();
    if (Build.VERSION.SDK_INT >= 26) {
      NotificationChannel channel = new NotificationChannel(CHANNEL, "Band connection", NotificationManager.IMPORTANCE_LOW);
      channel.setDescription("Background band alerts and active sessions");
      channel.setSound(null, null);
      channel.enableVibration(false);
      channel.setShowBadge(false);
      getSystemService(NotificationManager.class).createNotificationChannel(channel);
    }
    Notification notification = notification("Connecting to your band");
    try {
      if (Build.VERSION.SDK_INT >= 29) startForeground(NOTIFICATION, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE);
      else startForeground(NOTIFICATION, notification);
      available = true;
    } catch (RuntimeException restricted) {
      PulseBandWidget.showRefreshStatus(this, "Open app to check Bluetooth permission");
      stopSelf();
    }
  }

  private Notification notification(String text) {
    PendingIntent open = PendingIntent.getActivity(this, 0,
        new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    PendingIntent stop = PendingIntent.getService(this, 1,
        new Intent(this, BandConnectionService.class).setAction(STOP), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    Notification.Builder builder = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(this, CHANNEL) : new Notification.Builder(this);
    return builder.setSmallIcon(android.R.drawable.stat_sys_data_bluetooth)
        .setContentTitle("Weave Band").setContentText(text).setContentIntent(open)
        .setOngoing(true).setOnlyAlertOnce(true).setCategory(Notification.CATEGORY_SERVICE)
        .setVisibility(Notification.VISIBILITY_PRIVATE)
        .addAction(new Notification.Action.Builder(null, "Pause connection", stop).build()).build();
  }

  void showState(boolean connected, boolean paused, boolean workout, boolean alerts) {
    String text = paused ? "Waiting for your band" : connected
        ? workout ? "Connected · workout active" : alerts ? "Connected · band alerts enabled" : "Connected · completing sync"
        : "Reconnecting to your band";
    if (text.equals(previousText)) return;
    previousText = text;
    getSystemService(NotificationManager.class).notify(NOTIFICATION, notification(text));
  }

  @Override public int onStartCommand(Intent intent, int flags, int startId) {
    if (!available) return START_NOT_STICKY;
    if (intent != null && STOP.equals(intent.getAction())) {
      BandConnectionManager.get(this).stopFromNotification();
      stopSelf();
      return START_NOT_STICKY;
    }
    BandConnectionManager.get(this).serviceStarted(this, intent != null && WIDGET_REFRESH.equals(intent.getAction()));
    // Let Android restore an interrupted alerts session; the manager rechecks stored consent.
    return START_STICKY;
  }

  @Override public void onDestroy() {
    BandConnectionManager.get(this).serviceStopped(this);
    stopForeground(STOP_FOREGROUND_REMOVE);
    super.onDestroy();
  }

  @Override public IBinder onBind(Intent intent) { return null; }
}
