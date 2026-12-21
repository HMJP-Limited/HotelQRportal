package com.hotelqr.hotelview;

import static org.junit.Assert.*;

import android.os.Looper;
import android.view.*;
import android.widget.*;
import java.util.*;
import org.json.JSONObject;
import org.junit.*;
import org.junit.runner.RunWith;
import org.robolectric.*;
import org.robolectric.annotation.Config;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 35, manifest = Config.NONE, application = OwnerApp.class)
public class OwnerTest {
  private Home home;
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

  @Test
  public void ownerFlow() throws Exception {
    assertTrue(Endpoint.ROOT.startsWith("http://127.0.0.1:"));
    JSONObject u = new JSONObject(System.getenv("HV_QA_USER"));
    home = Robolectric.buildActivity(Home.class).setup().get();
    waitForScreen();
    int i = 0;
    for (TextView label : labels)
      if (label instanceof EditText)
        label.setText(u.getString(new String[] {"email", "password", "code"}[i++]));
    assertEquals(3, i);
    labels.stream()
        .filter(v -> v.getText().toString().startsWith("Sign in securely"))
        .findFirst()
        .get()
        .performClick();
    waitForScreen();
    assertNotNull(home.model);
    assertEquals(1100000, home.model.getLong("sales"));
    assertEquals(100000, home.model.getLong("service"));
    home.briefing();
    waitForScreen();
    assertTrue(
        labels.stream().anyMatch(v -> v.getText().toString().contains("Average completed bill")));
    for (int tab = 0; tab < 5; tab++) {
      control(new String[] {"Today", "Outlets", "Money", "Alerts", "Reports"}[tab]).performClick();
      assertEquals(tab, home.tab);
      waitForScreen();
      assertTrue(labels.size() > 6);
    }
    for (String key :
        "sales live outstanding charges staff stock rooms services reports".split(" ")) {
      home.list(key);
      waitForScreen();
      assertTrue(control("Back to dashboard").isClickable());
    }
    control("Profile and security").performClick();
    waitForScreen();
    assertEquals("profile", home.section);
    text("Dark appearance").performClick();
    waitForScreen();
    assertTrue(home.dark);
    control("Lock now").performClick();
    assertTrue(home.locked);
    assertNull(home.model);
    home.forget();
    assertTrue(home.locked);
    assertNull(home.model);
  }

  @Test
  public void formControls() throws Exception {
    home = Robolectric.buildActivity(Home.class).setup().get();
    waitForScreen();
    text("Sign in securely").performClick();
    assertEquals(
        View.VISIBLE, text("Enter your email, password and verification code.").getVisibility());
    control("Show password").performClick();
    waitForScreen();
    control("Hide password").performClick();
    text("Use a recovery code").performClick();
    text("Use authenticator code").performClick();
    assertTrue(home.locked);
    assertFalse(home.loading);
  }

  @Test
  public void returningOwner() throws Exception {
    home = Robolectric.buildActivity(Home.class).setup().get();
    Shadows.shadowOf(home.getSystemService(android.app.KeyguardManager.class))
        .setIsDeviceSecure(true);
    org.robolectric.shadows.ShadowBiometricManager manager =
        org.robolectric.shadow.api.Shadow.extract(
            home.getSystemService(android.hardware.biometrics.BiometricManager.class));
    manager.setCanAuthenticate(true);
    manager.setAuthenticatorType(QuickAccess.STRONG);
    home.login();
    waitForScreen();
    assertTrue(text("Enable biometric sign-in on this phone") instanceof CheckBox);
    home.data.pref.edit().putString("session", "fixture").apply();
    home.lock();
    waitForScreen();
    assertTrue(control("Use device lock").isClickable());
    assertFalse(home.access.enabled());
    home.data.pref.edit().putString("bio", "fixture").apply();
    home.lock();
    waitForScreen();
    assertTrue(control("Sign in with biometrics").isClickable());
    assertTrue(control("Use device lock").isClickable());
    assertTrue(home.locked);
    manager.setCanAuthenticate(false);
    manager.setAuthenticatorType(0);
    home.lock();
    waitForScreen();
    assertFalse(home.access.supported());
    assertTrue(control("Use device lock").isClickable());
    assertFalse(
        views.stream().anyMatch(v -> "Sign in with biometrics".equals(v.getContentDescription())));
    home.forget();
    assertFalse(home.access.enabled());
    assertFalse(home.data.pref.contains("session"));
  }
}
