package com.hotelqr.sku;

import android.content.SharedPreferences;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import org.json.*;

final class Api {
  String root = "https://staff.ternopildew.ltd.ng/api/v1/";
  static final String DEVICE = "__Host-hqr_staff_device";
  String token = "", refresh = "", device = "";
  final SharedPreferences prefs;
  final BiometricLogin biometrics;

  Api(SharedPreferences p) {
    this(p, new BiometricLogin(p));
  }

  Api(SharedPreferences p, BiometricLogin biometrics) {
    prefs = p;
    this.biometrics = biometrics;
    device = p.getString("device", "");
  }

  static class Challenge extends Exception {}

  static class Denied extends Exception {
    Denied(String v) {
      super(v);
    }
  }

  JSONObject call(String path, JSONObject body) throws Exception {
    return request(path, body, true, "POST");
  }

  JSONObject save(String path, JSONObject body) throws Exception {
    return request(path, body, true, "PUT");
  }

  private JSONObject request(String path, JSONObject body, boolean retry, String method)
      throws Exception {
    HttpURLConnection con = (HttpURLConnection) new URL(root + path).openConnection();
    try {
      con.setConnectTimeout(10000);
      con.setReadTimeout(
          path.endsWith("/stores")
              ? 75000
              : body != null && "photo".equals(body.optString("action")) ? 60000 : 18000);
      con.setInstanceFollowRedirects(false);
      con.setRequestProperty("X-Sku-Studio", "1");
      con.setRequestProperty(
          "User-Agent", "HotelSKU/" + BuildInfo.VERSION + " Android " + android.os.Build.MODEL);
      if (!token.isEmpty()) con.setRequestProperty("Authorization", "Bearer " + token);
      con.setRequestProperty(
          "Cookie",
          DEVICE
              + "="
              + device
              + (path.startsWith("auth/") ? "; hqr_staff_refresh=" + refresh : ""));
      if (body != null) {
        con.setRequestMethod(method);
        con.setDoOutput(true);
        con.setRequestProperty("Content-Type", "application/json");
        try (OutputStream out = con.getOutputStream()) {
          out.write(body.toString().getBytes(StandardCharsets.UTF_8));
        }
      }
      int status = con.getResponseCode();
      for (String header : con.getHeaderFields().keySet())
        if ("Set-Cookie".equalsIgnoreCase(header)) {
          for (String v : con.getHeaderFields().get(header)) {
            String kv = v.split(";", 2)[0];
            if (kv.startsWith(DEVICE + "=")) {
              device = kv.substring(DEVICE.length() + 1);
              prefs.edit().putString("device", device).apply();
            }
            if (kv.startsWith("hqr_staff_refresh=")) refresh = kv.substring(kv.indexOf('=') + 1);
          }
        }
      if (status == 401 && retry && !refresh.isEmpty() && !path.startsWith("auth/")) {
        request("auth/refresh", new JSONObject(), false, "POST");
        return request(path, body, false, method);
      }
      InputStream in = status >= 400 ? con.getErrorStream() : con.getInputStream();
      StringBuilder b = new StringBuilder();
      if (in != null)
        try (BufferedReader reader =
            new BufferedReader(new InputStreamReader(in, StandardCharsets.UTF_8))) {
          String l;
          while ((l = reader.readLine()) != null) b.append(l);
        }
      JSONObject res;
      try {
        res = new JSONObject(b.length() == 0 ? "{}" : b.toString());
      } catch (JSONException e) {
        throw new IOException("Check network connection.");
      }
      if (status < 200 || status >= 300) {
        JSONObject err = res.optJSONObject("error");
        String msg =
            (err == null ? res : err).optString("message", "Request declined (" + status + ")");
        if (path.equals("auth/login")
            && status == 401
            && err != null
            && "MFA_REQUIRED".equals(err.optString("code"))
            && !body.has("mfaCode")) throw new Challenge();
        if (status == 401 || status == 403 && (body == null || path.equals("auth/refresh")))
          throw new Denied(msg);
        throw new Exception(msg);
      }
      if (path.equals("auth/refresh")) biometrics.rotated(refresh);
      if (res.has("accessToken")) token = res.getString("accessToken");
      return res;
    } finally {
      con.disconnect();
    }
  }
}
