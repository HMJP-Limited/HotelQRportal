package com.hotelqr.hotelview;

import static android.text.InputType.*;
import static com.hotelqr.hotelview.Data.*;

import android.widget.*;
import java.util.*;
import org.json.*;

final class Review extends Studio {
  Review(Home h) {
    super(h);
  }

  void board() {
    board(obj("window", "all", "risk", "all", "status", "all", "sort", "oldest"), 1);
  }

  void board(JSONObject q, int page) {
    String outlet = h.outlet;
    String path =
        "review/board?page=" + page + (outlet.isEmpty() ? "" : "&outletId=" + enc(outlet));
    for (String k : new String[] {"window", "risk", "status", "sort", "search"})
      if (q.has(k)) path += "&" + k + "=" + enc(q.optString(k));
    get(
        "Live service board",
        path,
        o -> {
          JSONObject s = o.optJSONObject("summary");
          note(
              "Hotel now · "
                  + s.optInt("current")
                  + " current · "
                  + s.optInt("older")
                  + " older · "
                  + s.optInt("breached")
                  + " overdue");
          note(
              h.insights.outletName(outlet, "") + " · " + format("time", o.opt("generatedAt"), ""));
          EditText term = edit("Order or destination", string(q, "search"));
          choice(
              "Window",
              new String[] {"current", "older", "all"},
              q.optString("window"),
              v -> set(q, "window", v));
          choice(
              "Timing",
              new String[] {"all", "attention", "breached"},
              q.optString("risk"),
              v -> set(q, "risk", v));
          choice(
              "Stage",
              new String[] {"all", "placed", "accepted", "preparing", "ready", "out_for_delivery"},
              q.optString("status"),
              v -> set(q, "status", v));
          choice(
              "Sort",
              new String[] {"newest", "oldest"},
              q.optString("sort"),
              v -> set(q, "sort", v));
          primary(
              "Apply filters",
              () -> {
                if (val(term).length() > 80) {
                  h.message("Enter up to 80 characters.");
                  return;
                }
                set(q, "search", val(term));
                board(q, 1);
              });
          head(o.optInt("total") + " matching orders");
          JSONArray a = array(o, "orders");
          for (int i = 0; i < a.length(); i++) {
            JSONObject r = a.optJSONObject(i);
            String location =
                r.optJSONObject("outlet").optJSONObject("nameI18n").optString("en", "");
            set(r, "orderId", r.optString("id"));
            row(
                r.optString("number") + " · " + words(r.optString("status")),
                location
                    + " · "
                    + words(r.optString("sla"))
                    + " · "
                    + r.optInt("ageSeconds") / 60
                    + " min",
                format("totalMinor", r.opt("totalMinor"), r.optString("currency")),
                () -> h.insights.detail(r, r.optString("currency")));
          }
          int n = o.optInt("page");
          if (n > 1) button("Previous", () -> board(q, n - 1));
          if (n < o.optInt("pageCount")) button("Next", () -> board(q, n + 1));
          button("Requests & breakfast", () -> h.insights.show("hospitality"));
        });
  }

  void close(String id) {
    get(
        "Cash closeout",
        "review/close/" + enc(id),
        o -> {
          String c = o.optString("currency"),
              title = o.optString("report") + " · " + o.optString("outlet"),
              scope = o.optString("date") + " · " + c + " · " + h.model.optString("zone");
          head(title);
          note(scope);
          Map<String, String> values = new LinkedHashMap<>();
          for (String k :
              "openingFloatMinor cashSalesMinor refundMinor movementNetMinor expectedClosingCashMinor countedMinor varianceMinor depositMinor unbankedMinor providerFeesMinor"
                  .split(" ")) {
            String value = format(k, o.opt(k), c);
            values.put(words(k), value);
            pair(h.body, words(k), value);
          }
          note(
              "Cash sales already include refunds. Unbanked cash is counted cash less recorded"
                  + " deposits. Fees are tracked separately from expenses.");
          for (String k : new String[] {"shifts", "movements", "cashOrders", "bank"}) {
            JSONArray rows = array(o, k);
            values.put(words(k), String.valueOf(rows.length()));
            if (rows.length() > 0) {
              head(words(k));
              h.insights.rows(h.body, rows, c, 0);
            }
            for (int i = 0; i < rows.length(); i++) {
              JSONObject r = rows.optJSONObject(i);
              for (String key :
                  "registerName number kind reference amountMinor signedAmountMinor collectedMinor totalMinor varianceMinor"
                      .split(" "))
                if (!r.isNull(key))
                  values.put(
                      words(k) + " " + (i + 1) + " · " + words(key), format(key, r.opt(key), c));
            }
          }
          if (h.executive.exports()) output(title, scope, values);
          if (h.allowed() && !h.hide && !o.isNull("closedAt"))
            button("Record deposit or fee", () -> entry(id, c, scope, title));
        });
  }

  void output(String title, String scope, Map<String, String> values) {
    for (boolean print : new boolean[] {false, true})
      button(
          print ? "Print PDF" : "Save PDF",
          () -> {
            if (!h.executive.exports() || h.offline) return;
            try {
              byte[] bytes = Executive.pdf(title, scope, values);
              if (print) h.files.printBytes("Hotel View.pdf", bytes);
              else {
                h.export = bytes;
                h.exportName = "Hotel-View-" + h.model.optString("to") + ".pdf";
                h.saveFile();
              }
            } catch (Exception ex) {
              h.message("Could not prepare this PDF on this device.");
            }
          });
  }

  void entry(String id, String c, String scope, String title) {
    begin("Bank record");
    head(title);
    note(scope);
    note(
        "This permanent reference does not transfer money or post an expense. Use the actual bank"
            + " or provider statement.");
    String[] kind = {"deposit"};
    choice("Type", new String[] {"deposit", "fee"}, kind[0], v -> kind[0] = v);
    EditText amount = edit("Amount · " + c, "", TYPE_CLASS_NUMBER | TYPE_NUMBER_FLAG_DECIMAL);
    EditText ref = edit("Reference · 4–100 characters", "");
    EditText code =
        edit("Authenticator code", "", TYPE_CLASS_NUMBER | TYPE_NUMBER_VARIATION_PASSWORD);
    primary(
        "Confirm record",
        () -> {
          if (h.loading || !h.allowed() || h.hide) return;
          long n;
          try {
            n = new java.math.BigDecimal(val(amount)).movePointRight(2).longValueExact();
          } catch (Exception e) {
            h.message("Enter an amount with up to two decimal places.");
            return;
          }
          if (n <= 0
              || n > 99999999999L
              || val(ref).length() < 4
              || val(ref).length() > 100
              || val(code).length() != 6) {
            h.message("Check the amount, reference and code.");
            return;
          }
          String path = h.hotel + "/review/close/" + id, token = h.token;
          JSONObject body =
              obj("code", val(code), "amountMinor", n, "reference", val(ref), "kind", kind[0]);
          code.setText("");
          h.run(() -> ask(path, token, body, true), result -> close(id), null);
        });
  }

  void find() {
    begin("Find a report or order");
    EditText keyword = edit("Search insights, actions or active orders", "");
    LinearLayout list = h.stack(h.body);
    Runnable render =
        () -> {
          list.removeAllViews();
          String term = val(keyword).toLowerCase(Locale.ROOT);
          h.row(
              list,
              "Search live orders",
              term,
              "",
              () ->
                  board(
                      obj(
                          "window",
                          "all",
                          "risk",
                          "all",
                          "sort",
                          "oldest",
                          "status",
                          "all",
                          "search",
                          val(keyword)),
                      1));
          if (h.executive.exports())
            h.row(
                list,
                "Report library",
                term,
                "",
                () -> h.centre.library(h.centre.url(obj("search", val(keyword))), ""));
          for (String[] item : Insights.pages)
            if ((item[1] + " " + item[2]).toLowerCase(Locale.ROOT).contains(term))
              h.row(list, item[1], item[2], "", () -> h.insights.show(item[0]));
        };
    keyword.addTextChangedListener(
        new android.text.TextWatcher() {
          public void beforeTextChanged(CharSequence s, int a, int b, int c) {}

          public void onTextChanged(CharSequence s, int a, int b, int c) {}

          public void afterTextChanged(android.text.Editable e) {
            render.run();
          }
        });
    render.run();
  }

  static final String[][] kpis = {
    {"sales", "Completed sales", "sales"},
    {"collected", "Collected", "collections"},
    {"outstanding", "Unpaid now", "outstanding"},
    {"refund", "Refunds", "collections"},
    {"cancelled", "Cancellations", "cancelled"},
    {"openServices", "Open requests", "services"}
  };

  void ranking(JSONObject data, String code) {
    JSONArray outlets = array(data, "outlets");
    Map<String, Long> sales = new LinkedHashMap<>();
    for (int i = 0; i < outlets.length(); i++) {
      JSONObject r = outlets.optJSONObject(i);
      sales.merge(string(r, "propertyName"), r.optLong("completedOrderValueMinor"), Long::sum);
    }
    if (sales.isEmpty() || h.hide) return;
    head("Property ranking");
    note("Completed order value · UTC · " + code + " · names grouped across outlets");
    List<String> order = new ArrayList<>(sales.keySet());
    order.sort((a, b) -> Long.compare(sales.get(b), sales.get(a)));
    for (String name : order) {
      expand(
          name,
          "By outlet",
          format("salesMinor", sales.get(name), code),
          panel -> {
            for (int i = 0; i < outlets.length(); i++) {
              JSONObject r = outlets.optJSONObject(i);
              if (name.equals(string(r, "propertyName")))
                h.row(
                    panel,
                    string(r, "name"),
                    r.optInt("completedOrders") + " completed",
                    format("salesMinor", r.opt("completedOrderValueMinor"), code),
                    () -> h.insights.detail(r, code));
            }
          });
    }
  }

  void favourites() {
    for (String k : h.data.pref.getString(pref("metrics"), "").split(","))
      for (String[] def : kpis)
        if (def[0].equals(k))
          row(
              def[1],
              k.equals("openServices") ? "Live" : "",
              k.equals("cancelled") || k.equals("openServices")
                  ? h.model.optString(k)
                  : h.amount(k),
              () -> h.list(def[2]));
    for (String[] page : Insights.pages)
      if (h.data.pref.getBoolean(pref("pin." + page[0]), false))
        row(page[1], "Pinned insight", "", () -> h.insights.show(page[0]));
  }

  void arrange(List<String> items) {
    begin("Arrange key figures");
    note("Tap a figure to move it to the top. Tap the first one to remove it.");
    for (String[] def : kpis) {
      String k = def[0];
      int index = items.indexOf(k);
      row(
          def[1],
          index < 0 ? "Add to dashboard" : index == 0 ? "Remove" : "Move to first",
          index < 0 ? "+" : "" + (index + 1),
          () -> {
            items.remove(k);
            if (index != 0) items.add(0, k);
            arrange(items);
          });
    }
    primary(
        "Save arrangement",
        () -> {
          h.data.pref.edit().putString(pref("metrics"), String.join(",", items)).apply();
          h.open(0);
        });
  }

  void customise() {
    List<String> list =
        new ArrayList<>(Arrays.asList(h.data.pref.getString(pref("metrics"), "").split(",")));
    list.remove("");
    arrange(list);
  }
}
