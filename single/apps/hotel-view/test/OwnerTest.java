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
      if (label instanceof EditText && label != home.verification)
        label.setText(u.getString(new String[] {"email", "password"}[i++]));
    assertEquals(2, i);
    text("Continue").performClick();
    assertNotNull(home.backToCredentials);
    home.verification.setText(u.getString("code"));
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
    View dock = home.dock;
    SalesChart chart =
        (SalesChart) views.stream().filter(v -> v instanceof SalesChart).findFirst().get();
    assertEquals(1100000, Arrays.stream(chart.totals).sum());
    assertEquals(12, chart.totals.length);
    chart.performClick();
    assertTrue(chart.caption.getText().toString().contains("00:00"));
    for (int n = 0; n < 12; n++) chart.performClick();
    assertEquals(-1, chart.selected);
    swipe(-136, 6);
    assertEquals(1, home.tab);
    assertSame(dock, home.dock);
    swipe(44, 110);
    assertEquals(1, home.tab);
    swipe(136, 6);
    assertEquals(0, home.tab);
    waitForScreen();
    control("Choose reporting period").performClick();
    assertTrue(home.current.isShowing());
    assertTrue(
        (home.current.getWindow().getAttributes().flags & WindowManager.LayoutParams.FLAG_SECURE)
            != 0);
    labels.clear();
    scan(home.current.getWindow().getDecorView());
    ((View) text("Yesterday").getParent()).performClick();
    assertFalse(home.current.isShowing());
    waitForScreen();
    assertEquals(
        java.time.LocalDate.parse(home.model.getString("today")).minusDays(1).toString(),
        home.from);
    control("Reporting period, Today").performClick();
    waitForScreen();
    assertEquals("", home.from);
    assertSame(dock, home.dock);
    home.briefing();
    waitForScreen();
    assertTrue(
        labels.stream().anyMatch(v -> v.getText().toString().contains("Average completed bill")));
    for (int tab = 0; tab < 5; tab++) {
      control(new String[] {"Home", "Sales", "Finance", "Insights", "Reports"}[tab]).performClick();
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
    home.reviewTools.board();
    waitForScreen();
    assertNotNull(text("Apply filters"));
    text("Apply filters").performClick();
    waitForScreen();
    home.reviewTools.find();
    waitForScreen();
    assertNotNull(text("Search live orders"));
    home.reviewTools.customise();
    waitForScreen();
    assertNotNull(text("Save arrangement"));
    home.centre.editor(
        true, Data.obj("fields", new org.json.JSONArray(Arrays.asList("salesMinor", "orders"))));
    waitForScreen();
    assertNotNull(text("Include private executive statement"));
    assertNotNull(text("Save schedule"));
    home.executive.actions();
    waitForScreen();
    assertNotNull(text("Manager follow-ups"));
    home.executive.batches();
    waitForScreen();
    assertNotNull(text("Offline settlements"));
    home.executive.statement();
    waitForScreen();
    text("View statement").performClick();
    waitForScreen();
    assertNotNull(text("Executive statement"));
    assertTrue(Watch.silent(23, 22, 7));
    assertFalse(Watch.silent(7, 22, 7));
    assertTrue(Watch.silent(10, 9, 12));
    assertFalse(Watch.silent(10, 10, 10));
    home.executive.rules();
    waitForScreen();
    assertNotNull(text("Save alert rules"));
    home.insights.load("accountability", "&action=owner", 1);
    waitForScreen();
    assertNotNull(text("Find audit events"));
    home.open(3);
    for (String[] page : Insights.pages) {
      if (page[0].equals("shift") && home.outlet.isEmpty()) {
        if (home.model.getJSONArray("outletNames").length() == 0) continue;
        home.insights.load(
            "shift",
            "&outlet=" + home.model.getJSONArray("outletNames").getJSONObject(0).getString("id"),
            1);
      } else home.insights.show(page[0]);
      waitForScreen();
      assertNotNull(text(page[1]));
    }
    home.open(4);
    home.centre.library("&all", "");
    waitForScreen();
    assertNotNull(text("Search & filters"));
    JSONObject reports =
        home.workers
            .submit(
                () ->
                    Data.ask(
                        home.hotel + "/centre/library?limit=15&status=ready",
                        home.token,
                        null,
                        true))
            .get();
    if (reports.getJSONArray("items").length() > 0) {
      String id = reports.getJSONArray("items").getJSONObject(0).getString("id");
      home.centre.preview(id);
      waitForScreen();
      assertNotNull(text("Download, print or share"));
      JSONObject run =
          home.workers
              .submit(
                  () -> Data.ask(home.hotel + "/centre/preview?id=" + id, home.token, null, true))
              .get();
      for (int j = 0; j < run.getJSONArray("formats").length(); j++) {
        String fmt = run.getJSONArray("formats").getString(j);
        home.workers
            .submit(
                () -> {
                  Data.transfer(
                      home.hotel + "/files/" + id + "/" + fmt,
                      home.token,
                      null,
                      true,
                      in -> {
                        byte[] buf = new byte[8192];
                        int n, size = 0;
                        while ((n = in.read(buf)) > 0) size += n;
                        assertTrue(size > 0);
                      });
                  return true;
                })
            .get();
      }
      JSONObject table = run.getJSONObject("preview").getJSONArray("tables").getJSONObject(0);
      home.centre.dataset(run, table);
      waitForScreen();
      assertNotNull(text("Search table"));
    }
    home.centre.schedules();
    waitForScreen();
    assertNotNull(text("Schedules"));
    assertNotNull(text("Filter schedules"));
    home.centre.channel();
    waitForScreen();
    assertNotNull(text("Check report storage"));
    home.centre.recipients();
    waitForScreen();
    assertNotNull(text("Recipients"));
    home.centre.editor(true, new JSONObject());
    waitForScreen();
    text("Preview next three deliveries").performClick();
    waitForScreen();
    assertNotNull(home.current);
    assertTrue(home.current.isShowing());
    home.current.dismiss();
    home.centre.deliveries("", "", "");
    waitForScreen();
    assertNotNull(text("Delivery history"));
    home.centre.inbox();
    waitForScreen();
    assertNotNull(text("Report inbox"));
    home.open(0);
    waitForScreen();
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

  private void swipe(int dx, int dy) {
    int w = home.dp(320), h = home.dp(568);
    home.scroll.measure(
        View.MeasureSpec.makeMeasureSpec(w, View.MeasureSpec.EXACTLY),
        View.MeasureSpec.makeMeasureSpec(h, View.MeasureSpec.EXACTLY));
    home.scroll.layout(0, 0, w, h);
    long time = android.os.SystemClock.uptimeMillis();
    for (int action :
        new int[] {MotionEvent.ACTION_DOWN, MotionEvent.ACTION_MOVE, MotionEvent.ACTION_UP}) {
      MotionEvent event =
          MotionEvent.obtain(
              time,
              time + (action == 0 ? 0 : action == 2 ? 100 : 180),
              action,
              w / 2 + (action == 0 ? 0 : home.dp(dx)),
              h / 2 + (action == 0 ? 0 : home.dp(dy)),
              0);
      home.scroll.dispatchTouchEvent(event);
      event.recycle();
    }
  }

  @Test
  public void formControls() throws Exception {
    home = Robolectric.buildActivity(Home.class).setup().get();
    waitForScreen();
    text("Continue").performClick();
    assertEquals(View.VISIBLE, text("Enter a valid email address and password.").getVisibility());
    control("Show password").performClick();
    waitForScreen();
    control("Hide password").performClick();
    for (TextView label : labels) if (label instanceof EditText) label.setText("test@example.com");
    text("Continue").performClick();
    assertNotNull(home.backToCredentials);
    text("Use a recovery code").performClick();
    text("Use authenticator code").performClick();
    home.back();
    assertNull(home.backToCredentials);
    assertEquals(0, home.verification.length());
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
