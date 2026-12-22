package com.hotelqr.sku;

import static org.junit.Assert.*;

import android.os.Looper;
import android.view.*;
import android.widget.*;
import com.google.zxing.*;
import java.util.*;
import org.json.JSONObject;
import org.junit.*;
import org.junit.runner.RunWith;
import org.robolectric.*;
import org.robolectric.annotation.Config;

@RunWith(RobolectricTestRunner.class)
@org.robolectric.annotation.GraphicsMode(org.robolectric.annotation.GraphicsMode.Mode.NATIVE)
@Config(qualifiers = "w390dp-h844dp-xhdpi", sdk = 35, manifest = Config.NONE)
public class SkuTest {
  Main home;
  private final List<TextView> labels = new ArrayList<>();

  private final List<View> views = new ArrayList<>();

  private View control(String description) {
    return views.stream()
        .filter(
            v ->
                v.getContentDescription() != null
                    && v.getContentDescription().toString().startsWith(description))
        .findFirst()
        .orElseThrow();
  }

  private TextView text(String name) {
    return labels.stream()
        .filter(v -> v.getText().toString().equals(name))
        .findFirst()
        .orElseThrow();
  }

  private void scan(View view) {
    views.add(view);
    if (view instanceof TextView) labels.add((TextView) view);
    if (view instanceof ViewGroup) {
      ViewGroup g = (ViewGroup) view;
      for (int i = 0; i < g.getChildCount(); i++) scan(g.getChildAt(i));
    }
  }

  private void waitForScreen() throws Exception {
    for (int i = 0; home.loading && i < 600; i++) {
      Thread.sleep(50);
      Shadows.shadowOf(Looper.getMainLooper()).idle();
    }
    assertFalse(home.loading);
    views.clear();
    labels.clear();
    scan(home.root);
  }

  void shot(String name) throws Exception {
    View v = home.root;
    int w = 780, h = 1688;
    v.measure(
        View.MeasureSpec.makeMeasureSpec(w, 1073741824),
        View.MeasureSpec.makeMeasureSpec(h, 1073741824));
    v.layout(0, 0, w, h);
    android.graphics.Bitmap b =
        android.graphics.Bitmap.createBitmap(w, h, android.graphics.Bitmap.Config.ARGB_8888);
    v.draw(new android.graphics.Canvas(b));
    try (java.io.FileOutputStream file = new java.io.FileOutputStream(name + ".png")) {
      b.compress(android.graphics.Bitmap.CompressFormat.PNG, 100, file);
    }
  }

  @Test
  public void runRegistration() throws Exception {
    JSONObject u = new JSONObject(System.getenv("HV_QA_USER"));
    home = Robolectric.buildActivity(Main.class).setup().get();
    home.api.root = "http://127.0.0.1:56279/api/v1/";
    waitForScreen();
    shot("login");
    assertEquals(2, labels.stream().filter(v -> v instanceof EditText).count());
    ((EditText) control("name@hotel.com")).setText(u.getString("email"));
    ((EditText) control("Password")).setText(u.getString("password"));
    text("Continue").performClick();
    waitForScreen();
    assertNull(home.user);
    assertNotNull(text("Verify your identity"));
    assertEquals(1, labels.stream().filter(v -> v instanceof EditText).count());
    shot("verify");
    text("Verify and sign in").performClick();
    assertNotNull(((EditText) control("Authenticator or recovery code")).getError());
    ((EditText) control("Authenticator or recovery code")).setText(u.getString("code"));
    text("Verify and sign in").performClick();
    waitForScreen();
    assertNotNull(home.model);
    shot("home");
    control("Scan barcode").performClick();
    assertTrue(home.sheet.isShowing());
    home.closeSheet();
    control("Products").performClick();
    waitForScreen();
    shot("products");
    assertTrue(home.heading.equals("Products"));
    home.queue();
    waitForScreen();
    shot("empty");
    home.account();
    waitForScreen();
    shot("account");
    JSONObject p = home.products().get(0);
    home.details(p);
    waitForScreen();
    shot("detail");
    String code = "HS-" + UUID.randomUUID().toString().substring(0, 8);
    home.prefs.edit().putBoolean("asked", true).apply();
    home.scan(p);
    waitForScreen();
    shot("scanner");
    ((EditText) control("Scan or type")).setText(code);
    text("Use this code").performClick();
    waitForScreen();
    shot("pack");
    for (TextView v : labels)
      if (v instanceof EditText && v.getHint().toString().startsWith("Verified"))
        v.setText("Test bottle");
    text("Submit barcode").performClick();
    waitForScreen();
    home.load(home.property);
    waitForScreen();
    assertTrue(home.model.toString().contains(code));
    home.capture(null, code);
    waitForScreen();
    assertNotNull(text("Verify this pack"));
    home.api.root = "http://127.0.0.1:1/";
    home.submit(
        Main.obj(
            "item",
            Main.id(p),
            "label",
            "offline unit",
            "code",
            "HS-OFF-" + UUID.randomUUID().toString().substring(0, 8)),
        false);
    waitForScreen();
    assertEquals(1, home.pending().length());
    shot("queue");
    text("Discard").performClick();
    assertTrue(home.sheet.isShowing());
    home.closeSheet();
    assertEquals(1, home.pending().length());
    home.api.root = "http://127.0.0.1:56279/api/v1/";
    text("Sync next capture").performClick();
    waitForScreen();
    assertEquals(0, home.pending().length());
    home.logout();
    waitForScreen();
    assertNull(home.model);
    assertNull(home.user);
    assertEquals("", home.last);
    assertEquals(null, home.camera);
    assertNotNull(text("Continue"));
  }

  @Test
  public void authenticationBackAndValidation() throws Exception {
    home = Robolectric.buildActivity(Main.class).setup().get();
    waitForScreen();
    EditText email = (EditText) control("name@hotel.com");
    email.setText("invalid");
    text("Continue").performClick();
    assertNotNull(email.getError());
    email.setText("test@example.com");
    text("Continue").performClick();
    waitForScreen();
    EditText pass = (EditText) control("Password");
    text("Continue").performClick();
    assertNotNull(pass.getError());
    home.signIn("test@example.com", Main.obj("password", "temporary"));
    waitForScreen();
    home.onBackPressed();
    waitForScreen();
    assertEquals("test@example.com", ((EditText) control("name@hotel.com")).getText().toString());
    assertEquals(0, ((EditText) control("Password")).length());
    home.signIn("test@example.com", Main.obj("password", "temporary"));
    home.expireCode.run();
    waitForScreen();
    assertEquals(0, ((EditText) control("Password")).length());
    assertNull(home.user);
  }

  @Test
  @Config(qualifiers = "w320dp-h640dp-xhdpi", sdk = 35, manifest = Config.NONE)
  public void compactNavigation() throws Exception {
    home = Robolectric.buildActivity(Main.class).setup().get();
    home.user = Main.obj("name", "Test", "id", "demo");
    home.settings = Main.obj();
    home.access = Main.obj();
    home.model =
        Main.obj(
            "property",
            "Training hotel",
            "products",
            new org.json.JSONArray(),
            "links",
            new org.json.JSONArray());
    home.scope = "small";
    home.home();
    waitForScreen();
    home.root.measure(
        View.MeasureSpec.makeMeasureSpec(640, View.MeasureSpec.EXACTLY),
        View.MeasureSpec.makeMeasureSpec(1280, View.MeasureSpec.EXACTLY));
    home.root.layout(0, 0, 640, 1280);
    assertTrue(control("Scan barcode").getWidth() >= home.dp(48));
    assertTrue(control("Products").getWidth() >= home.dp(48));
    control("Account").performClick();
    waitForScreen();
    text("Sign out").performClick();
    assertTrue(home.sheet.isShowing());
    scan(home.sheet.getWindow().getDecorView());
    text("Cancel").performClick();
    assertNotNull(home.user);
    home.prefs.edit().putBoolean("asked", true).apply();
    Shadows.shadowOf(home.getApplication()).denyPermissions(android.Manifest.permission.CAMERA);
    home.scan(null);
    waitForScreen();
    text("Open camera permissions").performClick();
    Shadows.shadowOf(home.getApplication()).grantPermissions(android.Manifest.permission.CAMERA);
    home.onResume();
    assertNotNull(home.camera);
  }

  @Test
  public void testBarcode() throws Exception {
    String v = "4006381333931";
    int w = 700, h = 300;
    com.google.zxing.common.BitMatrix bars =
        new MultiFormatWriter().encode(v, BarcodeFormat.EAN_13, w, h);
    byte[] frame = new byte[w * h];
    for (int i = 0; i < frame.length; i++) frame[i] = (byte) (bars.get(i % w, i / w) ? 0 : 255);
    assertEquals(v, CameraScan.decode(new MultiFormatReader(), frame, w, h));
    assertEquals("04006381333931", Main.key(v));
    assertEquals("", Main.key("4006381333932"));
  }

  // Android Keystore and the biometric sensor need hardware. Exercise the same encrypted
  // storage and online refresh path with a disposable key and simulated prompt.
  static class TestPhone extends BiometricLogin {
    java.security.KeyPair keys;
    boolean approve;

    TestPhone(android.content.SharedPreferences prefs) {
      super(prefs);
    }

    @Override
    boolean available(android.app.Activity a) {
      return true;
    }

    @Override
    void generate() throws Exception {
      java.security.KeyPairGenerator gen = java.security.KeyPairGenerator.getInstance("RSA");
      gen.initialize(2048);
      keys = gen.generateKeyPair();
    }

    @Override
    java.security.PublicKey publicKey() {
      return keys.getPublic();
    }

    @Override
    java.security.Key privateKey() {
      return keys.getPrivate();
    }

    @Override
    void prompt(
        android.app.Activity a,
        boolean enroll,
        javax.crypto.Cipher cipher,
        java.util.function.Consumer<javax.crypto.Cipher> unlocked,
        java.util.function.Consumer<String> failure) {
      if (approve) unlocked.accept(cipher);
      else failure.accept("Cancelled");
    }
  }

  @Test
  public void biometricSession() throws Exception {
    JSONObject u = new JSONObject(System.getenv("HV_QA_USER"));
    home = Robolectric.buildActivity(Main.class).setup().get();
    TestPhone phone = new TestPhone(home.prefs);
    home.api = new Api(home.prefs, phone);
    String endpoint = "http://127.0.0.1:56279/api/v1/";
    home.api.root = endpoint;
    JSONObject result =
        home.api.call(
            "auth/login",
            Main.obj(
                "email",
                u.getString("email"),
                "password",
                u.getString("password"),
                "mfaCode",
                u.getString("code")));
    home.signedIn(result, false);
    waitForScreen();
    assertNotNull(home.model);
    String first = home.api.refresh;
    assertFalse(first.isEmpty());
    assertTrue(home.sheet.isShowing());
    home.closeSheet();
    phone.generate();
    phone.authenticate(home, first, t -> fail(), s -> {});
    assertFalse(phone.enabled());
    phone.approve = true;
    home.account();
    waitForScreen();
    home.enableBiometrics();
    scan(home.sheet.getWindow().getDecorView());
    text("Enable").performClick();
    waitForScreen();
    assertTrue(phone.enabled());
    shot("biometric-account");
    assertFalse(home.prefs.getAll().toString().contains(first));
    home.lock();
    waitForScreen();
    home.api.root = endpoint;
    assertNull(home.user);
    assertNull(home.model);
    shot("biometric-login");
    phone.approve = false;
    text("Sign in with biometrics").performClick();
    waitForScreen();
    assertNull(home.user);
    phone.approve = true;
    text("Sign in with biometrics").performClick();
    waitForScreen();
    assertNotNull(home.model);
    assertFalse(home.api.refresh.isEmpty());
    assertFalse(first.equals(home.api.refresh));
    assertFalse(home.prefs.getAll().toString().contains(home.api.refresh));
    home.lock();
    home.api.root = endpoint;
    waitForScreen();
    text("Sign in with biometrics").performClick();
    waitForScreen();
    assertNotNull(home.model);
    home.api.call("auth/logout", Main.obj());
    home.lock();
    home.api.root = endpoint;
    waitForScreen();
    text("Sign in with biometrics").performClick();
    waitForScreen();
    assertNull(home.user);
    assertNull(home.model);
    assertFalse(phone.enabled());
    assertNotNull(text("Continue"));
  }
}
