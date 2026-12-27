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

  // Long camera and printing tests may span more than one authenticator time window.
  private String currentCode(JSONObject fixture) throws Exception {
    String file = System.getenv("SKU_TEST_MFA_FILE");
    return file == null
        ? fixture.getString("code")
        : java.nio.file.Files.readString(java.nio.file.Path.of(file)).trim();
  }

  private Main testHome() {
    Main a = Robolectric.buildActivity(Main.class).setup().get();
    a.keys = () -> new javax.crypto.spec.SecretKeySpec(new byte[32], "AES");
    return a;
  }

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
    home = testHome();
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
    ((EditText) control("Authenticator or recovery code")).setText(currentCode(u));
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
    home = testHome();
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
    home = testHome();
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
    home = testHome();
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
                currentCode(u)));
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

  private void confirmSheet(String label) throws Exception {
    assertNotNull(home.sheet);
    assertTrue(home.sheet.isShowing());
    scan(home.sheet.getWindow().getDecorView());
    text(label).performClick();
    waitForScreen();
    if (home.error != null && home.error.getVisibility() == View.VISIBLE)
      fail(home.error.getText().toString());
  }

  @Test
  public void catalogueOperations() throws Exception {
    JSONObject u = new JSONObject(System.getenv("HV_QA_USER"));
    home = testHome();
    home.api.root = "http://127.0.0.1:56279/api/v1/";
    home.signedIn(
        home.api.call(
            "auth/login",
            Main.obj(
                "email",
                u.getString("email"),
                "password",
                u.getString("password"),
                "mfaCode",
                currentCode(u))),
        false);
    waitForScreen();
    home.directory(false);
    waitForScreen();
    ((Spinner) control("Group / menu")).setSelection(1);
    Shadows.shadowOf(Looper.getMainLooper()).idle();
    waitForScreen();
    for (int i = 0; i < 2; i++) home.pictures.submit(() -> {}).get();
    Shadows.shadowOf(Looper.getMainLooper()).idle();
    waitForScreen();
    shot("grid");
    control("List view").performClick();
    waitForScreen();
    shot("list");
    home.directory(false);
    waitForScreen();
    assertTrue(control("List view").isSelected());
    control("Grid view").performClick();
    waitForScreen();
    text("+  New product").performClick();
    waitForScreen();
    shot("new");
    ((Spinner) control("Group / menu")).setSelection(2);
    String sku = "QA-" + UUID.randomUUID().toString().substring(0, 8);
    ((EditText) control("Product name")).setText("Fruit bowl " + sku);
    ((EditText) control("Unique SKU")).setText(sku);
    ((EditText) control("Default selling price")).setText("850.75");
    ((EditText) control("Cost price")).setText("115.50");
    text("Review product").performClick();
    confirmSheet("Create product");
    JSONObject item =
        home.products().stream()
            .filter(p -> sku.equals(p.optString("sku")))
            .findFirst()
            .orElseThrow();
    String id = Main.id(item);
    assertEquals("blue", item.optString("group"));
    assertFalse(item.optBoolean("active"));
    assertEquals(85075, item.optInt("basePriceMinor"));
    assertEquals(11550, item.optInt("costPriceMinor"));
    text("Manage prices").performClick();
    waitForScreen();
    ((EditText) control("Default selling price")).setText("932.25");
    ((EditText) control("Cost price")).setText("200");
    text("Custom price").performClick();
    String outlet = Main.name(Main.rows(home.model, "outlets").get(0));
    ((EditText) control(outlet + " price")).setText("1100");
    Shadows.shadowOf(Looper.getMainLooper()).idleFor(java.time.Duration.ofMillis(450));
    shot("price");
    text("Review prices").performClick();
    confirmSheet("Save prices");
    JSONObject updated = home.product(id);
    assertEquals(93225, updated.optInt("basePriceMinor"));
    assertEquals(20000, updated.optInt("costPriceMinor"));
    String first = Main.id(Main.rows(home.model, "outlets").get(0));
    assertEquals(110000, Pricing.binding(updated, first).optInt("priceMinor"));
    for (JSONObject f : Main.rows(updated, "offers"))
      if (!first.equals(f.optString("outletId"))) assertEquals(93225, f.optInt("priceMinor"));
    JSONObject stale = Pricing.patch(item);
    Pricing.put(stale, "basePriceMinor", 1);
    try {
      home.api.save(
          home.path(),
          Main.obj("action", "prices", "products", new org.json.JSONArray().put(stale)));
      fail("Expected conflict");
    } catch (Exception conflict) {
      assertTrue(conflict.getMessage().contains("changed"));
    }
    home.directory(false);
    waitForScreen();
    ((EditText) control("Search by")).setText(sku);
    text("Bulk pricing").performClick();
    Shadows.shadowOf(Looper.getMainLooper()).idle();
    waitForScreen();
    ((EditText) control("New price")).setText("1200.25");
    checksAll();
    shot("bulk");
    text("Review batch").performClick();
    confirmSheet("Save prices");
    assertEquals(120025, home.product(id).optInt("basePriceMinor"));
    assertEquals(110000, Pricing.binding(home.product(id), first).optInt("priceMinor"));
    home.details(home.product(id));
    waitForScreen();
    text("Manage prices").performClick();
    waitForScreen();
    text("Custom price").performClick();
    text("Review prices").performClick();
    confirmSheet("Save prices");
    assertEquals(120025, Pricing.binding(home.product(id), first).optInt("priceMinor"));
    assertFalse(home.product(id).optBoolean("active"));
    for (String shelf : Arrays.asList("Rack A", "Rack B")) {
      new Inventory(home).profile(home.product(id), home::home);
      waitForScreen();
      ((EditText) control("Store · rack · shelf")).setText(shelf);
      text("Save stock profile").performClick();
      waitForScreen();
      assertEquals(shelf, new Inventory(home).profile(id).optString("shelf"));
    }
    shot("inventory");
    Catalogue planner = new Catalogue(home, false);
    planner.show();
    new Matrix(planner).show();
    waitForScreen();
    shot("planner");
    home.access.put("admin", false);
    home.directory(false);
    waitForScreen();
    assertTrue(
        labels.stream()
            .noneMatch(
                v ->
                    v.getText().toString().equals("Bulk pricing")
                        || v.getText().toString().equals("+  New product")));
    home.details(home.product(id));
    waitForScreen();
    assertTrue(labels.stream().noneMatch(v -> v.getText().toString().equals("Manage prices")));
    home.logout();
  }

  private void checksAll() {
    labels.stream()
        .filter(v -> v.getText().toString().startsWith("Select all eligible"))
        .findFirst()
        .orElseThrow()
        .performClick();
  }

  @Test
  public void moneyAndLimits() {
    assertEquals(2147483647, Pricing.minor("21474836.47"));
    assertEquals(1, Pricing.minor("0.01"));
    for (String s : new String[] {"", "0.111", "-1", "1e5", "21474836.48", "2,000", "NaN"}) {
      try {
        Pricing.minor(s);
        fail("Invalid number");
      } catch (ArithmeticException | IllegalArgumentException expected) {
      }
    }
  }

  private void tapTile(String label) throws Exception {
    View v = text(label);
    while (!v.isClickable()) v = (View) v.getParent();
    v.performClick();
    waitForScreen();
  }

  private byte[] photo(int color) throws Exception {
    android.graphics.Bitmap image =
        android.graphics.Bitmap.createBitmap(1800, 1000, android.graphics.Bitmap.Config.ARGB_8888);
    image.eraseColor(color);
    java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream();
    assertTrue(image.compress(android.graphics.Bitmap.CompressFormat.JPEG, 95, out));
    image.recycle();
    return out.toByteArray();
  }

  @Test
  public void editPhotographPublish() throws Exception {
    JSONObject u = new JSONObject(System.getenv("HV_QA_USER"));
    home = testHome();
    home.api.root = "http://127.0.0.1:56279/api/v1/";
    home.signedIn(
        home.api.call(
            "auth/login",
            Main.obj(
                "email",
                u.getString("email"),
                "password",
                u.getString("password"),
                "mfaCode",
                currentCode(u))),
        false);
    waitForScreen();
    String sku = "MEDIA-" + UUID.randomUUID();
    String key =
        home.api
            .save(
                home.path(),
                Main.obj(
                    "action",
                    "create",
                    "product",
                    Main.obj(
                        "sku",
                        sku,
                        "catalogueGroup",
                        "other",
                        "baseNameI18n",
                        Main.obj("en", "Travel soap"),
                        "isActive",
                        false,
                        "basePriceMinor",
                        45000)))
            .getString("id");
    new Pricing(home).reload(() -> home.directory(false));
    waitForScreen();
    text("Hidden").performClick();
    waitForScreen();
    assertNotNull(text("Travel soap"));
    home.details(home.product(key));
    waitForScreen();
    shot("hidden");
    tapTile("Edit product");
    ((EditText) control("Product name")).setText("Travel hand soap");
    ((EditText) control("Product description")).setText("For travel");
    ((EditText) control("Pack size")).setText("40 g");
    shot("edit");
    text("Review changes").performClick();
    confirmSheet("Save changes");
    assertEquals("Travel hand soap", Main.name(home.product(key)));
    assertEquals("For travel", home.product(key).getString("description"));
    tapTile("Product photos");
    text("Choose from gallery").performClick();
    assertEquals(
        android.provider.MediaStore.ACTION_PICK_IMAGES,
        Shadows.shadowOf(home).getNextStartedActivityForResult().intent.getAction());
    home.onActivityResult(PhotoCapture.GALLERY, 0, null);
    waitForScreen();
    assertTrue(Main.rows(home.product(key), "photos").isEmpty());
    text("Choose from gallery").performClick();
    android.net.Uri chosen = android.net.Uri.parse("content://test.gallery/123");
    Shadows.shadowOf(home.getContentResolver())
        .registerInputStream(chosen, new java.io.ByteArrayInputStream(photo(0xffabc955)));
    home.onActivityResult(PhotoCapture.GALLERY, -1, new android.content.Intent().setData(chosen));
    waitForScreen();
    assertEquals("Review photo", home.heading);
    text("Save photo").performClick();
    waitForScreen();
    String cover = home.product(key).getString("image");
    assertTrue(cover.endsWith(".webp"));
    tapTile("Product photos");
    for (int n = 0;
        n < 100
            && views.stream()
                .noneMatch(v -> v instanceof ImageView && ((ImageView) v).getDrawable() != null);
        n++) {
      Thread.sleep(50);
      Shadows.shadowOf(Looper.getMainLooper()).idle();
    }
    assertTrue(
        views.stream()
            .anyMatch(v -> v instanceof ImageView && ((ImageView) v).getDrawable() != null));
    shot("photos");
    Shadows.shadowOf(home.getApplication()).grantPermissions(android.Manifest.permission.CAMERA);
    text("Take photo").performClick();
    android.content.Intent camera = Shadows.shadowOf(home).getNextStartedActivityForResult().intent;
    assertEquals(android.provider.MediaStore.ACTION_IMAGE_CAPTURE, camera.getAction());
    android.net.Uri output = camera.getParcelableExtra(android.provider.MediaStore.EXTRA_OUTPUT);
    assertEquals(CaptureProvider.AUTHORITY, output.getAuthority());
    java.io.File temp = new java.io.File(home.getCacheDir(), output.getLastPathSegment());
    java.nio.file.Files.write(temp.toPath(), photo(0xff4b7aff));
    home.onActivityResult(PhotoCapture.CAMERA, -1, null);
    waitForScreen();
    assertFalse(temp.exists());
    text("Save photo").performClick();
    waitForScreen();
    assertEquals(2, Main.rows(home.product(key), "photos").size());
    tapTile("Product photos");
    text("Order, image fit & alt text").performClick();
    waitForScreen();
    ((Spinner) control("Image fit")).setSelection(1);
    ((EditText) control("Alternative text")).setText("Soap cover");
    text("Review changes").performClick();
    confirmSheet("Confirm changes");
    assertEquals("contain", home.product(key).getString("imageFit"));
    assertEquals("Soap cover", Main.rows(home.product(key), "photos").get(0).getString("alt"));
    tapTile("Product photos");
    text("Make cover").performClick();
    confirmSheet("Set cover");
    assertNotEquals(cover, home.product(key).getString("image"));
    tapTile("Product photos");
    text("Remove").performClick();
    confirmSheet("Remove photo");
    assertEquals(cover, home.product(key).getString("image"));
    tapTile("Product photos");
    text("Replace").performClick();
    scan(home.sheet.getWindow().getDecorView());
    labels.stream()
        .filter(v -> v.getText().toString().equals("Choose from gallery"))
        .reduce((one, two) -> two)
        .orElseThrow()
        .performClick();
    Shadows.shadowOf(home.getContentResolver())
        .registerInputStream(chosen, new java.io.ByteArrayInputStream(photo(0xfff57e33)));
    home.onActivityResult(PhotoCapture.GALLERY, -1, new android.content.Intent().setData(chosen));
    waitForScreen();
    text("Save photo").performClick();
    waitForScreen();
    assertEquals(1, Main.rows(home.product(key), "photos").size());
    assertNotEquals(cover, home.product(key).getString("image"));
    tapTile("Publish product");
    shot("publish");
    text("Review publication").performClick();
    confirmSheet("Confirm publication");
    assertTrue(home.product(key).getBoolean("active"));
    tapTile("Hide product");
    confirmSheet("Confirm hide");
    assertFalse(home.product(key).getBoolean("active"));
    assertEquals(45000, home.product(key).getInt("basePriceMinor"));
    assertEquals(sku, home.product(key).getString("sku"));
  }

  @Test
  public void resizeAndValidatePhoto() throws Exception {
    assertThrows(
        java.io.IOException.class,
        () -> PhotoCapture.encode(new java.io.ByteArrayInputStream(new byte[] {0, 1, 2})));
    int[] pixels = new int[1400 * 1400];
    Random random = new Random(7);
    for (int i = 0; i < pixels.length; i++) pixels[i] = random.nextInt() | 0xff000000;
    android.graphics.Bitmap original =
        android.graphics.Bitmap.createBitmap(
            pixels, 1400, 1400, android.graphics.Bitmap.Config.ARGB_8888);
    java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream();
    original.compress(android.graphics.Bitmap.CompressFormat.JPEG, 96, out);
    original.recycle();
    byte[] resized =
        android.util.Base64.decode(
            PhotoCapture.encode(new java.io.ByteArrayInputStream(out.toByteArray())),
            android.util.Base64.NO_WRAP);
    assertTrue(resized.length <= 400000);
    android.graphics.Bitmap result =
        android.graphics.BitmapFactory.decodeByteArray(resized, 0, resized.length);
    assertTrue(result.getWidth() < 1200);
    assertEquals(result.getWidth(), result.getHeight());
    result.recycle();
  }

  private void assertThumbnail() throws Exception {
    for (int n = 0; n < 150; n++) {
      Shadows.shadowOf(Looper.getMainLooper()).idle();
      if (views.stream()
          .anyMatch(v -> v instanceof ImageView && ((ImageView) v).getDrawable() != null)) return;
      Thread.sleep(50);
    }
    fail("Product thumbnail did not load");
  }

  private void submitScan(String code) throws Exception {
    ((EditText) control("Scan or type")).setText(code);
    text("Use this code").performClick();
    waitForScreen();
  }

  @Test
  public void catalogueScanRoundTrip() throws Exception {
    JSONObject u = new JSONObject(System.getenv("HV_QA_USER"));
    home = testHome();
    home.api.root = "http://127.0.0.1:56279/api/v1/";
    home.signedIn(
        home.api.call(
            "auth/login",
            Main.obj(
                "email",
                u.getString("email"),
                "password",
                u.getString("password"),
                "mfaCode",
                currentCode(u))),
        false);
    waitForScreen();
    home.prefs.edit().putBoolean("asked", true).apply();
    Shadows.shadowOf(home.getApplication()).denyPermissions(android.Manifest.permission.CAMERA);
    home.directory(false);
    waitForScreen();
    ((Spinner) control("Group / menu")).setSelection(1);
    Shadows.shadowOf(Looper.getMainLooper()).idle();
    control("List view").performClick();
    waitForScreen();
    Catalogue catalogue = home.visibleCatalogue;
    JSONObject drink =
        catalogue.matches.stream()
            .filter(p -> !Main.val(p, "image").isEmpty() && p.optBoolean("active"))
            .findFirst()
            .orElseThrow();
    String name = Main.name(drink);
    ((EditText) control("Search by name")).setText(Main.val(drink, "sku"));
    waitForScreen();
    tapTile(name);
    text("Scan to link a barcode").performClick();
    waitForScreen();
    home.onBackPressed();
    waitForScreen();
    assertSame(catalogue, home.visibleCatalogue);
    assertEquals(1, catalogue.group);
    assertTrue(control("List view").isSelected());
    assertEquals(
        Main.val(drink, "sku"), ((EditText) control("Search by name")).getText().toString());
    tapTile(name);
    text("Scan to link a barcode").performClick();
    waitForScreen();
    String barcode = "HS-" + UUID.randomUUID().toString().substring(0, 10);
    submitScan(barcode);
    ((EditText) control("Verified size")).setText("Single bottle");
    text("Submit barcode").performClick();
    waitForScreen();
    assertSame(catalogue, home.visibleCatalogue);
    assertEquals(1, catalogue.group);
    assertTrue(control("List view").isSelected());
    text("With codes").performClick();
    waitForScreen();
    assertSame(drink, catalogue.matches.get(0));
    assertThumbnail();
    shot("list-linked");
    text("Without codes").performClick();
    waitForScreen();
    assertTrue(catalogue.matches.isEmpty());
    control("Find product by barcode").performClick();
    waitForScreen();
    submitScan(barcode);
    assertEquals("Product details", home.heading);
    assertNotNull(text(name));
    control("Back").performClick();
    waitForScreen();
    assertSame(catalogue, home.visibleCatalogue);
    assertEquals(1, catalogue.group);
    assertTrue(catalogue.withoutCodes.isSelected());
    control("Find product by barcode").performClick();
    waitForScreen();
    submitScan("HS-UNKNOWN-000");
    assertEquals("Code not linked", home.heading);
    assertTrue(labels.stream().noneMatch(v -> v.getText().toString().equals("Submit barcode")));
    text("Back to products").performClick();
    waitForScreen();
    assertSame(catalogue, home.visibleCatalogue);
    catalogue.withoutCodes.performClick();
    waitForScreen();
    assertFalse(catalogue.withoutCodes.isSelected());
    ((EditText) control("Search by name")).setText("");
    waitForScreen();
    assertThumbnail();
    shot("list-red");
    home.onBackPressed();
    waitForScreen();
    assertEquals(barcode, home.model.getJSONArray("links").getJSONObject(0).getString("code"));
    assertThumbnail();
    shot("home-overview");
    home.scroll.scrollTo(0, home.scroll.getChildAt(0).getHeight());
    shot("recent");
  }

  @Test
  public void studioRoundTrip() throws Exception {
    JSONObject u = new JSONObject(System.getenv("HV_QA_USER"));
    home = testHome();
    home.api.root = "http://127.0.0.1:56279/api/v1/";
    home.signedIn(
        home.api.call(
            "auth/login",
            Main.obj(
                "email",
                u.getString("email"),
                "password",
                u.getString("password"),
                "mfaCode",
                currentCode(u))),
        false);
    waitForScreen();
    assertNotNull(home.model.optJSONObject("studio"));
    String sku = "STUDIO-" + UUID.randomUUID().toString().substring(0, 10);
    String key =
        home.api
            .save(
                home.path(),
                Main.obj(
                    "action",
                    "create",
                    "product",
                    Main.obj(
                        "sku",
                        sku,
                        "baseNameI18n",
                        Main.obj("en", "Sample soap"),
                        "catalogueGroup",
                        "other",
                        "basePriceMinor",
                        70000,
                        "isActive",
                        false)))
            .getString("id");
    Pricing form = new Pricing(home);
    form.reload(() -> form.open(key, home::home));
    waitForScreen();
    tapTile("Product Studio");
    shot("studio");
    tapTile("SKU & review");
    ((EditText) control("Internal SKU")).setText(sku + "-B");
    text("Requires review").performClick();
    text("Review changes").performClick();
    confirmSheet("Confirm changes");
    assertTrue(home.product(key).optBoolean("reviewRequired"));
    tapTile("Product Studio");
    tapTile("Outlets & service");
    JSONObject outlet = Main.rows(home.model, "outlets").get(0);
    tapTile(Main.name(outlet));
    if (!((CheckBox) text("Assigned to this outlet")).isChecked())
      text("Assigned to this outlet").performClick();
    text("Use separate outlet stock").performClick();
    text("Featured product").performClick();
    text("All day").performClick();
    text("lunch").performClick();
    shot("outlet");
    text("Review changes").performClick();
    confirmSheet("Confirm changes");
    JSONObject listing = Pricing.binding(home.product(key), Main.id(outlet));
    assertEquals("outlet", listing.getString("stockMode"));
    assertEquals("lunch", listing.getJSONArray("availabilityWindows").getString(0));
    assertTrue(listing.getBoolean("featured"));
    tapTile("Product Studio");
    tapTile("Inventory");
    ((EditText) control("Reason for movement")).setText("Opening balance");
    text("Review changes").performClick();
    confirmSheet("Confirm changes");
    assertTrue(home.product(key).getBoolean("tracked"));
    tapTile("Product Studio");
    tapTile("Dietary & allergens");
    text("vegan").performClick();
    text("Review changes").performClick();
    confirmSheet("Confirm changes");
    assertEquals("vegan", home.product(key).getJSONArray("dietaryTags").getString(0));
    tapTile("Product Studio");
    tapTile("Modifiers");
    text("Add modifier group").performClick();
    waitForScreen();
    ((EditText) control("Group name")).setText("Wrap");
    ((EditText) control("Option name")).setText("Gift box");
    text("Review changes").performClick();
    confirmSheet("Confirm changes");
    assertEquals(1, Main.rows(home.product(key), "modifierGroups").size());
    tapTile("Product Studio");
    tapTile("Translations");
    tapTile("French · fr");
    ((EditText) control("Translated name")).setText("Savon");
    text("Approve this version").performClick();
    text("Review changes").performClick();
    confirmSheet("Confirm changes");
    assertEquals("Savon", Main.name(Main.rows(home.product(key), "translations").get(0)));
    tapTile("Product Studio");
    tapTile("Change history");
    assertNotNull(text("Before & after"));
    shot("history");
    JSONObject payload =
        Main.obj(
            "action",
            "edit",
            "menuItemId",
            key,
            "expectedRevision",
            home.product(key).getInt("revision"),
            "changes",
            Main.obj("reviewRequired", false));
    Drafts drafts = new Drafts(home);
    drafts.offer(payload);
    confirmSheet("Keep draft");
    assertEquals(1, drafts.all().length());
    tapTile("edit · Sample soap");
    text("Check server version").performClick();
    waitForScreen();
    text("Submit reviewed draft").performClick();
    confirmSheet("Submit");
    assertEquals(0, drafts.all().length());
    assertFalse(home.product(key).getBoolean("reviewRequired"));
    home.directory(false);
    waitForScreen();
    text("Filter & sort").performClick();
    waitForScreen();
    text("Apply filters").performClick();
    waitForScreen();
    text("More actions").performClick();
    waitForScreen();
    assertNotNull(text("Print or save PDF"));
    text("Sample soap · " + sku + "-B").performClick();
    text("Review bulk changes").performClick();
    confirmSheet("Apply changes");
    assertFalse(Pricing.binding(home.product(key), Main.id(outlet)).getBoolean("isAvailable"));
    new Drafts(home).offer(payload);
    confirmSheet("Keep draft");
    tapTile("edit · Sample soap");
    text("Check server version").performClick();
    waitForScreen();
    assertTrue(
        labels.stream()
            .anyMatch(t -> t.getText().toString().startsWith("The server version changed")));
    text("Discard draft").performClick();
    confirmSheet("Discard");
    assertEquals(0, drafts.all().length());
  }

  @Test
  public void photoCutoutAndDocuments() throws Exception {
    home = testHome();
    JSONObject item = Main.obj("id", "1", "name", "Sample drink", "sku", "BOTTLE");
    home.settings = Main.obj("labels", true);
    home.model = Main.obj("property", "Sample hotel");
    Documents doc = new Documents(home, item);
    for (String file : Arrays.asList("label", "details")) {
      try (java.io.OutputStream out = new java.io.FileOutputStream("sku-" + file + ".pdf")) {
        doc.render(
            out,
            file.equals("label") ? Main.obj("code", "1234567890128", "item_id", "1") : null,
            true,
            1,
            new android.os.CancellationSignal(),
            new android.print.PageRange[] {android.print.PageRange.ALL_PAGES});
      }
    }
    try (java.io.InputStream model = new java.io.FileInputStream(System.getenv("SKU_MODEL"));
        java.io.InputStream in = new java.io.FileInputStream(System.getenv("SKU_TEST_PHOTO"))) {
      android.graphics.Bitmap source = android.graphics.BitmapFactory.decodeStream(in);
      float[] alpha = PhotoStudio.predict(source, model);
      android.graphics.Bitmap result =
          PhotoStudio.compose(source, alpha, 8, 8, 10, 10, "transparent", false);
      assertEquals(1200, result.getWidth());
      assertEquals(0, result.getPixel(0, 0) >>> 24);
      assertTrue((result.getPixel(600, 600) >>> 24) > 150);
      try (java.io.OutputStream out = new java.io.FileOutputStream("cutout.png")) {
        result.compress(android.graphics.Bitmap.CompressFormat.PNG, 100, out);
      }
      assertTrue(PhotoCapture.compress(result).length() < 950000);
    }
  }

  @Test
  public void priceRules() {
    assertEquals(170000, Matrix.calculate(4, 100000, 4000, 100000, 10000));
    assertEquals(9900, Matrix.calculate(2, 11000, 1000, 0, 1));
    assertEquals(12000, Matrix.calculate(1, 10000, 2000, 0, 1));
    try {
      Matrix.calculate(4, 10000, 10000, 10000, 10);
      fail();
    } catch (IllegalArgumentException expected) {
    }
  }

  @Test
  public void privateQueues() {
    home = testHome();
    assertTrue(Vault.write(home, "staff1", "private draft"));
    String encrypted = home.prefs.getString("staff1", "");
    assertFalse(encrypted.contains("private draft"));
    assertEquals("private draft", Vault.read(home, "staff1", ""));
    home.prefs.edit().putString("staff2", encrypted).apply();
    assertEquals("", Vault.read(home, "staff2", ""));
  }

  @Test
  public void batchPrinting() throws Exception {
    home = testHome();
    JSONObject p = Main.obj("id", "1", "name", "Sample", "sku", "ref");
    home.settings = Main.obj("labels", true);
    home.model = Main.obj("property", "Hotel", "products", new org.json.JSONArray().put(p));
    Labels labels = new Labels(new Documents(home, p));
    labels.w = 58;
    labels.h = 35;
    JSONObject link = Main.obj("code", "1234567890128", "item_id", "1");
    android.graphics.Bitmap b = labels.image(link);
    assertEquals(464, b.getWidth());
    assertTrue(Labels.raster(b).length >= 464 * 280 / 8);
    byte[] raster = Labels.raster(b);
    assertSame(raster, DirectPrint.encode(0, raster, b.getWidth(), b.getHeight()));
    for (int lang = 1; lang <= 3; lang++) {
      byte[] packet = DirectPrint.encode(lang, raster, b.getWidth(), b.getHeight());
      assertTrue(packet.length > raster.length);
      String protocol = new String(packet, java.nio.charset.StandardCharsets.ISO_8859_1);
      assertTrue(protocol.startsWith(new String[] {"", "^XA", "SIZE ", "! 0 "}[lang]));
      assertTrue(protocol.endsWith(new String[] {"", "^XZ\r\n", "PRINT 1\r\n", "PRINT\r\n"}[lang]));
    }
    assertEquals("750 ml", PackReader.quantity("Drink 750 ml"));
    assertEquals("", PackReader.quantity("TDH-0001"));
    try (java.io.FileOutputStream out = new java.io.FileOutputStream("sku-A4.pdf")) {
      labels.sheet(out, Collections.singletonList(link), 40);
    }
  }

  @Test
  public void interruptedForms() throws Exception {
    home = testHome();
    home.access = Main.obj("admin", true);
    home.scope = "user:property";
    home.settings = Main.obj("offline", true);
    home.page("Test form", home::home);
    EditText first = home.input("Example", "", 1);
    EditGuard.watch(home, "1");
    first.setText("Draft");
    assertTrue(home.guard.checkpoint());
    home.page("Test form", home::home);
    EditText next = home.input("Example", "", 1);
    EditGuard.watch(home, "1");
    confirmSheet("Restore fields");
    assertEquals("Draft", next.getText().toString());
    home.guard.clear();
    assertFalse(home.prefs.contains(home.guard.key));
  }

  @Test
  public void storeDocumentsRoundTrip() throws Exception {
    assertEquals("ABC-554", Stores.invoiceSuggestion("Invoice No. ABC-554"));
    assertEquals("", Stores.invoiceSuggestion("Invoice date 20/01/2026"));

    JSONObject u = new JSONObject(System.getenv("HV_QA_USER"));
    home = testHome();
    home.api.root = "http://127.0.0.1:56279/api/v1/";
    home.signedIn(
        home.api.call(
            "auth/login",
            Main.obj(
                "email",
                u.getString("email"),
                "password",
                u.getString("password"),
                "mfaCode",
                currentCode(u))),
        false);
    waitForScreen();
    assertNotNull(home.model.optJSONObject("studio"));

    Stores stores = new Stores(home);
    stores.load(home::home);
    waitForScreen();
    assertNotNull(stores.data);
    stores.centre(-1);
    waitForScreen();
    assertNotNull(text("Scan opening stock"));
    stores.daily();
    waitForScreen();
    assertNotNull(text("Seven-day reconciliation"));
    stores.accounting(Main.val(stores.data, "today"));
    waitForScreen();
    assertEquals("Reconciliation", home.heading);
    stores.supplierDesk();
    waitForScreen();
    assertEquals("Suppliers", home.heading);
    stores.basket(new LinkedHashMap<>());
    waitForScreen();
    stores.diagnostics();
    waitForScreen();
    assertNotNull(text("Test thermal printer"));
    stores.simulate(20, 0, 0, 0, new ArrayList<>());
    waitForScreen();
    assertNotNull(text("Request 6"));
    for (int n = 0; n < Stores.workspaces.length; n++) stores.centre(n);
    for (String action :
        Arrays.asList(
            "Classify",
            "OpeningLedger",
            "StatementCase",
            "Conversion",
            "Certificate",
            "SupplyRoute",
            "Escalation",
            "VendorImport",
            "Loan",
            "Urgent",
            "PurposeIssue",
            "ServingPlan",
            "BinRound",
            "UsageShift",
            "BottleRound",
            "CashAllocation",
            "InviteBids",
            "CompanyBill",
            "CompanyReceipt",
            "GuestAdvance",
            "SpreadCost",
            "MenuTarget",
            "EventPlan",
            "AcknowledgeRisk",
            "LinkCorrection",
            "Recipe")) {
      JSONObject form26 = stores.lookupForm(action);
      assertNotNull(action, form26);
      stores.edit(form26, null, new JSONObject(), stores::home);
    }
    stores.home();
    waitForScreen();
    boolean original = home.settings.optBoolean("offline");
    Pricing.put(home.settings, "offline", true);
    stores.rememberForms();
    assertTrue(stores.allowLocalForms());
    for (JSONObject form : Main.rows(home.storeDraftForms, "forms"))
      assertTrue(
          Arrays.asList(
                  "Loan",
                  "Urgent",
                  "PurposeIssue",
                  "Count",
                  "Shipment",
                  "Transfer",
                  "Loss",
                  "Handover",
                  "Incident",
                  "Keg",
                  "LinenLife",
                  "Roster",
                  "EventPlan",
                  "InviteBids",
                  "AcknowledgeRisk")
              .contains(form.getString("action")));
    String scope = home.scope;
    home.scope = "different";
    assertFalse(stores.allowLocalForms());
    home.scope = scope;
    home.storeDraftTime -= 900001;
    assertFalse(stores.allowLocalForms());
    Pricing.put(home.settings, "offline", original);
    text("New document").performClick();
    waitForScreen();
    text("Add location").performClick();
    waitForScreen();
    String location = "Mobile " + UUID.randomUUID().toString().substring(0, 8);
    ((EditText) views.stream().filter(v -> v instanceof EditText).findFirst().get())
        .setText(location);
    ((Spinner) views.stream().filter(v -> v instanceof Spinner).findFirst().get()).setSelection(1);
    text("Review add location").performClick();
    confirmSheet("Confirm");
    waitForScreen();
    assertTrue(stores.data.optJSONArray("locations").toString().contains(location));
    JSONObject record =
        Main.rows(stores.data, "records").stream()
            .filter(d -> d.optJSONObject("details").optString("name").equals(location))
            .findFirst()
            .get();
    Documents documents = new Documents(home, Collections.emptyList(), "");
    assertEquals(record, stores.findReference(record.getString("ref")));
    assertNull(stores.findReference("ST-missing"));
    assertEquals(record, stores.findReference("HS-DOC-" + record.getString("id")));
    documents.storeRef = record.getString("ref");
    documents.storeText = stores.summary(record);
    java.io.ByteArrayOutputStream bytes = new java.io.ByteArrayOutputStream();
    documents.render(
        bytes,
        null,
        false,
        1,
        new android.os.CancellationSignal(),
        new android.print.PageRange[] {android.print.PageRange.ALL_PAGES});
    assertTrue(bytes.size() > 100);
    stores.save(Main.obj("body", Main.obj("request", "offline-test"), "text", "test"));
    assertTrue(stores.drafts().has("offline-test"));
    stores.remove("offline-test");
    assertFalse(stores.drafts().has("offline-test"));
  }

  @Test
  public void receiptScanningPreservesBatchAndHandlesPacks() {
    String t = Stores.addLine("S1,3,20,LOT,2027-11-01", "S1", 12, "Unload");
    assertEquals("S1,15,20,LOT,2027-11-01", t);
    assertEquals(t + "\nS2,6,,", Stores.addLine(t, "S2", 6, "Unload"));
    assertEquals("G1,2", Stores.addLine("", "G1", 2, "Enter"));
    assertThrows(
        IllegalArgumentException.class, () -> Stores.addLine("X,1000000000", "X", 3, "Enter"));
  }

  @org.junit.Test
  public void inventoryFilesAndTotals() throws Exception {
    org.junit.Assert.assertEquals(
        "1500.00", Stores.invoiceTotal("Subtotal 500\nGrand total: NGN 1,500.00"));
    org.junit.Assert.assertEquals("", Stores.invoiceTotal("Subtotal 500"));
    org.junit.Assert.assertEquals("ABC,1,20", StockFile.parse("SKU,qty,cost\nABC,1,20".getBytes()));
    org.junit.Assert.assertThrows(Exception.class, () -> StockFile.parse("=1+1,4".getBytes()));
  }

  @Test
  public void thermalPaperAndRetryConsent() throws Exception {
    for (int w : new int[] {384, 576}) {
      android.graphics.Bitmap bitmap = Stores.ticket("ST-1 · Inventory issue\nCafé · 2 bottles", w);
      assertEquals(w, bitmap.getWidth());
      assertEquals(29, Labels.raster(bitmap)[0]);
      bitmap.recycle();
    }
    JSONObject draft = Main.obj("body", Main.obj("action", "Shipment"));
    assertFalse(Stores.eligible(draft));
    draft.put("approvedForSync", true);
    assertTrue(Stores.eligible(draft));
    draft.put("body", Main.obj("action", "GuestCharge"));
    assertFalse(Stores.eligible(draft));
    draft.put("body", Main.obj("action", "Approve"));
    assertFalse(Stores.eligible(draft));
  }

  @Test
  public void rapidCountsAndCsv() throws Exception {
    assertEquals("B1,5", Stores.addLine("B1,2", "B1", 3, "EndRoster"));
    assertEquals(
        "B1,2.50\nB2,-1", StockFile.parse("reference,amount\nB1,2.50\nB2,-1".getBytes(), true));
    assertThrows(java.io.IOException.class, () -> StockFile.parse("B1,3.111".getBytes(), true));
    assertThrows(java.io.IOException.class, () -> StockFile.parse("B2,-1".getBytes()));
    byte[] workbook =
        StockWorkbook.write(Arrays.asList(Arrays.asList("=1+1", "Test & <sku>", "001")));
    boolean verified = false;
    try (java.util.zip.ZipInputStream in =
        new java.util.zip.ZipInputStream(new java.io.ByteArrayInputStream(workbook))) {
      java.util.zip.ZipEntry entry;
      while ((entry = in.getNextEntry()) != null)
        if (entry.getName().endsWith("sheet1.xml")) {
          org.w3c.dom.Document doc =
              javax.xml.parsers.DocumentBuilderFactory.newInstance()
                  .newDocumentBuilder()
                  .parse(new java.io.ByteArrayInputStream(in.readAllBytes()));
          assertEquals("=1+1", doc.getElementsByTagName("t").item(0).getTextContent());
          assertEquals("Test & <sku>", doc.getElementsByTagName("t").item(1).getTextContent());
          assertEquals("001", doc.getElementsByTagName("t").item(2).getTextContent());
          assertEquals(0, doc.getElementsByTagName("f").getLength());
          verified = true;
        }
    }
    assertTrue(verified);
    assertEquals(80, Stores.countedUnits("3", "8", 24));
    assertEquals("A1,2\nB2,0", Stores.replaceCount("B2,5\nA1,2", "B2", 0));
    assertTrue(Stores.cell("=1+1").contains("'="));
    try {
      Stores.countedUnits("50000000", "0", 99999);
      throw new AssertionError();
    } catch (IllegalArgumentException ok) {
    }
  }

  @Test
  public void scaleAndSupplierReview() {
    assertEquals(1250, Stores.scaleGrams("1.250 kg", "g"));
    assertEquals(780, Stores.scaleGrams("780g", "grams"));
    for (String bad : Arrays.asList("1.5g", "-4kg", "2,3456kg", "2lb", "1e3")) {
      try {
        Stores.scaleGrams(bad, "g");
        fail("Invalid mass");
      } catch (IllegalArgumentException | ArithmeticException expected) {
      }
    }
    try {
      Stores.scaleGrams("1kg", "bottle");
      fail("Wrong unit");
    } catch (IllegalArgumentException expected) {
    }
    assertTrue(Stores.priceCheck(new String[] {"AA", "3", "5.50"}, "AA,3,5").contains("differs"));
    assertTrue(Stores.priceCheck(new String[] {"AA", "3", "5.00"}, "AA,3,5").contains("matches"));
  }

  @Test
  public void stockRouteScansAndOfflineLimits() throws Exception {
    for (String type : Arrays.asList("Classify", "SupplyRoute")) {
      assertEquals("SKU1\nSKU2", Stores.addLine("SKU1", "SKU2", 3, type));
      assertEquals("SKU1", Stores.addLine("SKU1", "SKU1", 1, type));
    }
    for (String type : Arrays.asList("Loan", "PurposeIssue", "Urgent")) {
      JSONObject request = Main.obj("action", type);
      JSONObject draft = Main.obj("approvedForSync", true, "body", request);
      assertTrue(Stores.eligible(draft));
      request.put("id", "existing");
      assertFalse(Stores.eligible(draft));
    }
  }

  @Test
  public void statementColumnsAndOutletMatching() throws Exception {
    String rows =
        StockFile.mapColumns(
            Arrays.asList("Date,Value,Ref", "01,24.5,ABC", "02,70,DEF", "03,24.50,ABC"), 2, 1, 1);
    assertEquals("ABC,24.5\nDEF,70\nABC,24.50", rows);
    JSONObject result =
        Stores.matchLines(
            rows,
            "A",
            Arrays.asList(
                new JSONObject("{source:'A',product:'ABC',allocation:'p1,24.50'}"),
                new JSONObject("{source:'B',product:'DEF',allocation:'p2,70.00'}")));
    assertEquals("p1,24.5", result.getString("allocation"));
    assertEquals("DEF,70\nABC,24.50", result.getString("review"));
    assertThrows(
        java.io.IOException.class, () -> StockFile.mapColumns(Arrays.asList("ABC,=12"), 0, 1, 0));
  }
}
