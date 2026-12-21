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

  private void scan(View view) {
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
      home.open(tab);
      waitForScreen();
      assertTrue(labels.size() > 6);
    }
    for (String key :
        "sales live outstanding charges staff stock rooms services reports".split(" ")) {
      home.list(key);
      waitForScreen();
      assertTrue(
          labels.stream().anyMatch(v -> v.getText().toString().contains("Back to dashboard")));
    }
    home.profile();
    home.forget();
    assertTrue(home.locked);
    assertNull(home.model);
  }
}
