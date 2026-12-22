package com.hotelqr.sku;

import android.app.Activity;
import android.content.SharedPreferences;
import android.hardware.biometrics.BiometricManager;
import android.hardware.biometrics.BiometricPrompt;
import android.os.CancellationSignal;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import java.nio.charset.StandardCharsets;
import java.security.*;
import java.security.spec.MGF1ParameterSpec;
import java.util.function.Consumer;
import javax.crypto.Cipher;
import javax.crypto.spec.OAEPParameterSpec;
import javax.crypto.spec.PSource;

// Only the public key is used during background token rotation. Each decryption requires
// a fresh strong biometric through Android Keystore, including the initial opt-in.
class BiometricLogin {
  private static final String NAME = "hotel-sku.session.v1";
  private static final int STRONG = BiometricManager.Authenticators.BIOMETRIC_STRONG;
  private static final OAEPParameterSpec OAEP =
      new OAEPParameterSpec("SHA-256", "MGF1", MGF1ParameterSpec.SHA1, PSource.PSpecified.DEFAULT);
  private final SharedPreferences prefs;
  private CancellationSignal pending;

  BiometricLogin(SharedPreferences p) {
    prefs = p;
  }

  boolean enabled() {
    return prefs.contains(NAME);
  }

  boolean available(Activity a) {
    BiometricManager manager = a.getSystemService(BiometricManager.class);
    return manager != null && manager.canAuthenticate(STRONG) == BiometricManager.BIOMETRIC_SUCCESS;
  }

  private KeyStore keys() throws Exception {
    KeyStore keys = KeyStore.getInstance("AndroidKeyStore");
    keys.load(null);
    return keys;
  }

  private static Cipher cipher() throws Exception {
    return Cipher.getInstance("RSA/ECB/OAEPWithSHA-256AndMGF1Padding");
  }

  private String seal(String token) throws Exception {
    Cipher c = cipher();
    c.init(Cipher.ENCRYPT_MODE, publicKey(), OAEP);
    return Base64.encodeToString(c.doFinal(token.getBytes(StandardCharsets.UTF_8)), Base64.NO_WRAP);
  }

  private void save(String sealed) throws Exception {
    if (!prefs.edit().putString(NAME, sealed).commit()) throw new GeneralSecurityException();
  }

  synchronized void rotated(String token) {
    if (!enabled()) return;
    try {
      if (token.isEmpty()) throw new GeneralSecurityException();
      save(seal(token));
    } catch (Exception e) {
      forget();
    }
  }

  synchronized void forget() {
    cancel();
    prefs.edit().remove(NAME).commit();
    try {
      keys().deleteEntry(NAME);
    } catch (Exception ignored) {
    }
  }

  void cancel() {
    if (pending != null) pending.cancel();
    pending = null;
  }

  void authenticate(
      Activity a, String enrollToken, Consumer<String> success, Consumer<String> failure) {
    if (pending != null) return;
    if (!available(a)) {
      failure.accept("Strong biometrics unavailable. Use your password or check Android settings.");
      return;
    }
    boolean enroll = enrollToken != null;
    try {
      String sealed = enroll ? seal(enrollToken) : prefs.getString(NAME, "");
      Cipher c = cipher();
      c.init(Cipher.DECRYPT_MODE, privateKey(), OAEP);
      prompt(
          a,
          enroll,
          c,
          unlocked -> {
            String token;
            try {
              token =
                  new String(
                      unlocked.doFinal(Base64.decode(sealed, Base64.NO_WRAP)),
                      StandardCharsets.UTF_8);
              if (enroll) {
                if (!token.equals(enrollToken)) throw new GeneralSecurityException();
                save(sealed);
              }
            } catch (Exception e) {
              invalid(failure);
              return;
            }
            success.accept(token);
          },
          failure);
    } catch (Exception e) {
      invalid(failure);
    }
  }

  void generate() throws Exception {
    KeyPairGenerator gen =
        KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_RSA, "AndroidKeyStore");
    gen.initialize(
        new KeyGenParameterSpec.Builder(NAME, KeyProperties.PURPOSE_DECRYPT)
            .setKeySize(2048)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_RSA_OAEP)
            .setDigests(KeyProperties.DIGEST_SHA256, KeyProperties.DIGEST_SHA1)
            .setUserAuthenticationRequired(true)
            .setUserAuthenticationParameters(0, KeyProperties.AUTH_BIOMETRIC_STRONG)
            .setInvalidatedByBiometricEnrollment(true)
            .build());
    gen.generateKeyPair();
  }

  PublicKey publicKey() throws Exception {
    return keys().getCertificate(NAME).getPublicKey();
  }

  Key privateKey() throws Exception {
    return keys().getKey(NAME, null);
  }

  void prompt(
      Activity a, boolean enroll, Cipher c, Consumer<Cipher> unlocked, Consumer<String> failure) {
    CancellationSignal signal = new CancellationSignal();
    pending = signal;
    BiometricPrompt prompt =
        new BiometricPrompt.Builder(a)
            .setTitle(enroll ? "Enable biometric sign-in" : "Unlock Hotel SKU")
            .setSubtitle("Verify your identity on this phone")
            .setAllowedAuthenticators(STRONG)
            .setNegativeButton(
                enroll ? "Cancel" : "Use password",
                a.getMainExecutor(),
                (d, w) -> {
                  if (pending == signal) cancel();
                })
            .build();
    prompt.authenticate(
        new BiometricPrompt.CryptoObject(c),
        signal,
        a.getMainExecutor(),
        new BiometricPrompt.AuthenticationCallback() {
          public void onAuthenticationError(int code, CharSequence message) {
            if (pending != signal) return;
            pending = null;
            failure.accept(message.toString());
          }

          public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult result) {
            if (pending != signal) return;
            pending = null;
            unlocked.accept(result.getCryptoObject().getCipher());
          }
        });
  }

  private void invalid(Consumer<String> failure) {
    forget();
    failure.accept(
        "Biometric sign-in unavailable. Use your password and enable it again in Account.");
  }
}
