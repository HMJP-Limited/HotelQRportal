package com.hotelqr.sku;

import android.app.*;
import android.content.*;
import android.graphics.*;
import android.graphics.drawable.GradientDrawable;
import android.media.*;
import android.os.*;
import android.text.*;
import android.view.*;
import android.widget.*;
import java.io.*;
import java.math.BigDecimal;
import java.net.*;
import java.util.*;
import java.util.concurrent.*;
import org.json.*;

public final class Main extends Activity {
  static final int INK = 0xff123d3b,
      MINT = 0xffe2f4ed,
      GOLD = 0xffffd889,
      PAPER = 0xfff4f7f5,
      GRAY = 0xff49635e;
  final ExecutorService requests = Executors.newSingleThreadExecutor(),
      pictures = Executors.newFixedThreadPool(2);
  final Handler ui = new Handler(Looper.getMainLooper());
  final Runnable timeout =
      () -> {
        if (this.user != null) {
          logout();
          toast("Session locked. Sign in to continue.");
        }
      };
  Api api;
  SharedPreferences prefs;
  JSONObject user, model, settings, access;
  String property = "", scope = "", heading = "", purpose = "", last = "";
  LinearLayout root, body;
  ScrollView scroll;
  CameraScan camera;
  Runnable back, cameraPermission;
  boolean loading = false;
  int generation = 0;

  static JSONObject obj(Object... pairs) {
    JSONObject o = new JSONObject();
    try {
      for (int i = 0; i < pairs.length; i += 2) o.put((String) pairs[i], pairs[i + 1]);
    } catch (JSONException e) {
      throw new IllegalArgumentException(e);
    }
    return o;
  }

  static List<JSONObject> rows(JSONObject source, String key) {
    List<JSONObject> l = new ArrayList<>();
    JSONArray a = source.optJSONArray(key);
    if (a != null) for (int i = 0; i < a.length(); i++) l.add(a.optJSONObject(i));
    return l;
  }

  static String val(JSONObject item, String key) {
    return item.isNull(key) ? "" : item.optString(key);
  }

  static String name(JSONObject p) {
    return val(p, "name");
  }

  static String id(JSONObject p) {
    return val(p, "id");
  }

  List<JSONObject> products() {
    return rows(model, "products");
  }

  JSONObject product(String id) {
    for (JSONObject item : products()) if (id(item).equals(id)) return item;
    return null;
  }

  JSONObject active(String item) {
    for (JSONObject l : rows(model, "links"))
      if (l.optString("item_id").equals(item) && l.optString("state").equals("active")) return l;
    return null;
  }

  int dp(int n) {
    return Math.round(n * getResources().getDisplayMetrics().density);
  }

  GradientDrawable box(int color, int radius) {
    GradientDrawable d = new GradientDrawable();
    d.setColor(color);
    d.setCornerRadius(dp(radius));
    return d;
  }

  <T extends View> T place(LinearLayout parent, T view, int height) {
    LinearLayout.LayoutParams lp =
        parent.getOrientation() == LinearLayout.HORIZONTAL
            ? new LinearLayout.LayoutParams(0, height, 1)
            : new LinearLayout.LayoutParams(-1, height);
    lp.setMargins(dp(3), dp(4), dp(3), dp(4));
    parent.addView(view, lp);
    return view;
  }

  LinearLayout layout(int direction, int color) {
    LinearLayout l = new LinearLayout(this);
    l.setOrientation(direction);
    l.setBackground(box(color, 18));
    return l;
  }

  LinearLayout card(int color) {
    LinearLayout l = place(body, layout(1, color), -2);
    l.setPadding(dp(14), dp(11), dp(14), dp(11));
    return l;
  }

  LinearLayout row(LinearLayout parent) {
    return place(parent, layout(0, 0), -2);
  }

  TextView text(LinearLayout p, String s, int size, int color, boolean bold) {
    TextView t = place(p, new TextView(this), -2);
    t.setText(s);
    t.setTextSize(size);
    t.setTextColor(color);
    t.setTypeface(Typeface.create("sans-serif", bold ? Typeface.BOLD : Typeface.NORMAL));
    t.setLineSpacing(dp(1), 1);
    return t;
  }

  TextView note(String s) {
    return text(body, s, 14, GRAY, false);
  }

  Button button(LinearLayout parent, String s, int bg, Runnable fn) {
    Button b = place(parent, new Button(this), -2);
    b.setMinHeight(dp(50));
    b.setMinimumHeight(dp(50));
    b.setAllCaps(false);
    b.setText(s);
    b.setTextSize(15);
    b.setTypeface(Typeface.DEFAULT_BOLD);
    b.setTextColor(bg == INK ? Color.WHITE : INK);
    b.setPadding(dp(9), dp(11), dp(9), dp(11));
    b.setBackground(box(bg, 13));
    b.setOnClickListener(
        v -> {
          if (!loading) fn.run();
        });
    return b;
  }

  Button primary(String s, Runnable r) {
    return button(body, s, INK, r);
  }

  Button secondary(String s, Runnable r) {
    return button(body, s, MINT, r);
  }

  EditText input(String hint, String value, int kind) {
    EditText e = place(body, new EditText(this), -2);
    e.setHint(hint);
    e.setText(value);
    e.setTextColor(INK);
    e.setHintTextColor(GRAY);
    e.setInputType(kind);
    e.setSingleLine(true);
    e.setTextSize(16);
    e.setMinHeight(dp(52));
    e.setPadding(dp(15), dp(11), dp(15), dp(11));
    GradientDrawable d = box(Color.WHITE, 12);
    d.setStroke(dp(1), 0xffbecdca);
    e.setBackground(d);
    e.setContentDescription(hint);
    return e;
  }

  void toast(String value) {
    Toast.makeText(this, value, Toast.LENGTH_LONG).show();
  }

  void page(String title, Runnable previous) {
    if (camera != null) {
      camera.stop();
      camera = null;
    }
    back = previous;
    heading = title;
    root = layout(1, PAPER);
    root.setBackgroundColor(PAPER);
    root.setOnApplyWindowInsetsListener(
        (v, in) -> {
          Insets i = in.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.ime());
          v.setPadding(i.left, i.top, i.right, i.bottom);
          return in;
        });
    scroll = new ScrollView(this);
    root.addView(scroll, new LinearLayout.LayoutParams(-1, 0, 1));
    body = layout(1, PAPER);
    body.setPadding(dp(16), dp(13), dp(16), dp(20));
    scroll.addView(body);
    LinearLayout top = row(body);
    TextView brand = text(top, "HOTEL   /   SKU", 13, INK, true);
    brand.setLetterSpacing(.09f);
    brand.setGravity(Gravity.CENTER_VERTICAL);
    brand.setMinHeight(dp(46));
    if (previous != null) button(top, "‹  Back", MINT, previous);
    else if (model != null) button(top, "Sign out", Color.WHITE, this::logout);
    text(body, title, 27, INK, true);
    if (model != null) {
      note(model.optString("property"));
      LinearLayout nav = row(root);
      button(nav, "Home", Color.WHITE, this::home);
      button(nav, "Products", Color.WHITE, () -> directory(false));
      button(nav, "Scan", INK, () -> scan(null));
      button(nav, "Queue", Color.WHITE, this::queue);
    }
    setContentView(root);
    root.requestApplyInsets();
  }

  public void onCreate(Bundle saved) {
    super.onCreate(saved);
    getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
    prefs = getSharedPreferences("hotel-sku", 0);
    api = new Api(prefs);
    login();
  }

  public void onUserInteraction() {
    super.onUserInteraction();
    arm();
  }

  void arm() {
    ui.removeCallbacks(timeout);
    ui.postDelayed(timeout, 300000);
  }

  public void onBackPressed() {
    if (loading) return;
    if (back != null) back.run();
    else moveTaskToBack(true);
  }

  // Retry one capture at a time while the signed-in operator is at home or reviewing the queue.
  final Runnable replay =
      new Runnable() {
        public void run() {
          ui.postDelayed(this, 20000);
          if (loading
              || user == null
              || model == null
              || !settings.optBoolean("offline")
              || !access.optBoolean("register")
              || !hasWindowFocus()) return;
          if (!heading.startsWith("Good to see you, ") && !heading.equals("Offline queue")) return;
          JSONArray a = pending();
          if (a.length() > 0) submit(a.optJSONObject(0), true);
        }
      };

  protected void onResume() {
    super.onResume();
    ui.removeCallbacks(replay);
    ui.postDelayed(replay, 20000);
  }

  protected void onPause() {
    ui.removeCallbacks(replay);
    if (camera != null) camera.stop();
    super.onPause();
  }

  protected void onDestroy() {
    generation++;
    ui.removeCallbacksAndMessages(null);
    pictures.shutdownNow();
    requests.shutdownNow();
    super.onDestroy();
  }

  void logout() {
    generation++;
    loading = false;
    Api old = api;
    requests.submit(
        () -> {
          try {
            old.call("auth/logout", obj());
          } catch (Exception ignored) {
          }
        });
    api = new Api(prefs);
    model = null;
    user = null;
    property = "";
    scope = "";
    login();
  }

  interface Task {
    JSONObject run() throws Exception;
  }

  interface Done {
    void accept(JSONObject o);
  }

  void job(Task work, Done success, Runnable offline) {
    if (loading) return;
    loading = true;
    int start = generation;
    ProgressBar progress = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
    progress.setIndeterminate(true);
    root.addView(progress, 0, new LinearLayout.LayoutParams(-1, dp(5)));
    requests.submit(
        () -> {
          try {
            JSONObject response = work.run();
            ui.post(
                () -> {
                  if (start != generation) return;
                  loading = false;
                  root.removeView(progress);
                  success.accept(response);
                });
          } catch (Exception e) {
            ui.post(
                () -> {
                  if (start != generation) return;
                  loading = false;
                  root.removeView(progress);
                  if (e instanceof IOException && offline != null) {
                    offline.run();
                    return;
                  }
                  if (e instanceof Api.Denied && user != null) logout();
                  toast(
                      e instanceof IOException
                          ? "Connection unavailable. Check your network."
                          : e.getMessage() == null ? "Please try again" : e.getMessage());
                });
          }
        });
  }

  void login() {
    page("Sign in", null);
    LinearLayout welcome = card(INK);
    ImageView mark = place(welcome, new ImageView(this), dp(72));
    mark.setImageResource(R.drawable.mark);
    mark.setScaleType(ImageView.ScaleType.FIT_START);
    text(welcome, "Product registration", 22, Color.WHITE, true);
    text(welcome, "Connect the barcode on a pack to an existing hotel product.", 15, MINT, false);
    note("Use your hotel staff account.");
    EditText email = input("Work email", "", 33),
        pass = input("Password", "", 129),
        otp = input("Authenticator code if required", "", 2);
    primary(
        "Continue  →",
        () -> {
          JSONObject cred =
              obj(
                  "email",
                  email.getText().toString().trim(),
                  "password",
                  pass.getText().toString());
          if (otp.length() > 0)
            try {
              cred.put("mfaCode", otp.getText().toString().trim());
            } catch (Exception ignored) {
            }
          job(
              () -> api.call("auth/login", cred),
              v -> {
                pass.setText("");
                user = v.optJSONObject("user");
                arm();
                choose();
              },
              null);
        });
    note("Hotel SKU   ·   Android 1.0.0");
  }

  void choose() {
    page("Select hotel", this::logout);
    Set<String> ids = new LinkedHashSet<>();
    for (JSONObject r : rows(user, "roles")) ids.add(r.optString("propertyId"));
    for (String p : ids) {
      if (ids.size() == 1) {
        load(p);
        return;
      }
      secondary("Hotel " + p.substring(0, 8), () -> load(p));
    }
    if (ids.isEmpty()) note("Ask your administrator for a hotel assignment.");
  }

  String path() {
    return "staff/sku/" + property;
  }

  void load(String p) {
    property = p;
    scope = id(user) + ":" + p;
    job(
        () -> api.call(path(), null),
        d -> {
          model = d;
          settings = d.optJSONObject("settings");
          access = d.optJSONObject("access");
          home();
        },
        null);
    if (model == null) secondary("Retry", () -> load(p));
  }

  JSONArray pending() {
    try {
      return new JSONArray(prefs.getString(scope, "[]"));
    } catch (Exception e) {
      throw new IllegalStateException(e);
    }
  }

  void home() {
    page("Good to see you, " + name(user).split(" ")[0], null);
    int available = 0, ready = 0;
    for (JSONObject p : products())
      if (p.optBoolean("active")) {
        available++;
        if (active(id(p)) != null) ready++;
      }
    LinearLayout hero = card(INK);
    text(hero, "ACTIVE PRODUCTS LINKED", 12, GOLD, true);
    text(hero, ready + "  /  " + available, 34, Color.WHITE, true);
    ProgressBar bar =
        place(hero, new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal), dp(12));
    bar.setMax(Math.max(1, available));
    bar.setProgress(ready);
    bar.setProgressTintList(android.content.res.ColorStateList.valueOf(GOLD));
    text(
        hero,
        (available - ready) + " without codes   ·   " + pending().length() + " saved offline",
        14,
        MINT,
        false);
    if (access.optBoolean("register"))
      button(body, "＋   Register a barcode", GOLD, () -> directory(true));
    primary("Scan for price or verification", () -> scan(null));
    LinearLayout actions = row(body);
    button(actions, "All products", MINT, () -> directory(false));
    button(actions, "Refresh data", MINT, () -> load(property));
    if (access.optBoolean("stock"))
      secondary(
          "Stocktake, receive or transfer",
          () -> {
            purpose = "stock";
            scan(null);
          });
    note("Latest assignments");
    int i = 0;
    for (JSONObject l : rows(model, "links")) {
      JSONObject p = product(l.optString("item_id"));
      if (p == null) continue;
      button(body, name(p) + "   ·   " + l.optString("state"), Color.WHITE, () -> details(p));
      if (++i == 4) break;
    }
    if (i == 0) note("Select a product to link its first barcode.");
    secondary(
        "Device & scanner test",
        () -> {
          page("Scanner test", this::home);
          note(Build.MANUFACTURER + " " + Build.MODEL + "   ·   Android " + Build.VERSION.RELEASE);
          note("Last read  ·  " + (last.isEmpty() ? "No scan yet" : last));
          note(
              "Sound "
                  + settings.optBoolean("sound")
                  + "   ·   Vibration "
                  + settings.optBoolean("vibrate"));
          secondary("Test feedback", this::feedback);
          primary(
              "Test scan",
              () -> {
                purpose = "test";
                scan(null);
              });
        });
    purpose = "";
  }

  void directory(boolean missing) {
    purpose = "";
    page(missing ? "Link products" : "Products", this::home);
    EditText search = input("Search name, SKU or size", "", 1);
    LinearLayout list = place(body, layout(1, 0), -2);
    Runnable fill =
        () -> {
          list.removeAllViews();
          String q = search.getText().toString().toLowerCase(Locale.ROOT);
          int count = 0;
          for (JSONObject p : products()) {
            boolean skip = missing && (active(id(p)) != null || !p.optBoolean("active"));
            if (skip
                || !(name(p) + " " + p.optString("sku") + " " + val(p, "size"))
                    .toLowerCase(Locale.ROOT)
                    .contains(q)) continue;
            Button b =
                button(
                    list,
                    name(p)
                        + "\n"
                        + p.optString("sku")
                        + "   ·   "
                        + (p.optBoolean("active")
                            ? active(id(p)) == null ? "Unlinked" : "Linked"
                            : "Hidden"),
                    Color.WHITE,
                    () -> details(p));
            b.setGravity(Gravity.START | Gravity.CENTER_VERTICAL);
            count++;
          }
          if (count == 0) text(list, "No matching products", 15, GRAY, false);
        };
    search.addTextChangedListener(
        new TextWatcher() {
          public void beforeTextChanged(CharSequence s, int a, int b, int c) {}

          public void onTextChanged(CharSequence s, int a, int b, int c) {
            fill.run();
          }

          public void afterTextChanged(Editable e) {}
        });
    fill.run();
  }

  void productCard(JSONObject p) {
    LinearLayout c = card(Color.WHITE);
    String src = val(p, "image");
    if (src.startsWith("/")) src = "https://staff.ternopildew.ltd.ng" + src;
    if (src.startsWith("https://staff.ternopildew.ltd.ng/")
        || src.startsWith("https://order.ternopildew.com/")) {
      String address = src;
      ImageView view = place(c, new ImageView(this), dp(132));
      view.setVisibility(View.GONE);
      pictures.submit(
          () -> {
            try {
              HttpURLConnection conn = (HttpURLConnection) new URL(address).openConnection();
              conn.setInstanceFollowRedirects(false);
              conn.setConnectTimeout(4000);
              conn.setReadTimeout(5000);
              try (InputStream in = conn.getInputStream()) {
                BitmapFactory.Options opts = new BitmapFactory.Options();
                opts.inSampleSize = 3;
                Bitmap bitmap = BitmapFactory.decodeStream(in, null, opts);
                if (bitmap != null)
                  ui.post(
                      () -> {
                        view.setImageBitmap(bitmap);
                        view.setVisibility(View.VISIBLE);
                      });
              }
            } catch (Exception ignored) {
            }
          });
    }
    text(c, p.optString("sku"), 13, GRAY, true);
    text(c, name(p), 22, INK, true);
    text(
        c,
        (p.optBoolean("active") ? "Active" : "Hidden")
            + "   ·   "
            + (val(p, "size").isEmpty() ? "Confirm package size" : val(p, "size")),
        14,
        GRAY,
        false);
  }

  void details(JSONObject p) {
    page("Product details", () -> directory(false));
    productCard(p);
    if (access.optBoolean("register")) primary("Scan to link a barcode", () -> scan(p));
    for (JSONObject l : rows(model, "links"))
      if (l.optString("item_id").equals(id(p)))
        note(
            l.optString("code")
                + "   ·   "
                + l.optString("state")
                + "   ·   "
                + l.optJSONObject("details").optString("label"));
    text(body, "Outlet prices", 18, INK, true);
    for (JSONObject o : rows(model, "outlets"))
      for (JSONObject f : rows(p, "offers"))
        if (id(o).equals(f.optString("outletId"))) {
          LinearLayout r = row(body);
          text(r, name(o), 15, GRAY, false);
          text(
                  r,
                  (f.optBoolean("isAvailable") && p.optBoolean("active")
                      ? f.optString("currency")
                          + " "
                          + new BigDecimal(f.optString("priceMinor"))
                              .movePointLeft(2)
                              .toPlainString()
                      : "Unavailable"),
                  15,
                  INK,
                  true)
              .setGravity(Gravity.END);
        }
    if (access.optBoolean("stock") && p.optBoolean("tracked"))
      secondary("Manage tracked stock", () -> stock(p, 1));
  }

  void feedback() {
    if (settings.optBoolean("sound"))
      try {
        ToneGenerator t = new ToneGenerator(AudioManager.STREAM_MUSIC, 70);
        t.startTone(ToneGenerator.TONE_PROP_BEEP, 100);
        ui.postDelayed(t::release, 200);
      } catch (Exception ignored) {
      }
    if (settings.optBoolean("vibrate"))
      ((Vibrator) getSystemService(VIBRATOR_SERVICE))
          .vibrate(VibrationEffect.createOneShot(70, -1));
  }

  public void onRequestPermissionsResult(int code, String[] perm, int[] result) {
    super.onRequestPermissionsResult(code, perm, result);
    if (code == 48 && cameraPermission != null) {
      Runnable done = cameraPermission;
      cameraPermission = null;
      done.run();
    }
  }

  void scan(JSONObject p) {
    boolean ok = checkSelfPermission(android.Manifest.permission.CAMERA) == 0;
    if (!ok && !prefs.getBoolean("asked", false)) {
      prefs.edit().putBoolean("asked", true).apply();
      cameraPermission = () -> scan(p);
      requestPermissions(new String[] {android.Manifest.permission.CAMERA}, 48);
      return;
    }
    page(
        p == null ? "Scan product" : "Register barcode", p == null ? this::home : () -> details(p));
    if (p != null) note(name(p) + "   ·   " + val(p, "size"));
    if (ok) {
      camera = place(body, new CameraScan(this, v -> capture(p, v)), dp(256));
      secondary(
          "Toggle torch",
          () -> {
            if (camera != null) camera.torch();
          });
    } else note("Allow camera access in Android settings or enter the code below.");
    EditText manual =
        input(
            "Scan or type the barcode",
            "",
            InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS);
    manual.setOnEditorActionListener(
        (v, k, event) -> {
          if (event == null || event.getAction() == KeyEvent.ACTION_UP)
            capture(p, manual.getText().toString().trim());
          return true;
        });
    primary("Use this code", () -> capture(p, manual.getText().toString().trim()));
    note("Place the barcode inside the camera area. Keep the digits and both ends visible.");
  }

  static String key(String c) {
    if (c.matches("https://id[.]gs1[.]org/01/[0-9]{14}([/?#].*)?"))
      c = c.split("/")[4].substring(0, 14);
    if (!c.matches("[0-9]+")) return c.toUpperCase(Locale.ROOT);
    if (!c.matches("[0-9]{8}|[0-9]{12,14}") || c.matches("0+")) return "";
    String s = ("00000000000000" + c);
    s = s.substring(s.length() - 14);
    int n = 0;
    for (int i = 0; i < 14; i++) n += (s.charAt(i) - 48) * (i % 2 == 0 ? 3 : 1);
    return n % 10 == 0 ? s : "";
  }

  void capture(JSONObject p, String code) {
    if (loading) return;
    if (code.isEmpty()
        || code.length() > 160
        || key(code).isEmpty()
        || !(code.matches("[A-Za-z0-9._/-]{3,64}") || code.startsWith("https://id.gs1.org/01/"))) {
      toast("Invalid format or check digit. Scan again.");
      scan(p);
      return;
    }
    last = code;
    feedback();
    String mode = purpose;
    purpose = "";
    if ("test".equals(mode)) {
      page("Scan complete", this::home);
      note(code);
      return;
    }
    for (JSONObject l : rows(model, "links"))
      if (l.optString("normalized").equals(key(code)) && l.optString("state").equals("active")) {
        JSONObject target = product(l.optString("item_id"));
        if (target == null) return;
        if (p != null && !id(target).equals(id(p))) {
          page("Already assigned", this::home);
          productCard(target);
          note("You selected " + name(p) + ". A second administrator must approve a change.");
          EditText reason = input("Correction reason", "", 1);
          primary(
              "Request correction",
              () -> {
                if (reason.length() >= 3) confirm(p, code, l, reason.getText().toString());
                else toast("Add a reason.");
              });
          return;
        }
        if ("stock".equals(mode)) {
          stock(target, l.optJSONObject("details").optInt("units", 1));
          return;
        }
        details(target);
        note("Matched " + code);
        if (access.optBoolean("register"))
          primary(
              "Verify this pack",
              () ->
                  job(
                      () ->
                          api.call(
                              path(),
                              obj(
                                  "action",
                                  "verify",
                                  "id",
                                  id(l),
                                  "reason",
                                  "Physical package checked")),
                      v -> toast("Verification saved"),
                      null));
        return;
      }
    if (p != null) {
      confirm(p, code, null, "");
      return;
    }
    page("Code not linked", this::home);
    note(code);
    if (!access.optBoolean("register")) return;
    EditText search = input("Find the existing product", "", 1);
    primary(
        "Search products",
        () -> {
          String q = search.getText().toString().toLowerCase(Locale.ROOT);
          page("Select product", this::home);
          for (JSONObject x : products())
            if ((name(x) + " " + x.optString("sku")).toLowerCase(Locale.ROOT).contains(q))
              secondary(name(x) + " · " + x.optString("sku"), () -> confirm(x, code, null, ""));
        });
  }

  void confirm(JSONObject p, String code, JSONObject old, String why) {
    page("Check the pack", () -> details(p));
    productCard(p);
    note("Barcode   ·   " + code);
    EditText pack = input("Verified size and package", val(p, "size"), 1);
    EditText units = input("Units per scan", "1", 2);
    CheckBox stock = place(body, new CheckBox(this), -2);
    stock.setText("Inventory only");
    stock.setTextColor(INK);
    Runnable save =
        () -> {
          String label = pack.getText().toString().trim();
          if (label.length() < 2
              || label.length() > 64
              || !units.getText().toString().matches("[1-9][0-9]?")) {
            toast("Confirm the pack and enter 1 to 99 units.");
            return;
          }
          JSONObject entry =
              obj(
                  "item",
                  id(p),
                  "label",
                  label,
                  "code",
                  code,
                  "units",
                  Integer.parseInt(units.getText().toString()),
                  "stockOnly",
                  stock.isChecked());
          if (old != null)
            try {
              entry.put("replacement", id(old));
              entry.put("reason", why);
            } catch (Exception ignored) {
            }
          submit(entry, false);
        };
    primary(old == null ? "Submit barcode" : "Submit correction", save);
    if (old == null
        && settings.optBoolean("autoSubmit")
        && !val(p, "size").isEmpty()
        && active(id(p)) == null
        && p.optBoolean("active")) save.run();
  }

  void submit(JSONObject entry, boolean queued) {
    final String session = scope;
    job(
        () -> api.call(path(), obj("action", "register", "entries", new JSONArray().put(entry))),
        result -> {
          JSONObject r = result.optJSONArray("results").optJSONObject(0);
          if (queued) remove(entry);
          String state = r.optString("state");
          String message = state.equals("active") ? "Barcode linked" : "Submitted for review";
          toast(message);
          try {
            model
                .optJSONArray("links")
                .put(
                    obj(
                        "id",
                        id(r),
                        "item_id",
                        entry.optString("item"),
                        "normalized",
                        key(entry.optString("code")),
                        "code",
                        entry.optString("code"),
                        "details",
                        entry,
                        "state",
                        state));
          } catch (Exception ignored) {
          }
          if (queued) queue();
          else if (settings.optBoolean("continuous")) directory(true);
          else details(product(entry.optString("item")));
        },
        () -> {
          if (!session.equals(scope)) return;
          if (queued) return;
          if (!settings.optBoolean("offline")) {
            toast("Reconnect to submit.");
            return;
          }
          JSONArray a = pending();
          for (int i = 0; i < a.length(); i++)
            if (key(a.optJSONObject(i).optString("code")).equals(key(entry.optString("code")))) {
              toast("Already in your queue");
              return;
            }
          prefs.edit().putString(scope, a.put(entry).toString()).apply();
          toast("Saved for synchronization");
          queue();
        });
  }

  void remove(JSONObject entry) {
    JSONArray a = pending();
    for (int i = 0; i < a.length(); i++)
      if (a.optJSONObject(i).toString().equals(entry.toString())) {
        a.remove(i);
        break;
      }
    prefs.edit().putString(scope, a.toString()).apply();
  }

  void queue() {
    page("Offline queue", this::home);
    JSONArray a = pending();
    note(a.length() + " pending · Retries every 20 seconds here or on Home.");
    if (a.length() > 0) primary("Sync next capture", () -> submit(a.optJSONObject(0), true));
    for (int i = 0; i < a.length(); i++) {
      JSONObject e = a.optJSONObject(i), p = product(e.optString("item"));
      LinearLayout c = card(Color.WHITE);
      text(
          c,
          (p == null ? "Unavailable product" : name(p)) + " · " + e.optString("code"),
          16,
          INK,
          true);
      text(c, e.optString("label"), 14, GRAY, false);
      button(
          c,
          "Discard",
          MINT,
          () ->
              new AlertDialog.Builder(this)
                  .setMessage("Discard this saved capture?")
                  .setPositiveButton(
                      "Discard",
                      (d, k) -> {
                        remove(e);
                        queue();
                      })
                  .setNegativeButton("Keep", null)
                  .show());
    }
  }

  Spinner drop(String label, List<String> values) {
    note(label);
    Spinner s = place(body, new Spinner(this), dp(50));
    s.setAdapter(
        new ArrayAdapter<String>(this, android.R.layout.simple_spinner_dropdown_item, values));
    return s;
  }

  void stock(JSONObject p, int units) {
    if (!p.optBoolean("tracked")) {
      details(p);
      toast("Enable tracking and confirm opening balances in Product Studio first.");
      return;
    }
    page("Inventory", this::home);
    productCard(p);
    List<String> keys = new ArrayList<>(), names = new ArrayList<>();
    keys.add("shared");
    names.add("Shared stock");
    for (JSONObject f : rows(p, "offers"))
      if (f.optString("stockMode").equals("outlet"))
        for (JSONObject o : rows(model, "outlets"))
          if (id(o).equals(f.optString("outletId"))) {
            keys.add(id(o));
            names.add(name(o));
          }
    for (JSONObject b : rows(p, "balances")) {
      int n = keys.indexOf(b.optString("locationKey"));
      if (n >= 0) names.set(n, names.get(n) + " · " + b.optInt("onHand") + " on hand");
    }
    Spinner action = drop("Action", Arrays.asList("Receive", "Count", "Transfer")),
        source = drop("Location", names),
        dest = drop("Destination for transfers", names);
    EditText qty = input("Number of packs", "1", 2);
    note(units + " stock units per pack");
    EditText reason = input("Movement reason or reference", "", 1);
    String request = UUID.randomUUID().toString();
    primary(
        "Review movement",
        () -> {
          String src = keys.get(source.getSelectedItemPosition()),
              to = keys.get(dest.getSelectedItemPosition()),
              kind = action.getSelectedItem().toString().toLowerCase(Locale.ROOT);
          if (!qty.getText().toString().matches("[0-9]{1,6}") || reason.length() < 3) {
            toast("Enter quantity and reason.");
            return;
          }
          int rev = 0;
          for (JSONObject b : rows(p, "balances"))
            if (src.equals(b.optString("locationKey"))) rev = b.optInt("revision");
          int count = Integer.parseInt(qty.getText().toString());
          JSONObject change =
              obj(
                  "kind",
                  kind,
                  "source",
                  src,
                  "quantity",
                  count,
                  "unitsPerPack",
                  units,
                  "reason",
                  reason.getText().toString(),
                  "revision",
                  rev,
                  "requestId",
                  request);
          if (kind.equals("transfer"))
            try {
              change.put("destination", to);
            } catch (Exception ignored) {
            }
          new AlertDialog.Builder(this)
              .setTitle(name(p))
              .setMessage(
                  action.getSelectedItem()
                      + " "
                      + (count * units)
                      + " units at "
                      + source.getSelectedItem()
                      + (kind.equals("transfer") ? " → " + dest.getSelectedItem() : "")
                      + "?")
              .setNegativeButton("Cancel", null)
              .setPositiveButton(
                  "Confirm",
                  (d, k) ->
                      job(
                          () ->
                              api.call(
                                  path(),
                                  obj("action", "stock", "item", id(p), "operation", change)),
                          v -> {
                            toast("Stock movement recorded");
                            load(property);
                          },
                          null))
              .show();
        });
  }
}
