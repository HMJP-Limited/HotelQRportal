package com.hotelqr.hotelview;

import android.app.*;
import android.app.job.*;
import android.content.*;
import java.time.*;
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
    if (!enable) c.getSystemService(NotificationManager.class).cancelAll();
    if (enable)
      jobs.schedule(
          new JobInfo.Builder(42, new ComponentName(c, Watch.class))
              .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
              .setPeriodic(15 * 60 * 1000)
              .build());
  }

  static boolean silent(int hour, int start, int end) {
    return start > end ? hour >= start || hour < end : hour >= start && hour < end;
  }

  static void remind(
      Context c, NotificationManager m, Data d, String key, String date, int id, String message) {
    if (!d.pref.getBoolean(key, false) || date.equals(d.pref.getString(key + "Sent", ""))) return;
    m.createNotificationChannel(
        new NotificationChannel(
            "briefing", "Owner briefings", NotificationManager.IMPORTANCE_DEFAULT));
    m.notify(
        id,
        new Notification.Builder(c, "briefing")
            .setSmallIcon(R.drawable.mark)
            .setContentTitle("Hotel View")
            .setContentText(message)
            .setVisibility(Notification.VISIBILITY_PRIVATE)
            .setContentIntent(
                PendingIntent.getActivity(
                    c,
                    id,
                    new Intent(c, Home.class).putExtra("briefing", true).putExtra("review", key),
                    PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT))
            .setAutoCancel(true)
            .build());
    d.pref.edit().putString(key + "Sent", date).apply();
  }

  static void show(Context c, Data d, JSONObject model) {
    if (!d.pref.getBoolean("notify", false)) return;
    ZonedDateTime local = ZonedDateTime.now(ZoneId.of(model.optString("zone", "UTC")));
    int h = local.getHour();
    if (d.pref.getBoolean("quiet", true)
        && silent(h, d.pref.getInt("quietStart", 22), d.pref.getInt("quietEnd", 7))) return;
    JSONArray alerts = model.optJSONArray("alerts");
    String report = null;
    boolean inbox = false;
    int n = 0;
    StringBuilder ids = new StringBuilder(model.optString("name"));
    for (int i = 0; i < alerts.length(); i++) {
      JSONObject item = alerts.optJSONObject(i);
      if (item.optBoolean("read")
          || d.pref.getBoolean("critical", false) && !item.optBoolean("critical")) continue;
      String target = item.optString("target");
      if (!d.pref.getBoolean("alert." + target, true)
          || item.optInt("count") < d.pref.getInt("threshold." + target, 1)) continue;
      if ("inbox".equals(target)) {
        inbox = true;
        if (item.optInt("count") == 1) report = item.optString("runId");
      }
      n++;
      ids.append(item.optString("event"));
    }
    NotificationManager m = c.getSystemService(NotificationManager.class);
    if (!m.areNotificationsEnabled()) return;
    if (!d.pref.getBoolean("critical", false)) {
      String day = local.toLocalDate().toString();
      int morning = d.pref.getInt("morningTime", 7), evening = d.pref.getInt("eveningTime", 20);
      if (h >= morning && h < morning + 4) {
        remind(c, m, d, "morning", day, 44, "Your morning briefing is ready.");
        if (local.getDayOfWeek() == DayOfWeek.MONDAY)
          remind(c, m, d, "weekly", day, 46, "Review the previous week in Hotel View.");
      }
      if (h >= evening)
        remind(c, m, d, "evening", day, 45, "Review today’s trading and unresolved exceptions.");
    }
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
            new Intent(c, Home.class).putExtra("alerts", true).putExtra("report", report),
            PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    m.notify(
        42,
        new Notification.Builder(c, "owner")
            .setSmallIcon(R.drawable.mark)
            .setContentTitle("Hotel View")
            .setContentText(
                inbox
                    ? "Report inbox updated. Unlock to review."
                    : "New items need your attention. Unlock to review.")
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
