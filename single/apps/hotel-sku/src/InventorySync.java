package com.hotelqr.sku;

import static com.hotelqr.sku.Main.*;

import android.app.job.*;
import android.content.*;
import android.util.Base64;
import java.nio.charset.StandardCharsets;
import javax.crypto.*;
import javax.crypto.spec.GCMParameterSpec;
import org.json.*;

/**
 * A queued request may use only its original short-lived access token. Never unlock biometrics or
 * rotate a staff session here.
 */
public final class InventorySync extends JobService {
  static final int JOB = 21221;
  static final String AUTH = "inventory.sync.session", RECEIVED = "stock-resolved.";
  volatile boolean stopped;

  static String read(SharedPreferences prefs, String key) throws Exception {
    String[] parts = prefs.getString(key, "").split("[.]");
    if (parts.length != 3 || !"v1".equals(parts[0])) throw new IllegalStateException();
    Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
    cipher.init(
        Cipher.DECRYPT_MODE,
        Vault.deviceKey(),
        new GCMParameterSpec(128, Base64.decode(parts[1], 2)));
    cipher.updateAAD(key.getBytes(StandardCharsets.UTF_8));
    return new String(cipher.doFinal(Base64.decode(parts[2], 2)), StandardCharsets.UTF_8);
  }

  static void cancel(Main a) {
    a.prefs.edit().remove(AUTH).apply();
    JobScheduler service = a.getSystemService(JobScheduler.class);
    if (service != null) service.cancel(JOB);
  }

  static void schedule(Main a) {
    if (a.scope.isEmpty()
        || a.api.token.isEmpty()
        || !a.settings.optBoolean("offline")
        || !a.api.root.equals("https://staff.ternopildew.ltd.ng/api/v1/")) return;
    JSONObject session =
        obj(
            "scope",
            a.scope,
            "property",
            a.property,
            "token",
            a.api.token,
            "until",
            System.currentTimeMillis() + 900000);
    if (!Vault.write(a, AUTH, session.toString())) return;
    try {
      JobScheduler service = a.getSystemService(JobScheduler.class);
      if (service != null
          && service.schedule(
                  new JobInfo.Builder(JOB, new ComponentName(a, InventorySync.class))
                      .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                      .setMinimumLatency(3000)
                      .setBackoffCriteria(30000, JobInfo.BACKOFF_POLICY_EXPONENTIAL)
                      .build())
              == JobScheduler.RESULT_SUCCESS) return;
    } catch (RuntimeException ignored) {
    }
    a.prefs.edit().remove(AUTH).apply();
    a.toast("Keep the app open to retry.");
  }

  @Override
  public boolean onStartJob(JobParameters job) {
    stopped = false;
    new Thread(
            () -> {
              SharedPreferences prefs = getSharedPreferences("hotel-sku", 0);
              String guard = prefs.getString(AUTH, "");
              boolean again = false;
              try {
                JSONObject auth = new JSONObject(read(prefs, AUTH));
                String queue = "store-drafts:" + val(auth, "scope");
                JSONObject drafts = new JSONObject(read(prefs, queue));
                Api client = new Api(prefs);
                client.token = val(auth, "token");
                for (java.util.Iterator<String> it = drafts.keys(); it.hasNext(); ) {
                  String key = it.next();
                  if (stopped
                      || !guard.equals(prefs.getString(AUTH, ""))
                      || System.currentTimeMillis() >= auth.getLong("until")) break;
                  JSONObject entry = drafts.optJSONObject(key);
                  if (entry == null || !Stores.eligible(entry) || prefs.contains(RECEIVED + key))
                    continue;
                  JSONObject body = entry.getJSONObject("body");
                  if (!key.equals(val(body, "request"))) continue;
                  try {
                    client.call("staff/sku/" + val(auth, "property") + "/stores", body);
                    prefs.edit().putBoolean(RECEIVED + key, true).apply();
                  } catch (Api.Denied e) {
                    break;
                  } catch (java.io.IOException e) {
                    again = true;
                    break;
                  } catch (Exception e) {
                    prefs.edit().putBoolean(RECEIVED + key, false).apply();
                  }
                }
              } catch (Exception ignored) {
                /* Preserve encrypted requests for signed-in review. */
              } finally {
                if (!stopped) {
                  if (!again && guard.equals(prefs.getString(AUTH, "")))
                    prefs.edit().remove(AUTH).apply();
                  jobFinished(job, again);
                }
              }
            },
            "inventory-sync")
        .start();
    return true;
  }

  @Override
  public boolean onStopJob(JobParameters job) {
    stopped = true;
    return true;
  }
}
