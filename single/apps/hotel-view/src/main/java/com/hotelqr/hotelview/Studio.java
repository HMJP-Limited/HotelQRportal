package com.hotelqr.hotelview;

import static android.text.InputType.*;
import static android.view.ViewGroup.LayoutParams.*;
import static com.hotelqr.hotelview.Data.*;

import android.view.*;
import android.widget.*;
import java.time.*;
import java.util.*;
import java.util.function.*;
import org.json.*;

/** Common native controls for report and insight screens. */
class Studio {
  final Home h;

  Studio(Home h) {
    this.h = h;
  }

  void begin(String title) {
    if (h.section.isEmpty()) h.rememberPosition();
    h.returnToList = null;
    h.epoch++;
    h.loading = false;
    h.updates.clear();
    h.section = "studio";
    h.shell();
    h.heading(h.body, title);
  }

  void note(String s) {
    h.space(h.body, 7);
    h.label(h.body, s, 13, h.muted, false);
  }

  void warn(String s) {
    h.space(h.body, 7);
    h.label(h.body, s, 14, h.warning, true);
  }

  void head(String title) {
    h.heading(h.body, title);
  }

  void button(String title, Runnable action) {
    h.button(h.body, title, false, action);
  }

  void primary(String title, Runnable action) {
    h.button(h.body, title, true, action);
  }

  void row(String title, String sub, String value, Runnable action) {
    h.row(h.body, title, sub, value, action);
  }

  void get(String title, String path, Consumer<JSONObject> show) {
    if (h.offline) {
      h.message("Reconnect for these details.");
      return;
    }
    begin(title);
    for (int i = 0; i < 5; i++) {
      h.space(h.body, 10);
      View line = new View(h);
      h.body.addView(line, MATCH_PARENT, h.dp(57));
      h.round(line, h.line, 16);
    }
    h.read(
        h.hotel + "/" + path,
        true,
        result -> {
          h.body.removeAllViews();
          head(title);
          show.accept(result);
          h.space(h.body, 24);
        },
        () -> {
          h.body.removeAllViews();
          warn("Connection interrupted. Your request will resume when online.");
        });
  }

  EditText edit(String label, String current, int type) {
    EditText e = h.field(h.body, label, type);
    e.setText(current);
    e.setSaveEnabled(false);
    return e;
  }

  EditText edit(String label, String current) {
    return edit(label, current, TYPE_CLASS_TEXT);
  }

  String val(EditText v) {
    return v.getText().toString().trim();
  }

  CheckBox check(String title, boolean checked) {
    CheckBox box = new CheckBox(h);
    box.setText(title);
    box.setTextSize(15);
    box.setTextColor(h.ink);
    box.setChecked(checked);
    box.setMinHeight(h.dp(46));
    box.setButtonTintList(android.content.res.ColorStateList.valueOf(h.accent));
    h.body.addView(box, MATCH_PARENT, WRAP_CONTENT);
    return box;
  }

  String choice(String title, String[] options, String initial, Consumer<String> selected) {
    TextView b = h.button(h.body, title + "  ·  " + words(initial) + "  ▾", false, () -> {});
    h.tap(
        b,
        () ->
            h.choose(
                title,
                Arrays.stream(options).map(Studio::words).toArray(String[]::new),
                i -> {
                  b.setText(title + "  ·  " + words(options[i]) + "  ▾");
                  selected.accept(options[i]);
                }));
    return initial;
  }

  TextView date(String title, String initial) {
    TextView b = h.button(h.body, title + "  ·  " + initial, false, () -> {});
    b.setTag(initial);
    h.tap(
        b,
        () ->
            h.pick(
                title,
                LocalDate.parse(b.getTag().toString()),
                d -> {
                  b.setText(title + "  ·  " + d);
                  b.setTag(d.toString());
                }));
    return b;
  }

  static String words(String key) {
    if (key.isEmpty()) return "Any";
    String s =
        key.replaceFirst("^_", "")
            .replaceFirst("Minor$", "")
            .replaceAll("([a-z])([A-Z])", "$1 $2")
            .replace('_', ' ');
    return s.isEmpty() ? "" : Character.toUpperCase(s.charAt(0)) + s.substring(1);
  }

  static String string(JSONObject o, String k) {
    return o == null || o.isNull(k) ? "" : o.optString(k);
  }

  static JSONArray array(JSONObject o, String k) {
    return o.optJSONArray(k) == null ? new JSONArray() : o.optJSONArray(k);
  }

  static JSONObject object(String raw) {
    try {
      return new JSONObject(raw);
    } catch (Exception e) {
      return new JSONObject();
    }
  }

  static void set(JSONObject o, String k, Object v) {
    try {
      o.put(k, v);
    } catch (JSONException e) {
      throw new IllegalArgumentException(e);
    }
  }

  String format(String k, Object v, String currency) {
    if (v == null || v == JSONObject.NULL) return "—";
    if (k.endsWith("Minor")) {
      if (h.hide) return "••••";
      try {
        return (currency.equals("NGN") ? "₦" : currency + " ")
            + String.format(
                Locale.getDefault(),
                "%,.2f",
                new java.math.BigDecimal(v.toString()).movePointLeft(2));
      } catch (Exception ignored) {
        return "—";
      }
    }
    if (v instanceof Boolean) return (boolean) v ? "Yes" : "No";
    if (v instanceof Number && k.endsWith("Rate"))
      return String.format(Locale.getDefault(), "%.1f%%", ((Number) v).doubleValue() * 100);
    if (v instanceof Double) return String.format(Locale.getDefault(), "%,.2f", v);
    String text = v.toString();
    if (text.matches("[0-9]{4}-.*T.*Z"))
      try {
        return Instant.parse(text)
            .atZone(ZoneId.of(h.model.optString("zone")))
            .format(java.time.format.DateTimeFormatter.ofPattern("d MMM yyyy, HH:mm"));
      } catch (Exception ignored) {
      }
    return text;
  }

  void metric(JSONObject o, String currency) {
    for (Iterator<String> it = o.keys(); it.hasNext(); ) {
      String k = it.next();
      Object v = o.opt(k);
      if (k.equals("id") || k.endsWith("Id") || v instanceof JSONObject || v instanceof JSONArray)
        continue;
      String display = format(k, v, currency);
      row(
          words(k),
          display.length() > 17 ? display : "",
          display.length() > 17 ? "" : display,
          null);
    }
  }

  void bill(String id) {
    h.section = "bill";
    h.ref = id;
    h.page = 0;
    h.search = "";
    h.fetchList();
  }

  void expand(String title, String subtitle, String value, Consumer<LinearLayout> show) {
    LinearLayout group = h.card(h.body);
    LinearLayout header = h.line(group);
    LinearLayout info = h.box(false);
    h.grow(header, info);
    h.label(info, title, 15, h.ink, true);
    if (!subtitle.isEmpty()) h.label(info, subtitle, 12, h.muted, false);
    if (!value.isEmpty()) {
      TextView t = h.label(header, value, 14, h.accent, true);
      t.setMaxWidth(h.dp(120));
    }
    TextView toggle = h.label(header, "  ＋", 17, h.accent, true);
    header.setMinimumHeight(h.dp(46));
    LinearLayout detail = h.stack(group);
    detail.setVisibility(View.GONE);
    h.tap(
        header,
        () -> {
          boolean open = detail.getVisibility() == View.GONE;
          toggle.setText(open ? "  −" : "  ＋");
          header.setSelected(open);
          if (open && detail.getChildCount() == 0) show.accept(detail);
          detail.setVisibility(open ? View.VISIBLE : View.GONE);
        });
  }

  void pair(LinearLayout parent, String title, String value) {
    h.space(parent, 8);
    h.label(parent, title, 12, h.muted, true);
    h.label(parent, value, 15, h.ink, false);
  }

  String pref(String k) {
    return "studio." + h.me.optString("id") + "." + h.hotel + "." + k;
  }
}
