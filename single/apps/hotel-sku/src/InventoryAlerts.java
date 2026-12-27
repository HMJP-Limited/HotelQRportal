package com.hotelqr.sku;

import static com.hotelqr.sku.Main.*;

import android.app.*;
import android.content.*;
import com.google.android.gms.tasks.Tasks;
import com.google.firebase.*;
import com.google.firebase.messaging.*;
import java.util.UUID;
import java.util.concurrent.TimeUnit;

public final class InventoryAlerts extends FirebaseMessagingService {
  static final int ID = 18019;
  static final String CHANNEL = "inventory",
      ACTIVE = "inventoryAlerts",
      REGISTERED = "registeredScope";

  static synchronized boolean init(Context c) {
    if (PushConfig.id.isEmpty()) return false;
    if (FirebaseApp.getApps(c).isEmpty())
      FirebaseApp.initializeApp(
          c,
          new FirebaseOptions.Builder()
              .setApplicationId(PushConfig.id)
              .setApiKey(PushConfig.key)
              .setProjectId(PushConfig.project)
              .setGcmSenderId(PushConfig.sender)
              .build());
    return true;
  }

  public static final class Startup extends Application {
    public void onCreate() {
      super.onCreate();
      if (getSharedPreferences("hotel-sku", 0).getBoolean(ACTIVE, false)) {
        try {
          init(this);
        } catch (RuntimeException ignored) {
        }
      }
    }
  }

  static void clear(Main a) {
    a.prefs.edit().remove(ACTIVE).remove(REGISTERED).apply();
    a.getSystemService(NotificationManager.class).cancel(ID);
  }

  static void controls(Main a, String path) {
    if (PushConfig.id.isEmpty()) return;
    boolean enabled =
        a.prefs.getBoolean(ACTIVE, false) && a.scope.equals(a.prefs.getString(REGISTERED, ""));
    a.secondary(
        enabled ? "Disable inventory notifications" : "Enable inventory notifications",
        () -> {
          if (!enabled
              && android.os.Build.VERSION.SDK_INT >= 33
              && a.checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) != 0) {
            a.requestPermissions(
                new String[] {android.Manifest.permission.POST_NOTIFICATIONS}, 1801);
            a.toast("Allow notifications and tap Enable again.");
            return;
          }
          a.job(
              () -> {
                String token = "";
                if (!enabled) {
                  if (!init(a)) throw new Exception("Firebase unavailable");
                  token =
                      Tasks.await(FirebaseMessaging.getInstance().getToken(), 15, TimeUnit.SECONDS);
                }
                return a.api.call(
                    path,
                    obj(
                        "request",
                        UUID.randomUUID().toString(),
                        "action",
                        "Device",
                        "values",
                        obj("token", token)));
              },
              result -> {
                if (enabled) clear(a);
                else a.prefs.edit().putBoolean(ACTIVE, true).putString(REGISTERED, a.scope).apply();
                a.toast("Inventory notifications " + val(result, "state"));
                a.home();
              },
              null);
        });
  }

  @Override
  public void onNewToken(String token) {
    // A new installation token must be enrolled under a valid staff session.
    getSharedPreferences("hotel-sku", 0).edit().remove(ACTIVE).apply();
  }

  @Override
  public void onMessageReceived(RemoteMessage m) {
    if (!"inventory".equals(m.getData().get("event"))
        || !getSharedPreferences("hotel-sku", 0).getBoolean(ACTIVE, false)) return;
    NotificationManager service = getSystemService(NotificationManager.class);
    if (!service.areNotificationsEnabled()) return;
    service.createNotificationChannel(
        new NotificationChannel(
            CHANNEL, "Store & Inventory", NotificationManager.IMPORTANCE_DEFAULT));
    PendingIntent open =
        PendingIntent.getActivity(
            this,
            ID,
            new Intent(this, Main.class)
                .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP),
            PendingIntent.FLAG_IMMUTABLE);
    try {
      service.notify(
          ID,
          new Notification.Builder(this, CHANNEL)
              .setSmallIcon(android.R.drawable.ic_popup_sync)
              .setContentTitle("Hotel SKU")
              .setContentText("Open Store & Inventory to review your updates.")
              .setVisibility(Notification.VISIBILITY_PRIVATE)
              .setContentIntent(open)
              .setAutoCancel(true)
              .build());
    } catch (SecurityException ignored) {
    }
  }
}
