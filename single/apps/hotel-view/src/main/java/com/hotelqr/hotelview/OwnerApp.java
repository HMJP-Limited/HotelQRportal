package com.hotelqr.hotelview;

import android.app.Application;
import com.google.android.gms.tasks.Tasks;
import com.google.firebase.FirebaseApp;
import com.google.firebase.FirebaseOptions;
import com.google.firebase.messaging.FirebaseMessaging;
import java.util.concurrent.TimeUnit;
import org.json.JSONObject;

public class OwnerApp extends Application {
  public void onCreate() {
    super.onCreate();
    Data d = new Data(this);
    if (d.pref.getBoolean("notify", false)) {
      try {
        initialize(new JSONObject(d.read("firebase")));
      } catch (Exception ignored) {
      }
    }
  }

  private synchronized void initialize(JSONObject c) throws Exception {
    String app = c.getString("appId");
    if (!FirebaseApp.getApps(this).isEmpty()) {
      if (app.equals(FirebaseApp.getInstance().getOptions().getApplicationId())) return;
      FirebaseApp.getInstance().delete();
    }
    FirebaseOptions options =
        new FirebaseOptions.Builder()
            .setApplicationId(app)
            .setProjectId(c.getString("projectId"))
            .setGcmSenderId(c.getString("senderId"))
            .setApiKey(c.getString("apiKey"))
            .build();
    FirebaseApp.initializeApp(this, options);
  }

  synchronized void register(Data d) {
    String token = d.read("session"), p = d.read("hotel");
    if (token.isEmpty() || p.isEmpty()) return;
    boolean enable = d.pref.getBoolean("notify", false);
    try {
      String id = null;
      if (enable) {
        JSONObject config = Data.ask(p + "/firebase", token, null, false).optJSONObject("config");
        if (config != null) {
          initialize(config);
          d.save("firebase", config.toString());
          id = Tasks.await(FirebaseMessaging.getInstance().getToken(), 18, TimeUnit.SECONDS);
        }
      }
      if (!token.equals(d.read("session"))
          || !p.equals(d.read("hotel"))
          || enable != d.pref.getBoolean("notify", false)) return;
      Data.ask(
          p + "/notifications", token, Data.obj("token", id == null ? JSONObject.NULL : id), false);
      d.pref.edit().putBoolean("direct", id != null).apply();
    } catch (Exception ignored) {
      d.pref.edit().putBoolean("direct", false).apply();
    }
  }
}
