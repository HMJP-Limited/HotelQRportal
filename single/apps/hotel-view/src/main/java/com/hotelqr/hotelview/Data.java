package com.hotelqr.hotelview;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.UUID;
import javax.crypto.*;
import javax.crypto.spec.GCMParameterSpec;
import org.json.*;

final class Data {
  final SharedPreferences pref;
  static final String KEY = "HotelView.v1";

  Data(Context context) {
    pref = context.getSharedPreferences("view", 0);
  }

  static JSONObject obj(Object... fields) {
    JSONObject o = new JSONObject();
    try {
      for (int i = 0; i < fields.length; i += 2) o.put((String) fields[i], fields[i + 1]);
    } catch (JSONException e) {
      throw new IllegalArgumentException(e);
    }
    return o;
  }

  String installation() {
    String id = pref.getString("installation", null);
    if (id == null) {
      id = UUID.randomUUID().toString();
      pref.edit().putString("installation", id).commit();
    }
    return id;
  }

  static synchronized SecretKey key() throws Exception {
    KeyStore ks = KeyStore.getInstance("AndroidKeyStore");
    ks.load(null);
    if (ks.containsAlias(KEY)) return (SecretKey) ks.getKey(KEY, null);
    KeyGenerator gen = KeyGenerator.getInstance("AES", "AndroidKeyStore");
    gen.init(
        new KeyGenParameterSpec.Builder(
                KEY, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes("GCM")
            .setEncryptionPaddings("NoPadding")
            .setKeySize(256)
            .build());
    return gen.generateKey();
  }

  void save(String name, String value) throws Exception {
    Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
    c.init(Cipher.ENCRYPT_MODE, key());
    c.updateAAD(name.getBytes(StandardCharsets.UTF_8));
    String enc =
        Base64.encodeToString(c.getIV(), 2)
            + "."
            + Base64.encodeToString(c.doFinal(value.getBytes(StandardCharsets.UTF_8)), 2);
    if (!pref.edit().putString(name, enc).commit())
      throw new IOException("Secure storage unavailable.");
  }

  String read(String name) {
    try {
      String[] parts = pref.getString(name, "").split("\\.");
      if (parts.length != 2) return "";
      Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
      c.init(Cipher.DECRYPT_MODE, key(), new GCMParameterSpec(128, Base64.decode(parts[0], 2)));
      c.updateAAD(name.getBytes(StandardCharsets.UTF_8));
      return new String(c.doFinal(Base64.decode(parts[1], 2)), StandardCharsets.UTF_8);
    } catch (Exception invalid) {
      return "";
    }
  }

  void clear() {
    pref.edit().clear().putString("installation", installation()).commit();
  }

  static final class Failure extends IOException {
    int status;

    Failure(int status, String message) {
      super(message);
      this.status = status;
    }
  }

  static String enc(String s) {
    return android.net.Uri.encode(s);
  }

  static byte[] get(String path, String token, JSONObject post, boolean active) throws Exception {
    return transfer(path, token, post, active, null);
  }

  interface Sink {
    void receive(InputStream input) throws Exception;
  }

  static byte[] transfer(String path, String token, JSONObject post, boolean active, Sink sink)
      throws Exception {
    HttpURLConnection h = (HttpURLConnection) new URL(Endpoint.ROOT + path).openConnection();
    h.setInstanceFollowRedirects(false);
    h.setUseCaches(false);
    h.setConnectTimeout(12000);
    h.setReadTimeout(30000);
    if (!token.isEmpty()) h.setRequestProperty("Authorization", "Bearer " + token);
    if (active) h.setRequestProperty("X-View-Activity", "1");
    try {
      if (post != null) {
        h.setRequestMethod("POST");
        h.setDoOutput(true);
        h.setRequestProperty("Content-Type", "application/json");
        byte[] payload = post.toString().getBytes(StandardCharsets.UTF_8);
        // Streaming a fixed payload keeps the transport from transparently replaying POSTs.
        h.setFixedLengthStreamingMode(payload.length);
        try (OutputStream stream = h.getOutputStream()) {
          stream.write(payload);
        }
      }
      int status = h.getResponseCode();
      boolean success = status >= 200 && status < 300;
      try (InputStream in = success ? h.getInputStream() : h.getErrorStream();
          ByteArrayOutputStream out = new ByteArrayOutputStream()) {
        if (success && sink != null) {
          sink.receive(in);
          return null;
        }
        byte[] chunk = new byte[8192];
        int n;
        while (in != null && (n = in.read(chunk)) > 0) {
          if (out.size() + n > 32 * 1024 * 1024)
            throw new IOException("Use QR Admin for files larger than 32 MB.");
          out.write(chunk, 0, n);
        }
        if (!success) {
          String msg = "Unable to complete request (" + status + ").";
          try {
            msg = new JSONObject(out.toString("UTF-8")).getJSONObject("error").getString("message");
          } catch (Exception ignored) {
          }
          throw new Failure(status, msg);
        }
        return out.toByteArray();
      }
    } finally {
      h.disconnect();
    }
  }

  static JSONObject ask(String path, String token, JSONObject body, boolean active)
      throws Exception {
    return new JSONObject(new String(get(path, token, body, active), StandardCharsets.UTF_8));
  }
}
