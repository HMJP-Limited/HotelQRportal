package com.hotelqr.sku;

import android.app.*;
import android.app.job.*;
import android.content.*;
import android.os.Build;

/** A one-shot offline reminder. No hotel data, credentials or writes in background jobs. */
public final class QueueReminder extends JobService {
  static final int JOB = 16008;
  static final String CHANNEL = "sku-work";

  static boolean enabled(Main a) {
    return a.prefs.getBoolean("remind." + a.scope, false);
  }

  static void cancel(Context context) {
    JobScheduler scheduler = context.getSystemService(JobScheduler.class);
    if (scheduler != null) scheduler.cancel(JOB);
    NotificationManager manager = context.getSystemService(NotificationManager.class);
    if (manager != null) manager.cancel(JOB);
  }

  static void controls(Main a) {
    boolean on = enabled(a);
    a.secondary(
        on ? "Turn off queue reminder" : "Remind me about offline scans",
        () -> {
          if (!on
              && Build.VERSION.SDK_INT >= 33
              && a.checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) != 0) {
            a.requestPermissions(
                new String[] {android.Manifest.permission.POST_NOTIFICATIONS}, 810);
            return;
          }
          a.prefs.edit().putBoolean("remind." + a.scope, !on).apply();
          if (on) cancel(a);
          else schedule(a);
          a.device();
        });
    a.note(
        "Optional reminder after 15 minutes away with unsent scans or store drafts. Reopen Hotel"
            + " SKU to sync securely.");
  }

  static void schedule(Main a) {
    if (!enabled(a)
        || a.user == null
        || !a.settings.optBoolean("offline")
        || (a.pending().length() == 0
            && (!a.access.optBoolean("stock") || new Stores(a).drafts().length() == 0))) return;
    try {
      JobScheduler scheduler = a.getSystemService(JobScheduler.class);
      if (scheduler != null)
        scheduler.schedule(
            new JobInfo.Builder(JOB, new ComponentName(a, QueueReminder.class))
                .setMinimumLatency(900000)
                .build());
    } catch (IllegalStateException | SecurityException ignored) {
    }
  }

  public boolean onStartJob(JobParameters params) {
    NotificationManager m = getSystemService(NotificationManager.class);
    if (m == null || !m.areNotificationsEnabled()) return false;
    m.createNotificationChannel(
        new NotificationChannel(CHANNEL, "Offline scans", NotificationManager.IMPORTANCE_DEFAULT));
    PendingIntent open =
        PendingIntent.getActivity(
            this,
            0,
            new Intent(this, Main.class)
                .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP),
            PendingIntent.FLAG_IMMUTABLE);
    try {
      m.notify(
          JOB,
          new Notification.Builder(this, CHANNEL)
              .setSmallIcon(android.R.drawable.ic_popup_sync)
              .setContentTitle("Hotel SKU")
              .setContentText("Check unsent scans or store drafts.")
              .setVisibility(Notification.VISIBILITY_PRIVATE)
              .setContentIntent(open)
              .setAutoCancel(true)
              .build());
    } catch (SecurityException ignored) {
    }
    return false;
  }

  public boolean onStopJob(JobParameters params) {
    return false;
  }
}
