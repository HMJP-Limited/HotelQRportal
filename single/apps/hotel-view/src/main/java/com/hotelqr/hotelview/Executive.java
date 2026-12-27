package com.hotelqr.hotelview;

import static android.text.InputType.*;
import static com.hotelqr.hotelview.Data.*;

import android.graphics.*;
import android.graphics.pdf.PdfDocument;
import android.widget.*;
import java.io.*;
import java.time.*;
import java.time.temporal.ChronoUnit;
import java.util.*;
import org.json.*;

final class Executive extends Studio {
  Executive(Home h) {
    super(h);
  }

  boolean exports() {
    return !h.hide && h.model.optJSONObject("opts").optBoolean("exports");
  }

  void rules() {
    begin("Alert rules & hotel hours");
    note(
        "This device uses the hotel clock. Android may delay background checks. Quiet hours and"
            + " critical-only mode also silence scheduled reminders.");
    String[] hours = new String[24];
    for (int i = 0; i < 24; i++) hours[i] = String.format(Locale.US, "%02d:00", i);
    android.content.SharedPreferences.Editor edit = h.data.pref.edit();
    String[] keys = {"quietStart", "quietEnd", "morningTime", "eveningTime"};
    int[] defaults = {22, 7, 7, 20};
    for (int n = 0; n < keys.length; n++) {
      String key = keys[n];
      choice(
          words(key),
          hours,
          hours[h.data.pref.getInt(key, defaults[n])],
          v -> edit.putInt(key, Arrays.asList(hours).indexOf(v)));
    }
    head("Notification thresholds");
    note("Choose a minimum number of events. Hotel rules and permissions still apply.");
    Map<String, CheckBox> group = new LinkedHashMap<>();
    for (String[] pair :
        new String[][] {
          {"shifts", "Cash shortages"},
          {"largeBills", "High-value orders"},
          {"followups", "Overdue follow-ups"},
          {"cancelled", "Cancellations"},
          {"approvals", "Approvals"},
          {"delayed", "Delayed orders"},
          {"payments", "Payment exceptions"},
          {"stock", "Low stock"},
          {"audit", "Edits and waivers"},
          {"printers", "Print failures"},
          {"inbox", "New reports"}
        }) {
      String key = pair[0];
      group.put(key, check(pair[1], h.data.pref.getBoolean("alert." + key, true)));
      choice(
          "Minimum",
          new String[] {"1", "2", "3", "5", "10", "20"},
          String.valueOf(h.data.pref.getInt("threshold." + key, 1)),
          v -> edit.putInt("threshold." + key, Integer.parseInt(v)));
    }
    primary(
        "Save alert rules",
        () -> {
          group.forEach((k, v) -> edit.putBoolean("alert." + k, v.isChecked()));
          edit.apply();
          h.profile();
        });
  }

  void health() {
    if (!h.insights.visible("health")) return;
    JSONObject s = h.model;
    List<String> issues = new ArrayList<>();
    for (String k :
        new String[] {"failed", "printFailures", "approvals", "pending", "openServices"})
      if (s.optInt(k) > 0) issues.add(words(k) + " " + s.optInt(k));
    if (s.optLong("outstanding") > 0) issues.add("Unpaid balances");
    if (s.optLong("sales") < s.optLong("previous")) issues.add("Sales below prior period");
    row(
        "Operational checks",
        issues.isEmpty() ? "No flags in seven checks" : String.join(" · ", issues),
        (7 - issues.size()) + "/7",
        this::checks);
  }

  void checks() {
    begin("Operational checks");
    note(
        "One point for each clear check. Outstanding balances and pending activity can be routine."
            + " Compare completed periods.");
    String[][] links = {
      {"failed", "Failed payments", "evidence"},
      {"printFailures", "Printer failures", "health"},
      {"approvals", "Pending decisions", "people"},
      {"pending", "Pending payments", "evidence"},
      {"openServices", "Open requests", "operations"},
      {"outstanding", "Outstanding balance", "treasury"},
      {"sales", "Sales vs prior period", "trends"}
    };
    for (String[] v : links) {
      long value = h.model.optLong(v[0]);
      boolean sales = v[0].equals("sales");
      row(
          v[1],
          (sales ? value < h.model.optLong("previous") : value > 0) ? "Review" : "Clear",
          sales || v[0].equals("outstanding") ? h.money(value) : String.valueOf(value),
          () -> h.insights.show(v[2]));
    }
    button("Manager follow-ups", this::actions);
  }

  void cashTools() {
    row(
        "Cashier variances",
        "Shortages and drawer differences",
        "",
        () -> h.insights.show("variance"));
    row("Payment evidence", "Verification and exceptions", "", () -> h.insights.show("evidence"));
    if (h.allowed() && h.model.optJSONObject("opts").optBoolean("exports"))
      row("Offline settlements", "Review POS batches", "", this::batches);
  }

  void batches() {
    get(
        "Offline settlements",
        "centre/batches",
        o -> {
          note(
              "Latest 100 hotel batches, pending first. Amounts in NGN. Review closes a pending"
                  + " batch without posting money.");
          JSONArray items = array(o, "items");
          if (items.length() == 0) note("No batches received.");
          for (int i = 0; i < items.length(); i++) {
            JSONObject b = items.optJSONObject(i);
            String status = string(b, "status");
            expand(
                string(b, "cashier") + " · " + string(b, "day"),
                h.insights.outletName(string(b, "outletId"), "") + " · " + string(b, "terminal"),
                status,
                p -> {
                  for (String k : new String[] {"expected", "counted"})
                    pair(p, words(k), format("amountMinor", b.opt(k), "NGN"));
                  pair(
                      p,
                      "Variance",
                      format("amountMinor", b.optLong("counted") - b.optLong("expected"), "NGN"));
                  pair(p, "Rejected", string(b, "rejected"));
                  if (!b.isNull("reason")) pair(p, "Review", string(b, "reason"));
                  JSONArray entries = array(b, "entries");
                  for (int j = 0; j < entries.length(); j++) {
                    JSONObject e = entries.optJSONObject(j);
                    pair(
                        p,
                        string(e, "number")
                            + " · "
                            + string(e, "method")
                            + " "
                            + string(e, "suffix"),
                        format("amountMinor", e.opt("amount"), "NGN"));
                  }
                  if (status.equals("Pending") && h.allowed())
                    h.button(
                        p,
                        "Review without posting",
                        false,
                        () ->
                            h.centre.confirm(
                                "Close batch without posting",
                                obj(
                                    "action",
                                    "resolveBatch",
                                    "enabled",
                                    true,
                                    "id",
                                    b.optString("id")),
                                this::batches));
                });
          }
        });
  }

  void actions() {
    get(
        "Manager follow-ups",
        "actions",
        o -> {
          JSONArray managers = array(o, "managers"), outlets = array(h.model, "outletNames");
          if (h.allowed()) {
            if (managers.length() == 0 || outlets.length() == 0)
              note("No active managers available for assignment.");
            else
              primary(
                  "Assign follow-up",
                  () -> {
                    String[] names = new String[outlets.length()];
                    for (int i = 0; i < names.length; i++)
                      names[i] = outlets.optJSONObject(i).optString("name");
                    h.choose(
                        "Outlet",
                        names,
                        index -> {
                          String outlet = outlets.optJSONObject(index).optString("id");
                          Map<String, String> eligible = new LinkedHashMap<>();
                          for (int i = 0; i < managers.length(); i++) {
                            JSONObject a = managers.optJSONObject(i),
                                user = a.optJSONObject("user");
                            if (a.isNull("outletId") || outlet.equals(string(a, "outletId")))
                              eligible.put(string(user, "id"), string(user, "name"));
                          }
                          if (eligible.isEmpty()) {
                            h.message("No assigned manager at this outlet.");
                            return;
                          }
                          String[] people = eligible.values().toArray(new String[0]);
                          h.choose(
                              "Assign to",
                              people,
                              i -> {
                                begin("Assign follow-up");
                                note(names[index] + " · " + people[i]);
                                String[] priority = {"normal"}, hours = {"24"};
                                choice(
                                    "Priority",
                                    new String[] {"normal", "urgent"},
                                    priority[0],
                                    v -> priority[0] = v);
                                choice(
                                    "Due in hours",
                                    new String[] {"1", "4", "8", "12", "24", "48", "72", "168"},
                                    hours[0],
                                    v -> hours[0] = v);
                                EditText task = edit("Action required · 8–300 characters", "");
                                EditText code =
                                    edit(
                                        "Authenticator code",
                                        "",
                                        TYPE_CLASS_NUMBER | TYPE_NUMBER_VARIATION_PASSWORD);
                                primary(
                                    "Assign",
                                    () -> {
                                      if (h.loading) return;
                                      if (val(task).length() < 8
                                          || val(task).length() > 300
                                          || val(code).length() != 6) {
                                        h.message("Check the action and code.");
                                        return;
                                      }
                                      JSONObject body =
                                          obj(
                                              "outlet",
                                              outlet,
                                              "priority",
                                              priority[0],
                                              "dueAt",
                                              java.time.Instant.now()
                                                  .plusSeconds(3600L * Integer.parseInt(hours[0]))
                                                  .toString(),
                                              "manager",
                                              new ArrayList<>(eligible.keySet()).get(i),
                                              "note",
                                              val(task),
                                              "code",
                                              val(code));
                                      code.setText("");
                                      String url = h.hotel + "/actions", token = h.token;
                                      h.run(
                                          () -> ask(url, token, body, true), r -> actions(), null);
                                    });
                              });
                        });
                  });
          }
          JSONArray items = array(o, "items");
          if (items.length() == 0) note("No actions recorded.");
          for (int n = 0; n < items.length(); n++) {
            JSONObject t = items.optJSONObject(n);
            expand(
                string(t, "title"),
                string(t, "manager") + " · " + string(t, "outlet"),
                t.isNull("completed")
                    ? t.optBoolean("overdue") ? "Overdue" : words(string(t, "priority"))
                    : "Done",
                p -> {
                  if (!t.isNull("dueAt")) pair(p, "Due", format("date", t.opt("dueAt"), ""));
                  pair(p, "Assigned", format("date", t.opt("assigned"), ""));
                  if (!t.isNull("completed")) {
                    pair(p, "Completed", format("date", t.opt("completed"), ""));
                    pair(p, "Outcome", string(t, "resolution"));
                    if (!string(t, "evidence").isEmpty())
                      pair(p, "Evidence", string(t, "evidence"));
                  }
                });
          }
        });
  }

  void audit() {
    begin("Find audit events");
    EditText actor = edit("Staff name", ""),
        target = edit("Bill number, target type or ID", ""),
        action = edit("Action contains", "");
    primary(
        "Search",
        () ->
            h.insights.load(
                "accountability",
                "&actor="
                    + enc(val(actor))
                    + "&target="
                    + enc(val(target))
                    + "&action="
                    + enc(val(action)),
                1));
  }

  void charges(JSONObject o) {
    long charged = 0, waived = 0;
    JSONArray list = array(o, "accountability");
    for (int i = 0; i < list.length(); i++) {
      JSONObject r = list.optJSONObject(i);
      charged += r.optLong("chargedMinor");
      waived += r.optLong("waivedMinor");
    }
    row(
        "Before recorded waivers",
        "Charged " + h.money(charged) + " · waived " + h.money(waived),
        h.money(charged + waived),
        null);
    note(
        "Only recorded unit waivers are included. Charges on completed bills can still be"
            + " outstanding.");
  }

  void stock(JSONObject o) {
    long days =
        1
            + ChronoUnit.DAYS.between(
                LocalDate.parse(h.model.optString("from")),
                LocalDate.parse(h.model.optString("to")));
    JSONArray list = array(o, "stocks");
    for (int i = 0; i < list.length(); i++) {
      JSONObject r = list.optJSONObject(i);
      for (int n : new int[] {7, 14})
        if (r.optDouble("soldUnits", 0) > 0)
          set(
              r,
              "reorderFor" + n + "Days",
              Math.max(
                  0,
                  (long)
                      Math.ceil(
                          r.optDouble("soldUnits") * n / days - r.optDouble("available", 0))));
    }
    note(
        "Open a stock balance for estimated reorder quantities. These assume unchanged demand and"
            + " no incoming deliveries.");
  }

  void trends(JSONObject o, String code) {
    JSONArray a = array(o, "comparison");
    if (a.length() == 4) {
      long now = a.optJSONObject(0).optLong("salesMinor");
      head("Last day of selection");
      for (int i = 1; i < 4; i++) {
        JSONObject r = a.optJSONObject(i);
        long prior = r.optLong("salesMinor");
        row(
            new String[] {"", "Prior day", "One week ago", "Four weeks ago"}[i],
            string(r, "day") + " · " + h.money(prior),
            h.hide
                ? "••••"
                : prior > 0
                    ? String.format(Locale.US, "%+.1f%%", 100d * (now - prior) / prior)
                    : "No base",
            null);
      }
    }
    head("Completed orders by hour");
    note("Hotel time · four-hour blocks. Tap a block for hourly sales.");
    JSONArray hours = array(o, "hourly");
    int[][] counts = new int[7][6];
    int high = 1;
    for (int i = 0; i < hours.length(); i++) {
      JSONObject r = hours.optJSONObject(i);
      int d = r.optInt("weekday") - 1, k = r.optInt("hour") / 4;
      high = Math.max(high, counts[d][k] += r.optInt("orders"));
    }
    for (int i = -1; i < 7; i++) {
      LinearLayout line = h.line(h.body);
      String day = i < 0 ? "" : new String[] {"Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"}[i];
      h.grow(line, h.text(day, 11, h.muted, true));
      for (int j = 0; j < 6; j++) {
        final int d = i + 1, k = j * 4;
        TextView cell =
            h.text(
                i < 0 ? String.format(Locale.US, "%02d", k) : String.valueOf(counts[i][j]),
                11,
                h.ink,
                true);
        cell.setGravity(android.view.Gravity.CENTER);
        cell.setMinHeight(h.dp(40));
        h.grow(line, cell);
        if (i < 0) continue;
        int intensity = counts[i][j] * 100 / high;
        h.round(cell, (h.accent & 0xffffff) | ((12 + intensity) << 24), 6);
        cell.setContentDescription(
            day + " " + k + " to " + (k + 4) + " hours, " + counts[i][j] + " orders");
        h.tap(
            cell,
            () -> {
              StringBuilder details = new StringBuilder();
              for (int z = k; z < k + 4; z++) {
                long amount = 0;
                int count = 0;
                for (int l = 0; l < hours.length(); l++) {
                  JSONObject r = hours.optJSONObject(l);
                  if (r.optInt("weekday") == d && r.optInt("hour") == z) {
                    amount = r.optLong("salesMinor");
                    count = r.optInt("orders");
                  }
                }
                details.append(
                    String.format(
                        Locale.US, "%02d:00   %d orders   %s%n", z, count, h.money(amount)));
              }
              h.current =
                  h.dialogBuilder()
                      .setTitle(day)
                      .setMessage(details.toString())
                      .setNegativeButton("Close", null)
                      .show();
            });
      }
    }
    button(
        "Group daily sales",
        () ->
            h.choose(
                "Interval",
                new String[] {"Weekly", "Monthly", "Yearly"},
                i -> {
                  Map<String, JSONObject> periods = new LinkedHashMap<>();
                  JSONArray daily = array(o, "daily");
                  for (int j = 0; j < daily.length(); j++) {
                    JSONObject r = daily.optJSONObject(j);
                    LocalDate day = LocalDate.parse(string(r, "day"));
                    String key =
                        i == 0
                            ? day.with(DayOfWeek.MONDAY).toString()
                            : i == 1
                                ? YearMonth.from(day).toString()
                                : String.valueOf(day.getYear());
                    JSONObject sum = periods.computeIfAbsent(key, x -> obj("period", x));
                    for (String field : new String[] {"salesMinor", "orders"})
                      set(sum, field, sum.optLong(field) + r.optLong(field));
                  }
                  begin("Sales by period");
                  note("Only selected days included. Weeks start on Monday.");
                  JSONArray data = new JSONArray(periods.values());
                  h.insights.chart(data, code, false);
                  h.insights.rows(h.body, data, code, 0);
                  button("Trading patterns", () -> h.insights.show("trends"));
                }));
    note(
        "Seven-day estimates use recorded matching weekdays, weighted towards recent weeks, plus"
            + " last year. Fewer than three samples leaves the estimate blank.");
  }

  static final String[] fields = {
    "salesMinor",
    "orders",
    "taxMinor",
    "serviceMinor",
    "tipsMinor",
    "netRevenueMinor",
    "verifiedCostMinor",
    "coverageRate",
    "missing",
    "grossProfitMinor",
    "approvedExpensesMinor",
    "operatingEstimateMinor",
    "marginRate",
    "cashMinor",
    "capturesMinor",
    "collectionsMinor",
    "collectionsLessSalesMinor",
    "refundBalanceMinor",
    "payoutsMinor",
    "netCashMinor",
    "retainedCapturesMinor",
    "waivedMinor",
    "waivers",
    "shortageMinor",
    "shortShifts",
    "unitsSold",
    "productsSold",
    "unsoldProducts",
    "estimatedWeekMinor",
    "feesMinor",
    "bankedMinor",
    "retainedAfterFeesMinor"
  };

  void statement() {
    begin("Build executive statement");
    note(
        "Choose metrics for the dashboard period and outlet. Your selection is remembered on this"
            + " device.");
    Set<String> saved =
        h.data.pref.getStringSet(pref("statement"), new LinkedHashSet<>(Arrays.asList(fields)));
    Map<String, CheckBox> boxes = new LinkedHashMap<>();
    for (int i = 0; i < fields.length; i++) {
      if (i == 0) head("Trading & costs");
      if (i == 13) head("Collections & payouts");
      if (i == 21) head("Exceptions");
      if (i == 25) head("Products & forecast");
      String k = fields[i];
      boxes.put(k, check(words(k), saved.contains(k)));
    }
    primary(
        "View statement",
        () -> {
          if (h.loading) return;
          Set<String> keys = new LinkedHashSet<>();
          boxes.forEach(
              (k, v) -> {
                if (v.isChecked()) keys.add(k);
              });
          if (keys.isEmpty()) {
            h.message("Choose at least one metric.");
            return;
          }
          h.data.pref.edit().putStringSet(pref("statement"), keys).apply();
          String token = h.token,
              path = h.hotel + "/insights/",
              query =
                  "?from="
                      + h.model.optString("from")
                      + "&to="
                      + h.model.optString("to")
                      + (h.outlet.isEmpty() ? "" : "&outlet=" + h.outlet);
          h.run(
              () -> {
                JSONObject performance = ask(path + "performance" + query, token, null, true);
                JSONObject data = performance.getJSONObject("profitability"),
                    cash = performance.getJSONObject("reconciliation");
                for (Iterator<String> it = cash.keys(); it.hasNext(); ) {
                  String k = it.next();
                  data.put(k, cash.get(k));
                }
                for (String[] def :
                    new String[][] {
                      {"tax", "accountability", "waivedMinor", "waivers"},
                      {"variance", "variance", "shortageMinor", "shortShifts"}
                    }) {
                  if (!keys.contains(def[2]) && !keys.contains(def[3])) continue;
                  JSONArray rows =
                      ask(path + def[0] + query, token, null, true).getJSONArray(def[1]);
                  for (int i = 2; i < 4; i++) {
                    String field = def[i];
                    long total = 0;
                    for (int j = 0; j < rows.length(); j++)
                      total += rows.getJSONObject(j).optLong(field);
                    data.put(field, total);
                  }
                }
                if (keys.contains("unitsSold")
                    || keys.contains("productsSold")
                    || keys.contains("unsoldProducts")) {
                  JSONArray list =
                      ask(path + "products" + query, token, null, true).getJSONArray("products");
                  long units = 0;
                  int count = 0;
                  for (int j = 0; j < list.length(); j++) {
                    long sold = list.getJSONObject(j).optLong("sold");
                    units += sold;
                    if (sold > 0) count++;
                  }
                  data.put("unitsSold", units)
                      .put("productsSold", count)
                      .put("unsoldProducts", list.length() - count);
                }
                if (keys.contains("estimatedWeekMinor")) {
                  JSONArray week =
                      ask(path + "trends" + query, token, null, true).getJSONArray("forecast");
                  long estimate = 0;
                  boolean valid = week.length() == 7;
                  for (int i = 0; i < week.length(); i++) {
                    JSONObject r = week.getJSONObject(i);
                    valid &= !r.isNull("estimateMinor");
                    estimate += r.optLong("estimateMinor");
                  }
                  if (valid) data.put("estimatedWeekMinor", estimate);
                }
                return data;
              },
              o -> showStatement(keys, o),
              null);
        });
  }

  void showStatement(Set<String> keys, JSONObject data) {
    begin("Executive statement");
    String code = h.model.optString("currency"),
        title = h.model.optString("name"),
        scope =
            h.insights.outletName(h.outlet, "")
                + " · "
                + h.model.optString("from")
                + " – "
                + h.model.optString("to")
                + " · "
                + h.model.optString("zone")
                + " · "
                + code;
    note(scope);
    String caveat =
        "Operating figures are estimates before refund adjustments. Missing costs or limited"
            + " history can leave values blank.";
    note(caveat);
    JSONObject out = obj("property", title, "scope", scope, "note", caveat);
    Map<String, String> values = new LinkedHashMap<>();
    for (String k : keys) {
      String v = format(k, data.opt(k), code);
      set(out, k, data.opt(k) == null ? JSONObject.NULL : data.opt(k));
      row(words(k), "", v, null);
      values.put(words(k), v.replace("₦", "NGN "));
    }
    if (exports()) {
      primary(
          "Save PDF",
          () -> {
            try {
              h.export = pdf(title, scope, values);
              h.exportName = "Hotel-View-" + h.model.optString("to") + ".pdf";
              h.saveFile();
            } catch (IOException | RuntimeException ex) {
              h.message("Could not create PDF.");
            }
          });
      button("Save CSV", () -> h.files.csv("statement", out));
    }
    button("Change metrics", this::statement);
  }

  static byte[] pdf(String title, String scope, Map<String, String> values) throws IOException {
    ByteArrayOutputStream out = new ByteArrayOutputStream();
    PdfDocument doc = new PdfDocument();
    try {
      Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
      int count = 0;
      Iterator<Map.Entry<String, String>> rows = values.entrySet().iterator();
      while (rows.hasNext()) {
        PdfDocument.Page page =
            doc.startPage(new PdfDocument.PageInfo.Builder(595, 842, ++count).create());
        try {
          drawStatement(page.getCanvas(), paint, rows, title, scope, count);
        } finally {
          doc.finishPage(page);
        }
      }
      doc.writeTo(out);
    } finally {
      doc.close();
    }
    return out.toByteArray();
  }

  static void drawStatement(
      Canvas c,
      Paint paint,
      Iterator<Map.Entry<String, String>> rows,
      String title,
      String scope,
      int count) {
    paint.setTextAlign(Paint.Align.LEFT);
    paint.setColor(0xff103f36);
    c.drawRect(0, 0, 595, 115, paint);
    paint.setColor(Color.WHITE);
    paint.setTextSize(13);
    c.drawText("H    HOTEL VIEW     /     EXECUTIVE STATEMENT", 35, 35, paint);
    paint.setTextSize(19);
    c.drawText(
        android.text.TextUtils.ellipsize(
                title,
                new android.text.TextPaint(paint),
                521,
                android.text.TextUtils.TruncateAt.END)
            .toString(),
        35,
        67,
        paint);
    paint.setTextSize(11);
    c.drawText(
        android.text.TextUtils.ellipsize(
                scope,
                new android.text.TextPaint(paint),
                521,
                android.text.TextUtils.TruncateAt.END)
            .toString(),
        35,
        94,
        paint);
    for (int y = 150; y < 760 && rows.hasNext(); y += 30) {
      Map.Entry<String, String> row = rows.next();
      paint.setColor(0xffe1eae5);
      c.drawLine(35, y + 11, 560, y + 11, paint);
      paint.setColor(0xff173e35);
      paint.setTextSize(12);
      paint.setTextAlign(Paint.Align.LEFT);
      c.drawText(row.getKey(), 35, y, paint);
      paint.setTextAlign(Paint.Align.RIGHT);
      c.drawText(row.getValue(), 560, y, paint);
    }
    paint.setTextAlign(Paint.Align.LEFT);
    paint.setTextSize(10);
    c.drawText(
        "Operating estimates before refund adjustments. A dash indicates unavailable data.",
        35,
        788,
        paint);
    c.drawText("Private   /   Page " + count, 35, 809, paint);
  }
}
