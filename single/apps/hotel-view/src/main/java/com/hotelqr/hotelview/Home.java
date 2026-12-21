package com.hotelqr.hotelview;

import static android.text.InputType.*;
import static android.view.ViewGroup.LayoutParams.*;
import static com.hotelqr.hotelview.Data.*;

import android.app.*;
import android.content.*;
import android.graphics.*;
import android.graphics.drawable.GradientDrawable;
import android.os.*;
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
  final Review reviewTools = new Review(this);
  final Executive executive = new Executive(this);
  final Insights insights = new Insights(this);
  final Reports centre = new Reports(this);
  final Documents files = new Documents(this);
  final QuickAccess access = new QuickAccess(this);

  final Handler timer = new Handler(Looper.getMainLooper());
  final LiveUpdates updates = new LiveUpdates(this, timer);
  final int[] positions = new int[5];
  TextView observation;
  EditText signInPassword, verification;
  Runnable backToCredentials;
  long clearAt;
  final Runnable clearForm =
      () -> {
        if (this.locked && signInPassword != null) {
          signInPassword.setText("");
          verification.setText("");
          if (backToCredentials != null) backToCredentials.run();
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
  Documents.Document pendingFile;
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
    review = getIntent().getStringExtra("review");
    briefingIntent = getIntent().getBooleanExtra("briefing", false);
    reportIntent = getIntent().getStringExtra("report");
    notificationIntent = getIntent().getBooleanExtra("alerts", false);
    login();
  }

  protected void onNewIntent(Intent i) {
    super.onNewIntent(i);
    if (i.getBooleanExtra("briefing", false)) {
      review = i.getStringExtra("review");
      if (!locked && model != null) openReview();
      else briefingIntent = true;
    }
    if (i.getBooleanExtra("alerts", false)) {
      reportIntent = i.getStringExtra("report");
      if (!locked && model != null) openAlert();
      else notificationIntent = true;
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
    export = null;
    if (current != null) current.dismiss();
    unlocked = false;
    offline = false;
    token = "";
    model = me = null;
    returnToList = null;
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
    files.purge();
    data.clear();
    tab = 0;
    hotel = outlet = from = to = "";
    lock();
  }

  void pageStart() {
    timer.removeCallbacks(clearForm);
    backToCredentials = null;
    signInPassword = verification = null;
    signal = observation = null;
    dock = toolbar = null;
    navigationState = -1;
    root.removeAllViews();
    root.setBackgroundColor(bg);
    scroll = new Touch.Pages(this);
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
    TextView title = label(sheet, returning ? "Welcome back" : "Welcome", 29, ink, true);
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
      glyph.setContentDescription(bio ? "Unlock with biometrics" : "Unlock with device lock");
      tap(glyph, () -> unlock(bio));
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
    TextView subtitle = label(sheet, "Continue with your account.", 15, muted, false);
    LinearLayout credentials = stack(sheet);
    LinearLayout challenge = stack(sheet);
    challenge.setVisibility(View.GONE);
    EditText email =
        entry(
            credentials,
            "Email address",
            "name@hotel.com",
            Symbol.EMAIL,
            TYPE_CLASS_TEXT | TYPE_TEXT_VARIATION_EMAIL_ADDRESS,
            false);
    EditText password =
        entry(
            credentials,
            "Password",
            "Your password",
            Symbol.LOCK,
            TYPE_CLASS_TEXT | TYPE_TEXT_VARIATION_PASSWORD,
            true);
    EditText code =
        entry(
            challenge,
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
    code.setGravity(Gravity.CENTER);
    code.setTextDirection(View.TEXT_DIRECTION_LTR);
    code.setLetterSpacing(.15f);
    code.setTextSize(18);
    code.setHint("6 digits");
    code.setImeOptions(android.view.inputmethod.EditorInfo.IME_ACTION_DONE);
    TextView recovery = label(challenge, "Use a recovery code", 13, accent, true);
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
          code.setHint(useText ? "Recovery code" : "6 digits");
          code.setLetterSpacing(useText ? 0 : .15f);
          code.setTypeface(Typeface.DEFAULT);
          subtitle.setText(
              useText
                  ? "Enter one of your unused recovery codes."
                  : "Enter the code from your authenticator app.");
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
      challenge.addView(biometric, MATCH_PARENT, WRAP_CONTENT);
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
            status.setText("Enter your verification code.");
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
    Runnable first =
        () -> {
          backToCredentials = null;
          status.setVisibility(View.GONE);
          if ((code.getInputType() & TYPE_MASK_CLASS) != TYPE_CLASS_NUMBER) recovery.performClick();
          code.setText("");
          challenge.setVisibility(View.GONE);
          credentials.setVisibility(View.VISIBLE);
          title.setText("Welcome");
          subtitle.setText("Continue with your account.");
          Touch.enter(credentials, -dp(32));
          password.requestFocus();
        };
    Runnable next =
        () -> {
          if (loading || !locked || backToCredentials != null) return;
          if (!android.util.Patterns.EMAIL_ADDRESS
                  .matcher(email.getText().toString().trim())
                  .matches()
              || password.length() == 0) {
            status.setVisibility(View.VISIBLE);
            status.setText("Enter a valid email address and password.");
            return;
          }
          status.setVisibility(View.GONE);
          if (password.getTransformationMethod() == null)
            togglePassword((LinearLayout) password.getParent(), password);
          credentials.setVisibility(View.GONE);
          challenge.setVisibility(View.VISIBLE);
          title.setText("Verify your identity");
          subtitle.setText("Enter the code from your authenticator app.");
          backToCredentials = first;
          Touch.enter(challenge, dp(32));
          code.requestFocus();
          code.post(
              () -> {
                if (code.isShown())
                  getSystemService(android.view.inputmethod.InputMethodManager.class)
                      .showSoftInput(code, 0);
              });
        };
    space(credentials, 12);
    button(credentials, "Continue", true, next);
    password.setOnEditorActionListener(
        (v, id, e) -> {
          if (id != android.view.inputmethod.EditorInfo.IME_ACTION_NEXT) return false;
          next.run();
          return true;
        });
    button(challenge, "Sign in securely", true, submit);
    TextView change = label(challenge, "Back to sign-in", 14, accent, true);
    change.setGravity(Gravity.CENTER);
    change.setMinHeight(dp(48));
    tap(
        change,
        () -> {
          if (!loading) first.run();
        });
    code.setOnEditorActionListener(
        (v, id, event) -> {
          if (id != android.view.inputmethod.EditorInfo.IME_ACTION_DONE) return false;
          submit.run();
          return true;
        });
    space(credentials, 18);
    LinearLayout hint = line(credentials);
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
                      files.purge();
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
    returnToList = null;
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

  LinearLayout toolbar, dock;
  int navigationState = -1;
  final String[] tabs = {"Home", "Sales", "Finance", "Insights", "Reports"};

  void switchTab(int n) {
    if (locked || model == null || n < 0 || n >= tabs.length) return;
    if (tab == n && section.isEmpty()) {
      scroll.smoothScrollTo(0, 0);
      return;
    }
    int direction = n > tab ? 1 : -1;
    dock.performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK);
    open(n);
    Touch.enter(body, dp(42) * direction);
  }

  void shell() {
    boolean detail = !section.isEmpty();
    if (dock == null) {
      pageStart();
      toolbar = box(true);
      root.addView(toolbar, 0, new LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT));
      dock = line(root);
    } else {
      toolbar.removeAllViews();
      scroll.removeAllViews();
      body = box(false);
      scroll.addView(body, MATCH_PARENT, WRAP_CONTENT);
      scroll.scrollTo(0, 0);
    }
    observation = null;
    signal = null;
    int widthDp = getResources().getConfiguration().screenWidthDp;
    pad(body, widthDp >= 600 ? Math.max(32, (widthDp - 1000) / 2) : 16, 8);
    root.setBackgroundColor(bg);
    toolbar.setBackgroundColor(bg);
    pad(toolbar, 16, 8);
    if (detail) {
      iconButton(toolbar, Symbol.BACK, accent, "Back to dashboard", this::back);
    } else {
      Artwork mark = icon(toolbar, Symbol.LOGO, gold, 42);
      round(mark, green, 15);
      pad(mark, 6, 6);
      space(toolbar, 11);
    }
    LinearLayout identity = box(true);
    grow(toolbar, identity);
    identity.setMinimumHeight(dp(48));
    LinearLayout property = box(false);
    grow(identity, property);
    String title = !detail && tab == 0 ? "Hotel View" : Language.tab(this, tab, tabs[tab]);
    TextView heading = label(property, title, 19, ink, true);
    heading.setAccessibilityHeading(true);
    space(property, 2);
    TextView name = label(property, model.optString("name"), 12, muted, false);
    name.setSingleLine();
    name.setEllipsize(android.text.TextUtils.TruncateAt.END);
    if (me.optJSONArray("properties").length() > 1) {
      icon(identity, Symbol.DOWN, accent, 18);
      identity.setContentDescription("Select hotel, " + model.optString("name"));
      tap(identity, this::properties);
    }
    if (!detail)
      iconButton(toolbar, Symbol.CALENDAR, accent, "Choose reporting period", this::dates);
    if (!detail) {
      int unread = 0;
      JSONArray alerts = model.optJSONArray("alerts");
      for (int i = 0; i < alerts.length(); i++)
        if (!alerts.optJSONObject(i).optBoolean("read")) unread++;
      FrameLayout frame = new FrameLayout(this);
      toolbar.addView(frame, dp(44), dp(48));
      frame.addView(
          new Artwork(this, Symbol.BELL, accent),
          new FrameLayout.LayoutParams(dp(22), dp(22), Gravity.CENTER));
      String description = "Alerts";
      if (unread > 0) {
        TextView badge = text(unread > 99 ? "99+" : String.valueOf(unread), 10, white, true);
        badge.setGravity(Gravity.CENTER);
        badge.setMinWidth(dp(16));
        badge.setMinHeight(dp(16));
        pad(badge, 3, 0);
        round(badge, 0xffc63735, 11);
        frame.addView(
            badge,
            new FrameLayout.LayoutParams(WRAP_CONTENT, WRAP_CONTENT, Gravity.END | Gravity.TOP));
        description += ", " + unread + " unread";
      }
      frame.setContentDescription(description);
      tap(frame, this::alertCentre);
    }
    if (!section.equals("profile")) {
      LinearLayout person = box(true);
      person.setGravity(Gravity.CENTER);
      toolbar.addView(person, dp(48), dp(48));
      TextView avatar = label(person, initials(), 14, dark ? gold : 0xff633d13, true);
      avatar.setGravity(Gravity.CENTER);
      person.removeView(avatar);
      person.addView(avatar, dp(40), dp(40));
      round(avatar, dark ? 0xff473823 : 0xfff8dfb1, 24);
      person.setContentDescription("Profile and security");
      tap(person, this::profile);
    }
    if (!detail) {
      periods();
      if (!outlet.isEmpty()) {
        JSONArray places = model.optJSONArray("outlets");
        String place =
            places.length() == 0 ? "Filtered" : places.optJSONObject(0).optString("name");
        button(
            body,
            place + "   ×   Show all outlets",
            false,
            () -> {
              outlet = section = "";
              summary(true);
            });
      }
    }
    if (offline)
      label(body, "Offline · " + model.optString("to") + " · Read only", 13, warning, true);
    nav();
  }

  void periods() {
    LinearLayout strip = line(body);
    round(strip, dark ? 0xff19372f : 0xffe4eae5, 17);
    pad(strip, 4, 4);
    LocalDate now = LocalDate.parse(model.optString("today"));
    String[] labels = {"Today", "Week", "Month", "More"};
    int[] indices = {0, 2, 4, 8};
    int selected = periodIndex();
    for (int i = 0; i < labels.length; i++) {
      int value = indices[i];
      boolean on = selected == value;
      TextView segment =
          text(labels[i] + (i == 3 ? "  ▾" : ""), 13, on ? (dark ? ink : green) : muted, on);
      segment.setGravity(Gravity.CENTER);
      segment.setMinHeight(dp(40));
      segment.setSelected(on);
      if (on) {
        round(segment, dark ? green : paper, 14);
        segment.setElevation(dp(1));
      }
      grow(strip, segment);
      segment.setContentDescription("Reporting period, " + labels[i]);
      tap(
          segment,
          () -> {
            if (offline) return;
            if (value == 8) dates();
            else if (!on) {
              segment.performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK);
              chooseDate(value, now);
            }
          });
    }
    space(body, 9);
    LinearLayout info = line(body);
    pad(info, 3, 0);
    DateTimeFormatter fmt = DateTimeFormatter.ofPattern("d MMM");
    LocalDate start = from.isEmpty() ? now : LocalDate.parse(from);
    LocalDate end = to.isEmpty() ? now : LocalDate.parse(to);
    String range =
        start.equals(end)
            ? start.format(DateTimeFormatter.ofPattern("EEE, d MMM yyyy"))
            : start.format(
                    start.getYear() == end.getYear()
                        ? fmt
                        : DateTimeFormatter.ofPattern("d MMM yyyy"))
                + " – "
                + end.format(DateTimeFormatter.ofPattern("d MMM yyyy"));
    grow(info, text(range, 12, muted, true));
    signal = new View(this);
    info.addView(signal, dp(6), dp(6));
    space(info, 5);
    observation = label(info, "", 11, muted, false);
    showTime();
    space(body, 5);
  }

  int periodIndex() {
    if (from.isEmpty()) return 0;
    LocalDate end = LocalDate.parse(model.optString("today"));
    if (!end.toString().equals(to)) return 8;
    if (selectedPeriod == 4 && from.equals(end.withDayOfMonth(1).toString())) return 4;
    if (from.equals(end.minusDays(end.getDayOfWeek().getValue() - 1).toString())) return 2;
    if (from.equals(end.withDayOfMonth(1).toString())) return 4;
    return 8;
  }

  int selectedPeriod;

  void nav() {
    int unread = 0;
    JSONArray alerts = model.optJSONArray("alerts");
    for (int i = 0; i < alerts.length(); i++)
      if (!alerts.optJSONObject(i).optBoolean("read")) unread++;
    int state = unread * 20 + (dark ? 10 : 0) + (section.equals("profile") ? 5 : tab);
    if (state == navigationState) return;
    navigationState = state;
    dock.removeAllViews();
    LinearLayout.LayoutParams lp = (LinearLayout.LayoutParams) dock.getLayoutParams();
    lp.setMargins(dp(12), dp(6), dp(12), dp(9));
    dock.setLayoutParams(lp);
    round(dock, 0xff092f2a, 30);
    dock.setElevation(dp(5));
    pad(dock, 5, 7);
    Symbol[] marks = {Symbol.TODAY, Symbol.STORE, Symbol.WALLET, Symbol.BRIEF, Symbol.REPORT};
    for (int i = 0; i < tabs.length; i++) {
      int n = i;
      boolean selected = i == tab && !section.equals("profile");
      LinearLayout item = box(false);
      grow(dock, item);
      item.setMinimumHeight(dp(54));
      item.setGravity(Gravity.CENTER);
      item.setSelected(selected);
      int color = selected ? 0xff082f25 : 0xffc0d7cf;
      if (selected) round(item, 0xffb9f1ce, 24);
      FrameLayout frame = new FrameLayout(this);
      item.addView(frame, dp(55), dp(29));
      Artwork mark = new Artwork(this, marks[i], color);
      frame.addView(mark, new FrameLayout.LayoutParams(dp(22), dp(22), Gravity.CENTER));
      String description = Language.tab(this, i, tabs[i]);
      TextView caption = label(item, description, 11, color, selected);
      caption.setGravity(Gravity.CENTER);
      caption.setSingleLine();
      caption.setAutoSizeTextTypeUniformWithConfiguration(
          9, 11, 1, android.util.TypedValue.COMPLEX_UNIT_SP);
      item.setContentDescription(description);
      tap(item, () -> switchTab(n));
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
        n -> chooseDate(n, today));
  }

  void chooseDate(int n, LocalDate today) {
    selectedPeriod = n;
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

  String review;

  void openReview() {
    String mode = review;
    review = null;
    if (mode != null && !offline) {
      java.time.LocalDate today = java.time.LocalDate.parse(model.optString("today"));
      if (mode.equals("weekly")) {
        java.time.LocalDate end = today.with(java.time.DayOfWeek.MONDAY).minusDays(1);
        from = end.minusDays(6).toString();
        to = end.toString();
        selectedPeriod = 3;
      } else {
        from = to = "";
        selectedPeriod = 0;
      }
      section = outlet = "";
      tab = 0;
      briefingIntent = true;
      summary(true);
    } else briefing();
  }

  boolean notificationIntent, briefingIntent;

  void draw() {
    if (locked || model == null) return;
    epoch++;
    loading = false;
    shell();
    if (briefingIntent) {
      briefingIntent = false;
      openReview();
      return;
    }
    if (notificationIntent) {
      notificationIntent = false;
      openAlert();
      return;
    }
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
        insights.menu();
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
    TextView head = label(v, title + "  ›", 13, 0xffc0e6d8, true);
    head.setGravity(Gravity.CENTER_VERTICAL);
    TextView figure = label(v, value, 19, white, true);
    figure.setSingleLine();
    figure.setAutoSizeTextTypeUniformWithConfiguration(11, 19, 1, 2);
    figure.setLayoutParams(new LinearLayout.LayoutParams(MATCH_PARENT, dp(29)));
    tap(v, () -> list(key));
  }

  String completed(int count) {
    return count + (count == 1 ? " completed order" : " completed orders");
  }

  void shortcut(
      LinearLayout parent, String name, Symbol symbol, int color, int background, Runnable action) {
    LinearLayout item = box(false);
    grow(parent, item);
    item.setGravity(Gravity.CENTER_HORIZONTAL);
    Artwork mark = icon(item, symbol, color, 50);
    round(mark, background, 25);
    pad(mark, 13, 13);
    space(item, 7);
    TextView caption = label(item, name, 12, ink, true);
    caption.setGravity(Gravity.CENTER);
    item.setContentDescription(name);
    tap(item, action);
  }

  void overview() {
    space(body, 8);
    LinearLayout hero = stack(body);
    GradientDrawable g =
        new GradientDrawable(
            GradientDrawable.Orientation.TL_BR, new int[] {0xff156550, 0xff092f2a, 0xff0c413a});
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
    if (insights.visible("trend") && !hide && a != null && a.length() > 0) {
      space(hero, 13);
      TextView hint = text("", 12, 0xffdaf3e7, false);
      hero.addView(new SalesChart(this, model, hint), MATCH_PARENT, dp(63));
      space(hero, 7);
      hero.addView(hint, MATCH_PARENT, WRAP_CONTENT);
    }
    space(hero, 15);
    View divider = new View(this);
    divider.setBackgroundColor(0x3affffff);
    hero.addView(divider, MATCH_PARENT, 1);
    space(hero, 12);
    LinearLayout pair = line(hero);
    tile(pair, "Collected", amount("collected"), "collections");
    space(pair, 12);
    tile(pair, "Unpaid now", amount("outstanding"), "outstanding");
    insights.target();
    if (!offline) reviewTools.favourites();
    executive.health();
    if (insights.visible("quick")) {
      space(body, 19);
      LinearLayout shortcuts = line(body);
      shortcut(shortcuts, "Briefing", Symbol.BRIEF, 0xff1d614b, 0xffc3efdc, this::briefing);
      shortcut(shortcuts, "Orders", Symbol.BILL, 0xff2d507d, 0xffd3e7ff, () -> list("live"));
      shortcut(shortcuts, "Requests", Symbol.TRAY, 0xff814513, 0xffffe3b6, () -> list("services"));
      shortcut(shortcuts, "Team", Symbol.TEAM, 0xff644494, 0xffe6dbff, () -> list("staff"));
    }
    heading(body, "Needs attention");
    alerts(true);
    if (!insights.visible("glance")) return;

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
    if (!offline) {
      JSONArray warnings = model.optJSONArray("alerts");
      if (warnings != null && warnings.length() > 0) {
        JSONObject first = warnings.optJSONObject(0);
        for (int i = 0; i < warnings.length(); i++)
          if (warnings.optJSONObject(i).optBoolean("critical")) {
            first = warnings.optJSONObject(i);
            break;
          }
        row(
            body,
            "Review first · " + first.optString("title"),
            "Open notifications for the affected records",
            first.optString("count"),
            this::alertCentre);
      }
      if (model.optLong("refund") > 0)
        row(
            body,
            "Refund exposure",
            "Review captured payments and their refund balance",
            amount("refund"),
            () -> insights.show("refunds"));
    }
    row(
        body,
        "Compare periods",
        "Profitability and prior year",
        "",
        () -> insights.show("performance"));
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

  String reportIntent;

  void openAlert() {
    String id = reportIntent;
    reportIntent = null;
    if (!offline
        && model.optJSONObject("opts").optBoolean("exports")
        && id != null
        && id.matches("[a-fA-F0-9-]{36}")) centre.preview(id);
    else alertCentre();
  }

  void alertCentre() {
    insights.begin("Notifications");
    alerts(false);
    if (!offline && model.optJSONObject("opts").optBoolean("exports"))
      button(body, "Report inbox", false, centre::inbox);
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
                  if (o.optString("target").equals("inbox")) centre.inbox();
                  else if (o.optString("target").equals("followups")) executive.actions();
                  else if (o.optString("target").equals("largeBills")) insights.show("largeBills");
                  else list(o.optString("target"));
                },
                null);
          });
    }
    if (compact && a.length() > 3)
      button(body, "All alerts  (" + a.length() + ")", false, this::alertCentre);
    if (!compact) {
      button(body, "Review pending decisions", true, () -> list("approvals"));
      button(body, "Notification preferences", false, this::profile);
    }
  }

  boolean allowed() {
    return !offline && model.optJSONObject("opts").optBoolean("controls");
  }

  void operations() {
    heading(body, "Explore sales");
    if (!offline)
      row(body, "Live service board", "Kitchen, dispatch and delays", "", reviewTools::board);
    row(
        body,
        "Trading patterns",
        "Day, week, month and demand by hour",
        "",
        () -> insights.show("trends"));
    row(
        body,
        "Products & categories",
        "Menu, volume, margin and bills",
        "",
        () -> insights.show("categories"));
    row(body, "Room & table sales", "By destination", "", () -> insights.show("destinations"));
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
    executive.cashTools();
    heading(body, "Financial review");
    row(
        body,
        "Profit & cash flow",
        "Cost coverage and year comparison",
        "",
        () -> insights.show("performance"));
    row(body, "Cash control", "Shifts and offline reconciliation", "", () -> insights.show("cash"));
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
        () -> insights.show("refunds"));
    row(
        body,
        "Cash payouts",
        "Recorded in period",
        amount("paidOut"),
        () -> insights.show("treasury"));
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
    row(body, "Tax statement", "VAT rates and charges by bill", "", () -> insights.show("tax"));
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
          () -> insights.load("tax", "&unit=" + enc(c.optString("kind")) + "&waived=" + waived, 1));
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
    if (key.equals("reports")) {
      centre.library("", "");
      return;
    }
    if (key.equals("schedules")) {
      centre.schedules();
      return;
    }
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
          if (k.equals("bill")) {
            String billId = ref;
            button(
                body,
                "Transaction timeline",
                false,
                () -> insights.load("timeline", "&bill=" + enc(billId), 1));
          }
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
    if (!offline) button(body, "Build executive statement", false, executive::statement);
    centre.menu();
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

  void download(String id, String format) {
    centre.preview(id);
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
                        .setType(
                            exportName.endsWith(".pdf")
                                ? "application/pdf"
                                : exportName.endsWith(".csv")
                                    ? "text/csv"
                                    : "application/octet-stream")
                        .putExtra(Intent.EXTRA_TITLE, exportName),
                    91))
        .show();
  }

  protected void onActivityResult(int req, int result, Intent intent) {
    super.onActivityResult(req, result, intent);
    if (req != 91) return;
    Documents.Document doc = pendingFile;
    pendingFile = null;
    byte[] bytes = export;
    export = null;
    if (result != RESULT_OK
        || intent == null
        || intent.getData() == null
        || doc == null && bytes == null) return;
    workers.execute(
        () -> {
          try (OutputStream stream = getContentResolver().openOutputStream(intent.getData())) {
            if (doc != null) doc.write(stream);
            else stream.write(bytes);
            runOnUiThread(() -> message("Report saved."));
          } catch (Exception ex) {
            runOnUiThread(() -> message("Could not save the report."));
          }
        });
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
    button(body, "Dashboard preferences", false, insights::customise);
    button(
        body,
        "Navigation language · " + Language.names[Language.selection(this)],
        false,
        () -> Language.choose(this));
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
      toggle(prefs, "Morning reminder", "morning", false);
      toggle(prefs, "End-of-day review", "evening", false);
      toggle(prefs, "Weekly review on Mondays", "weekly", false);
      toggle(prefs, "Only critical notifications", "critical", false);
      toggle(prefs, "Quiet hours", "quiet", true);
      button(prefs, "Alert rules & hotel hours", false, executive::rules);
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
    label(body, "Hotel View  ·  1.4.0", 12, muted, false).setGravity(Gravity.CENTER);
  }

  public void onBackPressed() {
    back();
  }

  Runnable returnToList;

  void back() {
    if (!locked && model != null && section.equals("studio") && returnToList != null) {
      Runnable task = returnToList;
      returnToList = null;
      task.run();
      return;
    }
    if (locked && backToCredentials != null) {
      if (!loading) backToCredentials.run();
      return;
    }
    if (!locked && model != null && !section.isEmpty()) open(tab);
    else if (!locked && model != null && tab != 0) open(0);
    else super.onBackPressed();
  }
}
