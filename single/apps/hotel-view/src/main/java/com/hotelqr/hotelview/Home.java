package com.hotelqr.hotelview;

import static android.text.InputType.*;
import static android.view.ViewGroup.LayoutParams.*;
import static com.hotelqr.hotelview.Data.*;

import android.app.*;
import android.content.*;
import android.graphics.*;
import android.graphics.drawable.GradientDrawable;
import android.hardware.biometrics.*;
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

  final Handler timer = new Handler(Looper.getMainLooper());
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
          if (SystemClock.elapsedRealtime() - lastTouch > 120000) {
            lock();
            return;
          }
          if (!loading && section.isEmpty() && tab != 4) summary(false);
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
      if (!locked) open(3);
    }
  }

  protected void onResume() {
    super.onResume();
    active = true;
    touch();
    if (!locked) startUpdates();
  }

  void startUpdates() {
    timer.removeCallbacks(refresh);
    timer.postDelayed(refresh, 30000);
  }

  protected void onStop() {
    super.onStop();
    active = false;
    timer.removeCallbacks(refresh);
    if (!locked || loading) lock();
  }

  protected void onDestroy() {
    timer.removeCallbacksAndMessages(null);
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
    data.clear();
    tab = 0;
    hotel = outlet = from = to = "";
    lock();
  }

  void pageStart() {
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
    space(body, 38);
    TextView badge = label(body, "HV", 24, gold, true);
    badge.setTypeface(Typeface.SERIF);
    round(badge, green, 18);
    pad(badge, 16, 15);
    space(body, 22);
    label(body, "HOTEL VIEW   /   OWNER", 12, accent, true).setLetterSpacing(.14f);
    space(body, 9);
    label(body, "Welcome back", 35, ink, true).setTypeface(Typeface.SERIF);
    space(body, 7);
    label(body, "Your hotel’s performance, in one place.", 15, muted, false);
    if (!data.read("session").isEmpty()) {
      space(body, 17);
      button(body, "Unlock Hotel View", true, this::unlock);
      button(body, "Sign out and switch account", false, this::forget);
      space(body, 16);
      label(
          body,
          "Your device lock protects saved reports. An expired session requires a new sign-in.",
          13,
          muted,
          false);
      return;
    }
    EditText email =
        field(body, "Owner email", TYPE_CLASS_TEXT | TYPE_TEXT_VARIATION_EMAIL_ADDRESS);
    EditText password = field(body, "Password", TYPE_CLASS_TEXT | TYPE_TEXT_VARIATION_PASSWORD);
    EditText code =
        field(
            body, "Authenticator or recovery code", TYPE_CLASS_TEXT | TYPE_TEXT_VARIATION_PASSWORD);
    space(body, 11);
    TextView status = label(body, "", 13, warning, true);
    button(
        body,
        "Sign in securely   →",
        true,
        () -> {
          if (loading) return;
          if (password.length() == 0 || email.length() == 0 || code.length() < 6) {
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
          run(
              () -> ask("login", "", payload, true),
              o -> {
                token = o.optString("token");
                password.setText("");
                try {
                  if (getSystemService(KeyguardManager.class).isDeviceSecure())
                    data.save("session", token);
                } catch (Exception ex) {
                  message("Device storage unavailable. Sign in again after locking.");
                }
                connect();
              },
              status);
        });
    space(body, 16);
    label(
        body,
        "Use your QR Admin owner account. Set up an authenticator in Account Security before"
            + " signing in.",
        13,
        muted,
        false);
  }

  void unlock() {
    if (!getSystemService(KeyguardManager.class).isDeviceSecure()) {
      forget();
      return;
    }
    new BiometricPrompt.Builder(this)
        .setTitle("Unlock Hotel View")
        .setAllowedAuthenticators(
            BiometricManager.Authenticators.BIOMETRIC_STRONG
                | BiometricManager.Authenticators.DEVICE_CREDENTIAL)
        .build()
        .authenticate(
            new CancellationSignal(),
            getMainExecutor(),
            new BiometricPrompt.AuthenticationCallback() {
              public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult r) {
                token = data.read("session");
                unlocked = true;
                connect();
              }
            });
  }

  void connect() {
    locked = false;
    offline = false;
    touch();
    pageStart();
    heading(body, "Opening your hotel…");
    run(
        () -> ask("me", token, null, true),
        m -> {
          me = m;
          JSONArray list = m.optJSONArray("properties");
          String old = data.read("hotel");
          int n = 0;
          for (int i = 0; i < list.length(); i++)
            if (list.optJSONObject(i).optString("id").equals(old)) n = i;
          selectHotel(n);
          startUpdates();
        },
        null);
  }

  void selectHotel(int index) {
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
    int current = ++epoch;
    loading = true;
    workers.execute(
        () -> {
          try {
            JSONObject result = job.call();
            runOnUiThread(
                () -> {
                  if (epoch != current || isFinishing()) return;
                  loading = false;
                  done.accept(result);
                });
          } catch (Exception err) {
            runOnUiThread(
                () -> {
                  if (epoch != current || isFinishing()) return;
                  loading = false;
                  String msg =
                      err instanceof Data.Failure
                          ? err.getMessage()
                          : "Connection unavailable. Check the network and retry.";
                  if (status != null) {
                    status.setText(msg);
                    return;
                  }
                  if (err instanceof Data.Failure) {
                    int code = ((Data.Failure) err).status;
                    if (code == 401 && !msg.toLowerCase().contains("code")) {
                      message("Please sign in again.");
                      forget();
                      return;
                    }
                    if (code == 403) {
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
                  if (model == null
                      || err instanceof Data.Failure && ((Data.Failure) err).status == 403) {
                    pageStart();
                    heading(body, "Hotel View");
                    label(body, msg, 15, warning, true);
                    button(body, "Retry", true, this::connect);
                    if (unlocked
                        && !(err instanceof Data.Failure)
                        && !data.read("snapshot").isEmpty())
                      button(body, "Open saved overview", false, this::saved);
                    button(body, "Sign out", false, this::forget);
                  } else {
                    message(msg);
                    if (!(err instanceof Data.Failure)) {
                      offline = true;
                      section = "";
                      draw();
                    }
                  }
                });
          }
        });
  }

  void saved() {
    try {
      JSONObject cache = new JSONObject(data.read("snapshot"));
      if (Math.abs(System.currentTimeMillis() - cache.getLong("time")) > 86400000
          || !cache.getString("hotel").equals(data.read("hotel"))) throw new Exception();
      me = cache.getJSONObject("me");
      hotel = cache.getString("hotel");
      model = cache.getJSONObject("model");
      from = to = outlet = section = "";
      offline = true;
      tab = 0;
      draw();
    } catch (Exception e) {
      message("No recent overview saved for this hotel.");
    }
  }

  String query() {
    return "?"
        + (from.isEmpty() ? "" : "from=" + from + "&to=" + to + "&")
        + (outlet.isEmpty() ? "" : "outlet=" + outlet + "&");
  }

  void summary(boolean force) {
    if (force) {
      pageStart();
      heading(body, "Updating overview…");
      button(body, "Sign out", false, this::forget);
    }
    String path = hotel + "/summary" + query(), session = token;
    run(
        () -> ask(path, session, null, force),
        o -> {
          int y = force ? 0 : scroll.getScrollY();
          model = o;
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
          draw();
          if (y > 0) scroll.post(() -> scroll.scrollTo(0, y));
        },
        null);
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

  void open(int n) {
    tab = n;
    section = ref = search = "";
    page = 0;
    draw();
  }

  void shell() {
    pageStart();
    LinearLayout top = line(body);
    TextView mark = label(top, "HV", 17, gold, true);
    pad(mark, 9, 10);
    round(mark, green, 12);
    mark.setTypeface(Typeface.SERIF);
    space(top, 10);
    LinearLayout name = box(false);
    grow(top, name);
    label(name, "Hotel View", 18, ink, true);
    label(name, model.optString("name") + "  ⌄", 12, muted, false);
    tap(
        name,
        () -> {
          if (offline) {
            message("Reconnect to switch hotels.");
            return;
          }
          JSONArray list = me.optJSONArray("properties");
          String[] names = new String[list.length()];
          for (int i = 0; i < names.length; i++) names[i] = list.optJSONObject(i).optString("name");
          choose("Select hotel", names, this::selectHotel);
        });
    String owner = me.optString("name", "Owner");
    TextView person =
        label(
            top,
            owner.substring(0, Math.min(2, owner.length())).toUpperCase(Locale.ROOT),
            14,
            accent,
            true);
    person.setGravity(Gravity.CENTER);
    person.setMinWidth(dp(46));
    person.setMinHeight(dp(46));
    round(person, soft, 27);
    person.setContentDescription("Profile and security");
    tap(person, this::profile);
    space(body, 14);
    LinearLayout meta = line(body);
    String range = from.isEmpty() ? "Today" : from.equals(to) ? from : from + " – " + to;
    TextView time = text(range + "  ▾", 12, accent, true);
    grow(meta, time);
    pad(time, 0, 9);
    tap(time, this::dates);
    String update =
        Instant.parse(model.optString("at"))
            .atZone(ZoneId.of(model.optString("zone")))
            .format(DateTimeFormatter.ofPattern("HH:mm"));
    TextView sync =
        label(
            meta,
            (offline ? "Offline · " : "Updated ") + update + "   ↻",
            12,
            offline ? warning : muted,
            true);
    pad(sync, 3, 9);
    tap(
        sync,
        () -> {
          section = "";
          if (offline) connect();
          else summary(true);
        });
    if (offline)
      label(body, "Saved snapshot · " + model.optString("to") + " · Read only", 13, warning, true);
    if (!outlet.isEmpty()) {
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
    pad(bottom, 3, 6);
    int unread = 0;
    JSONArray a = model.optJSONArray("alerts");
    for (int i = 0; i < a.length(); i++) if (!a.optJSONObject(i).optBoolean("read")) unread++;
    String[] names = {"Today", "Outlets", "Money", "Alerts", "Reports"};
    String[] symbols = {"⌂", "▥", "₦", "◉", "▤"};
    for (int i = 0; i < 5; i++) {
      final int n = i;
      LinearLayout item = box(false);
      grow(bottom, item);
      pad(item, 0, 5);
      item.setGravity(Gravity.CENTER);
      if (tab == i) round(item, soft, 15);
      label(
          item,
          symbols[i] + (i == 3 && unread > 0 ? " " + unread : ""),
          18,
          i == 3 && unread > 0 ? warning : tab == i ? accent : muted,
          true);
      space(item, 3);
      label(item, names[i], 11, tab == i ? accent : muted, tab == i);
      tap(item, () -> open(n));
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
    label(v, title, 12, muted, true);
    space(v, 6);
    TextView figure = label(v, value, 19, ink, true);
    figure.setSingleLine();
    figure.setAutoSizeTextTypeUniformWithConfiguration(11, 19, 1, 2);
    figure.setLayoutParams(new LinearLayout.LayoutParams(MATCH_PARENT, dp(29)));
    tap(v, () -> list(key));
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
    TextView reveal = label(t, hide ? "Show" : "Hide", 12, gold, true);
    pad(reveal, 7, 8);
    tap(
        reveal,
        () -> {
          hide = !hide;
          data.pref.edit().putBoolean("hide", hide).apply();
          draw();
        });
    TextView total = label(hero, amount("sales"), 32, white, true);
    tap(total, () -> list("sales"));
    long before = model.optLong("previous");
    space(hero, 5);
    label(
        hero,
        before == 0 || hide
            ? model.optInt("count") + " completed orders"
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
              + "  –  "
              + a.optJSONObject(a.length() - 1).optString("bucket")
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
    button(body, "Executive briefing   →", false, this::briefing);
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
    epoch++;
    section = "briefing";
    shell();
    button(body, "‹   Back to overview", false, () -> open(0));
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
        count + " completed orders",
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
      label(
          header,
          !o.optString("status").equals("active")
              ? "Inactive"
              : o.optBoolean("open") ? "● Open" : "Paused",
          12,
          o.optBoolean("open") ? accent : warning,
          true);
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
        model.optString("count") + " completed orders",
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
    page = 0;
    search = ref = "";
    section = key;
    fetchList();
  }

  void fetchList() {
    if (offline) {
      section = "";
      message("Reconnect to load details.");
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
    run(
        () -> ask(path, token, null, true),
        result -> {
          shell();
          button(body, "‹   Back to dashboard", false, () -> open(tab));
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
        null);
  }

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
        new AlertDialog.Builder(this)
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
                    new AlertDialog.Builder(this)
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
              scheduled
                  ? "Schedule created."
                  : "Report queued. Refresh the library to check progress.");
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
    new AlertDialog.Builder(this)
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

  void toggle(String label, String key, boolean fallback) {
    Switch v = new Switch(this);
    v.setText(label);
    v.setTextColor(ink);
    v.setTextSize(15);
    v.setChecked(data.pref.getBoolean(key, fallback));
    pad(v, 3, 15);
    body.addView(v, MATCH_PARENT, WRAP_CONTENT);
    v.setOnCheckedChangeListener(
        (button, on) -> {
          data.pref.edit().putBoolean(key, on).apply();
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
            workers.execute(() -> ((OwnerApp) getApplication()).register(data));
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
    epoch++;
    loading = false;
    section = "profile";
    shell();
    heading(body, me.optString("name"));
    label(body, "Hotel owner · Hotel View 1.0.0", 13, muted, false);
    toggle("Dark appearance", "dark", false);
    toggle("Device notifications", "notify", false);
    toggle("Only critical notifications", "critical", false);
    toggle("Quiet hours · 10 pm to 7 am", "quiet", true);
    if (data.pref.getBoolean("notify", false))
      label(
          body,
          data.pref.getBoolean("direct", false)
              ? "Firebase connected"
              : "Android periodic checks · Firebase pending",
          13,
          accent,
          true);
    label(
        body,
        "Background checks use the active session and Android scheduling. Financial details stay"
            + " off the lock screen.",
        13,
        muted,
        false);
    button(body, "Lock now", false, this::lock);
    button(body, "Sign out and clear saved data", true, this::forget);
  }

  public void onBackPressed() {
    if (!locked && model != null && (!section.isEmpty() || tab != 0)) open(0);
    else super.onBackPressed();
  }
}
