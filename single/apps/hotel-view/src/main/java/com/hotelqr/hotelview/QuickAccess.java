package com.hotelqr.hotelview;

import android.app.KeyguardManager;
import android.hardware.biometrics.BiometricManager;
import android.hardware.biometrics.BiometricPrompt;
import android.os.CancellationSignal;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.function.Consumer;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/** Local access only. The server checks owner role, device and session expiry on every request. */
final class QuickAccess {
  static final int STRONG = BiometricManager.Authenticators.BIOMETRIC_STRONG;
  static final int PIN = BiometricManager.Authenticators.DEVICE_CREDENTIAL;
  private static final String ALIAS = "HotelView.quickAccess.v1";
  final Home host;
  private CancellationSignal pending;

  QuickAccess(Home home) {
    host = home;
  }

  boolean secure() {
    return host.getSystemService(KeyguardManager.class).isDeviceSecure();
  }

  int availability() {
    return host.getSystemService(BiometricManager.class).canAuthenticate(STRONG);
  }

  boolean supported() {
    return secure() && availability() == BiometricManager.BIOMETRIC_SUCCESS;
  }

  boolean enabled() {
    return host.data.pref.contains("bio");
  }

  void cancel() {
    CancellationSignal last = pending;
    pending = null;
    if (last != null) last.cancel();
  }

  void clear() {
    cancel();
    host.data.pref.edit().remove("bio").apply();
    try {
      KeyStore ks = KeyStore.getInstance("AndroidKeyStore");
      ks.load(null);
      ks.deleteEntry(ALIAS);
    } catch (Exception ignored) {
      /* A removed device lock can invalidate the key. */
    }
  }

  private Cipher cipher(boolean enroll) throws Exception {
    Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
    if (enroll) {
      KeyGenerator generator =
          KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
      generator.init(
          new KeyGenParameterSpec.Builder(
                  ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
              .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
              .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
              .setUserAuthenticationRequired(true)
              .setUserAuthenticationParameters(0, KeyProperties.AUTH_BIOMETRIC_STRONG)
              .setInvalidatedByBiometricEnrollment(true)
              .setKeySize(256)
              .build());
      cipher.init(Cipher.ENCRYPT_MODE, generator.generateKey());
    } else {
      KeyStore ks = KeyStore.getInstance("AndroidKeyStore");
      ks.load(null);
      SecretKey key = (SecretKey) ks.getKey(ALIAS, null);
      cipher.init(
          Cipher.DECRYPT_MODE,
          key,
          new GCMParameterSpec(128, Base64.decode(parts()[0], Base64.NO_WRAP)));
    }
    return cipher;
  }

  private String[] parts() {
    return host.data.pref.getString("bio", "").split("\\.");
  }

  void prompt(
      boolean biometric, boolean enroll, Consumer<String> success, Consumer<String> failure) {
    if (pending != null) return;
    if (!secure()) {
      failure.accept("Set a device lock or sign in with your owner account.");
      return;
    }
    if (biometric && !supported()) {
      failure.accept("Biometrics unavailable. Try your device lock.");
      return;
    }
    CancellationSignal signal = new CancellationSignal();
    pending = signal;
    try {
      BiometricPrompt.Builder builder =
          new BiometricPrompt.Builder(host)
              .setTitle(enroll ? "Enable biometric sign-in" : "Unlock Hotel View")
              .setSubtitle(
                  enroll
                      ? "Confirm your identity on this phone."
                      : "Continue to your owner dashboard")
              .setAllowedAuthenticators(biometric ? STRONG : PIN);
      if (biometric)
        builder.setNegativeButton(
            "Cancel",
            host.getMainExecutor(),
            (d, i) -> {
              if (pending == signal) {
                pending = null;
                failure.accept("Biometric verification cancelled.");
              }
            });
      BiometricPrompt prompt = builder.build();
      BiometricPrompt.AuthenticationCallback callback =
          new BiometricPrompt.AuthenticationCallback() {
            public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult result) {
              if (pending != signal || host.isDestroyed() || host.isFinishing()) return;
              pending = null;
              String saved = host.data.read("session");
              if (saved.isEmpty()) {
                host.forget();
                return;
              }
              if (biometric) {
                try {
                  Cipher c = result.getCryptoObject().getCipher();
                  c.updateAAD(host.data.installation().getBytes(StandardCharsets.UTF_8));
                  if (enroll) {
                    String sealed =
                        Base64.encodeToString(c.getIV(), 2)
                            + "."
                            + Base64.encodeToString(
                                c.doFinal(saved.getBytes(StandardCharsets.UTF_8)), 2);
                    if (!host.data.pref.edit().putString("bio", sealed).commit())
                      throw new IllegalStateException();
                  } else if (!saved.equals(
                      new String(
                          c.doFinal(Base64.decode(parts()[1], 2)), StandardCharsets.UTF_8))) {
                    throw new IllegalStateException();
                  }
                } catch (Exception e) {
                  clear();
                  failure.accept("Verify with your device lock and set up biometrics again.");
                  return;
                }
              }
              success.accept(saved);
            }

            public void onAuthenticationError(int code, CharSequence reason) {
              if (pending == signal) {
                pending = null;
                failure.accept(reason.toString());
              }
            }
          };
      if (biometric)
        prompt.authenticate(
            new BiometricPrompt.CryptoObject(cipher(enroll)),
            signal,
            host.getMainExecutor(),
            callback);
      else prompt.authenticate(signal, host.getMainExecutor(), callback);
    } catch (Exception e) {
      pending = null;
      if (biometric) clear();
      failure.accept(
          biometric
              ? "Biometric key unavailable. Use your device lock and enable biometrics again."
              : "Use your owner email and password to continue.");
    }
  }
}
