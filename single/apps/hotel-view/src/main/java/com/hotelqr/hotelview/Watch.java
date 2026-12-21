package com.hotelqr.hotelview;

import android.app.*;
import android.app.job.*;
import android.content.*;
import java.util.Calendar;
import org.json.*;

public class Watch extends JobService {
  static void once(Context c) {
    c.getSystemService(JobScheduler.class)
        .schedule(
            new JobInfo.Builder(43, new ComponentName(c, Watch.class))
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                .setOverrideDeadline(3000)
                .build());
  }

  static void schedule(Context c, boolean enable) {
    JobScheduler jobs = c.getSystemService(JobScheduler.class);
    jobs.cancel(42);
    jobs.cancel(43);
    if (enable)
      jobs.schedule(
          new JobInfo.Builder(42, new ComponentName(c, Watch.class))
              .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
              .setPeriodic(15 * 60 * 1000)
              .build());
  }

  static void show(Context c, Data d, JSONObject model) {
    if (!d.pref.getBoolean("notify", false)) return;
    int h = Calendar.getInstance().get(Calendar.HOUR_OF_DAY);
    if (d.pref.getBoolean("quiet", true) && (h >= 22 || h < 7)) return;
    JSONArray alerts = model.optJSONArray("alerts");
    int n = 0;
    StringBuilder ids = new StringBuilder(model.optString("name"));
    for (int i = 0; i < alerts.length(); i++) {
      JSONObject item = alerts.optJSONObject(i);
      if (item.optBoolean("read")
          || d.pref.getBoolean("critical", false) && !item.optBoolean("critical")) continue;
      n++;
      ids.append(item.optString("event"));
    }
    NotificationManager m = c.getSystemService(NotificationManager.class);
    if (n == 0) {
      m.cancel(42);
      d.pref.edit().remove("sent").apply();
      return;
    }
    String key = Integer.toHexString(ids.toString().hashCode());
    if (key.equals(d.pref.getString("sent", "")) || !m.areNotificationsEnabled()) return;
    m.createNotificationChannel(
        new NotificationChannel("owner", "Hotel View alerts", NotificationManager.IMPORTANCE_HIGH));
    PendingIntent open =
        PendingIntent.getActivity(
            c,
            42,
            new Intent(c, Home.class).putExtra("alerts", true),
            PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    m.notify(
        42,
        new Notification.Builder(c, "owner")
            .setSmallIcon(android.R.drawable.ic_dialog_info)
            .setContentTitle("Hotel View")
            .setContentText("New items need your attention. Unlock to review.")
            .setVisibility(Notification.VISIBILITY_PRIVATE)
            .setContentIntent(open)
            .setAutoCancel(true)
            .build());
    d.pref.edit().putString("sent", key).apply();
  }

  public boolean onStartJob(JobParameters p) {
    new Thread(
            () -> {
              Data d = new Data(this);
              String token = d.read("session"), property = d.read("hotel");
              try {
                if (d.pref.getBoolean("notify", false) && !token.isEmpty() && !property.isEmpty()) {
                  JSONObject m = Data.ask(property + "/summary", token, null, false);
                  if (token.equals(d.read("session")) && property.equals(d.read("hotel")))
                    show(this, d, m);
                  ((OwnerApp) getApplication()).register(d);
                }
              } catch (Exception ignored) {
                /* Retry on next scheduled check without extending the session. */
              } finally {
                jobFinished(p, false);
              }
            })
        .start();
    return true;
  }

  public boolean onStopJob(JobParameters p) {
    return false;
  }
}
