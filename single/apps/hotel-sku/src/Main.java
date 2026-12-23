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
import java.net.*;
import java.util.*;
import java.util.concurrent.*;
import org.json.*;

public final class Main extends Activity {
  static final int INK = 0xff0d3737,
      MINT = 0xffe2f4ed,
      GOLD = 0xffffcc73,
      PAPER = 0xfff2f6f5,
      GRAY = 0xff526b69;
  final ExecutorService requests = Executors.newSingleThreadExecutor(),
      pictures = Executors.newFixedThreadPool(2);
  final Handler ui = new Handler(Looper.getMainLooper());
  final Runnable timeout =
      () -> {
        if (this.user != null) {
          lock();
          toast("Session locked. Sign in to continue.");
        }
      };
  Vault.Keys keys = Vault::deviceKey;
  Api api;
  SharedPreferences prefs;
  JSONObject user, model, settings, access;
  int scanUnits = 1;
  java.util.function.Consumer<JSONObject> storeScan;
  String property = "", scope = "", heading = "", last = "";
  // Only the draft form definitions persist while navigating within a signed-in session.
  JSONObject storeDraftForms;
  long storeDraftTime;

  Catalogue visibleCatalogue;
  LinearLayout root, body;
  ScrollView scroll;
  CameraScan camera;
  EditGuard guard;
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
    t.setLineSpacing(dp(2), 1);
    if (size >= 20) t.setLetterSpacing(-.025f);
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
    b.setStateListAnimator(null);
    click(b, fn);
    return b;
  }

  Button primary(String s, Runnable r) {
    return button(body, s, INK, r);
  }

  Button secondary(String s, Runnable r) {
    return button(body, s, MINT, r);
  }

  EditText input(String hint, String value, int kind) {
    return input(body, hint, value, kind);
  }

  EditText input(LinearLayout parent, String hint, String value, int kind) {
    EditText e = place(parent, new EditText(this), -2);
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
    e.setOnFocusChangeListener(
        (v, focus) -> d.setStroke(dp(focus ? 2 : 1), focus ? TEAL : 0xffbecdca));
    e.setContentDescription(hint);
    return e;
  }

  void toast(String value) {
    Toast.makeText(this, value, Toast.LENGTH_LONG).show();
  }

  Dialog sheet;
  TextView error;

  enum Tab {
    HOME,
    PRODUCTS,
    QUEUE,
    ACCOUNT,
    NONE
  }

  Tab tab = Tab.NONE;
  Runnable afterSettings;
  final int TEAL = 0xff087467, BORDER = 0xffdce6e4, RED = 0xffa33636;
  final int WHITE = Color.WHITE;

  android.content.res.ColorStateList tint(int color) {
    return android.content.res.ColorStateList.valueOf(color);
  }

  void click(View v, Runnable action) {
    v.setFocusable(true);
    v.setOnClickListener(
        x -> {
          if (!loading) action.run();
        });
    v.setForeground(
        new android.graphics.drawable.RippleDrawable(tint(0x230b685f), null, box(WHITE, 14)));
  }

  Art icon(LinearLayout parent, String key, int color, int size) {
    Art art = new Art(this, key, color);
    parent.addView(art, new LinearLayout.LayoutParams(dp(size), dp(size)));
    return art;
  }

  TextView label(LinearLayout parent, String s, int size, int color) {
    TextView t = text(parent, s, size, color, true);
    t.setLetterSpacing(.07f);
    return t;
  }

  TextView section(String s) {
    TextView t = text(body, s, 17, INK, true);
    t.setPadding(0, dp(14), 0, dp(2));
    return t;
  }

  LinearLayout line(LinearLayout parent, int color) {
    LinearLayout l = place(parent, layout(0, color), -2);
    l.setGravity(Gravity.CENTER_VERTICAL);
    return l;
  }

  LinearLayout actionIcon(LinearLayout parent, String glyph, String desc, Runnable action) {
    LinearLayout l = layout(1, 0);
    parent.addView(l, dp(46), dp(48));
    l.setGravity(Gravity.CENTER);
    icon(l, glyph, TEAL, 22);
    l.setContentDescription(desc);
    click(l, action);
    return l;
  }

  void tile(
      LinearLayout parent,
      String glyph,
      String title,
      String sub,
      int accent,
      int surface,
      Runnable run) {
    LinearLayout l = line(parent, WHITE);
    l.setPadding(dp(12), dp(8), dp(12), dp(8));
    LinearLayout emblem = layout(1, surface);
    l.addView(emblem, dp(42), dp(42));
    emblem.setGravity(Gravity.CENTER);
    icon(emblem, glyph, accent, 22);
    LinearLayout info = place(l, layout(1, 0), -2);
    info.setPadding(dp(6), 0, dp(3), 0);
    text(info, title, 15, INK, true);
    if (!sub.isEmpty()) text(info, sub, 13, GRAY, false);
    icon(l, "right", GRAY, 17);
    click(l, run);
  }

  void itemTile(LinearLayout list, JSONObject item, String sub, Runnable run) {
    LinearLayout row = line(list, WHITE);
    row.setPadding(dp(8), dp(6), dp(10), dp(6));
    LinearLayout image = layout(1, WHITE);
    row.addView(image, dp(70), -2);
    photos.show(image, item, 68);
    LinearLayout info = place(row, layout(1, 0), -2);
    text(info, name(item), 15, INK, true);
    text(info, sub, 13, GRAY, false);
    icon(row, "right", GRAY, 17);
    click(row, run);
  }

  void hideKeyboard() {
    if (getCurrentFocus() != null)
      ((android.view.inputmethod.InputMethodManager) getSystemService(INPUT_METHOD_SERVICE))
          .hideSoftInputFromWindow(getCurrentFocus().getWindowToken(), 0);
  }

  void closeSheet() {
    if (sheet != null) {
      sheet.dismiss();
      sheet = null;
    }
  }

  LinearLayout sheet(String title, String description) {
    closeSheet();
    Dialog dialog = new Dialog(this);
    dialog.requestWindowFeature(Window.FEATURE_NO_TITLE);
    Window win = dialog.getWindow();
    win.addFlags(WindowManager.LayoutParams.FLAG_SECURE);
    win.setGravity(Gravity.BOTTOM);
    win.setBackgroundDrawable(new android.graphics.drawable.ColorDrawable(Color.TRANSPARENT));
    win.setDimAmount(.48f);
    ScrollView scroll = new ScrollView(this);
    LinearLayout panel = layout(1, WHITE);
    scroll.addView(panel);
    panel.setPadding(dp(17), dp(8), dp(17), dp(22));
    panel.setOnApplyWindowInsetsListener(
        (v, in) -> {
          Insets pad = in.getInsets(WindowInsets.Type.systemBars());
          v.setPadding(dp(17) + pad.left, dp(8), dp(17) + pad.right, dp(22) + pad.bottom);
          return in;
        });
    LinearLayout header = line(panel, 0);
    text(header, title, 21, INK, true);
    actionIcon(header, "close", "Close", dialog::dismiss);
    text(panel, description, 15, GRAY, false).setPadding(0, 0, 0, dp(10));
    dialog.setContentView(scroll);
    dialog.setCanceledOnTouchOutside(true);
    dialog.show();
    win.setLayout(Math.min(dp(540), getResources().getDisplayMetrics().widthPixels), -2);
    sheet = dialog;
    return panel;
  }

  void decision(String title, String message, String action, boolean caution, Runnable run) {
    LinearLayout panel = sheet(title, message);
    Button yes =
        button(
            panel,
            action,
            INK,
            () -> {
              closeSheet();
              run.run();
            });
    if (caution) yes.setBackground(box(RED, 14));
    button(panel, "Cancel", PAPER, this::closeSheet);
  }

  void scanMenu() {
    LinearLayout panel = sheet("Scan a barcode", "Choose what you want to do with the next scan.");
    tile(
        panel,
        "scan",
        "Look up a product",
        "Check prices or verify a pack",
        TEAL,
        MINT,
        () -> scanMode(""));
    if (access.optBoolean("inventory") || access.optBoolean("stock"))
      tile(
          panel,
          "stock",
          "Scan store reference",
          "Location, stock card, asset or document",
          TEAL,
          MINT,
          () -> {
            closeSheet();
            new Stores(this).scanAny(this::home);
          });
    if (access.optBoolean("register"))
      tile(
          panel,
          "plus",
          "Link a barcode",
          "Select a product before scanning",
          0xff905100,
          0xfffff0cf,
          () -> {
            if (visibleCatalogue == null) directory(true);
            else {
              closeSheet();
              toast("Choose a product, then tap Scan to link a barcode.");
            }
          });
    if (access.optBoolean("stock"))
      tile(
          panel,
          "stock",
          "Update stock",
          "Receive, count or transfer",
          0xff434ba2,
          0xffebedff,
          () -> scanMode("stock"));
    if (access.optBoolean("admin")) {
      if (settings.optBoolean("offline"))
        tile(
            panel,
            "stock",
            "Stocktake",
            "Count packs for approval",
            INK,
            MINT,
            () -> scanMode("count"));
      tile(
          panel,
          "bars",
          "Update price",
          "Scan a product to edit prices",
          INK,
          MINT,
          () -> scanMode("price"));
      tile(
          panel,
          "box",
          "Product photos",
          "Scan to capture or select a photo",
          INK,
          MINT,
          () -> scanMode("photo"));
      tile(
          panel,
          "stock",
          "Report stock loss",
          "Identify damaged goods",
          INK,
          MINT,
          () -> scanMode("loss"));
      if (settings.optBoolean("labels", true))
        tile(
            panel,
            "bars",
            "Print label",
            "Check the linked product",
            INK,
            MINT,
            () -> scanMode("label"));
    }
  }

  void scanMode(String mode) {
    closeSheet();
    scan(null, mode, visibleCatalogue == null ? null : visibleCatalogue.returnHere());
  }

  void chrome(String title, Runnable previous) {
    LinearLayout top = layout(0, WHITE);
    top.setPadding(dp(10), dp(7), dp(10), dp(7));
    top.setGravity(Gravity.CENTER_VERTICAL);
    root.addView(top, -1, -2);
    if (previous != null) actionIcon(top, "back", "Back", this::onBackPressed);
    else {
      Art a = icon(top, "scan", GOLD, 42);
      a.setPadding(dp(9), dp(9), dp(9), dp(9));
      a.setBackground(box(INK, 13));
    }
    LinearLayout context = place(top, layout(1, 0), -2);
    context.setPadding(dp(5), 0, 0, 0);
    text(context, title, 18, INK, true);
    if (model == null) return;
    TextView hotel = text(context, model.optString("property"), 12, GRAY, false);
    hotel.setSingleLine();
    hotel.setEllipsize(TextUtils.TruncateAt.END);
    if (tab == Tab.HOME) actionIcon(top, "refresh", "Refresh data", () -> load(property));
    if (tab == Tab.HOME || tab == Tab.PRODUCTS) {
      String full = name(user).trim();
      TextView avatar = new TextView(this);
      avatar.setText(full.isEmpty() ? "?" : full.substring(0, 1).toUpperCase(Locale.ROOT));
      avatar.setGravity(Gravity.CENTER);
      avatar.setBackground(box(MINT, 24));
      avatar.setTypeface(Typeface.DEFAULT_BOLD);
      avatar.setTextColor(TEAL);
      avatar.setContentDescription("My account");
      top.addView(avatar, dp(46), dp(46));
      click(avatar, this::account);
    }
  }

  void navItem(LinearLayout nav, Tab destination, String title, String glyph, Runnable run) {
    boolean selected = destination == tab;
    LinearLayout l = place(nav, layout(1, 0), -2);
    l.setGravity(Gravity.CENTER);
    l.setMinimumHeight(dp(62));
    int fg = selected ? TEAL : GRAY;
    LinearLayout pill = layout(0, selected ? MINT : 0);
    pill.setGravity(Gravity.CENTER);
    l.addView(pill, dp(50), dp(30));
    icon(pill, glyph, fg, 21);
    int count = destination == Tab.QUEUE ? pending().length() : 0;
    if (count > 0) {
      TextView n = new TextView(this);
      n.setBackground(box(GOLD, 10));
      n.setTextColor(INK);
      n.setTextSize(10);
      n.setGravity(Gravity.CENTER);
      n.setText(count > 99 ? "99+" : "" + count);
      pill.addView(n, dp(21), dp(19));
    }
    TextView text = text(l, title, 11, fg, selected);
    text.setGravity(Gravity.CENTER);
    text.setMaxLines(1);
    text.setAutoSizeTextTypeUniformWithConfiguration(
        9, 12, 1, android.util.TypedValue.COMPLEX_UNIT_SP);
    l.setSelected(selected);
    l.setContentDescription(title + (count > 0 ? ", " + count + " pending" : ""));
    click(l, run);
  }

  void dock() {
    FrameLayout footer = new FrameLayout(this);
    root.addView(footer, -1, -2);
    LinearLayout nav = layout(0, WHITE);
    nav.setBackgroundColor(WHITE);
    nav.setGravity(Gravity.CENTER);
    FrameLayout.LayoutParams bottom = new FrameLayout.LayoutParams(-1, -2);
    bottom.topMargin = dp(12);
    footer.addView(nav, bottom);
    navItem(nav, Tab.HOME, "Home", "home", this::home);
    navItem(nav, Tab.PRODUCTS, "Products", "box", () -> directory(false));
    nav.addView(new View(this), dp(62), dp(64));
    if (access != null && access.optBoolean("stock"))
      navItem(nav, Tab.QUEUE, "Inventory", "stock", () -> new Inventory(this).show());
    else navItem(nav, Tab.QUEUE, "Queue", "queue", this::queue);
    navItem(nav, Tab.ACCOUNT, "Account", "person", this::account);
    LinearLayout fab = layout(1, GOLD);
    fab.setBackground(box(GOLD, 31));
    fab.setGravity(Gravity.CENTER);
    fab.setElevation(dp(5));
    fab.setContentDescription("Scan barcode");
    icon(fab, "scan", INK, 28);
    footer.addView(
        fab, new FrameLayout.LayoutParams(dp(60), dp(60), Gravity.TOP | Gravity.CENTER_HORIZONTAL));
    click(fab, this::scanMenu);
  }

  void page(String title, Runnable previous) {
    page(title, previous, Tab.NONE);
  }

  void page(String title, Runnable previous, Tab destination) {
    if (guard != null) {
      ui.removeCallbacks(guard.tick);
      guard = null;
    }
    visibleCatalogue = null;
    photos.invalidate();
    afterSettings = null;
    hideKeyboard();
    closeSheet();
    if (camera != null) {
      camera.stop();
      camera = null;
    }
    cameraPermission = null;
    error = null;
    back = previous;
    heading = title;
    boolean auth = user == null;
    tab = destination;
    boolean showDock = model != null && tab != Tab.NONE;
    root = layout(1, PAPER);
    root.setBackgroundColor(auth ? INK : PAPER);
    getWindow().setDecorFitsSystemWindows(false);
    if (!auth) chrome(title, previous);
    scroll = new ScrollView(this);
    scroll.setFillViewport(true);
    root.addView(scroll, new LinearLayout.LayoutParams(-1, 0, 1));
    body = layout(1, auth ? INK : PAPER);
    body.setPadding(dp(13), dp(12), dp(13), dp(24));
    scroll.addView(body);
    if (showDock) dock();
    LinearLayout current = root;
    root.setOnApplyWindowInsetsListener(
        (v, in) -> {
          Insets i =
              in.getInsets(
                  WindowInsets.Type.systemBars()
                      | WindowInsets.Type.displayCutout()
                      | WindowInsets.Type.ime());
          v.setPadding(i.left, i.top, i.right, i.bottom);
          if (showDock)
            current
                .getChildAt(current.getChildCount() - 1)
                .setVisibility(in.isVisible(WindowInsets.Type.ime()) ? View.GONE : View.VISIBLE);
          return WindowInsets.CONSUMED;
        });
    setContentView(root);
    WindowInsetsController controller = getWindow().getInsetsController();
    if (controller != null) {
      int mask =
          WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
              | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
      controller.setSystemBarsAppearance(auth ? 0 : mask, mask);
    }
    root.requestApplyInsets();
  }

  public void onCreate(Bundle saved) {
    super.onCreate(saved);
    getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
    prefs = getSharedPreferences("hotel-sku", 0);
    capture.cleanOld();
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
              || !hasWindowFocus()) return;
          if (sheet != null && sheet.isShowing() || tab != Tab.HOME && tab != Tab.QUEUE) return;
          if (!scope.isEmpty() && new Stores(Main.this).syncOne()) return;
          if (!access.optBoolean("register")) return;
          JSONArray a = pending();
          for (int i = 0; i < a.length(); i++) {
            JSONObject entry = a.optJSONObject(i);
            if (!needsReview(entry)) {
              submit(entry, true);
              break;
            }
          }
        }
      };

  protected void onResume() {
    super.onResume();
    QueueReminder.cancel(this);
    stopped = false;
    capture.resume();
    if (afterSettings != null) {
      Runnable resume = afterSettings;
      afterSettings = null;
      if (checkSelfPermission(android.Manifest.permission.CAMERA) == 0) resume.run();
    } else if (camera != null) camera.resumePreview();
    ui.removeCallbacks(replay);
    ui.postDelayed(replay, 20000);
  }

  protected void onPause() {
    if (guard != null) guard.checkpoint();
    ui.removeCallbacks(replay);
    if (camera != null) camera.stop();
    super.onPause();
  }

  boolean stopped;

  protected void onStop() {
    stopped = true;
    if (model != null) QueueReminder.schedule(this);
    api.biometrics.cancel();
    if (user != null && api.biometrics.enabled() && !capture.protect()) lock();
    super.onStop();
  }

  void lock() {
    if (!api.biometrics.enabled()) {
      logout();
      return;
    }
    api.biometrics.cancel();
    resetSession();
  }

  protected void onDestroy() {
    capture.clear();
    api.biometrics.cancel();
    generation++;
    closeSheet();
    ui.removeCallbacksAndMessages(null);
    pictures.shutdownNow();
    requests.shutdownNow();
    super.onDestroy();
  }

  void logout() {
    QueueReminder.cancel(this);
    Api old = api;
    old.biometrics.forget();
    requests.submit(
        () -> {
          try {
            old.call("auth/logout", obj());
          } catch (Exception ignored) {
          }
        });
    resetSession();
  }

  void resetSession() {
    InventorySync.cancel(this);
    stockExport = null;
    capture.clear();
    generation++;
    photos.clear();
    ui.removeCallbacks(timeout);
    loading = false;
    api = new Api(prefs, api.biometrics);
    storeDraftForms = null;
    model = null;
    user = null;
    property = "";
    last = "";
    settings = null;
    access = null;
    InventoryAlerts.clear(this);
    scope = "";
    storeScan = null;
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
    progress.setIndeterminateTintList(tint(GOLD));
    root.addView(progress, 0, new LinearLayout.LayoutParams(-1, dp(3)));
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
                  else if (user == null && !api.refresh.isEmpty()) {
                    api.refresh = "";
                    if (e instanceof Api.Denied) {
                      api.biometrics.forget();
                      login();
                    }
                  }
                  String message =
                      e instanceof IOException
                          ? "Connection unavailable. Check your network."
                          : e.getMessage() == null ? "Please try again" : e.getMessage();
                  if (user == null
                      && heading.equals("Two-step verification")
                      && !ui.hasCallbacks(expireCode)) {
                    login();
                    message = "Verification timed out. Sign in again.";
                  }
                  if (error != null) {
                    error.setText(message);
                    error.setVisibility(View.VISIBLE);
                  } else toast(message);
                });
          }
        });
  }

  final Runnable expireCode =
      () -> {
        if (user == null && !loading) {
          login();
          toast("Verification timed out. Sign in again.");
        }
      };

  void login() {
    signIn("", null);
  }

  void signedIn(JSONObject session, boolean resumed) {
    if (!resumed && api.biometrics.enabled()) api.biometrics.forget();
    user = session.optJSONObject("user");
    if (user == null) {
      logout();
      return;
    }
    ui.removeCallbacks(expireCode);
    if (stopped) {
      lock();
      return;
    }
    arm();
    choose();
  }

  void unlock() {
    Api client = api;
    client.biometrics.authenticate(
        this,
        null,
        token -> {
          client.refresh = token;
          job(() -> client.call("auth/refresh", obj()), session -> signedIn(session, true), null);
        },
        message -> {
          if (!client.biometrics.enabled()) login();
          toast(message);
        });
  }

  void enableBiometrics() {
    if (api.refresh.isEmpty()) {
      toast("Sign in again to enable biometric access.");
      return;
    }
    decision(
        "Enable biometric sign-in?",
        "Only enable this on your own phone. Anyone with a strong biometric enrolled here can"
            + " reopen your session. Your hotel’s sign-in limits still apply.",
        "Enable",
        false,
        () -> {
          Api client = api;
          job(
              () -> {
                try {
                  client.biometrics.generate();
                } catch (Exception e) {
                  throw new Exception(
                      "Unable to set up biometrics. Check your Android security settings.");
                }
                return obj();
              },
              ignored -> {
                if (!stopped)
                  client.biometrics.authenticate(
                      this,
                      client.refresh,
                      token -> {
                        account();
                        toast("Biometric sign-in enabled.");
                      },
                      this::toast);
              },
              null);
        });
  }

  void signIn(String address, JSONObject challenge) {
    ui.removeCallbacks(expireCode);
    boolean second = challenge != null;
    if (second) ui.postDelayed(expireCode, 120000);
    page(second ? "Two-step verification" : "Sign in", second ? () -> signIn(address, null) : null);
    LinearLayout brand = line(body, 0);
    if (second) actionIcon(brand, "back", "Change account", back).setBackground(box(MINT, 18));
    else icon(brand, "scan", GOLD, 28);
    TextView title = text(brand, "Hotel SKU", 22, WHITE, true);
    title.setPadding(dp(6), 0, 0, 0);
    LinearLayout help =
        actionIcon(
            brand,
            "help",
            "Sign-in help",
            () -> {
              LinearLayout panel =
                  sheet(
                      "Signing in",
                      "Enter your staff email and password. If prompted, use your authenticator or"
                          + " a recovery code. For a new phone, give the displayed device ID to"
                          + " your hotel administrator for approval. You can enable biometric"
                          + " sign-in from Account on your own phone.");
              button(panel, "Got it", INK, this::closeSheet);
            });
    help.setBackground(box(MINT, 24));
    boolean saved = !second && api.biometrics.enabled();
    int height = getResources().getConfiguration().screenHeightDp;
    if (!second && height >= 680)
      place(body, new Art(this, "parcel", WHITE), dp(height < 770 || saved ? 96 : 150));
    LinearLayout form = card(WHITE);
    form.setPadding(dp(18), dp(17), dp(18), dp(19));
    LinearLayout steps = line(form, 0);
    label(steps, second ? "STEP 2 OF 2" : "STEP 1 OF 2", 12, TEAL);
    for (int i = 0; i < 2; i++) {
      View bar = new View(this);
      bar.setBackground(box(i == 0 || second ? TEAL : BORDER, 4));
      LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(dp(33), dp(5));
      lp.leftMargin = dp(5);
      steps.addView(bar, lp);
    }
    text(form, second ? "Verify your identity" : "Staff sign in", 26, INK, true);
    text(
        form,
        second
            ? "Enter the code for " + address + " from your authenticator, or use a recovery code."
            : "Use your hotel staff account.",
        15,
        GRAY,
        false);
    LinearLayout outer = body;
    body = form;
    if (saved) secondary("Sign in with biometrics", this::unlock);
    EditText email;
    EditText field;
    if (!second) {
      text(form, "Work email", 14, INK, true).setPadding(0, dp(10), 0, 0);
      email =
          input(
              "name@hotel.com",
              address,
              InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_EMAIL_ADDRESS);
      email.setImeOptions(android.view.inputmethod.EditorInfo.IME_ACTION_NEXT);
      email.setAutofillHints(View.AUTOFILL_HINT_USERNAME);
      email.setSaveEnabled(false);
      text(form, "Password", 14, INK, true).setPadding(0, dp(8), 0, 0);
      field =
          input("Password", "", InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD);
      field.setAutofillHints(View.AUTOFILL_HINT_PASSWORD);
      CheckBox reveal = place(form, new CheckBox(this), -2);
      reveal.setText("Show password");
      reveal.setMinHeight(dp(44));
      reveal.setTextColor(GRAY);
      reveal.setButtonTintList(tint(TEAL));
      reveal.setOnCheckedChangeListener(
          (v, visible) -> {
            field.setTransformationMethod(
                visible ? null : android.text.method.PasswordTransformationMethod.getInstance());
            field.setSelection(field.length());
          });
    } else {
      email = null;
      text(form, "Verification code", 14, INK, true).setPadding(0, dp(12), 0, 0);
      field =
          input(
              "Authenticator or recovery code",
              "",
              InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS);
      field.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO);
    }
    field.setSaveEnabled(false);
    field.setTypeface(Typeface.create("sans-serif", Typeface.NORMAL));
    error = text(form, "", 14, RED, true);
    error.setVisibility(View.GONE);
    error.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
    Runnable submit =
        () -> {
          if (loading) return;
          error.setVisibility(View.GONE);
          String login = second ? address : email.getText().toString().trim();
          if (!second && !android.util.Patterns.EMAIL_ADDRESS.matcher(login).matches()) {
            email.setError("Enter a valid work email");
            email.requestFocus();
            return;
          }
          String entry = field.getText().toString();
          if (!second && entry.isEmpty()) {
            field.setError("Enter your password");
            field.requestFocus();
            return;
          }
          if (second
              && !entry.trim().matches("(?i)[0-9]{6}|[A-HJ-NP-Z2-9]{4}(-[A-HJ-NP-Z2-9]{4}){2}")) {
            field.setError("Enter six digits or a recovery code");
            field.requestFocus();
            return;
          }
          JSONObject cred =
              obj(
                  "email",
                  login,
                  "password",
                  second ? challenge.optString("password") : entry,
                  "mfaCode",
                  second ? entry.trim() : null);
          hideKeyboard();
          Api client = api;
          client.biometrics.cancel();
          job(
              () -> {
                try {
                  return client.call("auth/login", cred);
                } catch (Api.Challenge needed) {
                  return null;
                }
              },
              session -> {
                field.setText("");
                if (session == null) signIn(login, cred);
                else signedIn(session, false);
              },
              null);
        };
    field.setImeOptions(android.view.inputmethod.EditorInfo.IME_ACTION_DONE);
    field.setOnEditorActionListener(
        (v, k, e) -> {
          if (e == null || e.getAction() == KeyEvent.ACTION_UP) submit.run();
          return true;
        });
    Button go = primary(second ? "Verify and sign in" : "Continue", submit);
    ((LinearLayout.LayoutParams) go.getLayoutParams()).topMargin = dp(12);
    if (second) secondary("Use a different account", back);
    body = outer;
    LinearLayout foot = line(body, 0);
    foot.setGravity(Gravity.CENTER);
    foot.setPadding(0, dp(8), 0, 0);
    icon(foot, "lock", 0xffabd4c9, 15);
    TextView version =
        text(foot, " Staff access   ·   v" + BuildInfo.VERSION, 13, 0xffc6e5df, false);
    version.setLayoutParams(new LinearLayout.LayoutParams(-2, -2));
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
    storeDraftForms = null;
    if (!scope.isEmpty() && !scope.equals(id(user) + ":" + p)) InventorySync.cancel(this);
    property = p;
    scope = id(user) + ":" + p;
    job(
        () -> api.call(path(), null),
        d -> {
          model = d;
          settings = d.optJSONObject("settings");
          access = d.optJSONObject("access");
          home();
          String offered = "offeredBiometrics." + id(user);
          if (!stopped
              && !prefs.getBoolean(offered, false)
              && !api.biometrics.enabled()
              && api.biometrics.available(this)) {
            prefs.edit().putBoolean(offered, true).apply();
            enableBiometrics();
          }
        },
        null);
    if (model == null) secondary("Retry", () -> load(p));
  }

  JSONArray pending() {
    try {
      return new JSONArray(Vault.read(this, scope, "[]"));
    } catch (Exception e) {
      throw new IllegalStateException(e);
    }
  }

  void home() {
    page("Hotel SKU", null, Tab.HOME);
    int available = 0, ready = 0;
    Set<String> linked = new HashSet<>();
    for (JSONObject l : rows(model, "links"))
      if ("active".equals(val(l, "state"))) linked.add(val(l, "item_id"));
    for (JSONObject p : products())
      if (p.optBoolean("active") && !"services".equals(val(p, "group"))) {
        available++;
        if (linked.contains(id(p))) ready++;
      }
    int percent = available == 0 ? 0 : Math.round(100f * ready / available);
    text(body, "Hello, " + name(user).trim().split("\\s+")[0], 26, INK, true);
    LinearLayout hero = card(INK);
    hero.setBackground(
        new GradientDrawable(GradientDrawable.Orientation.TL_BR, new int[] {INK, 0xff08685f}));
    ((GradientDrawable) hero.getBackground()).setCornerRadius(dp(21));
    LinearLayout strip = line(hero, 0);
    LinearLayout stats = place(strip, layout(1, 0), -2);
    label(stats, "BARCODE COVERAGE", 11, 0xffade7d6);
    text(stats, ready + " of " + available, 29, WHITE, true);
    text(stats, "Active products linked", 13, WHITE, false);
    FrameLayout badge = new FrameLayout(this);
    strip.addView(badge, dp(88), dp(88));
    badge.addView(new Art(this, "ring", percent));
    TextView value = new TextView(this);
    value.setText(percent + "%");
    value.setTextColor(WHITE);
    value.setTextSize(18);
    value.setTypeface(Typeface.DEFAULT_BOLD);
    value.setGravity(Gravity.CENTER);
    badge.addView(value);
    View divider = place(hero, new View(this), dp(1));
    divider.setBackgroundColor(0x38ffffff);
    LinearLayout coverage = line(hero, 0);
    text(coverage, (available - ready) + " without codes", 14, GOLD, true);
    icon(coverage, "right", GOLD, 17);
    click(coverage, () -> directory(true));
    if (access.optBoolean("admin") && model.has("studio")) Dashboard.widgets(this);
    section("Quick actions");
    if (access.optBoolean("register"))
      tile(
          body,
          "plus",
          "Link a barcode",
          "Choose an existing product",
          TEAL,
          MINT,
          () -> directory(true));
    tile(
        body,
        "scan",
        "Scan a product",
        "Check price and barcode details",
        0xff875316,
        0xffffefcb,
        () -> scanMode(""));
    if (access.optBoolean("stock"))
      tile(
          body,
          "stock",
          "Update stock",
          "Receive, count or transfer",
          0xff5455b3,
          0xffebedff,
          () -> scanMode("stock"));
    if (access.optBoolean("inventory") || access.optBoolean("stock"))
      tile(
          body,
          "stock",
          "Store & Inventory",
          "Stock cards, documents and approvals",
          INK,
          MINT,
          () -> new Stores(this).load(this::home));
    if (pending().length() > 0)
      tile(
          body,
          "queue",
          "Offline queue",
          pending().length() + " waiting to sync",
          0xff875316,
          0xffffefcb,
          this::queue);
    section("Recent assignments");
    int i = 0;
    for (JSONObject l : rows(model, "links")) {
      JSONObject p = product(val(l, "item_id"));
      if (p == null) continue;
      itemTile(body, p, val(l, "code") + "  ·  " + val(l, "state"), () -> details(p, this::home));
      if (++i == 4) break;
    }
    if (i == 0) note("Your first barcode assignment will appear here.");
  }

  void account() {
    page("Account", this::home, Tab.ACCOUNT);
    LinearLayout c = card(INK);
    label(c, "SIGNED IN", 11, GOLD);
    text(c, name(user), 22, WHITE, true);
    text(c, val(user, "email"), 14, MINT, false);
    section("Your access");
    LinearLayout scope = card(WHITE);
    text(scope, model.optString("property"), 16, INK, true);
    text(
        scope,
        "Product lookup"
            + (access.optBoolean("register") ? "  ·  Registration" : "")
            + (access.optBoolean("stock") ? "  ·  Stock management" : "")
            + (access.optBoolean("admin") ? "  ·  Products & pricing" : ""),
        14,
        GRAY,
        false);
    section("Sign-in security");
    if (api.biometrics.enabled()) {
      tile(
          body,
          "lock",
          "Biometric sign-in",
          "Enabled  ·  Tap to disable",
          TEAL,
          MINT,
          () ->
              decision(
                  "Disable biometrics?",
                  "You’ll need your password the next time you sign in.",
                  "Disable",
                  true,
                  () -> {
                    api.biometrics.forget();
                    account();
                  }));
      secondary("Lock now", this::lock);
    } else if (api.biometrics.available(this)) {
      tile(
          body,
          "lock",
          "Enable biometric sign-in",
          "Unlock your session on this phone",
          TEAL,
          MINT,
          this::enableBiometrics);
    } else note("Biometric sign-in requires a strong biometric enrolled in Android settings.");
    section("Scanner");
    tile(
        body,
        "scan",
        "Device & scanner test",
        Build.MANUFACTURER + " " + Build.MODEL,
        TEAL,
        MINT,
        this::device);
    tile(
        body,
        "queue",
        "Offline queue",
        pending().length() + " saved on this phone",
        0xff875316,
        0xffffefcb,
        this::queue);
    secondary(
        "Sign out",
        () ->
            decision(
                "Sign out?",
                "Signing out removes biometric access. Saved scans stay on this phone for your next"
                    + " sign-in.",
                "Sign out",
                true,
                this::logout));
    note("Hotel SKU   ·   Android " + Build.VERSION.RELEASE + "   ·   v" + BuildInfo.VERSION)
        .setGravity(Gravity.CENTER);
  }

  void device() {
    page("Scanner test", this::account);
    LinearLayout c = card(WHITE);
    text(c, Build.MANUFACTURER + " " + Build.MODEL, 18, INK, true);
    text(c, "Last read  ·  " + (last.isEmpty() ? "No scan yet" : last), 14, GRAY, false);
    text(
        c,
        "Sound "
            + (settings.optBoolean("sound") ? "on" : "off")
            + "   ·   Vibration "
            + (settings.optBoolean("vibrate") ? "on" : "off"),
        14,
        GRAY,
        false);
    note(
        "Hotel SKU "
            + BuildInfo.VERSION
            + " · Android "
            + Build.VERSION.RELEASE
            + " · "
            + products().size()
            + " products · "
            + pending().length()
            + " offline scans");
    note(
        "Local storage free · "
            + getFilesDir().getUsableSpace() / 1048576
            + " MB · "
            + Purchasing.zone(this));
    if (settings.optBoolean("offline")) QueueReminder.controls(this);
    secondary("Test feedback", this::feedback);
    primary("Test scan", () -> scanMode("test"));
  }

  java.util.function.Consumer<String> locationResult;
  final StockFile stockFile = new StockFile();
  final PhotoCapture capture = new PhotoCapture(this);

  private byte[] stockExport;

  void exportStock(String content, String name) {
    exportStock(content.getBytes(java.nio.charset.StandardCharsets.UTF_8), name);
  }

  void exportStock(byte[] content, String name) {
    stockExport = content;
    try {
      startActivityForResult(
          new Intent(Intent.ACTION_CREATE_DOCUMENT)
              .addCategory(Intent.CATEGORY_OPENABLE)
              .setType(
                  name.endsWith(".xlsx")
                      ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                      : "text/csv")
              .putExtra(Intent.EXTRA_TITLE, name),
          22212);
    } catch (Exception e) {
      stockExport = null;
      toast("Choose a file manager to save reports.");
    }
  }

  @Override
  protected void onActivityResult(int code, int status, Intent data) {
    super.onActivityResult(code, status, data);
    if (code == 22212) {
      byte[] content = stockExport;
      stockExport = null;
      if (status == RESULT_OK && data != null && data.getData() != null && content != null)
        job(
            () -> {
              try (java.io.OutputStream stream =
                  getContentResolver().openOutputStream(data.getData(), "wt")) {
                stream.write(content);
              }
              return obj();
            },
            ok -> toast("Report saved"),
            null);
      return;
    }
    if (code == StockFile.REQUEST) stockFile.finish(this, status, data);
    if (code == PhotoCapture.CAMERA || code == PhotoCapture.GALLERY)
      capture.result(code, status, data);
  }

  final Photos photos = new Photos(this);

  void directory(boolean missing) {
    new Catalogue(this, missing).show();
  }

  void productCard(JSONObject p) {
    LinearLayout c = card(WHITE);
    if (!val(p, "image").isEmpty()) photos.show(c, p, 152);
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
    details(p, () -> directory(false));
  }

  void details(JSONObject p, Runnable previous) {
    page("Product details", previous);
    productCard(p);
    if (access.optBoolean("register") && !"services".equals(val(p, "group")))
      primary("Scan to link a barcode", () -> scan(p, "", previous));
    if (access.optBoolean("admin") && p.has("photos"))
      new ProductEditor(this, p, previous).actions();
    if (access.optBoolean("admin") && model.has("studio") && !"services".equals(val(p, "group"))) {
      secondary(
          "Storage & variants", () -> new Inventory(this).profile(p, () -> details(p, previous)));
      secondary(
          "Duplicate as new product",
          () -> new Pricing(this).create(new Catalogue(this, false), p));
      if (!p.isNull("costPriceMinor") && !p.isNull("basePriceMinor")) {
        long cost = p.optLong("costPriceMinor"), sell = p.optLong("basePriceMinor");
        note(
            "Gross profit "
                + Matrix.moneyText(sell - cost)
                + (sell > 0
                    ? String.format(Locale.US, "   ·   Margin %.1f%%", (sell - cost) * 100d / sell)
                    : "")
                + (cost > 0
                    ? String.format(Locale.US, "   ·   Markup %.1f%%", (sell - cost) * 100d / cost)
                    : ""));
      }
    }
    if (!"services".equals(val(p, "group"))) {
      section("Barcodes");
      LinearLayout links = card(WHITE);
      for (JSONObject l : rows(model, "links")) {
        if (!val(l, "item_id").equals(id(p))) continue;
        LinearLayout line = line(links, 0);
        icon(line, "bars", TEAL, 24);
        LinearLayout content = place(line, layout(1, 0), -2);
        text(content, val(l, "code"), 15, INK, true);
        text(
            content,
            l.optJSONObject("details").optString("label") + "  ·  " + val(l, "state"),
            13,
            GRAY,
            false);
      }
      if (links.getChildCount() == 0) text(links, "No barcodes linked yet.", 14, GRAY, false);
    }
    section("Outlet prices");
    if (access.optBoolean("admin") && p.has("revision")) {
      secondary("Manage prices", () -> new Pricing(this).edit(p, previous));
    }
    LinearLayout prices = card(WHITE);
    for (JSONObject o : rows(model, "outlets"))
      for (JSONObject f : rows(p, "offers"))
        if (id(o).equals(f.optString("outletId")) && f.optBoolean("assigned", true)) {
          LinearLayout r = row(prices);
          text(r, name(o), 15, GRAY, false);
          text(
                  r,
                  Pricing.display(f)
                      + (f.optBoolean("isAvailable") && p.optBoolean("active")
                          ? ""
                          : "\nUnavailable"),
                  15,
                  INK,
                  true)
              .setGravity(Gravity.END);
        }
    if (prices.getChildCount() == 0) text(prices, "No outlets assigned", 14, GRAY, false);
    if (access.optBoolean("stock") && p.optBoolean("tracked"))
      secondary("Manage tracked stock", () -> stock(p, 1, previous));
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
    if (code == 810) {
      if (user != null
          && model != null
          && android.os.Build.VERSION.SDK_INT >= 33
          && checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) == 0) {
        prefs.edit().putBoolean("remind." + scope, true).apply();
        if ("Scanner test".equals(heading)) device();
      }
      return;
    }
    super.onRequestPermissionsResult(code, perm, result);
    if (code == PhotoCapture.PERMISSION) capture.permission(result.length > 0 && result[0] == 0);
    if (code == 48 && cameraPermission != null) {
      Runnable done = cameraPermission;
      cameraPermission = null;
      done.run();
    }
  }

  void scan(JSONObject p) {
    scan(p, "", null);
  }

  void scan(JSONObject p, String mode, Runnable origin) {
    boolean ok = checkSelfPermission(android.Manifest.permission.CAMERA) == 0;
    if (!ok && !prefs.getBoolean("asked", false)) {
      prefs.edit().putBoolean("asked", true).apply();
      cameraPermission = () -> scan(p, mode, origin);
      requestPermissions(new String[] {android.Manifest.permission.CAMERA}, 48);
      return;
    }
    page(
        p == null ? "Scan product" : "Register barcode",
        origin != null ? origin : p == null ? this::home : () -> details(p));
    if ("lookup".equals(mode)) note("Scan a linked barcode to find its product across all menus.");
    if (p != null) {
      LinearLayout selected = card(WHITE);
      text(selected, name(p), 18, INK, true);
      text(
          selected,
          val(p, "sku") + (val(p, "size").isEmpty() ? "" : "  ·  " + val(p, "size")),
          14,
          GRAY,
          false);
    }
    if (ok) {
      FrameLayout preview = place(body, new FrameLayout(this), dp(262));
      preview.setBackground(box(INK, 20));
      preview.setClipToOutline(true);
      camera = new CameraScan(this, v -> capture(p, v, mode, origin));
      preview.addView(camera);
      preview.addView(new Art(this, "finder", WHITE));
      secondary(
          "Toggle torch",
          () -> {
            if (camera != null) camera.torch();
          });
    } else {
      note("Allow camera access in Android settings or enter a code manually.");
      secondary(
          "Open camera permissions",
          () -> {
            afterSettings = () -> scan(p, mode, origin);
            startActivity(
                new Intent(
                    android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                    android.net.Uri.parse("package:" + getPackageName())));
          });
    }
    EditText manual =
        input(
            "Scan or type the barcode",
            "",
            InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS);
    manual.setOnEditorActionListener(
        (v, k, event) -> {
          if (event == null || event.getAction() == KeyEvent.ACTION_UP)
            capture(p, manual.getText().toString().trim(), mode, origin);
          return true;
        });
    primary("Use this code", () -> capture(p, manual.getText().toString().trim(), mode, origin));
    if (ok) note("Keep the digits and both ends of the barcode inside the frame.");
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
    capture(p, code, "", null);
  }

  void capture(JSONObject p, String code, String mode, Runnable origin) {
    if (loading || model == null) return;
    if (code.isEmpty()
        || code.length() > 160
        || key(code).isEmpty()
        || !(code.matches("[A-Za-z0-9._/-]{3,64}") || code.startsWith("https://id.gs1.org/01/"))) {
      toast("Invalid format or check digit. Scan again.");
      scan(p, mode, origin);
      return;
    }
    if ("location".equals(mode)) {
      if (locationResult != null) {
        java.util.function.Consumer<String> receive = locationResult;
        locationResult = null;
        feedback();
        receive.accept(code);
      }
      return;
    }
    last = code;
    feedback();
    if ("test".equals(mode)) {
      device();
      toast("Test scan complete");
      return;
    }
    if ("store".equals(mode) && storeScan != null) {
      for (JSONObject item : rows(model, "products"))
        if (code.equalsIgnoreCase(val(item, "sku"))) {
          scanUnits = 1;
          storeScan.accept(item);
          return;
        }
    }
    for (JSONObject l : rows(model, "links"))
      if (l.optString("normalized").equals(key(code)) && l.optString("state").equals("active")) {
        JSONObject target = product(l.optString("item_id"));
        if (target == null) continue;
        if ("store".equals(mode) && storeScan != null) {
          JSONObject detail = l.optJSONObject("details");
          scanUnits = detail == null ? 1 : Math.max(1, detail.optInt("units", 1));
          storeScan.accept(target);
          return;
        }
        if (p != null && !id(target).equals(id(p))) {
          page("Already assigned", origin == null ? this::home : origin);
          productCard(target);
          note("You selected " + name(p) + ". A second administrator must approve a change.");
          EditText reason = input("Correction reason", "", 1);
          primary(
              "Request correction",
              () -> {
                if (reason.length() >= 3) confirm(p, code, l, reason.getText().toString(), origin);
                else toast("Add a reason.");
              });
          return;
        }
        if (access.optBoolean("admin")) {
          Runnable previous = origin == null ? this::home : origin;
          if ("price".equals(mode)) {
            new Pricing(this).edit(target, previous);
            return;
          }
          if ("photo".equals(mode)) {
            new ProductEditor(this, target, previous).photos();
            return;
          }
          if ("loss".equals(mode)) {
            new Purchasing(new Inventory(this)).loss(target);
            return;
          }
        }
        if ("count".equals(mode) && access.optBoolean("admin")) {
          new Inventory(this).record(target, l.optJSONObject("details").optInt("units", 1));
          return;
        }
        if ("label".equals(mode) && access.optBoolean("admin")) {
          new Documents(this, target).show(this::home);
          return;
        }
        if ("stock".equals(mode)) {
          stock(target, l.optJSONObject("details").optInt("units", 1), origin);
          return;
        }
        if (p != null && origin != null) {
          origin.run();
          toast("Already linked to " + name(target));
          return;
        }
        if (origin != null) details(target, origin);
        else details(target);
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
      confirm(p, code, null, "", origin);
      return;
    }
    page("Code not linked", origin == null ? this::home : origin);
    LinearLayout unknown = card(WHITE);
    text(unknown, code, 18, INK, true);
    text(unknown, "No active product matches this barcode.", 14, GRAY, false);
    secondary("Scan again", () -> scan(null, mode, origin));
    if (access.optBoolean("admin"))
      secondary("Create product", () -> new Pricing(this).create(new Catalogue(this, false)));
    if ("store".equals(mode)) return;
    if ("lookup".equals(mode)) {
      secondary("Back to products", origin);
      return;
    }
    if (!access.optBoolean("register")) return;
    EditText search = input("Find the existing product", "", 1);
    primary(
        "Search products",
        () -> {
          String q = search.getText().toString().toLowerCase(Locale.ROOT);
          page("Select product", () -> capture(null, code, mode, origin));
          int count = 0;
          for (JSONObject x : products())
            if ((name(x) + " " + x.optString("sku")).toLowerCase(Locale.ROOT).contains(q)) {
              itemTile(body, x, x.optString("sku"), () -> confirm(x, code, null, "", origin));
              count++;
            }
          if (count == 0) note("No products found. Go back and try another name or SKU.");
        });
  }

  void confirm(JSONObject p, String code, JSONObject old, String why, Runnable origin) {
    page("Check the pack", origin == null ? () -> details(p) : origin);
    productCard(p);
    LinearLayout capture = line(body, MINT);
    capture.setPadding(dp(12), dp(10), dp(12), dp(10));
    icon(capture, "bars", TEAL, 23);
    text(capture, "  " + code, 16, INK, true);
    text(body, "Package size", 14, INK, true);
    EditText pack = input("Verified size and package", val(p, "size"), 1);
    text(body, "Units per scan", 14, INK, true);
    EditText units = input("Units per scan", "1", 2);
    CheckBox stock = place(body, new CheckBox(this), -2);
    stock.setText("Inventory only");
    stock.setTextColor(INK);
    stock.setButtonTintList(tint(TEAL));
    stock.setMinHeight(dp(48));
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
          submit(entry, false, origin);
        };
    primary(old == null ? "Submit barcode" : "Submit correction", save);
    if (old == null
        && settings.optBoolean("autoSubmit")
        && !val(p, "size").isEmpty()
        && active(id(p)) == null
        && p.optBoolean("active")) save.run();
  }

  void submit(JSONObject entry, boolean queued) {
    submit(entry, queued, null);
  }

  void submit(JSONObject entry, boolean queued, Runnable origin) {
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
            JSONArray links =
                new JSONArray()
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
            for (JSONObject link : rows(model, "links"))
              if (!id(link).equals(id(r))) links.put(link);
            model.put("links", links);
          } catch (JSONException ignored) {
          }
          if (queued) queue();
          else if (origin != null) origin.run();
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
          if (!Vault.write(this, scope, a.put(entry).toString())) return;
          toast("Saved for synchronization");
          if (origin != null) origin.run();
          else queue();
        });
  }

  void remove(JSONObject entry) {
    JSONArray a = pending();
    for (int i = 0; i < a.length(); i++)
      if (a.optJSONObject(i).toString().equals(entry.toString())) {
        a.remove(i);
        break;
      }
    Vault.write(this, scope, a.toString());
  }

  boolean needsReview(JSONObject entry) {
    if (entry == null || product(val(entry, "item")) == null) return true;
    for (JSONObject link : rows(model, "links"))
      if ("active".equals(val(link, "state"))
          && key(val(entry, "code")).equals(val(link, "normalized"))
          && !val(entry, "item").equals(val(link, "item_id"))) return true;
    return false;
  }

  void queue() {
    page("Offline queue", this::home, Tab.QUEUE);
    Drafts drafts = new Drafts(this);
    drafts.list();
    if (drafts.allowed() && drafts.all().length() > 0 && pending().length() == 0) {
      note("No barcode scans pending.");
      return;
    }
    JSONArray a = pending();
    if (a.length() == 0) {
      LinearLayout empty = card(MINT);
      empty.setGravity(Gravity.CENTER);
      icon(empty, "check", TEAL, 44);
      text(empty, "All caught up", 20, INK, true).setGravity(Gravity.CENTER);
      text(empty, "There are no scans waiting to sync on this phone.", 14, GRAY, false)
          .setGravity(Gravity.CENTER);
      return;
    }
    boolean sync = access.optBoolean("register") && settings.optBoolean("offline");
    note(
        a.length()
            + " pending"
            + (sync
                ? " · Retries every 20 seconds here or on Home."
                : " · Automatic sync is paused by your access settings."));
    if (sync)
      primary(
          "Sync next capture",
          () -> {
            for (int i = 0; i < a.length(); i++)
              if (!needsReview(a.optJSONObject(i))) {
                submit(a.optJSONObject(i), true);
                return;
              }
            toast("Review the flagged captures before syncing.");
          });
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
      if (needsReview(e)) {
        text(c, "Review needed · unavailable item or code linked elsewhere", 14, INK, true);
        if (p != null) button(c, "View product", MINT, () -> details(p, this::queue));
      }
      button(
          c,
          "Discard",
          MINT,
          () ->
              decision(
                  "Discard saved scan?",
                  e.optString("code") + " will be removed from this phone. This cannot be undone.",
                  "Discard",
                  true,
                  () -> {
                    remove(e);
                    queue();
                  }));
    }
  }

  Spinner drop(String label, List<String> values) {
    note(label);
    Spinner s = place(body, new Spinner(this), dp(50));
    s.setBackground(box(WHITE, 12));
    s.setContentDescription(label);
    s.setPopupBackgroundDrawable(box(WHITE, 12));
    s.setAdapter(
        new ArrayAdapter<String>(this, android.R.layout.simple_spinner_item, values) {
          TextView choice(int position, boolean collapsed) {
            TextView v = new TextView(Main.this);
            v.setText(getItem(position));
            v.setTextSize(15);
            v.setTextColor(INK);
            v.setGravity(Gravity.CENTER_VERTICAL);
            v.setPadding(dp(14), dp(8), dp(12), dp(8));
            v.setMinHeight(dp(48));
            if (collapsed) {
              v.setSingleLine();
              v.setEllipsize(TextUtils.TruncateAt.END);
              android.graphics.drawable.Drawable arrow =
                  getDrawable(android.R.drawable.arrow_down_float).mutate();
              arrow.setTint(TEAL);
              v.setCompoundDrawablesRelativeWithIntrinsicBounds(null, null, arrow, null);
            }
            return v;
          }

          @Override
          public View getView(int i, View old, ViewGroup parent) {
            return choice(i, true);
          }

          @Override
          public View getDropDownView(int i, View old, ViewGroup parent) {
            return choice(i, false);
          }
        });
    return s;
  }

  void stock(JSONObject p, int units, Runnable origin) {
    if (!p.optBoolean("tracked")) {
      if (origin != null) details(p, origin);
      else details(p);
      toast("Enable tracking and confirm opening balances in Product Studio first.");
      return;
    }
    page("Inventory", origin == null ? this::home : origin);
    productCard(p);
    List<String> keys = new ArrayList<>(), names = new ArrayList<>();
    keys.add("shared");
    names.add("Shared stock");
    for (JSONObject f : rows(p, "offers"))
      if (f.optString("stockMode").equals("outlet") || f.optBoolean("routed"))
        for (JSONObject o : rows(model, "outlets"))
          if (id(o)
                  .equals(
                      f.optBoolean("routed") ? val(f, "supplyLocation") : f.optString("outletId"))
              && !keys.contains(id(o))) {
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
    View destinationTitle = body.getChildAt(body.indexOfChild(dest) - 1);
    dest.setVisibility(View.GONE);
    destinationTitle.setVisibility(View.GONE);
    action.setOnItemSelectedListener(
        new AdapterView.OnItemSelectedListener() {
          public void onItemSelected(AdapterView<?> a, View v, int pos, long id) {
            int visible = pos == 2 ? View.VISIBLE : View.GONE;
            dest.setVisibility(visible);
            destinationTitle.setVisibility(visible);
          }

          public void onNothingSelected(AdapterView<?> a) {}
        });
    text(body, "Number of packs", 14, INK, true);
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
          if (kind.equals("transfer") && src.equals(to)) {
            toast("Select a different destination.");
            return;
          }
          if (count == 0 && !kind.equals("count")) {
            toast("Enter at least one pack.");
            return;
          }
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
          decision(
              "Review stock movement",
              name(p)
                  + "\n"
                  + action.getSelectedItem()
                  + " "
                  + (count * units)
                  + " units at "
                  + source.getSelectedItem()
                  + (kind.equals("transfer") ? " → " + dest.getSelectedItem() : "")
                  + "\n"
                  + reason.getText(),
              "Confirm",
              false,
              () ->
                  job(
                      () ->
                          api.call(
                              path(), obj("action", "stock", "item", id(p), "operation", change)),
                      v -> {
                        toast("Stock movement recorded");
                        if (origin != null) new Pricing(this).reload(origin);
                        else load(property);
                      },
                      null));
        });
  }
}
