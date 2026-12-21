package com.hotelqr.hotelview;

import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.os.Handler;
import android.os.SystemClock;
import java.io.IOException;
import org.json.JSONArray;
import org.json.JSONObject;

/** A single foreground read at a time. Only idempotent reads can be scheduled here. */
final class LiveUpdates {
  private final Home host;
  private final Handler main;
  private int failures;
  private Runnable next;
  private boolean waiting, registered;
  private long earliest;
  private String lastReport = "";
  private final ConnectivityManager.NetworkCallback network =
      new ConnectivityManager.NetworkCallback() {
        @Override
        public void onCapabilitiesChanged(Network n, NetworkCapabilities c) {
          if (waiting
              && c.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)
              && SystemClock.elapsedRealtime() >= earliest) {
            main.removeCallbacks(dispatch);
            main.postDelayed(dispatch, 350);
          }
        }
      };

  LiveUpdates(Home host, Handler main) {
    this.host = host;
    this.main = main;
  }

  void start() {
    if (registered) return;
    try {
      host.getSystemService(ConnectivityManager.class)
          .registerDefaultNetworkCallback(network, main);
      registered = true;
    } catch (RuntimeException ignored) {
      /* Timed checks also work on restricted devices. */
    }
  }

  void stop() {
    clear();
    if (registered) {
      host.getSystemService(ConnectivityManager.class).unregisterNetworkCallback(network);
      registered = false;
    }
  }

  void clear() {
    main.removeCallbacks(dispatch);
    next = null;
    waiting = false;
    failures = 0;
    lastReport = "";
  }

  boolean reconnecting() {
    return failures > 0;
  }

  boolean pending() {
    return next != null;
  }

  private final Runnable dispatch = this::perform;

  private void perform() {
    if (next == null || host.locked || !host.active || host.token.isEmpty()) return;
    if (host.idle()) {
      host.lock();
      return;
    }
    if (host.loading || (host.current != null && host.current.isShowing())) {
      main.postDelayed(dispatch, 1500);
      return;
    }
    Runnable action = next;
    next = null;
    waiting = false;
    action.run();
  }

  static boolean temporary(Exception e) {
    if (e instanceof Data.Failure) {
      int code = ((Data.Failure) e).status;
      return code == 408 || code == 429 || code >= 500;
    }
    return e instanceof IOException && !(e instanceof javax.net.ssl.SSLException);
  }

  static long delay(int attempt, boolean limited) {
    return limited ? 60000L : Math.min(60000L, 4000L << Math.min(4, attempt));
  }

  void lost(Runnable read, Exception e) {
    main.removeCallbacks(dispatch);
    boolean limited = e instanceof Data.Failure && ((Data.Failure) e).status == 429;
    long wait = delay(failures++, limited);
    earliest = SystemClock.elapsedRealtime() + (limited ? wait : 1000L);
    next = read;
    waiting = true;
    main.postDelayed(dispatch, wait);
  }

  void online() {
    failures = 0;
    waiting = false;
    next = null;
    main.removeCallbacks(dispatch);
  }

  // Only poll while a visible report is still being prepared.
  boolean reports(JSONObject result, Runnable read) {
    String value = result.toString();
    boolean changed = !lastReport.equals(value);
    lastReport = value;
    JSONArray rows = result.optJSONArray("rows");
    for (int i = 0; rows != null && i < rows.length(); i++) {
      String note = rows.optJSONObject(i).optString("note");
      if (note.endsWith(" · queued") || note.endsWith(" · processing")) {
        next = read;
        main.postDelayed(dispatch, 8000);
        break;
      }
    }
    return changed;
  }

  static boolean sameDashboard(JSONObject old, JSONObject incoming) {
    if (old == null) return false;
    // The API emits a new observation time even if every figure is unchanged.
    return withoutTime(old).equals(withoutTime(incoming));
  }

  private static String withoutTime(JSONObject source) {
    JSONObject copy = new JSONObject();
    try {
      java.util.Iterator<String> keys = source.keys();
      while (keys.hasNext()) {
        String key = keys.next();
        if (!key.equals("at")) copy.put(key, source.get(key));
      }
    } catch (org.json.JSONException e) {
      throw new IllegalStateException(e);
    }
    return copy.toString();
  }
}
