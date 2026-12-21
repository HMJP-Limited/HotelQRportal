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
    int i = 0;
    for (TextView v : labels)
      if (v instanceof EditText)
        v.setText(u.getString(new String[] {"email", "password", "code"}[i++]));
    text("Continue  →").performClick();
    waitForScreen();
    assertNotNull(home.model);
    shot("home");
    JSONObject p = home.products().get(0);
    home.details(p);
    waitForScreen();
    shot("detail");
    String code = "HS-" + UUID.randomUUID().toString().substring(0, 8);
    home.capture(p, code);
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
    home.submit(Main.obj("item", Main.id(p), "label", "offline unit", "code", "HS-OFFLINE"), false);
    waitForScreen();
    assertEquals(1, home.pending().length());
    home.api.root = "http://127.0.0.1:56279/api/v1/";
    text("Sync next capture").performClick();
    waitForScreen();
    assertEquals(0, home.pending().length());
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
}
