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
    View dashboard = home.body;
    home.summary(false);
    waitForScreen();
    assertSame(dashboard, home.body);
    assertFalse(
        views.stream().anyMatch(v -> "Refresh dashboard".equals(v.getContentDescription())));
    assertFalse(LiveUpdates.sameDashboard(home.model, new JSONObject().put("sales", 0)));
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

  @Test
  public void authenticatorRoundTrip() throws Exception {
    var activity = Robolectric.buildActivity(Home.class).setup();
    home = activity.get();
    waitForScreen();
    text("Continue with your account.");
    home.signInPassword.setText("fixture");
    home.verification.setText("000000");
    control("Show password").performClick();
    activity.pause().stop().restart().start().resume();
    assertEquals("fixture", home.signInPassword.getText().toString());
    assertNotNull(home.signInPassword.getTransformationMethod());
    assertEquals(0, home.verification.length());
    activity.pause().stop();
    Shadows.shadowOf(Looper.getMainLooper()).idleFor(61, java.util.concurrent.TimeUnit.SECONDS);
    assertEquals(0, home.signInPassword.length());
  }

  @Test
  public void readRecoveryAndReportPolling() throws Exception {
    home = Robolectric.buildActivity(Home.class).setup().get();
    home.token = "local";
    home.locked = false;
    home.updates.start();
    int[] calls = {0};
    Runnable task = () -> calls[0]++;
    var loop = Shadows.shadowOf(Looper.getMainLooper());
    assertFalse(LiveUpdates.temporary(new Data.Failure(401, "Expired")));
    assertFalse(LiveUpdates.temporary(new Data.Failure(403, "Blocked")));
    assertTrue(LiveUpdates.temporary(new Data.Failure(503, "Unavailable")));
    assertEquals(60000, LiveUpdates.delay(10, false));
    assertEquals(60000, LiveUpdates.delay(0, true));
    home.updates.lost(task, new java.net.SocketTimeoutException());
    loop.idleFor(5, java.util.concurrent.TimeUnit.SECONDS);
    assertEquals(1, calls[0]);
    home.updates.online();
    JSONObject result = new JSONObject("{rows:[{note:'Today · queued'}]}");
    assertTrue(home.updates.reports(result, task));
    loop.idleFor(9, java.util.concurrent.TimeUnit.SECONDS);
    assertEquals(2, calls[0]);
    home.updates.online();
    assertFalse(home.updates.reports(result, task));
    home.updates.online();
    assertTrue(home.updates.reports(new JSONObject("{rows:[{note:'Today · ready'}]}"), task));
    assertFalse(home.updates.pending());
    home.updates.lost(task, new java.io.IOException());
    home.lock();
    loop.idleFor(65, java.util.concurrent.TimeUnit.SECONDS);
    assertEquals(2, calls[0]);
  }

  @Test
  public void writeFailureIsNeverReplayed() throws Exception {
    home = Robolectric.buildActivity(Home.class).setup().get();
    home.locked = false;
    home.token = "local";
    int[] calls = {0};
    home.run(
        () -> {
          calls[0]++;
          throw new java.net.SocketTimeoutException();
        },
        v -> fail(),
        new TextView(home));
    waitForScreen();
    assertFalse(home.updates.pending());
    Shadows.shadowOf(Looper.getMainLooper()).idleFor(65, java.util.concurrent.TimeUnit.SECONDS);
    assertEquals(1, calls[0]);
  }
}
