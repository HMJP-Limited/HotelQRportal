package com.hotelqr.hotelview;

import static android.text.InputType.*;
import static com.hotelqr.hotelview.Data.*;

import android.view.*;
import android.widget.*;
import java.time.*;
import java.util.*;
import org.json.*;

final class Reports extends Studio {
  static final String[] packs = {
    "management", "operations", "finance", "payments", "products", "access", "reliability"
  };
  static final String[] freq = {"daily", "weekly", "monthly", "quarterly", "semiannual", "annual"};
  static final String[] formats = {"pdf", "xlsx", "csv", "json", "zip"};

  Reports(Home home) {
    super(home);
  }

  void menu() {
    head("Report centre");
    if (!h.model.optJSONObject("opts").optBoolean("exports")) {
      warn("Report access is disabled by this hotel.");
      return;
    }
    if (!h.offline) {
      h.action(h.body, "Generate a report", Symbol.PLUS, true, () -> editor(false, obj()));
      row("Report library", "Preview, filter and download", "", () -> library("", ""));
      row("Report inbox", "New reports and delivery preferences", "", this::inbox);
      if (h.allowed()) {
        head("Distribution");
        row(
            "Schedule owner statement",
            "Private management pack · choose key figures",
            "",
            () ->
                editor(
                    true,
                    obj(
                        "title",
                        "Owner statement",
                        "fields",
                        new JSONArray(Arrays.asList(Arrays.copyOf(Executive.fields, 13))))));
        row("Schedules", "Daily through annual", "", this::schedules);
        row("Recipients", "Report groups and outlet access", "", this::recipients);
        row("Delivery setup", "Email verification and file storage", "", this::channel);
        row("Delivery history", "Email and in-app delivery", "", () -> deliveries("", "", ""));
      }
    }
    row("Offline files", "Encrypted copies on this device", "", h.files::offline);
  }

  String[] any(String... options) {
    String[] out = new String[options.length + 1];
    out[0] = "";
    System.arraycopy(options, 0, out, 1, options.length);
    return out;
  }

  String url(JSONObject filters) {
    StringBuilder b = new StringBuilder();
    for (Iterator<String> it = filters.keys(); it.hasNext(); ) {
      String k = it.next();
      String value = string(filters, k);
      if (!value.isEmpty()) b.append("&").append(k).append("=").append(enc(value));
    }
    return b.toString();
  }

  String scope(JSONObject r) {
    JSONArray ids = array(r, "outletIds");
    if (ids.length() == 0) return "All outlets";
    List<String> names = new ArrayList<>();
    JSONArray outlets = array(h.model, "outletNames");
    for (int i = 0; i < ids.length(); i++)
      for (int j = 0; j < outlets.length(); j++) {
        JSONObject x = outlets.optJSONObject(j);
        if (x.optString("id").equals(ids.optString(i))) names.add(x.optString("name"));
      }
    return names.size() == ids.length()
        ? String.join(", ", names)
        : ids.length() + " selected outlets";
  }

  void filters(JSONObject f) {
    begin("Library filters");
    EditText term = edit("Report title", string(f, "search"));
    EditText currency = edit("Currency code · optional", string(f, "currency"));
    choice("Group", any(packs), string(f, "pack"), v -> set(f, "pack", v));
    choice(
        "Status",
        any("ready", "queued", "processing", "failed", "cancelled", "expired"),
        string(f, "status"),
        v -> set(f, "status", v));
    choice(
        "Schedule",
        any("on_demand", "daily", "weekly", "monthly", "quarterly", "semiannual", "annual"),
        string(f, "frequency"),
        v -> set(f, "frequency", v));
    CheckBox range = check("Limit by date", f.has("from"));
    TextView start = date("From", f.optString("from", h.model.optString("from"))),
        end = date("To", f.optString("to", h.model.optString("to")));
    JSONArray outlets = array(h.model, "outletNames");
    String[] names = new String[outlets.length() + 1];
    names[0] = "All outlets";
    String[] selectedOutlet = {string(f, "outletId")};
    int initial = 0;
    for (int i = 0; i < outlets.length(); i++) {
      JSONObject o = outlets.optJSONObject(i);
      names[i + 1] = o.optString("name");
      if (selectedOutlet[0].equals(string(o, "id"))) initial = i + 1;
    }
    TextView choose = h.button(h.body, names[initial] + "  ▾", false, () -> {});
    h.tap(
        choose,
        () ->
            h.choose(
                "Outlet including property-wide reports",
                names,
                i -> {
                  selectedOutlet[0] = i == 0 ? "" : outlets.optJSONObject(i - 1).optString("id");
                  choose.setText(names[i] + "  ▾");
                }));
    String[] slots = {
      "View 1", "View 2", "View 3", "View 4", "View 5", "View 6", "View 7", "View 8", "View 9",
      "View 10"
    };
    JSONObject slot = obj("key", slots[0]);
    String[] titles = new String[slots.length];
    for (int i = 0; i < slots.length; i++) {
      String name = h.data.read(pref("title" + slots[i]));
      titles[i] = slots[i] + (name.isEmpty() ? "" : " · " + name);
    }
    choice(
        "Saved filter",
        titles,
        titles[0],
        v -> set(slot, "key", slots[Arrays.asList(titles).indexOf(v)]));
    EditText viewName = edit("Name for saved view", "");
    CheckBox save = check("Save applied filters in this slot", false);
    primary(
        "Apply filters",
        () -> {
          set(f, "search", val(term));
          set(f, "currency", val(currency).toUpperCase(Locale.ROOT));
          if (range.isChecked()
              && start.getTag().toString().compareTo(end.getTag().toString()) > 0) {
            h.message("Check the date range.");
            return;
          }
          set(f, "from", range.isChecked() ? start.getTag() : null);
          set(f, "to", range.isChecked() ? end.getTag() : null);
          set(f, "outletId", selectedOutlet[0].isEmpty() ? null : selectedOutlet[0]);
          if (save.isChecked()) {
            try {
              h.data.save(pref("title" + slot.optString("key")), val(viewName));
              h.data.save(pref("filter" + slot.optString("key")), f.toString());
            } catch (Exception e) {
              h.message("Secure storage unavailable");
            }
          }
          library(url(f), "");
        });
    button(
        "Load saved view",
        () -> {
          String stored = h.data.read(pref("filter" + slot.optString("key")));
          if (stored.isEmpty()) h.message("Nothing saved here yet.");
          else library(url(object(stored)), "");
        });
    button(
        "Delete saved view",
        () -> {
          String key = slot.optString("key");
          h.data.pref.edit().remove(pref("filter" + key)).remove(pref("title" + key)).apply();
          filters(f);
        });
    button("Clear filters", () -> library("&all", ""));
  }

  final Deque<String> older = new ArrayDeque<>(), priorDeliveries = new ArrayDeque<>();

  void library(String query, String cursor) {
    library(query, cursor, 0);
  }

  void library(String query, String cursor, int yPosition) {
    if (cursor.isEmpty()) older.clear();
    String path =
        query.isEmpty()
            ? "&from="
                + h.model.optString("from")
                + "&to="
                + h.model.optString("to")
                + (h.outlet.isEmpty() ? "" : "&outletId=" + h.outlet)
            : query.equals("&all") ? "" : query;
    get(
        "Report library",
        "centre/library?limit=15" + path + (cursor.isEmpty() ? "" : "&cursor=" + cursor),
        result -> {
          JSONObject applied = obj();
          for (String x : path.split("&")) {
            int split = x.indexOf('=');
            if (split > 0)
              set(applied, x.substring(0, split), android.net.Uri.decode(x.substring(split + 1)));
          }
          String details =
              string(applied, "from").isEmpty()
                  ? "All dates"
                  : string(applied, "from") + " – " + string(applied, "to");
          note(
              details
                  + " · "
                  + (applied.has("outletId")
                      ? h.insights.outletName(string(applied, "outletId"), "")
                          + " and property-wide"
                      : "All outlets"));
          button("Search & filters", () -> filters(applied));
          button("All reports", () -> library("&all", ""));
          JSONArray rows = array(result, "items");
          if (rows.length() == 0) note("No reports match this view.");
          else {
            int ready = 0, running = 0;
            for (int i = 0; i < rows.length(); i++) {
              String status = rows.optJSONObject(i).optString("status");
              if (status.equals("ready")) ready++;
              if (status.equals("queued") || status.equals("processing")) running++;
            }
            note(
                "This page · "
                    + ready
                    + " ready · "
                    + running
                    + " in progress · "
                    + (rows.length() - ready - running)
                    + " other");
          }
          boolean pending = false;
          for (int i = 0; i < rows.length(); i++) {
            JSONObject r = rows.optJSONObject(i);
            String status = r.optString("status");
            pending |= status.equals("queued") || status.equals("processing");
            row(
                r.optString("title"),
                r.optString("localFrom")
                    + " – "
                    + r.optString("localTo")
                    + " · "
                    + scope(r)
                    + " · v"
                    + r.optInt("revision"),
                status.equals("ready") ? r.optString("quality") : status,
                () -> {
                  int y = h.scroll.getScrollY();
                  preview(r.optString("id"));
                  h.returnToList =
                      () -> {
                        library(query, cursor, y);
                      };
                });
          }
          if (!string(result, "nextCursor").isEmpty())
            button(
                "Next page",
                () -> {
                  older.push(cursor);
                  library(query, result.optString("nextCursor"));
                });
          if (!older.isEmpty()) button("Previous page", () -> library(query, older.pop()));
          if (yPosition > 0) h.restorePosition(yPosition);
          if (!cursor.isEmpty()) button("First page", () -> library(query, ""));
          if (pending) poll(() -> library(query, cursor));
        });
  }

  void poll(Runnable next) {
    int id = h.epoch;
    h.timer.postDelayed(
        () -> {
          if (h.epoch == id
              && !h.locked
              && h.active
              && !h.loading
              && (h.current == null || !h.current.isShowing())
              && h.scroll.getScrollY() == 0) next.run();
        },
        12000);
  }

  String comparisonId = "", comparisonHotel = "";

  void compare(String id, JSONObject current) {
    if (!comparisonHotel.equals(h.hotel) || comparisonId.isEmpty()) return;
    get(
        "Report comparison",
        "centre/preview?id=" + enc(comparisonId),
        prior -> {
          if (!prior.optString("pack").equals(current.optString("pack"))
              || prior.optJSONObject("preview") == null) {
            warn("Choose a ready report from the same group.");
            return;
          }
          for (JSONObject r : new JSONObject[] {prior, current})
            note(
                r.optString("title")
                    + " · "
                    + scope(r)
                    + " · "
                    + r.optString("localFrom")
                    + " – "
                    + r.optString("localTo")
                    + " · "
                    + r.optString("timeZone"));
          note(
              "First selection → second selection. Check outlets and dates before interpreting"
                  + " changes.");
          JSONArray one = array(prior.optJSONObject("preview"), "summary"),
              two = array(current.optJSONObject("preview"), "summary");
          int pairs = 0;
          for (int i = 0; i < two.length(); i++) {
            JSONObject b = two.optJSONObject(i);
            String currency = string(b, "currency"), key = currency.isEmpty() ? "n" : "amountMinor";
            for (int j = 0; j < one.length(); j++) {
              JSONObject a = one.optJSONObject(j);
              if (!string(a, "label").equals(string(b, "label"))
                  || !currency.equals(string(a, "currency"))) continue;
              String delta = "";
              try {
                delta =
                    format(
                        key,
                        new java.math.BigDecimal(string(b, "value"))
                            .subtract(new java.math.BigDecimal(string(a, "value"))),
                        currency);
              } catch (NumberFormatException ignored) {
              }
              row(
                  string(b, "label"),
                  format(key, a.opt("value"), currency)
                      + " → "
                      + format(key, b.opt("value"), currency),
                  delta,
                  null);
              pairs++;
              break;
            }
          }
          if (pairs == 0) note("No matching summary metrics and currencies.");
          button("Back to second report", () -> preview(id));
        });
  }

  void preview(String id) {
    get(
        "Report details",
        "centre/preview?id=" + id,
        r -> {
          String status = r.optString("status");
          head(r.optString("title"));
          note(
              scope(r)
                  + " · "
                  + r.optString("localFrom")
                  + " – "
                  + r.optString("localTo")
                  + " · "
                  + r.optString("timeZone"));
          note(
              words(status)
                  + " · Version "
                  + r.optInt("revision")
                  + " · Expires "
                  + format("date", r.opt("expiresAt"), ""));
          if (r.optBoolean("hold")) note("Retention hold");
          if (!string(r, "error").isEmpty()) warn(r.optString("error"));
          JSONObject v = r.optJSONObject("preview");
          boolean ready =
              "ready".equals(status)
                  && v != null
                  && Instant.parse(r.optString("expiresAt")).isAfter(Instant.now());
          if ("ready".equals(status) && !ready) warn("This report has expired.");
          if (ready) {
            if ("preliminary".equals(r.optString("quality")))
              warn("Preliminary figures · review data quality before use.");
            else note(words(r.optString("quality")));
            JSONArray warnings = array(r, "warnings");
            for (int i = 0; i < warnings.length(); i++) warn(warnings.optString(i));
            JSONArray available = array(r, "formats");
            primary(
                "Download, print or share",
                () -> {
                  String[] names = new String[available.length()];
                  for (int i = 0; i < names.length; i++)
                    names[i] = available.optString(i).toUpperCase(Locale.ROOT);
                  h.choose(
                      "Choose format", names, i -> h.files.fetch(r, available.optString(i), ""));
                });
            if (comparisonHotel.equals(h.hotel)
                && !comparisonId.isEmpty()
                && !comparisonId.equals(id))
              button("Compare with saved selection", () -> compare(id, r));
            button(
                "Choose as first report",
                () -> {
                  comparisonId = id;
                  comparisonHotel = h.hotel;
                  library("&pack=" + enc(r.optString("pack")), "");
                });
            JSONArray summary = array(v, "summary");
            for (int i = 0; i < summary.length(); i++) {
              JSONObject s = summary.optJSONObject(i);
              String c = string(s, "currency");
              row(
                  s.optString("label").replace(" (minor units)", ""),
                  "",
                  format(c.isEmpty() ? "n" : "amountMinor", s.opt("value"), c),
                  null);
            }
            JSONArray tables = array(v, "tables");
            head("Explore datasets");
            for (int i = 0; i < tables.length(); i++) {
              JSONObject t = tables.optJSONObject(i);
              row(
                  t.optString("title"),
                  string(t, "note"),
                  t.optString("rowCount"),
                  () -> dataset(r, t));
            }
            JSONArray definitions = array(v, "definitions");
            if (definitions.length() > 0)
              expand(
                  "Definitions & sources",
                  "",
                  "",
                  parent -> {
                    for (int i = 0; i < definitions.length(); i++)
                      h.label(parent, definitions.optString(i), 13, h.ink, false);
                  });
          }
          JSONArray versions = array(r, "versions");
          if (versions.length() > 1) {
            head("Revision history");
            for (int i = 0; i < versions.length(); i++) {
              JSONObject version = versions.optJSONObject(i);
              row(
                  "Version " + version.optInt("revision"),
                  format("date", version.opt("createdAt"), ""),
                  version.optString("status"),
                  () -> preview(version.optString("id")));
            }
          }
          boolean pending = "queued".equals(status) || "processing".equals(status);
          if (pending) poll(() -> preview(id));
          if (h.allowed()) {
            if ("failed".equals(status))
              button(
                  "Retry generation",
                  () ->
                      confirm(
                          "Retry generation", obj("action", "retry", "id", id), () -> preview(id)));
            if (pending)
              button(
                  "Cancel generation",
                  () ->
                      confirm(
                          "Cancel generation",
                          obj("action", "cancel", "id", id),
                          () -> preview(id)));
            if ("ready".equals(status)) {
              button(
                  "Generate corrected version",
                  () ->
                      confirm(
                          "Generate corrected version",
                          obj("action", "correct", "id", id),
                          () -> library("&all", "")));
              String title =
                  r.optBoolean("hold") ? "Release retention hold" : "Place retention hold";
              button(
                  title,
                  () ->
                      confirm(
                          title,
                          obj("action", "hold", "id", id, "enabled", !r.optBoolean("hold")),
                          () -> preview(id)));
            }
          }
          button("Back to library", () -> library("&all", ""));
        });
  }

  void dataset(JSONObject r, JSONObject table) {
    begin(table.optString("title"));
    JSONArray rows = array(table, "rows"), cols = array(table, "columns");
    note(
        rows.length()
            + " of "
            + table.optInt("rowCount")
            + " rows · Download for the full dataset.");
    if (array(r, "formats").toString().contains("\"csv\""))
      button("Export table CSV", () -> h.files.fetch(r, "csv", table.optString("id")));
    EditText term = edit("Search preview", "");
    String[] labels = new String[cols.length() + 1];
    labels[0] = "Original order";
    for (int i = 0; i < cols.length(); i++)
      labels[i + 1] = cols.optJSONObject(i).optString("label");
    String[] sort = {labels[0]};
    choice("Sort column", labels, labels[0], v -> sort[0] = v);
    CheckBox desc = check("Descending", false);
    Map<String, String> visible = new LinkedHashMap<>();
    LinearLayout list = h.stack(h.body);
    Runnable render =
        () -> {
          list.removeAllViews();
          HorizontalScrollView pane = new HorizontalScrollView(h);
          list.addView(pane, -1, -2);
          TableLayout grid = new TableLayout(h);
          pane.addView(grid);
          visible.clear();
          List<JSONObject> sorted = new ArrayList<>();
          for (int i = 0; i < rows.length(); i++) sorted.add(rows.optJSONObject(i));
          int index = Arrays.asList(labels).indexOf(sort[0]) - 1;
          if (index >= 0) {
            String field = cols.optJSONObject(index).optString("key");
            boolean numeric = true;
            for (JSONObject r0 : sorted)
              try {
                new java.math.BigDecimal(string(r0, field));
              } catch (NumberFormatException e) {
                numeric = false;
                break;
              }
            Comparator<JSONObject> cmp =
                numeric
                    ? Comparator.comparing(a -> new java.math.BigDecimal(string(a, field)))
                    : Comparator.comparing(a -> string(a, field), String.CASE_INSENSITIVE_ORDER);
            sorted.sort(desc.isChecked() ? cmp.reversed() : cmp);
          }
          int shown = 0;
          for (int i = -1; i < sorted.size(); i++) {
            JSONObject item = i < 0 ? null : sorted.get(i);
            if (item != null
                && !item.toString()
                    .toLowerCase(Locale.ROOT)
                    .contains(val(term).toLowerCase(Locale.ROOT))) continue;
            if (item != null) shown++;
            TableRow tr = new TableRow(h);
            tr.setBackgroundColor(i < 0 ? h.green : i % 2 == 0 ? h.paper : h.soft);
            grid.addView(tr);
            for (int j = 0; j < cols.length(); j++) {
              JSONObject c = cols.optJSONObject(j);
              String k = c.optString("key");
              String value =
                  i < 0
                      ? c.optString("label")
                      : format(
                          "minor".equals(c.optString("type")) ? "sumMinor" : k,
                          item.opt(k),
                          item.optString("currency", h.model.optString("currency")));
              TextView cell = h.text(value, 13, i < 0 ? h.white : h.ink, i < 0);
              cell.setMaxWidth(h.dp(240));
              h.pad(cell, 12, 13);
              tr.addView(cell);
              if (i >= 0) visible.put(shown + " · " + (j + 1) + " " + labels[j + 1], value);
            }
          }
        };
    button("Search table", render);
    if (h.executive.exports())
      h.reviewTools.output(
          table.optString("title"),
          "Preview rows only · " + r.optString("localFrom") + " – " + r.optString("localTo"),
          visible);
    h.body.removeView(list);
    h.body.addView(list);
    render.run();
    button("Report details", () -> preview(r.optString("id")));
  }

  void confirm(String title, JSONObject body, Runnable after) {
    begin(title);
    String action = body.optString("action");
    if (body.optBoolean("enabled") && action.equals("retryDelivery"))
      warn("Delivery is unconfirmed. Retrying can send a duplicate.");
    EditText reason =
        action.equals("resolveBatch")
            ? edit("Reason for closing without posting · 10–200 characters", "")
            : action.equals("correct") || action.equals("hold") || action.equals("suppress")
                ? edit("Reason · at least 8 characters", "")
                : null;
    EditText code =
        edit("Authenticator code", "", TYPE_CLASS_NUMBER | TYPE_NUMBER_VARIATION_PASSWORD);
    primary(
        "Confirm",
        () -> {
          if (val(code).length() != 6
              || reason != null
                  && (action.equals("resolveBatch")
                      ? (val(reason).length() < 10 || val(reason).length() > 200)
                      : val(reason).length() < 8)) {
            h.message("Complete the confirmation fields.");
            return;
          }
          set(body, "code", val(code));
          code.setText("");
          if (reason != null) set(body, "reason", val(reason));
          send(body, after);
        });
  }

  void send(JSONObject body, Runnable after) {
    if (h.loading) return;
    set(body, "key", UUID.randomUUID().toString());
    String session = h.token,
        path =
            h.hotel
                + "/centre"
                + (Arrays.asList("verify", "sendCode", "testEmail", "verifyChannel")
                        .contains(body.optString("action"))
                    ? "/verification"
                    : "");
    h.run(
        () -> ask(path, session, body, true),
        result -> {
          h.message(
              body.optString("action").equals("testStorage")
                  ? "Storage check passed"
                  : body.optString("action").equals("testEmail")
                          || body.optString("action").equals("sendCode")
                      ? "Check your email for a code"
                      : "Saved");
          after.run();
        },
        null);
  }

  void schedules() {
    schedules("", "all");
  }

  void schedules(String term, String status) {
    get(
        "Schedules",
        "centre/schedules",
        o -> {
          primary("New schedule", () -> editor(true, obj()));
          JSONArray list = array(o, "items");
          EditText search = edit("Search schedules", term);
          String[] state = {status};
          choice("State", new String[] {"all", "active", "paused"}, status, v -> state[0] = v);
          button("Filter schedules", () -> schedules(val(search), state[0]));
          int matches = 0;
          for (int i = 0; i < list.length(); i++)
            if (matches(list.optJSONObject(i), term, status)) matches++;
          note(matches + " of " + list.length() + " schedules");
          for (int i = 0; i < list.length(); i++) {
            JSONObject s = list.optJSONObject(i);
            if (!matches(s, term, status)) continue;
            boolean active = s.optString("status").equals("active");
            String when =
                s.optString("frequency") + " · " + s.optString("localTime") + " · " + scope(s);
            row(
                s.optString("title"),
                when
                    + "\n"
                    + (active ? "Next " + format("time", s.opt("nextRunAt"), "") : "Paused")
                    + string(s, "lastError"),
                "",
                () ->
                    h.choose(
                        "Schedule",
                        active
                            ? new String[] {"Edit", "Pause"}
                            : new String[] {"Edit or resume", "Delete"},
                        j -> {
                          if (j == 0) editor(true, s);
                          else
                            confirm(
                                active ? "Pause schedule" : "Delete paused schedule",
                                obj(
                                    "action",
                                    active ? "pause" : "remove",
                                    "id",
                                    s.optString("id"),
                                    "revision",
                                    s.optInt("revision")),
                                this::schedules);
                        }));
          }
        });
  }

  static JSONArray selected(Map<String, CheckBox> boxes) {
    JSONArray a = new JSONArray();
    boxes.forEach(
        (key, v) -> {
          if (v.isChecked()) a.put(key);
        });
    return a;
  }

  Map<String, CheckBox> boxes(String title, String[] ids, JSONArray defaults) {
    head(title);
    Map<String, CheckBox> map = new LinkedHashMap<>();
    for (String id : ids)
      map.put(id, check(words(id), defaults.toString().contains("\"" + id + "\"")));
    return map;
  }

  Map<String, CheckBox> outlets(JSONObject settings, JSONArray selected) {
    head("Outlets");
    note(
        "Leave all unchecked for property-wide access. Staff and access reports require the whole"
            + " property.");
    Map<String, CheckBox> map = new LinkedHashMap<>();
    JSONArray list = array(settings, "outlets");
    for (int i = 0; i < list.length(); i++) {
      JSONObject o = list.optJSONObject(i);
      String id = o.optString("id");
      map.put(
          id,
          check(
              o.optJSONObject("nameI18n").optString("en", "Outlet"),
              selected.toString().contains(id)));
    }
    return map;
  }

  static boolean matches(JSONObject s, String term, String state) {
    return (state.equals("all") || state.equals(s.optString("status")))
        && (string(s, "title") + " " + string(s, "pack") + " " + string(s, "frequency"))
            .toLowerCase(Locale.ROOT)
            .contains(term.toLowerCase(Locale.ROOT));
  }

  void editor(boolean scheduled, JSONObject existing) {
    get(
        scheduled ? "Report schedule" : "Create report",
        "centre/settings",
        settings -> {
          boolean editing = existing.has("id");
          JSONObject form =
              obj(
                  "pack",
                  existing.optString("pack", "management"),
                  "timeZone",
                  existing.optString("timeZone", h.model.optString("zone")));
          EditText title = edit("Report title", existing.optString("title", "Hotel View"));
          Map<String, CheckBox> recipients = new LinkedHashMap<>();
          Map<String, JSONObject> permissions = new LinkedHashMap<>();
          Map<String, CheckBox> statement = new LinkedHashMap<>();
          Runnable[] update = {() -> {}};
          choice(
              "Report group",
              packs,
              form.optString("pack"),
              v -> {
                set(form, "pack", v);
                update[0].run();
              });
          if (scheduled) {
            CheckBox attach =
                check(
                    "Include private executive statement", array(existing, "fields").length() > 0);
            LinearLayout panel = h.stack(h.body);
            h.label(
                panel,
                "Management only · leave recipients empty · choose one outlet or the entire hotel.",
                13,
                h.ink,
                false);
            for (String k : Arrays.copyOf(Executive.fields, 13)) {
              CheckBox field =
                  check(
                      words(k),
                      array(existing, "fields").length() == 0
                          || array(existing, "fields").toString().contains(k));
              field.setTag(k);
              h.body.removeView(field);
              panel.addView(field);
              statement.put(k, field);
            }
            panel.setVisibility(attach.isChecked() ? View.VISIBLE : View.GONE);
            attach.setOnCheckedChangeListener(
                (v, on) -> panel.setVisibility(on ? View.VISIBLE : View.GONE));
            statement.put("enabled", attach);
          }
          List<Runnable> read = new ArrayList<>();
          if (scheduled) {
            EditText zone = edit("Time zone", form.optString("timeZone"));
            read.add(() -> set(form, "timeZone", val(zone)));
            set(form, "frequency", existing.optString("frequency", "daily"));
            choice("Frequency", freq, form.optString("frequency"), v -> set(form, "frequency", v));
            EditText time = edit("Local time · HH:mm", existing.optString("localTime", "07:00"));
            CheckBox enabled =
                check("Active schedule", existing.optString("status", "active").equals("active"));
            read.add(
                () -> {
                  set(form, "localTime", val(time));
                  set(form, "status", enabled.isChecked() ? "active" : "paused");
                });
            String[] keys = {
              "weekStart", "fiscalStartMonth", "deliveryDay", "graceHours", "retentionDays"
            };
            String[] labels = {
              "Week starts · Monday 1 to Sunday 7",
              "Fiscal start month · 1–12",
              "Delivery day · 1–28",
              "Closing grace hours · 0–168",
              "Retention in days · 1–2190"
            };
            for (int n = 0; n < keys.length; n++) {
              String k = keys[n];
              EditText v =
                  edit(
                      labels[n],
                      existing.optString(k, n == 4 ? "90" : n == 3 ? "0" : "1"),
                      TYPE_CLASS_NUMBER);
              read.add(() -> set(form, k, Integer.parseInt(val(v))));
            }
          } else {
            TextView from = date("From", h.model.optString("from")),
                to = date("Through", h.model.optString("to"));
            EditText days = edit("Retention in days · 1–2190", "90", TYPE_CLASS_NUMBER);
            read.add(
                () -> {
                  set(form, "from", from.getTag());
                  set(form, "to", to.getTag());
                  set(form, "retentionDays", Integer.parseInt(val(days)));
                });
          }
          Map<String, CheckBox> types =
              boxes(
                  "File formats",
                  formats,
                  editing
                      ? array(existing, "formats")
                      : new JSONArray(Arrays.asList("pdf", "csv", "xlsx")));
          Map<String, CheckBox> scope =
              outlets(
                  settings,
                  editing
                      ? array(existing, "outletIds")
                      : new JSONArray(Collections.singletonList(h.outlet)));
          Map<String, CheckBox> channels =
              boxes(
                  "Delivery",
                  h.allowed() ? new String[] {"in_app", "email"} : new String[] {"in_app"},
                  editing
                      ? array(existing, "channels")
                      : new JSONArray(Collections.singletonList("in_app")));
          if (h.allowed()) {
            note(
                "Email requires a configured QR Admin channel and verified recipients. Leave"
                    + " recipients empty for yourself.");
            JSONArray users = array(settings, "recipients");
            for (int n = 0; n < users.length(); n++) {
              JSONObject u = users.optJSONObject(n);
              if (!u.isNull("revokedAt")) continue;
              String id = u.optString("id");
              permissions.put(id, u);
              recipients.put(
                  id,
                  check(
                      u.optJSONObject("user").optString("name")
                          + (u.isNull("emailVerifiedAt") ? "" : " · verified"),
                      array(existing, "fields").length() == 0
                          && array(existing, "recipientIds").toString().contains(id)));
            }
          }
          update[0] =
              () -> {
                JSONArray outlets = selected(scope);
                for (Map.Entry<String, CheckBox> recipient : recipients.entrySet()) {
                  JSONObject person = permissions.get(recipient.getKey());
                  CheckBox box = recipient.getValue();
                  boolean eligible =
                      array(person, "packs")
                          .toString()
                          .contains("\"" + string(form, "pack") + "\"");
                  JSONArray permitted = array(person, "outletIds");
                  if (permitted.length() > 0) {
                    eligible &= outlets.length() > 0;
                    for (int j = 0; j < outlets.length(); j++)
                      eligible &= permitted.toString().contains(outlets.optString(j));
                  }
                  if (channels.containsKey("email") && channels.get("email").isChecked())
                    eligible &=
                        person.optBoolean("emailEnabled") && !person.isNull("emailVerifiedAt");
                  if (channels.get("in_app").isChecked())
                    eligible &= person.optBoolean("inAppEnabled");
                  box.setEnabled(eligible || box.isChecked());
                  box.setAlpha(eligible ? 1f : .55f);
                  box.setTag(eligible);
                }
              };
          for (CheckBox box : scope.values())
            box.setOnCheckedChangeListener((v, on) -> update[0].run());
          for (CheckBox box : channels.values())
            box.setOnCheckedChangeListener((v, on) -> update[0].run());
          update[0].run();
          java.util.function.Consumer<Boolean> submit =
              preview -> {
                if (h.loading) return;
                try {
                  for (Runnable r : read) r.run();
                } catch (NumberFormatException e) {
                  h.message("Check numeric fields.");
                  return;
                }
                for (CheckBox box : recipients.values())
                  if (box.isChecked() && !Boolean.TRUE.equals(box.getTag())) {
                    h.message("Remove ineligible recipients or adjust group, delivery or outlet.");
                    return;
                  }
                JSONArray fields = new JSONArray();
                if (scheduled && statement.get("enabled").isChecked()) {
                  for (String k : statement.keySet())
                    if (!k.equals("enabled") && statement.get(k).isChecked()) fields.put(k);
                  if (fields.length() == 0
                      || !string(form, "pack").equals("management")
                      || selected(recipients).length() > 0
                      || selected(scope).length() > 1) {
                    h.message(
                        "Choose management, at least one figure, self delivery and one outlet or"
                            + " the whole hotel.");
                    return;
                  }
                }
                set(form, "title", val(title));
                set(form, "formats", selected(types));
                set(form, "outletIds", selected(scope));
                set(form, "channels", selected(channels));
                set(form, "recipientIds", selected(recipients));
                if (selected(types).length() == 0
                    || selected(channels).length() == 0
                    || val(title).length() < 2
                    || form.optString("pack").equals("access") && selected(scope).length() > 0) {
                  h.message("Check title, formats, delivery and outlet scope.");
                  return;
                }
                if (preview) {
                  String path = h.hotel + "/centre", token = h.token;
                  JSONObject payload =
                      obj("action", "previewSchedule", "data", object(form.toString()));
                  h.run(
                      () -> ask(path, token, payload, true),
                      r -> {
                        StringBuilder description = new StringBuilder();
                        JSONArray list = array(r, "occurrences");
                        for (int i = 0; i < list.length(); i++) {
                          JSONObject date = list.optJSONObject(i);
                          description
                              .append(string(date, "from"))
                              .append(" – ")
                              .append(string(date, "to"))
                              .append("\n")
                              .append(string(date, "runAt"))
                              .append("\n\n");
                        }
                        h.current =
                            h.dialogBuilder()
                                .setTitle("Next three deliveries · UTC")
                                .setMessage(description.toString())
                                .setNegativeButton("Close", null)
                                .show();
                      },
                      null);
                  return;
                }
                JSONObject b = obj("action", scheduled ? "schedule" : "generate", "data", form);
                if (scheduled) set(b, "fields", fields);
                if (editing) {
                  set(b, "id", existing.optString("id"));
                  set(b, "revision", existing.optInt("revision"));
                }
                Runnable after = scheduled ? this::schedules : () -> library("&all", "");
                if (scheduled
                    || selected(recipients).length() > 0
                    || selected(channels).toString().contains("email"))
                  confirm("Confirm " + val(title), b, after);
                else send(b, after);
              };
          if (scheduled) button("Preview next three deliveries", () -> submit.accept(true));
          primary(scheduled ? "Save schedule" : "Generate report", () -> submit.accept(false));
        });
  }

  void channel() {
    get(
        "Delivery setup",
        "centre/channel",
        channel -> {
          metric(channel, "");
          button(
              "Check report storage",
              () -> confirm("Check report storage", obj("action", "testStorage"), this::channel));
          head("Verify email delivery");
          note(
              "Send a test code to your owner address. Confirm it here to verify the current"
                  + " configuration.");
          button(
              "Send test email",
              () -> confirm("Send test email", obj("action", "testEmail"), this::channel));
          EditText code = edit("Code from email", "", TYPE_CLASS_NUMBER);
          button(
              "Confirm email setup",
              () ->
                  confirm(
                      "Verify delivery",
                      obj("action", "verifyChannel", "data", obj("code", val(code))),
                      this::channel));
          note("Manage provider credentials and delivery tracking in QR Admin.");
          button(
              "Open QR Admin",
              () -> {
                try {
                  h.startActivity(
                      new android.content.Intent(
                          android.content.Intent.ACTION_VIEW,
                          android.net.Uri.parse(
                              "https://qr-admin.ternopildew.ltd.ng/notifications/email")));
                } catch (android.content.ActivityNotFoundException e) {
                  h.message("Open Notification Settings in QR Admin.");
                }
              });
        });
  }

  void inbox() {
    get(
        "Report inbox",
        "centre/inbox",
        r -> {
          JSONArray items = array(r, "items");
          if (items.length() == 0) note("No recent report notifications.");
          else button("Mark all as read", () -> send(obj("action", "readAll"), this::inbox));
          for (int i = 0; i < items.length(); i++) {
            JSONObject a = items.optJSONObject(i);
            row(
                a.optString("title"),
                a.optString("body"),
                a.isNull("readAt") ? "New" : "",
                () -> {
                  if (a.isNull("readAt"))
                    send(
                        obj("action", "read", "id", a.optString("id")),
                        () -> preview(a.optString("runId")));
                  else preview(a.optString("runId"));
                });
          }
          if (!h.allowed()) return;
          head("My delivery preferences");
          JSONArray grants = array(r, "recipients");
          if (grants.length() == 0)
            button(
                "Set up personal delivery",
                () -> confirm("Create my recipient profile", obj("action", "self"), this::inbox));
          for (int i = 0; i < grants.length(); i++) {
            JSONObject grant = grants.optJSONObject(i);
            String id = grant.optString("id");
            CheckBox app = check("In-app reports", grant.optBoolean("inAppEnabled")),
                email = check("Email reports", grant.optBoolean("emailEnabled"));
            button(
                "Save preferences",
                () ->
                    confirm(
                        "Update preferences",
                        obj(
                            "id",
                            id,
                            "action",
                            "preferences",
                            "data",
                            obj(
                                "emailEnabled",
                                email.isChecked(),
                                "inAppEnabled",
                                app.isChecked())),
                        this::inbox));
            if (grant.isNull("emailVerifiedAt")) {
              button(
                  "Send verification code",
                  () -> confirm("Verify email", obj("id", id, "action", "sendCode"), this::inbox));
              EditText code = edit("Email verification code", "", TYPE_CLASS_NUMBER);
              button(
                  "Verify email",
                  () ->
                      confirm(
                          "Confirm email",
                          obj("id", id, "action", "verify", "data", obj("code", val(code))),
                          this::inbox));
            } else note("Verified address · " + grant.optString("verifiedEmail"));
          }
        });
  }

  void recipients() {
    get(
        "Recipients",
        "centre/settings",
        r -> {
          JSONArray people = array(r, "users"), saved = array(r, "recipients");
          note("Access is limited to report groups and outlets permitted by the recipient’s role.");
          for (int i = 0; i < people.length(); i++) {
            JSONObject u = people.optJSONObject(i);
            JSONArray permitted = array(u, "allowedPacks");
            if (permitted.length() == 0) continue;
            JSONObject grant = obj();
            for (int n = 0; n < saved.length(); n++)
              if (saved.optJSONObject(n).optString("userId").equals(u.optString("id")))
                grant = saved.optJSONObject(n);
            JSONObject g = grant;
            row(
                u.optString("name"),
                g.has("id") && g.isNull("revokedAt") ? scope(g) : "No current access",
                "",
                () -> {
                  begin(u.optString("name"));
                  String[] names = new String[permitted.length()];
                  for (int j = 0; j < names.length; j++) names[j] = permitted.optString(j);
                  Map<String, CheckBox> groups =
                      boxes("Permitted report groups", names, array(g, "packs"));
                  Map<String, CheckBox> selectedOutlets = outlets(r, array(g, "outletIds"));
                  CheckBox email = check("Email", g.optBoolean("emailEnabled")),
                      app = check("In-app", g.optBoolean("inAppEnabled", true));
                  primary(
                      "Save recipient",
                      () -> {
                        JSONObject data =
                            obj(
                                "userId",
                                u.optString("id"),
                                "packs",
                                selected(groups),
                                "outletIds",
                                selected(selectedOutlets),
                                "emailEnabled",
                                email.isChecked(),
                                "inAppEnabled",
                                app.isChecked());
                        if (g.has("revision")) set(data, "revision", g.optInt("revision"));
                        confirm(
                            "Set access for " + u.optString("name"),
                            obj("action", "recipient", "data", data),
                            this::recipients);
                      });
                  if (g.has("id") && g.isNull("revokedAt")) {
                    boolean suppressed = !g.isNull("suppressedReason");
                    if (suppressed) warn("Email paused · " + g.optString("suppressedReason"));
                    String label =
                        suppressed ? "Lift email suppression" : "Suppress email delivery";
                    button(
                        label,
                        () ->
                            confirm(
                                label,
                                obj(
                                    "action",
                                    "suppress",
                                    "id",
                                    g.optString("id"),
                                    "enabled",
                                    !suppressed),
                                this::recipients));
                    if (g.isNull("emailVerifiedAt"))
                      button(
                          "Send verification code",
                          () ->
                              confirm(
                                  "Request email verification",
                                  obj("action", "sendCode", "id", g.optString("id")),
                                  this::recipients));
                  }
                  if (g.has("id") && g.isNull("revokedAt"))
                    button(
                        "Revoke report access",
                        () ->
                            confirm(
                                "Revoke access for " + u.optString("name"),
                                obj("action", "revoke", "id", g.optString("id")),
                                this::recipients));
                });
          }
        });
  }

  void deliveries(String term, String status, String cursor) {
    if (cursor.isEmpty()) priorDeliveries.clear();
    get(
        "Delivery history",
        "centre/deliveries?limit=20&search="
            + enc(term)
            + "&status="
            + enc(status)
            + (cursor.isEmpty() ? "" : "&cursor=" + cursor),
        r -> {
          EditText search = edit("Recipient name", term);
          choice(
              "Delivery",
              any(
                  "pending",
                  "sending",
                  "accepted",
                  "bounced",
                  "complained",
                  "delivered",
                  "failed",
                  "unknown",
                  "cancelled"),
              status,
              v -> deliveries(val(search), v, ""));
          button("Search", () -> deliveries(val(search), status, ""));
          JSONArray list = array(r, "items");
          if (list.length() == 0) note("No matching deliveries.");
          for (int i = 0; i < list.length(); i++) {
            JSONObject d = list.optJSONObject(i);
            String state = d.optString("status");
            expand(
                d.optJSONObject("run").optString("title"),
                d.optJSONObject("recipient").optJSONObject("user").optString("name")
                    + " · "
                    + d.optString("channel"),
                state,
                parent -> {
                  for (String key :
                      new String[] {"provider", "messageId", "providerMessageId", "deliveredAt"})
                    if (!d.isNull(key)) pair(parent, words(key), format(key, d.opt(key), ""));
                  pair(
                      parent,
                      "Recipient",
                      string(d.optJSONObject("recipient").optJSONObject("user"), "email"));
                  pair(
                      parent,
                      "Attempted",
                      format("time", d.opt("createdAt"), "")
                          + " · "
                          + d.optInt("attempts")
                          + " attempts");
                  if (!string(d, "lastError").isEmpty())
                    pair(parent, "Failure", string(d, "lastError"));
                  if (Arrays.asList("failed", "unknown", "cancelled").contains(state))
                    h.button(
                        parent,
                        "Retry delivery",
                        true,
                        () ->
                            confirm(
                                "Retry delivery",
                                obj(
                                    "id",
                                    d.optString("id"),
                                    "action",
                                    "retryDelivery",
                                    "enabled",
                                    state.equals("unknown")),
                                () -> deliveries(term, status, "")));
                });
          }
          if (!string(r, "nextCursor").isEmpty())
            button(
                "Next page",
                () -> {
                  priorDeliveries.push(cursor);
                  deliveries(term, status, r.optString("nextCursor"));
                });
          if (!priorDeliveries.isEmpty())
            button("Previous page", () -> deliveries(term, status, priorDeliveries.pop()));
        });
  }
}
