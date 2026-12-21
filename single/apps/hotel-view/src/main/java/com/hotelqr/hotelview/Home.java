package com.hotelqr.hotelview;

import static android.text.InputType.*;
import static android.view.ViewGroup.LayoutParams.*;
import static com.hotelqr.hotelview.Data.*;

import android.app.*;
import android.content.*;
import android.graphics.*;
import android.graphics.drawable.GradientDrawable;
import android.os.*;
import android.util.Base64;
import android.view.*;
import android.widget.*;
import java.io.*;
import java.time.*;
import java.time.format.DateTimeFormatter;
import java.util.*;
import java.util.concurrent.*;
import java.util.function.*;
import org.json.*;

public final class Home extends Design {
  Data data;
  final QuickAccess access = new QuickAccess(this);

  final Handler timer = new Handler(Looper.getMainLooper());
  final LiveUpdates updates = new LiveUpdates(this, timer);
  final int[] positions = new int[5];
  TextView observation;
  EditText signInPassword, verification;
  long clearAt;
  final Runnable clearForm =
      () -> {
        if (this.locked && signInPassword != null) {
          signInPassword.setText("");
          verification.setText("");
        }
      };
  View signal;
  String displayedFrom = "", displayedTo = "", displayedOutlet = "";

  boolean idle() {
    return SystemClock.elapsedRealtime() - lastTouch > 120000;
  }

  final ExecutorService workers = Executors.newFixedThreadPool(3);
  JSONObject me, model;
  String token = "",
      hotel = "",
      from = "",
      to = "",
      outlet = "",
      section = "",
      ref = "",
      search = "";
  int tab = 0, page = 0, epoch = 0;
  boolean locked = true, hide, dark, offline, active = false, loading = false, unlocked = false;
  long lastTouch;
  LinearLayout root, body;
  ScrollView scroll;
  byte[] export;
  String exportName;
  final Runnable refresh =
      new Runnable() {
        public void run() {
          if (!active || locked || token.isEmpty()) return;
          if (idle()) {
            lock();
            return;
          }
          if (!loading
              && !updates.pending()
              && model != null
              && section.isEmpty()
              && (current == null || !current.isShowing())) summary(false);
          timer.postDelayed(this, 30000);
        }
      };

  public void onCreate(Bundle b) {
    super.onCreate(b);
    getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
    data = new Data(this);
    dark = data.pref.getBoolean("dark", false);
    hide = data.pref.getBoolean("hide", false);
    colors(dark);
    root = box(false);
    root.setOnApplyWindowInsetsListener(
        (v, in) -> {
          Insets i =
              in.getInsets(
                  WindowInsets.Type.systemBars()
                      | WindowInsets.Type.ime()
                      | WindowInsets.Type.displayCutout());
          v.setPadding(i.left, i.top, i.right, i.bottom);
          return in;
        });
    setContentView(root);
    if (getIntent().getBooleanExtra("alerts", false)) tab = 3;
    login();
  }

  protected void onNewIntent(Intent i) {
    super.onNewIntent(i);
    if (i.getBooleanExtra("alerts", false)) {
      tab = 3;
      if (!locked && model != null) open(3);
    }
  }

  protected void onResume() {
    super.onResume();
    active = true;
    timer.removeCallbacks(clearForm);
    if (clearAt > 0 && SystemClock.elapsedRealtime() >= clearAt) clearForm.run();
    clearAt = 0;
    touch();
    if (!locked) startUpdates();
  }

  void startUpdates() {
    updates.start();
    timer.removeCallbacks(refresh);
    timer.postDelayed(refresh, 30000);
  }

  protected void onStop() {
    super.onStop();
    active = false;
    updates.stop();
    timer.removeCallbacks(refresh);
    if (!locked || loading) lock();
    else if (signInPassword != null) {
      // Leave time to copy a code from an authenticator. Never persist either field.
      verification.setText("");
      if (signInPassword.getTransformationMethod() == null)
        togglePassword((LinearLayout) signInPassword.getParent(), signInPassword);
      clearAt = SystemClock.elapsedRealtime() + 60000;
      timer.postDelayed(clearForm, 60000);
    }
  }

  protected void onDestroy() {
    updates.stop();
    timer.removeCallbacksAndMessages(null);
    access.cancel();
    workers.shutdownNow();
    super.onDestroy();
  }

  public void onUserInteraction() {
    super.onUserInteraction();
    touch();
  }

  void touch() {
    lastTouch = SystemClock.elapsedRealtime();
  }

  void lock() {
    updates.stop();
    timer.removeCallbacks(refresh);
    Arrays.fill(positions, 0);
    access.cancel();
    epoch++;
    locked = true;
    if (current != null) current.dismiss();
    unlocked = false;
    offline = false;
    token = "";
    model = me = null;
    section = ref = search = "";
    loading = false;
    login();
  }

  void forget() {
    String old = token.isEmpty() ? data.read("session") : token;
    if (!old.isEmpty())
      workers.execute(
          () -> {
            try {
              ask("logout", old, obj(), false);
            } catch (Exception ignored) {
            }
          });
    Watch.schedule(this, false);
    getSystemService(NotificationManager.class).cancelAll();
    access.clear();
    data.clear();
    tab = 0;
    hotel = outlet = from = to = "";
    lock();
  }

  void pageStart() {
    timer.removeCallbacks(clearForm);
    signInPassword = verification = null;
    signal = observation = null;
    root.removeAllViews();
    root.setBackgroundColor(bg);
    scroll = new ScrollView(this);
    scroll.setFillViewport(true);
    root.addView(scroll, new LinearLayout.LayoutParams(MATCH_PARENT, 0, 1));
    body = box(false);
    scroll.addView(body, MATCH_PARENT, WRAP_CONTENT);
    pad(body, 18, 18);
  }

  void login() {
    pageStart();
    if (Build.VERSION.SDK_INT < 35) {
      getWindow()
          .getDecorView()
          .setSystemUiVisibility(dark ? 0 : View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
      getWindow().setStatusBarColor(0xff092d2a);
    }
    boolean returning = data.pref.contains("session");
    root.setBackgroundColor(paper);
    scroll.setBackgroundColor(paper);
    pad(body, 0, 0);
    banner(body);
    LinearLayout sheet = stack(body);
    LinearLayout.LayoutParams lp = (LinearLayout.LayoutParams) sheet.getLayoutParams();
    lp.topMargin = -dp(20);
    sheet.setLayoutParams(lp);
    GradientDrawable surface = new GradientDrawable();
    surface.setColor(paper);
    float r = dp(24);
    surface.setCornerRadii(new float[] {r, r, r, r, 0, 0, 0, 0});
    sheet.setBackground(surface);
    pad(sheet, 23, 22);
    TextView title = label(sheet, returning ? "Welcome back" : "Owner sign-in", 27, ink, true);
    title.setAccessibilityHeading(true);
    space(sheet, 7);
    if (returning) {
      boolean bio = access.enabled() && access.supported();
      label(sheet, "Unlock to view your hotel’s reports and activity.", 14, muted, false);
      space(sheet, 20);
      Artwork glyph = icon(sheet, bio ? Symbol.FINGER : Symbol.LOCK, accent, 88);
      round(glyph, soft, 44);
      pad(glyph, 19, 19);
      ((LinearLayout.LayoutParams) glyph.getLayoutParams()).gravity = Gravity.CENTER_HORIZONTAL;
      space(sheet, 14);
      if (bio) action(sheet, "Sign in with biometrics", Symbol.FINGER, true, () -> unlock(true));
      action(sheet, "Use device lock", Symbol.LOCK, !bio, () -> unlock(false));
      if (!bio) {
        space(sheet, 10);
        label(
            sheet,
            access.enabled()
                ? "Biometrics unavailable. Check your phone’s security settings."
                : "Manage biometric sign-in in your profile after unlocking.",
            13,
            muted,
            false);
      }
      TextView alternate = label(sheet, "Sign in with another account", 14, accent, true);
      alternate.setGravity(Gravity.CENTER);
      alternate.setLayoutParams(new LinearLayout.LayoutParams(MATCH_PARENT, dp(54)));
      tap(
          alternate,
          () -> {
            current =
                dialogBuilder()
                    .setTitle("Sign out of this account?")
                    .setMessage(
                        "Saved reports and sign-in details will be cleared from this phone.")
                    .setNegativeButton("Cancel", null)
                    .setPositiveButton("Sign out", (d, i) -> forget())
                    .show();
          });
      return;
    }
    label(sheet, "Continue with your account.", 14, muted, false);
    EditText email =
        entry(
            sheet,
            "Email address",
            "name@hotel.com",
            Symbol.EMAIL,
            TYPE_CLASS_TEXT | TYPE_TEXT_VARIATION_EMAIL_ADDRESS,
            false);
    EditText password =
        entry(
            sheet,
            "Password",
            "Your password",
            Symbol.LOCK,
            TYPE_CLASS_TEXT | TYPE_TEXT_VARIATION_PASSWORD,
            true);
    EditText code =
        entry(
            sheet,
            "Verification code",
            "6-digit code",
            Symbol.SHIELD,
            TYPE_CLASS_NUMBER | TYPE_NUMBER_VARIATION_PASSWORD,
            false);
    signInPassword = password;
    verification = code;
    email.setImeOptions(android.view.inputmethod.EditorInfo.IME_ACTION_NEXT);
    email.setNextFocusForwardId(password.getId());
    password.setImeOptions(android.view.inputmethod.EditorInfo.IME_ACTION_NEXT);
    password.setNextFocusForwardId(code.getId());
    code.setImeOptions(android.view.inputmethod.EditorInfo.IME_ACTION_DONE);
    TextView recovery = label(sheet, "Use a recovery code", 13, accent, true);
    recovery.setGravity(Gravity.CENTER_VERTICAL);
    recovery.setMinHeight(dp(44));
    tap(
        recovery,
        () -> {
          boolean useText = (code.getInputType() & TYPE_MASK_CLASS) == TYPE_CLASS_NUMBER;
          code.setText("");
          code.setInputType(
              useText
                  ? TYPE_CLASS_TEXT | TYPE_TEXT_VARIATION_PASSWORD
                  : TYPE_CLASS_NUMBER | TYPE_NUMBER_VARIATION_PASSWORD);
          code.setHint(useText ? "Recovery code" : "6-digit code");
          code.setTypeface(Typeface.DEFAULT);
          recovery.setText(useText ? "Use authenticator code" : "Use a recovery code");
          code.requestFocus();
        });
    CheckBox biometric = new CheckBox(this);
    if (access.supported()) {
      biometric.setText("Enable biometric sign-in on this phone");
      biometric.setTextColor(ink);
      biometric.setTextSize(14);
      biometric.setMinHeight(dp(46));
      biometric.setButtonTintList(android.content.res.ColorStateList.valueOf(accent));
      sheet.addView(biometric, MATCH_PARENT, WRAP_CONTENT);
    }
    TextView status = label(sheet, "", 13, warning, true);
    status.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
    status.setVisibility(View.GONE);
    Runnable submit =
        () -> {
          if (loading || !locked) return;
          status.setVisibility(View.VISIBLE);
          if (password.length() == 0
              || email.getText().toString().trim().isEmpty()
              || code.length() < 6) {
            status.setText("Enter your email, password and verification code.");
            return;
          }
          JSONObject payload =
              obj(
                  "email",
                  email.getText().toString().trim(),
                  "password",
                  password.getText().toString(),
                  "code",
                  code.getText().toString().trim(),
                  "label",
                  Build.MANUFACTURER + " " + Build.MODEL,
                  "installation",
                  data.installation());
          status.setText("Verifying owner access…");
          code.setText("");
          getSystemService(android.view.inputmethod.InputMethodManager.class)
              .hideSoftInputFromWindow(code.getWindowToken(), 0);
          run(
              () -> ask("login", "", payload, true),
              o -> {
                token = o.optString("token");
                password.setText("");
                try {
                  if (access.secure()) data.save("session", token);
                } catch (Exception ex) {
                  message("Secure storage unavailable. Sign in again after locking.");
                }
                if (biometric.isChecked() && data.pref.contains("session")) {
                  lock();
                  enroll(true);
                } else connect();
              },
              status);
        };
    button(sheet, "Sign in securely", true, submit);
    code.setOnEditorActionListener(
        (v, id, event) -> {
          if (id != android.view.inputmethod.EditorInfo.IME_ACTION_DONE) return false;
          submit.run();
          return true;
        });
    space(sheet, 18);
    LinearLayout hint = line(sheet);
    hint.setGravity(Gravity.CENTER);
    icon(hint, Symbol.SHIELD, accent, 17);
    space(hint, 6);
    label(hint, "Two-step verification", 12, muted, true);
  }

  void unlock(boolean biometric) {
    if (!access.secure()) {
      forget();
      message("Device lock removed. Sign in again.");
      return;
    }
    access.prompt(
        biometric,
        false,
        s -> {
          token = s;
          unlocked = true;
          connect();
        },
        msg -> {
          login();
          message(msg);
        });
  }

  void enroll(boolean first) {
    access.prompt(
        true,
        true,
        s -> {
          message("Biometric sign-in enabled.");
          if (first) {
            token = s;
            connect();
          } else profile();
        },
        msg -> {
          if (first) login();
          else if (!locked) profile();
          message(msg);
        });
  }

  void opening(String title) {
    pageStart();
    LinearLayout brand = line(body);
    Artwork logo = icon(brand, Symbol.LOGO, gold, 42);
    round(logo, green, 14);
    pad(logo, 6, 6);
    space(brand, 12);
    label(brand, title, 17, ink, true)
        .setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
    space(body, 20);
    LinearLayout placeholder = stack(body);
    placeholder.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);
    for (int height : new int[] {170, 82, 54, 54, 54}) {
      View item = new View(this);
      placeholder.addView(item, MATCH_PARENT, dp(height));
      round(item, line, 18);
      space(placeholder, 12);
    }
    if (android.animation.ValueAnimator.areAnimatorsEnabled()) {
      placeholder.setAlpha(.42f);
      placeholder.animate().alpha(1).setDuration(550).start();
    }
  }

  void connect() {
    colors(dark);
    locked = false;
    offline = false;
    touch();
    startUpdates();
    hotel = "";
    opening("Opening your hotel…");
    read(
        "me",
        true,
        m -> {
          me = m;
          JSONArray list = m.optJSONArray("properties");
          if (list == null || list.length() == 0) {
            forget();
            message("No hotels are available for this account.");
            return;
          }
          String old = data.read("hotel");
          int n = 0;
          for (int i = 0; i < list.length(); i++)
            if (list.optJSONObject(i).optString("id").equals(old)) n = i;
          if (offline && model != null && list.optJSONObject(n).optString("id").equals(hotel)) {
            summary(false);
          } else selectHotel(n);
        },
        this::dashboardUnavailable);
  }

  void selectHotel(int index) {
    if (!hotel.isEmpty()) opening("Opening your hotel…");
    Arrays.fill(positions, 0);
    displayedFrom = displayedTo = displayedOutlet = "";
    epoch++;
    loading = false;
    model = null;
    hotel = me.optJSONArray("properties").optJSONObject(index).optString("id");
    try {
      data.save("hotel", hotel);
      if (data.pref.getBoolean("notify", false)) Watch.once(this);
    } catch (Exception ignored) {
    }
    from = to = outlet = section = ref = search = "";
    page = 0;
    summary(true);
  }

  void run(Callable<JSONObject> job, Consumer<JSONObject> done, TextView status) {
    updates.clear();
    request(job, done, status, null);
  }

  void read(String path, boolean userAction, Consumer<JSONObject> done, Runnable unavailable) {
    String session = token;
    request(
        () -> ask(path, session, null, userAction),
        result -> {
          updates.online();
          done.accept(result);
        },
        null,
        e -> {
          unavailable.run();
          updates.lost(() -> read(path, false, done, unavailable), e);
        });
  }

  void request(
      Callable<JSONObject> job,
      Consumer<JSONObject> done,
      TextView status,
      Consumer<Exception> recover) {
    int current = ++epoch;
    loading = true;
    workers.execute(
        () -> {
          try {
            JSONObject result = job.call();
            runOnUiThread(
                () -> {
                  if (epoch != current || isFinishing() || isDestroyed()) return;
                  loading = false;
                  done.accept(result);
                });
          } catch (Exception err) {
            runOnUiThread(
                () -> {
                  if (epoch != current || isFinishing() || isDestroyed()) return;
                  loading = false;
                  String msg =
                      err instanceof Data.Failure
                          ? err.getMessage()
                          : "Couldn’t confirm the request. Check your connection.";
                  if (recover != null && LiveUpdates.temporary(err)) {
                    recover.accept(err);
                    return;
                  }
                  updates.clear();
                  if (status != null) {
                    status.setText(msg);
                    return;
                  }
                  if (err instanceof Data.Failure) {
                    int code = ((Data.Failure) err).status;
                    if (code == 401 && (recover != null || !msg.toLowerCase().contains("code"))) {
                      message("Please sign in again.");
                      forget();
                      return;
                    }
                    if (code == 403) {
                      offline = false;
                      model = null;
                      data.pref
                          .edit()
                          .remove("snapshot")
                          .remove("report")
                          .remove("reportName")
                          .remove("reportHotel")
                          .apply();
                    }
                  }
                  if (model == null) {
                    pageStart();
                    heading(body, "Hotel View");
                    label(body, msg, 15, warning, true);
                    if (me != null && me.optJSONArray("properties").length() > 1)
                      button(body, "Switch hotel", true, this::properties);
                    button(body, "Sign out", false, this::forget);
                  } else {
                    if (recover != null && !section.isEmpty()) {
                      shell();
                      heading(body, title(section));
                      label(body, msg, 14, warning, true);
                    } else {
                      if (section.equals("command") || section.equals("report")) open(tab);
                      showTime();
                      message(msg);
                    }
                  }
                });
          }
        });
  }

  void dashboardUnavailable() {
    if (model == null && unlocked && saved()) return;
    if (model == null) {
      if (updates.reconnecting()) return;
      pageStart();
      heading(body, "Waiting for a connection");
      label(
          body,
          "Your dashboard will open automatically when the service is available.",
          15,
          muted,
          false);
      button(body, "Return to sign-in", false, this::lock);
      return;
    }
    if (!offline) {
      int y = scroll.getScrollY();
      offline = true;
      draw();
      restorePosition(y);
    }
  }

  boolean saved() {
    try {
      JSONObject cache = new JSONObject(data.read("snapshot"));
      if (Math.abs(System.currentTimeMillis() - cache.getLong("time")) > 86400000
          || !cache.getString("hotel").equals(data.read("hotel"))
          || (!hotel.isEmpty() && !cache.getString("hotel").equals(hotel))) return false;
      me = cache.getJSONObject("me");
      hotel = cache.getString("hotel");
      model = cache.getJSONObject("model");
      displayedFrom = displayedTo = displayedOutlet = "";
      from = to = outlet = section = "";
      offline = true;
      tab = 0;
      draw();
      return true;
    } catch (Exception e) {
      return false;
    }
  }

  String query() {
    return "?"
        + (from.isEmpty() ? "" : "from=" + from + "&to=" + to + "&")
        + (outlet.isEmpty() ? "" : "outlet=" + outlet + "&");
  }

  void restorePosition(int y) {
    ScrollView target = scroll;
    if (y > 0)
      target.post(
          () -> {
            if (scroll == target) target.scrollTo(0, y);
          });
  }

  void showTime() {
    if (observation == null || model == null) return;
    String updated =
        Instant.parse(model.optString("at"))
            .atZone(ZoneId.of(model.optString("zone")))
            .format(DateTimeFormatter.ofPattern("HH:mm"));
    observation.setText((offline ? "Saved " : "As of ") + updated);
    observation.setTextColor(offline ? warning : muted);
    round(signal, offline ? warning : 0xff26a978, 5);
  }

  void summary(boolean force) {
    // Keep the current scope visible until the requested scope has actually loaded.
    String path = hotel + "/summary" + query();
    String nextFrom = from, nextTo = to, nextOutlet = outlet;
    from = displayedFrom;
    to = displayedTo;
    outlet = displayedOutlet;
    if (force) {
      updates.clear();
      if (observation != null) observation.setText("Loading…");
    }
    read(
        path,
        force,
        o -> {
          int y = force ? 0 : scroll.getScrollY();
          boolean keepScreen = !force && !offline && LiveUpdates.sameDashboard(model, o);
          from = displayedFrom = nextFrom;
          to = displayedTo = nextTo;
          outlet = displayedOutlet = nextOutlet;
          if (force) Arrays.fill(positions, 0);
          if (keepScreen) {
            // Keep callbacks bound to the same objects, including alert read state.
            try {
              model.put("at", o.get("at"));
            } catch (JSONException ignored) {
            }
            showTime();
          } else model = o;
          offline = false;
          if (from.isEmpty() && outlet.isEmpty()) {
            if (data.pref.getBoolean("notify", false)) Watch.show(this, data, o);
            try {
              if (!data.read("session").isEmpty())
                data.save(
                    "snapshot",
                    obj(
                            "me",
                            me,
                            "hotel",
                            hotel,
                            "model",
                            model,
                            "time",
                            System.currentTimeMillis())
                        .toString());
            } catch (Exception ignored) {
            }
          }
          if (!keepScreen) {
            draw();
            restorePosition(y);
          }
        },
        this::dashboardUnavailable);
  }

  String money(long n) {
    if (hide) return "••••";
    String c = model.optString("currency");
    return (c.equals("NGN") ? "₦" : c + " ")
        + String.format(Locale.US, n % 100 == 0 ? "%,.0f" : "%,.2f", n / 100.0);
  }

  String amount(String key) {
    return money(model.optLong(key));
  }

  void rememberPosition() {
    if (model != null && section.isEmpty()) positions[tab] = scroll.getScrollY();
  }

  void open(int n) {
    rememberPosition();
    if (!offline) updates.clear();
    tab = n;
    section = ref = search = "";
    page = 0;
    draw();
    restorePosition(positions[n]);
  }

  String initials() {
    String[] parts = me.optString("name", "").trim().split("\\s+");
    if (parts[0].isEmpty()) return "HV";
    return (parts[0].substring(0, 1)
            + (parts.length > 1 ? parts[parts.length - 1].substring(0, 1) : ""))
        .toUpperCase(Locale.ROOT);
  }

  void properties() {
    if (offline) {
      message("Reconnect to switch hotels.");
      return;
    }
    JSONArray list = me.optJSONArray("properties");
    String[] names = new String[list.length()];
    for (int i = 0; i < names.length; i++) names[i] = list.optJSONObject(i).optString("name");
    choose("Select hotel", names, this::selectHotel);
  }

  void shell() {
    pageStart();
    boolean detail = !section.isEmpty();
    LinearLayout bar = box(true);
    bar.setBackgroundColor(paper);
    bar.setElevation(dp(2));
    root.addView(bar, 0, new LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT));
    pad(bar, 12, 9);
    if (detail) {
      iconButton(bar, Symbol.BACK, accent, "Back to dashboard", () -> open(tab));
    } else {
      Artwork logo = icon(bar, Symbol.LOGO, gold, 42);
      round(logo, green, 14);
      pad(logo, 6, 6);
      space(bar, 10);
    }
    LinearLayout property = box(true);
    grow(bar, property);
    property.setMinimumHeight(dp(48));
    LinearLayout name = box(false);
    grow(property, name);
    label(name, "Hotel View", 17, ink, true);
    space(name, 2);
    TextView selected = label(name, model.optString("name"), 12, muted, false);
    selected.setSingleLine(true);
    selected.setEllipsize(android.text.TextUtils.TruncateAt.END);
    if (me.optJSONArray("properties").length() > 1) {
      icon(property, Symbol.DOWN, accent, 17);
      property.setContentDescription("Select hotel, " + model.optString("name"));
      tap(property, this::properties);
    }
    LinearLayout person = box(true);
    person.setGravity(Gravity.CENTER);
    bar.addView(person, dp(48), dp(48));
    TextView avatar = label(person, initials(), 14, accent, true);
    avatar.setGravity(Gravity.CENTER);
    avatar.setMinWidth(dp(40));
    avatar.setMinHeight(dp(40));
    round(avatar, soft, 22);
    person.setContentDescription("Profile and security");
    tap(person, this::profile);
    if (!detail) {
      LinearLayout meta = line(body);
      LinearLayout picker = box(true);
      pad(picker, 12, 0);
      round(picker, soft, 16);
      grow(meta, picker);
      picker.setMinimumHeight(dp(44));
      icon(picker, Symbol.CALENDAR, accent, 18);
      space(picker, 7);
      DateTimeFormatter fmt = DateTimeFormatter.ofPattern("d MMM yyyy");
      String range =
          from.isEmpty()
              ? "Today"
              : LocalDate.parse(from).format(fmt)
                  + (to.equals(from) ? "" : " – " + LocalDate.parse(to).format(fmt));
      TextView time = text(range, 13, accent, true);
      grow(picker, time);
      icon(picker, Symbol.DOWN, accent, 15);
      picker.setContentDescription("Reporting period, " + range);
      tap(picker, this::dates);
      space(meta, 14);
      signal = new View(this);
      meta.addView(signal, dp(7), dp(7));
      space(meta, 6);
      observation = label(meta, "", 12, muted, false);
      showTime();
    }
    if (offline)
      label(body, "Offline · " + model.optString("to") + " · Read only", 13, warning, true);
    if (!outlet.isEmpty() && !detail) {
      String place = model.optJSONArray("outlets").optJSONObject(0).optString("name");
      button(
          body,
          place + "   ×   Show all outlets",
          false,
          () -> {
            outlet = section = "";
            summary(true);
          });
    }
    nav();
  }

  void nav() {
    LinearLayout bottom = line(root);
    bottom.setBackgroundColor(paper);
    bottom.setElevation(dp(9));
    pad(bottom, 4, 8);
    int unread = 0;
    JSONArray alerts = model.optJSONArray("alerts");
    for (int i = 0; i < alerts.length(); i++)
      if (!alerts.optJSONObject(i).optBoolean("read")) unread++;
    String[] names = {"Today", "Outlets", "Money", "Alerts", "Reports"};
    Symbol[] marks = {Symbol.TODAY, Symbol.STORE, Symbol.WALLET, Symbol.BELL, Symbol.REPORT};
    for (int i = 0; i < names.length; i++) {
      int n = i;
      boolean selected = i == tab && !section.equals("profile");
      LinearLayout item = box(false);
      grow(bottom, item);
      item.setMinimumHeight(dp(56));
      item.setGravity(Gravity.CENTER);
      item.setSelected(selected);
      FrameLayout frame = new FrameLayout(this);
      item.addView(frame, dp(56), dp(34));
      Artwork mark = new Artwork(this, marks[i], selected ? gold : muted);
      frame.addView(mark, new FrameLayout.LayoutParams(dp(52), dp(34), Gravity.CENTER));
      pad(mark, 0, 6);
      if (selected) round(mark, green, 20);
      String description = names[i];
      if (i == 3 && unread > 0) {
        TextView badge = text(unread > 99 ? "99+" : String.valueOf(unread), 10, white, true);
        badge.setGravity(Gravity.CENTER);
        badge.setMinWidth(dp(17));
        badge.setMinHeight(dp(17));
        pad(badge, 3, 0);
        round(badge, 0xffbf4238, 11);
        frame.addView(
            badge,
            new FrameLayout.LayoutParams(WRAP_CONTENT, WRAP_CONTENT, Gravity.END | Gravity.TOP));
        description += ", " + unread + " unread";
      }
      space(item, 4);
      TextView caption = label(item, names[i], 11, selected ? accent : muted, selected);
      caption.setGravity(Gravity.CENTER);
      caption.setSingleLine();
      caption.setAutoSizeTextTypeUniformWithConfiguration(
          9, 11, 1, android.util.TypedValue.COMPLEX_UNIT_SP);
      item.setContentDescription(description);
      tap(
          item,
          () -> {
            if (tab == n && section.isEmpty()) {
              scroll.smoothScrollTo(0, 0);
              return;
            }
            item.performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK);
            open(n);
            if (android.animation.ValueAnimator.areAnimatorsEnabled()) {
              body.setAlpha(.65f);
              body.setTranslationY(dp(6));
              body.animate().translationY(0).alpha(1f).setDuration(155).start();
            }
          });
    }
  }

  void dates() {
    if (offline) {
      message("Reconnect to change dates.");
      return;
    }
    LocalDate today = LocalDate.parse(model.optString("today"));
    choose(
        "Reporting period",
        new String[] {
          "Today",
          "Yesterday",
          "This week",
          "Last week",
          "This month",
          "Last month",
          "This quarter",
          "This year",
          "Custom dates"
        },
        n -> {
          LocalDate e = today, start = today;
          switch (n) {
            case 1:
              e = start = today.minusDays(1);
              break;
            case 2:
              start = today.minusDays(today.getDayOfWeek().getValue() - 1);
              break;
            case 3:
              e = today.minusDays(today.getDayOfWeek().getValue());
              start = e.minusDays(6);
              break;
            case 4:
              start = today.withDayOfMonth(1);
              break;
            case 5:
              start = today.minusMonths(1).withDayOfMonth(1);
              e = today.withDayOfMonth(1).minusDays(1);
              break;
            case 6:
              start = today.withDayOfMonth(1).minusMonths((today.getMonthValue() - 1) % 3);
              break;
            case 7:
              start = today.withDayOfYear(1);
              break;
            case 8:
              pick(
                  "From",
                  today,
                  s ->
                      pick(
                          "Through",
                          today,
                          d -> {
                            if (d.isBefore(s) || d.isAfter(today) || s.plusDays(369).isBefore(d)) {
                              message("Choose up to 370 days through today.");
                              return;
                            }
                            from = s.toString();
                            to = d.toString();
                            section = "";
                            summary(true);
                          }));
              return;
          }
          from = n == 0 ? "" : start.toString();
          to = n == 0 ? "" : e.toString();
          section = "";
          summary(true);
        });
  }

  void pick(String title, LocalDate now, Consumer<LocalDate> callback) {
    DatePickerDialog dialog =
        new DatePickerDialog(
            this,
            (d, y, m, day) -> callback.accept(LocalDate.of(y, m + 1, day)),
            now.getYear(),
            now.getMonthValue() - 1,
            now.getDayOfMonth());
    dialog.setTitle(title);
    current = dialog;
    dialog.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
    dialog.show();
  }

  void draw() {
    if (locked || model == null) return;
    epoch++;
    loading = false;
    shell();
    switch (tab) {
      case 0:
        overview();
        break;
      case 1:
        operations();
        break;
      case 2:
        finance();
        break;
      case 3:
        heading(body, "Needs attention");
        alerts(false);
        break;
      case 4:
        reports();
        break;
    }
    space(body, 22);
  }

  void tile(LinearLayout p, String title, String value, String key) {
    LinearLayout v = box(false);
    grow(p, v);
    round(v, paper, 15);
    pad(v, 12, 14);
    LinearLayout head = line(v);
    boolean paid = key.equals("collections");
    Artwork mark = icon(head, paid ? Symbol.IN : Symbol.OUT, paid ? accent : warning, 25);
    pad(mark, 4, 4);
    round(mark, paid ? soft : dark ? 0xff493021 : 0xffffecdc, 9);
    space(head, 6);
    grow(head, text(title, 12, muted, true));
    space(v, 6);
    TextView figure = label(v, value, 19, ink, true);
    figure.setSingleLine();
    figure.setAutoSizeTextTypeUniformWithConfiguration(11, 19, 1, 2);
    figure.setLayoutParams(new LinearLayout.LayoutParams(MATCH_PARENT, dp(29)));
    tap(v, () -> list(key));
  }

  String completed(int count) {
    return count + (count == 1 ? " completed order" : " completed orders");
  }

  void overview() {
    space(body, 8);
    LinearLayout hero = stack(body);
    GradientDrawable g =
        new GradientDrawable(
            GradientDrawable.Orientation.TL_BR, new int[] {0xff195849, 0xff0d342b});
    g.setCornerRadius(dp(21));
    hero.setBackground(g);
    pad(hero, 18, 15);
    LinearLayout t = line(hero);
    grow(t, text("Completed sales", 14, white, true));
    iconButton(
        t,
        hide ? Symbol.HIDDEN : Symbol.EYE,
        gold,
        hide ? "Show amounts" : "Hide amounts",
        () -> {
          hide = !hide;
          data.pref.edit().putBoolean("hide", hide).apply();
          draw();
        });
    TextView total = label(hero, amount("sales"), 32, white, true);
    total.setSingleLine();
    total.setAutoSizeTextTypeUniformWithConfiguration(
        15, 34, 1, android.util.TypedValue.COMPLEX_UNIT_SP);
    total.setLayoutParams(new LinearLayout.LayoutParams(MATCH_PARENT, dp(44)));
    tap(total, () -> list("sales"));
    long before = model.optLong("previous");
    space(hero, 5);
    label(
        hero,
        before == 0 || hide
            ? completed(model.optInt("count"))
            : String.format(
                Locale.US,
                "%+.1f%%   vs previous period",
                (model.optLong("sales") / (double) before - 1) * 100),
        12,
        gold,
        true);
    JSONArray a = model.optJSONArray("series");
    if (!hide && a.length() > 0) {
      space(hero, 12);
      hero.addView(plot(a), MATCH_PARENT, dp(65));
      space(hero, 4);
      label(
          hero,
          "Cumulative sales   ·   "
              + a.optJSONObject(0).optString("bucket")
              + (a.length() == 1
                  ? ""
                  : "  –  " + a.optJSONObject(a.length() - 1).optString("bucket"))
              + (model.optString("from").equals(model.optString("to")) ? " h" : ""),
          11,
          white,
          false);
    }
    space(body, 12);
    LinearLayout pair = line(body);
    tile(pair, "Collected", amount("collected"), "collections");
    space(pair, 9);
    tile(pair, "Unpaid now", amount("outstanding"), "outstanding");
    heading(body, "Needs attention");
    alerts(true);
    action(body, "Executive briefing", Symbol.REPORT, false, this::briefing);
    heading(body, "At a glance");
    row(
        body,
        "Service requests",
        "Open and claimed",
        model.optString("openServices"),
        () -> list("services"));
    row(body, "Team activity", "Assignments and order counts", "", () -> list("staff"));
    row(body, "Activity log", "Property-wide changes", "", () -> list("audit"));
  }

  void briefing() {
    rememberPosition();
    updates.clear();
    loading = false;
    epoch++;
    section = "briefing";
    shell();

    heading(body, "Executive briefing");
    label(body, "Calculated from the selected period and current balances.", 13, muted, false);
    long sales = model.optLong("sales"), previous = model.optLong("previous");
    row(
        body,
        "How are sales moving?",
        previous == 0
            ? "No comparable prior sales"
            : sales >= previous ? "Increase over prior period" : "Decrease from prior period",
        previous == 0 ? "—" : money(Math.abs(sales - previous)),
        () -> list("sales"));
    int count = model.optInt("count");
    row(
        body,
        "Average completed bill",
        completed(count),
        count == 0 ? "—" : money(Math.round((double) sales / count)),
        () -> list("sales"));
    JSONArray outlets = model.optJSONArray("outlets");
    JSONObject top = null, owed = null;
    int delayed = 0;
    for (int i = 0; i < outlets.length(); i++) {
      JSONObject o = outlets.optJSONObject(i);
      delayed += o.optInt("delayed");
      if (o.optLong("sales") > 0 && (top == null || o.optLong("sales") > top.optLong("sales")))
        top = o;
      if (o.optLong("due") > 0 && (owed == null || o.optLong("due") > owed.optLong("due")))
        owed = o;
    }
    if (top != null)
      row(
          body,
          "Highest outlet sales",
          top.optString("name"),
          money(top.optLong("sales")),
          () -> open(1));
    if (owed != null)
      row(
          body,
          "Largest unpaid balance",
          owed.optString("name") + " · current bills",
          money(owed.optLong("due")),
          () -> list("outstanding"));
    row(
        body,
        "Orders past target",
        "Review the oldest open orders",
        String.valueOf(delayed),
        () -> list("delayed"));
    row(
        body,
        "Pending decisions",
        "Expenses and manager requests",
        model.optString("approvals"),
        () -> list("approvals"));
    JSONArray products = model.optJSONArray("products");
    if (products.length() > 0) {
      JSONObject leader = products.optJSONObject(0);
      row(
          body,
          "Top product by sales",
          leader.optString("name") + " · " + leader.optInt("qty") + " sold",
          money(leader.optLong("amount")),
          () -> open(4));
    }
  }

  void alerts(boolean compact) {
    JSONArray a = model.optJSONArray("alerts");
    if (a.length() == 0)
      row(body, "No active exceptions", "For the current rules and period", "", null);
    for (int i = 0; i < (compact ? Math.min(3, a.length()) : a.length()); i++) {
      JSONObject o = a.optJSONObject(i);
      row(
          body,
          o.optString("title"),
          (o.optBoolean("critical") ? "Priority · " : "") + (o.optBoolean("read") ? "Seen" : "New"),
          o.optString("count"),
          () -> {
            if (offline) {
              message("Reconnect to review.");
              return;
            }
            run(
                () -> ask(hotel + "/read", token, obj("event", o.optString("event")), true),
                ok -> {
                  try {
                    o.put("read", true);
                  } catch (Exception ignored) {
                  }
                  list(o.optString("target"));
                },
                null);
          });
    }
    if (compact && a.length() > 3)
      button(body, "All alerts  (" + a.length() + ")", false, () -> open(3));
    if (!compact) {
      button(body, "Review pending decisions", true, () -> list("approvals"));
      button(body, "Notification preferences", false, this::profile);
    }
  }

  boolean allowed() {
    return !offline && model.optJSONObject("opts").optBoolean("controls");
  }

  void operations() {
    heading(body, "Service right now");
    JSONArray outlets = model.optJSONArray("outlets");
    label(body, "Tap an outlet to filter sales and reports.", 13, muted, false);
    for (int i = 0; i < outlets.length(); i++) {
      JSONObject o = outlets.optJSONObject(i);
      String id = o.optString("id");
      LinearLayout card = card(body);
      LinearLayout header = line(card);
      grow(header, text(o.optString("name"), 16, ink, true));
      boolean enabled = o.optString("status").equals("active") && o.optBoolean("open");
      chip(
          header,
          !o.optString("status").equals("active") ? "Inactive" : enabled ? "Open" : "Paused",
          enabled ? accent : warning,
          enabled ? soft : dark ? 0xff493021 : 0xffffecdc);
      space(card, 8);
      label(
          card,
          money(o.optLong("sales")) + " sales   ·   " + money(o.optLong("due")) + " due",
          13,
          ink,
          true);
      space(card, 9);
      label(
          card,
          o.optInt("active")
              + " active    "
              + o.optInt("ready")
              + " ready    "
              + o.optInt("delayed")
              + " delayed",
          13,
          o.optInt("delayed") > 0 ? warning : muted,
          false);
      tap(
          card,
          () -> {
            if (!offline) {
              outlet = id;
              summary(true);
            }
          });
      if (outlet.equals(id) && allowed() && o.optString("status").equals("active")) {
        button(
            card,
            o.optBoolean("open") ? "Pause ordering" : "Resume ordering",
            false,
            () ->
                command(
                    o.optBoolean("open") ? "pause" : "resume",
                    obj("id", id, "title", o.optString("name"))));
      }
    }
    group("Orders and delivery", "live", "orders", "delayed", "services", "printers");
    group("Property-wide", "rooms", "staff", "stock", "audit");
  }

  void finance() {
    heading(body, "Financial review");
    row(
        body,
        "Completed sales",
        completed(model.optInt("count")),
        amount("sales"),
        () -> list("sales"));
    row(
        body,
        "Collections",
        "Cash and payment captures before refunds",
        amount("collected"),
        () -> list("collections"));
    JSONArray methods = model.optJSONArray("methods");
    for (int i = 0; i < methods.length(); i++) {
      JSONObject m = methods.optJSONObject(i);
      LinearLayout b = card(body);
      LinearLayout r = line(b);
      grow(r, text(m.optString("name").replace('_', ' '), 13, ink, true));
      label(r, money(m.optLong("amount")), 14, accent, true);
      if (!hide) {
        space(b, 9);
        ProgressBar bar = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        bar.setProgressTintList(android.content.res.ColorStateList.valueOf(accent));
        bar.setProgress(
            (int) (100.0 * m.optLong("amount") / Math.max(1, model.optLong("collected"))));
        b.addView(bar, MATCH_PARENT, dp(7));
      }
    }
    row(
        body,
        "Refund balance",
        "On payments captured in this period",
        amount("refund"),
        () -> list("payments"));
    row(body, "Cash payouts", "Recorded in period", amount("paidOut"), null);
    row(
        body,
        "Outstanding now",
        "Includes earlier open balances",
        amount("outstanding"),
        () -> list("outstanding"));
    row(body, "Approved expenses", "By business date", amount("expenses"), () -> list("expenses"));
    row(
        body,
        "Cancelled orders",
        model.optInt("cancelled") + " cancelled",
        amount("cancelValue"),
        () -> list("cancelled"));
    heading(body, "Tax and service");
    row(body, "VAT included", "Completed sales", amount("vat"), () -> list("sales"));
    row(body, "Service charges", "On completed orders", amount("service"), () -> list("charges"));
    JSONArray charges = model.optJSONArray("charges");
    for (int i = 0; i < charges.length(); i++) {
      JSONObject c = charges.optJSONObject(i);
      boolean waived = c.optBoolean("waived");
      row(
          body,
          (waived ? "Exempt · " : "") + c.optString("kind"),
          c.optString("count")
              + " orders"
              + (c.optInt("units") > 0 ? " · " + c.optInt("units") + " units" : ""),
          money(c.optLong(waived ? "nominal" : "amount")),
          () -> list(waived ? "audit" : "charges"));
    }
    group("Reconciliation", "approvals", "payments", "budgets", "shifts");
    space(body, 14);
    label(
        body,
        "Figures in "
            + model.optString("currency")
            + ". Collections can include earlier bills. Provider settlement and accounting profit"
            + " require separate reconciliation.",
        13,
        muted,
        false);
  }

  static String title(String key) {
    switch (key) {
      case "live":
        return "Active orders";
      case "orders":
        return "Order history";
      case "rooms":
        return "Rooms and breakfast";
      case "stock":
        return "Tracked stock";
      case "staff":
        return "Staff and shifts";
      case "audit":
        return "Activity log";
      case "shifts":
        return "Cash closeouts";
      case "budgets":
        return "Budget balances";
      case "approvals":
        return "Pending decisions";
      case "reports":
        return "Report library";
      case "charges":
        return "Service charges";
      case "services":
        return "Guest requests";
      case "printers":
        return "Printer jobs";
      default:
        return Character.toUpperCase(key.charAt(0)) + key.substring(1);
    }
  }

  void group(String heading, String... keys) {
    heading(body, heading);
    for (String k : keys) row(body, title(k), "", "", () -> list(k));
  }

  void list(String key) {
    rememberPosition();
    page = 0;
    search = ref = "";
    section = key;
    fetchList();
  }

  void fetchList() {
    updates.clear();
    detailWaiting = false;
    fetchList(false);
  }

  void fetchList(boolean background) {
    if (offline) {
      section = "";
      message("Details are available when connected.");
      return;
    }
    String k = section,
        path =
            hotel
                + "/list/"
                + k
                + query()
                + "page="
                + page
                + (ref.isEmpty() ? "" : "&id=" + ref)
                + (search.isEmpty() ? "" : "&search=" + enc(search));
    if (!background) {
      shell();
      heading(body, title(k));
      LinearLayout skeleton = stack(body);
      skeleton.setContentDescription("Getting records");
      for (int i = 0; i < 4; i++) {
        space(skeleton, 12);
        View row = new View(this);
        skeleton.addView(row, MATCH_PARENT, dp(60));
        round(row, line, 14);
      }
    }
    read(
        path,
        !background,
        result -> {
          boolean reports = k.equals("reports");
          boolean changed = !reports || updates.reports(result, () -> fetchList(true));
          if (background && !changed && !detailWaiting) return;
          int y = background ? scroll.getScrollY() : 0;
          detailWaiting = false;
          if (background) shell();
          else body.removeAllViews();
          restorePosition(y);
          heading(body, title(k));
          if (k.equals("rooms"))
            label(
                body,
                "Breakfast register · " + model.optString("to") + " · All rooms",
                13,
                muted,
                false);
          if (k.equals("orders") || k.equals("audit")) {
            EditText term =
                field(body, k.equals("orders") ? "Order number" : "Activity name", TYPE_CLASS_TEXT);
            term.setText(search);
            button(
                body,
                "Search",
                false,
                () -> {
                  search = term.getText().toString();
                  page = 0;
                  fetchList();
                });
          }
          JSONArray a = result.optJSONArray("rows");
          if (a.length() == 0) label(body, "No matching records.", 14, muted, false);
          for (int i = 0; i < a.length(); i++) {
            JSONObject r = a.optJSONObject(i);
            String act = r.optString("action", "");
            JSONArray formats = r.optJSONArray("formats");
            Runnable go = null;
            if (r.has("order"))
              go =
                  () -> {
                    section = "bill";
                    page = 0;
                    search = "";
                    ref = r.optString("order");
                    fetchList();
                  };
            if (!act.isEmpty() && result.optBoolean("controls"))
              go =
                  () -> {
                    if (act.equals("expense") || act.equals("request")) {
                      String suffix = act.equals("expense") ? "Expense" : "Request";
                      choose(
                          r.optString("title"),
                          new String[] {"Approve", "Reject"},
                          j -> command((j == 0 ? "approve" : "reject") + suffix, r));
                    } else command(act, r);
                  };
            if (formats != null && formats.length() > 0)
              go =
                  () -> {
                    String[] names = new String[formats.length()];
                    for (int j = 0; j < names.length; j++) names[j] = formats.optString(j);
                    choose("Save report", names, j -> download(r.optString("id"), names[j]));
                  };
            row(
                body,
                r.optString("title"),
                r.optString("note", ""),
                r.isNull("amount") ? "" : money(r.optLong("amount")),
                go);
          }
          if (result.optBoolean("more"))
            button(
                body,
                "Next page",
                true,
                () -> {
                  page++;
                  fetchList();
                });
          if (page > 0)
            button(
                body,
                "Previous page",
                false,
                () -> {
                  page--;
                  fetchList();
                });
        },
        () -> {
          if (!detailWaiting) {
            detailWaiting = true;
            if (!background) {
              shell();
              heading(body, title(k));
            }
            label(body, "Waiting for a connection…", 14, warning, true);
          }
        });
  }

  boolean detailWaiting;

  void command(String action, JSONObject item) {
    if (!allowed()) return;
    String label = action.replaceAll("([A-Z])", " $1").toLowerCase(Locale.ROOT);
    String details =
        item.optString("title")
            + (item.isNull("amount") ? "" : " · " + money(item.optLong("amount")));
    if (hide && !item.isNull("amount")) {
      message("Reveal financial values before making a decision.");
      return;
    }
    LinearLayout panel = box(false);
    panel.setBackgroundColor(bg);
    pad(panel, 20, 18);
    label(panel, details, 16, ink, true);
    EditText reason = field(panel, "Reason · at least 8 characters", TYPE_CLASS_TEXT);
    EditText code =
        field(
            panel, "Fresh authenticator code", TYPE_CLASS_NUMBER | TYPE_NUMBER_VARIATION_PASSWORD);
    AlertDialog d =
        dialogBuilder()
            .setTitle("Confirm " + label)
            .setView(panel)
            .setNegativeButton("Cancel", null)
            .setPositiveButton("Confirm", null)
            .create();
    int state = epoch;
    d.setOnShowListener(
        x ->
            d.getButton(-1)
                .setOnClickListener(
                    v -> {
                      if (locked || state != epoch) {
                        d.dismiss();
                        message("Review the current record again.");
                        return;
                      }
                      if (reason.getText().toString().trim().length() < 8 || code.length() != 6) {
                        message("Enter a reason and a six-digit code.");
                        return;
                      }
                      JSONObject request =
                          obj(
                              "action",
                              action,
                              "id",
                              item.optString("id"),
                              "reason",
                              reason.getText().toString(),
                              "code",
                              code.getText().toString(),
                              "revision",
                              item.opt("revision"),
                              "stamp",
                              item.opt("stamp"));
                      d.dismiss();
                      String path = hotel + "/command", s = token;
                      run(
                          () -> ask(path, s, request, true),
                          ok -> {
                            message("Decision recorded.");
                            section = "";
                            summary(true);
                          },
                          null);
                    }));
    section = "command";
    d.setOnCancelListener(x -> open(tab));
    secureDialog(d);
  }

  void secureDialog(AlertDialog d) {
    current = d;
    d.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
    d.show();
    d.setOnDismissListener(
        x -> {
          if (!locked && section.equals("command") && !loading) section = "";
        });
  }

  void reports() {
    heading(body, "Report centre");
    if (!offline && model.optJSONObject("opts").optBoolean("exports")) {
      button(body, "Generate a report", true, () -> pack(false));
      if (allowed()) button(body, "Schedule an in-app summary", false, () -> pack(true));
    }
    if (!offline) group("My reports", "reports", "schedules");
    if (!data.read("reportName").isEmpty()
        && hotel.equals(data.read("reportHotel"))
        && model.optJSONObject("opts").optBoolean("exports")) {
      button(
          body,
          "Save last offline report",
          false,
          () -> {
            export = Base64.decode(data.read("report"), 2);
            exportName = data.read("reportName");
            saveFile();
          });
    }
    heading(body, "Product performance");
    label(
        body,
        "Ranked by completed item value. Missing cost prices are excluded from margin estimates.",
        13,
        muted,
        false);
    JSONArray items = model.optJSONArray("products");
    for (int i = 0; i < items.length(); i++) {
      JSONObject r = items.optJSONObject(i);
      row(
          body,
          r.optString("name", "Product"),
          r.optInt("qty")
              + " sold · "
              + (r.optInt("missing") > 0
                  ? "Cost incomplete"
                  : "Price less cost " + money(r.optLong("amount") - r.optLong("cost"))),
          money(r.optLong("amount")),
          null);
    }
    if (items.length() == 0) label(body, "No completed products in this period.", 14, muted, false);
  }

  void pack(boolean scheduled) {
    String[] packs = {
      "management", "operations", "finance", "payments", "products", "access", "reliability"
    };
    section = "report";
    choose(
        "Report group",
        packs,
        i -> {
          if (i == 5 && !outlet.isEmpty()) {
            message("Choose all outlets for access reports.");
            return;
          }
          JSONObject body =
              obj(
                  "pack",
                  packs[i],
                  "from",
                  model.optString("from"),
                  "to",
                  model.optString("to"),
                  "key",
                  UUID.randomUUID().toString(),
                  "outlet",
                  outlet.isEmpty() ? null : outlet);
          if (!scheduled) {
            sendReport(body, false);
            return;
          }
          String[] periods = {"daily", "weekly", "monthly"};
          choose(
              "Delivery frequency",
              periods,
              j -> {
                LinearLayout panel = box(false);
                panel.setBackgroundColor(bg);
                pad(panel, 20, 19);
                EditText time =
                    field(
                        panel,
                        "Hotel time (HH:mm)",
                        TYPE_CLASS_DATETIME | TYPE_DATETIME_VARIATION_TIME);
                time.setText("07:00");
                EditText code =
                    field(
                        panel,
                        "Authenticator code",
                        TYPE_CLASS_NUMBER | TYPE_NUMBER_VARIATION_PASSWORD);
                AlertDialog d =
                    dialogBuilder()
                        .setTitle("Schedule " + periods[j] + " report")
                        .setView(panel)
                        .setNegativeButton("Cancel", null)
                        .setPositiveButton(
                            "Schedule",
                            (v, b) -> {
                              if (locked) return;
                              try {
                                body.put("frequency", periods[j])
                                    .put("time", time.getText().toString())
                                    .put("code", code.getText().toString());
                              } catch (Exception ignored) {
                                return;
                              }
                              sendReport(body, true);
                            })
                        .create();
                secureDialog(d);
              });
        });
  }

  void sendReport(JSONObject b, boolean scheduled) {
    if (locked || offline) return;
    String url = hotel + "/report", s = token;
    run(
        () -> ask(url, s, b, true),
        ok -> {
          message(
              scheduled ? "Schedule created." : "Report queued. It will appear here when ready.");
          list(scheduled ? "schedules" : "reports");
        },
        null);
  }

  void download(String id, String format) {
    String path = hotel + "/files/" + id + "/" + format, s = token;
    run(
        () -> obj("bytes", Base64.encodeToString(get(path, s, null, true), 2)),
        r -> {
          exportName = "Hotel-View-" + id + "." + format;
          export = Base64.decode(r.optString("bytes"), 2);
          try {
            if (!data.read("session").isEmpty() && export.length <= 4000000) {
              data.save("report", r.optString("bytes"));
              data.save("reportHotel", hotel);
              data.save("reportName", exportName);
            }
          } catch (Exception ignored) {
          }
          saveFile();
        },
        null);
  }

  void saveFile() {
    dialogBuilder()
        .setTitle("Export a private report?")
        .setMessage(
            "The exported copy will be outside Hotel View’s secure storage. Choose a private"
                + " destination.")
        .setNegativeButton("Cancel", (d, b) -> export = null)
        .setPositiveButton(
            "Save",
            (d, b) ->
                startActivityForResult(
                    new Intent(Intent.ACTION_CREATE_DOCUMENT)
                        .addCategory(Intent.CATEGORY_OPENABLE)
                        .setType("application/octet-stream")
                        .putExtra(Intent.EXTRA_TITLE, exportName),
                    91))
        .show();
  }

  protected void onActivityResult(int req, int result, Intent intent) {
    super.onActivityResult(req, result, intent);
    if (req == 91 && result == RESULT_OK && intent != null && export != null) {
      try (OutputStream stream = getContentResolver().openOutputStream(intent.getData())) {
        stream.write(export);
        message("Report saved.");
      } catch (Exception ex) {
        message("Could not save the report.");
      }
    }
    export = null;
  }

  void toggle(LinearLayout panel, String label, String key, boolean fallback) {
    Switch v = new Switch(this);
    v.setText(label);
    v.setTextColor(ink);
    v.setTextSize(15);
    v.setThumbTintList(android.content.res.ColorStateList.valueOf(white));
    v.setTrackTintList(
        new android.content.res.ColorStateList(
            new int[][] {new int[] {android.R.attr.state_checked}, new int[] {}},
            new int[] {green, muted}));
    v.setSwitchPadding(dp(12));
    v.setChecked(data.pref.getBoolean(key, fallback));
    pad(v, 3, 15);
    panel.addView(v, MATCH_PARENT, WRAP_CONTENT);
    v.setOnCheckedChangeListener(
        (button, on) -> {
          data.pref.edit().putBoolean(key, on).apply();
          if (key.equals("hide")) hide = on;
          if (key.equals("dark")) {
            dark = on;
            colors(on);
            profile();
          }
          if (key.equals("notify")) {
            if (on && data.read("session").isEmpty()) {
              button.setChecked(false);
              message("Set a device screen lock and sign in again first.");
              return;
            }
            if (on && Build.VERSION.SDK_INT >= 33)
              requestPermissions(new String[] {"android.permission.POST_NOTIFICATIONS"}, 2);
            Watch.schedule(this, on);
            profile();
            workers.execute(
                () -> {
                  ((OwnerApp) getApplication()).register(data);
                  runOnUiThread(
                      () -> {
                        if (!locked && section.equals("profile") && !isDestroyed()) profile();
                      });
                });
          }
        });
  }

  @Override
  public void onRequestPermissionsResult(int req, String[] permissions, int[] results) {
    super.onRequestPermissionsResult(req, permissions, results);
    if (req == 2 && (results.length == 0 || results[0] != 0)) {
      data.pref.edit().putBoolean("notify", false).apply();
      Watch.schedule(this, false);
      workers.execute(() -> ((OwnerApp) getApplication()).register(data));
      if (!locked && model != null) profile();
      message("Allow notifications in Android settings to receive alerts.");
    }
  }

  void profile() {
    rememberPosition();
    updates.clear();
    epoch++;
    loading = false;
    section = "profile";
    shell();
    space(body, 10);
    LinearLayout hero = card(body);
    LinearLayout who = line(hero);
    TextView initials = label(who, initials(), 19, gold, true);
    initials.setGravity(Gravity.CENTER);
    initials.setLayoutParams(new LinearLayout.LayoutParams(dp(54), dp(54)));
    round(initials, green, 27);
    space(who, 13);
    LinearLayout names = box(false);
    grow(who, names);
    label(names, me.optString("name"), 18, ink, true);
    space(names, 4);
    label(names, "Hotel owner", 13, muted, false);
    heading(body, "Sign-in & security");
    LinearLayout panel = card(body);
    LinearLayout status = line(panel);
    icon(status, Symbol.FINGER, accent, 24);
    space(status, 10);
    grow(status, text("Biometric sign-in", 15, ink, true));
    boolean available = access.supported();
    boolean enrolled = access.enabled();
    chip(status, enrolled && available ? "On" : "Off", accent, soft);
    space(panel, 9);
    if (!access.secure() || !data.pref.contains("session")) {
      label(
          panel,
          "Set a device lock and sign in again to use quick access on this phone.",
          13,
          muted,
          false);
    } else if (available) {
      label(
          panel,
          "Use your fingerprint or supported face unlock until your hotel session expires. You can"
              + " always use your device lock.",
          13,
          muted,
          false);
      if (!enrolled) button(panel, "Enable biometrics", true, () -> enroll(false));
    } else {
      label(
          panel,
          "Add a fingerprint or a strong face unlock in Android settings. If your phone does not"
              + " support either, use its device lock.",
          13,
          muted,
          false);
    }
    if (!available || !access.secure()) {
      button(
          panel,
          "Open security settings",
          false,
          () -> {
            try {
              startActivity(new Intent(android.provider.Settings.ACTION_SECURITY_SETTINGS));
            } catch (ActivityNotFoundException e) {
              message("Open Security in your phone settings.");
            }
          });
    }
    if (enrolled)
      button(
          panel,
          "Turn off biometric sign-in",
          false,
          () -> {
            access.clear();
            profile();
          });
    action(panel, "Lock now", Symbol.LOCK, false, this::lock);
    heading(body, "Preferences");
    LinearLayout options = card(body);
    toggle(options, "Dark appearance", "dark", false);
    toggle(options, "Hide amounts", "hide", false);
    heading(body, "Notifications");
    LinearLayout prefs = card(body);
    toggle(prefs, "Device notifications", "notify", false);
    if (data.pref.getBoolean("notify", false)) {
      label(
          prefs,
          !getSystemService(NotificationManager.class).areNotificationsEnabled()
              ? "Notifications blocked by Android"
              : data.pref.getBoolean("direct", false)
                  ? "Firebase connected"
                  : "Periodic checks · Firebase pending",
          13,
          accent,
          true);
      toggle(prefs, "Only critical notifications", "critical", false);
      toggle(prefs, "Quiet hours · 10 pm to 7 am", "quiet", true);
    }
    label(prefs, "Financial details stay off the lock screen.", 13, muted, false);
    space(body, 12);
    button(
        body,
        "Sign out and clear saved data",
        false,
        () -> {
          current =
              dialogBuilder()
                  .setTitle("Sign out of Hotel View?")
                  .setMessage("Saved reports and quick sign-in will be removed from this phone.")
                  .setNegativeButton("Cancel", null)
                  .setPositiveButton("Sign out", (d, i) -> forget())
                  .show();
        });
    space(body, 20);
    label(body, "Hotel View  ·  1.2.0", 12, muted, false).setGravity(Gravity.CENTER);
  }

  public void onBackPressed() {
    if (!locked && model != null && !section.isEmpty()) open(tab);
    else if (!locked && model != null && tab != 0) open(0);
    else super.onBackPressed();
  }
}
