package com.hotelqr.hotelview;

import android.app.PendingIntent;
import android.appwidget.*;
import android.content.*;
import android.widget.RemoteViews;

/** Launcher surfaces can be seen without unlocking the app. Never render owner data here. */
public final class OwnerWidget extends AppWidgetProvider {
  public void onUpdate(Context c, AppWidgetManager manager, int[] ids) {
    RemoteViews views = new RemoteViews(c.getPackageName(), R.layout.owner_widget);
    for (boolean alerts : new boolean[] {true, false}) {
      Intent i =
          new Intent(c, Home.class)
              .putExtra(alerts ? "alerts" : "briefing", true)
              .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
      views.setOnClickPendingIntent(
          alerts ? R.id.review : R.id.briefing,
          PendingIntent.getActivity(
              c,
              alerts ? 51 : 52,
              i,
              PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));
    }
    manager.updateAppWidget(ids, views);
  }
}
