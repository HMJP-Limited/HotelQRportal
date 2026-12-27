package com.hotelqr.sku;

import android.security.keystore.*;
import android.util.Base64;
import java.nio.charset.StandardCharsets;
import java.security.*;
import javax.crypto.*;
import javax.crypto.spec.GCMParameterSpec;

final class Vault {
  private static final String NAME = "sku.local.v1";

  interface Keys {
    SecretKey get() throws Exception;
  }

  static synchronized SecretKey deviceKey() throws Exception {
    KeyStore store = KeyStore.getInstance("AndroidKeyStore");
    store.load(null);
    if (store.containsAlias(NAME)) return (SecretKey) store.getKey(NAME, null);
    KeyGenerator generator = KeyGenerator.getInstance("AES", "AndroidKeyStore");
    generator.init(
        new KeyGenParameterSpec.Builder(
                NAME, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .build());
    return generator.generateKey();
  }

  static boolean write(Main a, String key, String value) {
    try {
      Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
      cipher.init(Cipher.ENCRYPT_MODE, a.keys.get());
      cipher.updateAAD(key.getBytes(StandardCharsets.UTF_8));
      String encrypted =
          "v1."
              + Base64.encodeToString(cipher.getIV(), 2)
              + "."
              + Base64.encodeToString(cipher.doFinal(value.getBytes(StandardCharsets.UTF_8)), 2);
      a.prefs.edit().putString(key, encrypted).apply();
      return true;
    } catch (Exception e) {
      a.toast("Secure storage unavailable. Keep the app open and retry.");
      return false;
    }
  }

  static String read(Main a, String key, String empty) {
    String text = a.prefs.getString(key, null);
    if (text == null) return empty;
    if (!text.startsWith("v1.")) {
      write(a, key, text);
      return text;
    }
    try {
      String[] parts = text.split("[.]");
      Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
      cipher.init(
          Cipher.DECRYPT_MODE, a.keys.get(), new GCMParameterSpec(128, Base64.decode(parts[1], 2)));
      cipher.updateAAD(key.getBytes(StandardCharsets.UTF_8));
      return new String(cipher.doFinal(Base64.decode(parts[2], 2)), StandardCharsets.UTF_8);
    } catch (Exception e) {
      a.toast("Cannot read local drafts on this device.");
      return empty;
    }
  }
}
