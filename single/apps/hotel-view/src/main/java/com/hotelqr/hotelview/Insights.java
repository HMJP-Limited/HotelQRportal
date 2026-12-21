package com.hotelqr.hotelview;

import static android.text.InputType.*;
import static com.hotelqr.hotelview.Data.*;

import android.view.*;
import android.widget.*;
import java.time.*;
import java.time.temporal.ChronoUnit;
import java.util.*;
import org.json.*;

final class Insights extends Studio {
  Insights(Home h) {
    super(h);
  }

  static final String[][] pages = {
    {"performance", "Profit & cash flow", "Costs, prior year and sales reconciliation"},
    {"finance", "Financial statement", "QR Admin · UTC days and selected currency"},
    {"portfolio", "Property portfolio", "Combined authorised hotels · UTC"},
    {"cash", "Cash control", "Business days, cashiers and offline POS"},
    {"treasury", "Settlement review", "Statement matching, payouts and ageing"},
    {"expenses", "Spending", "Suppliers and recurring expenses"},
    {"refunds", "Refunds", "Refund balances on period captures"},
    {"tax", "VAT & service charges", "Rates, waivers and individual bills"},
    {"categories", "Category performance", "Category → product → bill"},
    {"products", "Product intelligence", "Fast, slow and unsold items"},
    {"inventory", "Stock control", "Valuation, depletion and movement history"},
    {"destinations", "Room and table sales", "Completed orders by destination"},
    {"guest", "Guest experience", "Conversion, ratings and demand"},
    {"shift", "Shift report", "Selected outlet · last day of period"},
    {"people", "Staff performance", "Assisted orders, exceptions and shifts"},
    {"health", "System health", "POS, messaging, kitchen, PMS and invoicing"},
    {"trends", "Trading patterns", "Comparison, demand by hour and outlook"},
    {"exceptions", "Revenue exceptions", "Cancellations, waivers, edits and voids"},
    {"variance", "Cashier variances", "Drawer differences and accountability"},
    {"evidence", "Payment evidence", "Manual confirmations, unmatched transactions and postings"},
    {"operations", "Service performance", "Staff, preparation and shift handover"},
    {"accountability", "Audit explorer", "Staff, actions and change history"},
    {"hospitality", "Requests & breakfast", "Service teams, charges, escalation and room register"},
    {"scores", "Staff scorecards", "Order entry, handoff times and interventions"},
    {"supply", "Stock reconciliation", "Opening and closing units, stockouts and supplier spend"},
    {"prices", "Price history", "Outlet price and availability changes"},
    {"largeBills", "High-value orders", "Orders meeting the hotel alert threshold"}
  };

  void menu() {
    String currency = h.model.optString("currency");
    String saved = h.data.pref.getString(pref("currency"), currency);
    row("Find a report or order", "Search across the hotel workspace", "", h.reviewTools::find);
    row("Live service board", "Search by stage, timing and outlet", "", h.reviewTools::board);
    row("Manager follow-ups", "Assign and track outlet actions", "", h.executive::actions);
    head("Business insights");
    note(
        "Financial statements use "
            + saved
            + ". Other figures use "
            + currency
            + " and the hotel clock unless labelled otherwise.");
    boolean wide = h.getResources().getConfiguration().screenWidthDp >= 680;
    LinearLayout pair = null;
    for (int i = 0; i < pages.length; i++) {
      if (i == 3) head("Cash & reconciliation");
      if (i == 8) head("Products & demand");
      if (i == 22) head("Investigation");
      if (i == 16) head("Executive review");
      if (i == 12) head("People & operations");
      String[] option = pages[i];
      String caption = Language.insight(h, option[0], option[1]);
      if (!wide) row(caption, option[2], "", () -> show(option[0]));
      else {
        if (pair == null || i == 3 || i == 8 || i == 12 || i == 16 || i == 22)
          pair = h.line(h.body);
        else h.space(pair, 12);
        LinearLayout card = h.box(false);
        h.grow(pair, card);
        h.row(card, caption, option[2], "", () -> show(option[0]));
        if (pair.getChildCount() > 1) pair = null;
      }
    }
    button("Dashboard preferences", this::customise);
    button("Arrange key figures", h.reviewTools::customise);
  }

  void show(String type) {
    load(type, "", 1);
  }

  void load(String type, String extra, int page) {
    String[] option =
        Arrays.stream(pages)
            .filter(o -> type.equals(o[0]))
            .findFirst()
            .orElse(
                new String[] {
                  type,
                  type.equals("timeline") ? "Transaction timeline" : "Product bills",
                  "Completed orders"
                });
    boolean statement = type.equals("finance") || type.equals("portfolio");
    String currency = h.model.optString("currency"),
        from = h.model.optString("from"),
        to = h.model.optString("to");
    String code = statement ? h.data.pref.getString(pref("currency"), currency) : currency;
    boolean all = type.equals("portfolio") || type.equals("inventory");
    if (type.equals("shift") && h.outlet.isEmpty() && extra.isEmpty()) {
      JSONArray outlets = array(h.model, "outletNames");
      String[] names = new String[outlets.length()];
      for (int i = 0; i < names.length; i++) names[i] = outlets.optJSONObject(i).optString("name");
      h.choose(
          "Choose outlet",
          names,
          i -> load(type, "&outlet=" + outlets.optJSONObject(i).optString("id"), 1));
      return;
    }
    String path =
        "insights/"
            + type
            + "?from="
            + from
            + "&to="
            + to
            + "&page="
            + page
            + extra
            + (statement ? "&currency=" + code : "")
            + (!all && !h.outlet.isEmpty() ? "&outlet=" + h.outlet : "");
    get(
        Language.insight(h, option[0], option[1]),
        path,
        o -> {
          note(
              (type.equals("shift") ? to : from + " – " + to)
                  + " · "
                  + (statement ? "UTC" : h.model.optString("zone"))
                  + " · "
                  + code
                  + " · "
                  + (type.equals("portfolio")
                      ? "All enabled hotels"
                      : type.equals("inventory")
                          ? "Entire property"
                          : outletName(h.outlet, extra)));
          if (extra.isEmpty()) {
            String pin = pref("pin." + type);
            CheckBox favourite = check("Pin to dashboard", h.data.pref.getBoolean(pin, false));
            favourite.setOnCheckedChangeListener(
                (v, enabled) -> h.data.pref.edit().putBoolean(pin, enabled).apply());
          }
          if (type.equals("performance"))
            note(
                "Finance uses delivered sales less VAT, service and tips. Manager sales use order"
                    + " date less refunds. Bank fees follow the business date and are separate from"
                    + " expenses.");
          if (type.equals("cash"))
            note("Choose a business day to open the interim X or final Z report.");
          if (type.equals("hospitality"))
            note("Select all outlets for breakfast entries without a linked order.");
          if (type.equals("supply"))
            note(
                "Units reconstructed from stock movements. Stockouts count transitions from"
                    + " available to zero or below, including reservations.");
          if (type.equals("prices"))
            note(
                "Recorded catalogue changes only. A blank price can mean a return to the shared"
                    + " price.");
          if (type.equals("largeBills"))
            note(
                "Alert threshold · "
                    + (h.model.optJSONObject("opts").optLong("highBill") == 0
                        ? "Off"
                        : h.money(h.model.optJSONObject("opts").optLong("highBill") * 100)));
          if (type.equals("tax"))
            note(
                "Unpaid bills show the full tax and charge alongside the outstanding bill balance."
                    + " Partial payments are not allocated to individual charges.");
          if (type.equals("trends"))
            note(
                "Outlook shows the low and high observed on comparable weekdays. Limited history"
                    + " means fewer than six samples.");
          if (statement) {
            JSONArray a = array(o, "availableCurrencies");
            if (a.length() > 0) {
              String[] choices = new String[a.length()];
              for (int i = 0; i < a.length(); i++) choices[i] = a.optString(i);
              choice(
                  "Currency",
                  choices,
                  code,
                  v -> {
                    h.data.pref.edit().putString(pref("currency"), v).apply();
                    show(type);
                  });
            }
            note(
                "Completion and payment dates can differ. Budgets cover their full defined"
                    + " periods.");
          }
          if (type.equals("performance")) {
            note(
                "Estimates exclude recorded VAT, tips and service charges. Operating estimates"
                    + " subtract approved expenses. Check unrecorded costs, purchasing overlap and"
                    + " refunds before relying on them.");
            if (o.optJSONObject("profitability").isNull("grossProfitMinor"))
              warn("Profit withheld. No costed sales or some costs are incomplete.");
          }
          if (type.equals("cash"))
            warn(
                "Only received batches are visible. Unsynced terminals can still have unposted"
                    + " transactions.");
          if (type.equals("health"))
            note(
                "Device last contact covers the property. It does not confirm that every sale has"
                    + " synced.");
          if (type.equals("inventory"))
            note(
                "Current cost × on hand. Cover uses fulfilled sales only. Non-sale removals are"
                    + " listed separately.");
          if (type.equals("people"))
            note(
                "Orders are attributed to the staff member who entered them, by placement date."
                    + " Compare like shifts and responsibilities.");
          if (type.equals("treasury"))
            note(
                "Outstanding balances are current. Statement entries and payouts follow the date"
                    + " range.");
          if (type.equals("guest") || type.equals("shift"))
            note(
                "Staff analytics use placed orders. Completed sales on Home use the delivery"
                    + " date.");
          if (type.equals("products")) {
            productList(o, code);
            return;
          }
          if (type.equals("accountability")) button("Find audit events", h.executive::audit);
          if (type.equals("trends")) h.executive.trends(o, code);
          if (type.equals("tax")) h.executive.charges(o);
          if (type.equals("inventory")) h.executive.stock(o);
          if (type.equals("exceptions")) {
            button("Investigate staff changes", h.executive::audit);
            button("Payment evidence", () -> show("evidence"));
            button("Cashier variances", () -> show("variance"));
          }
          if (type.equals("exceptions") && h.allowed())
            button("Assign a follow-up", h.executive::actions);
          if (type.equals("portfolio")) h.reviewTools.ranking(o, code);
          render(o, code, type);
          if (page > 1) button("Previous page", () -> load(type, extra, page - 1));
          boolean next = more(type, o, page);
          if (next) button("Next page", () -> load(type, extra, page + 1));
          if (h.model.optJSONObject("opts").optBoolean("exports") && !h.hide) {
            button("Export this view as CSV", () -> h.files.csv(type, o));
            if (page > 1 || next) button("Export all pages", () -> exportAll(type, path, page));
          }
        });
  }

  String outletName(String selected, String extra) {
    JSONArray a = array(h.model, "outletNames");
    for (int i = 0; i < a.length(); i++) {
      JSONObject o = a.optJSONObject(i);
      if (selected.equals(o.optString("id")) || extra.equals("&outlet=" + o.optString("id")))
        return o.optString("name");
    }
    return selected.isEmpty()
        ? "All outlets"
        : selected.matches("[0-9a-fA-F-]{36}") ? "Unknown outlet" : selected;
  }

  void productList(JSONObject o, String code) {
    JSONArray a = array(o, "products");
    EditText search = edit("Product or SKU", "");
    String[] sort = {
      "Highest sales", "Lowest units sold", "No sales", "Missing costs", "Highest contribution"
    };
    Set<String> groups = new LinkedHashSet<>();
    groups.add("All menus");
    for (int i = 0; i < a.length(); i++) groups.add(words(a.optJSONObject(i).optString("menu")));
    String[] menu = {"All menus"};
    JSONObject output = new JSONObject();
    LinearLayout result = h.stack(h.body);
    final int[] mode = {0};
    Runnable refresh =
        () -> {
          result.removeAllViews();
          List<JSONObject> items = new ArrayList<>();
          for (int i = 0; i < a.length(); i++) {
            JSONObject r = a.optJSONObject(i);
            if (!menu[0].equals("All menus") && !words(r.optString("menu")).equals(menu[0]))
              continue;
            if (!(r.optString("product") + " " + r.optString("sku"))
                .toLowerCase(Locale.ROOT)
                .contains(val(search).toLowerCase(Locale.ROOT))) continue;
            if (mode[0] == 2 && r.optInt("sold") > 0
                || mode[0] == 3 && r.optInt("missingCosts") == 0) continue;
            items.add(r);
          }
          if (mode[0] == 4) {
            items.removeIf(
                r ->
                    r.isNull("priceLessCostMinor")
                        || r.optInt("missingCosts") > 0
                        || r.optInt("sold") == 0);
            items.sort(
                Comparator.comparingLong((JSONObject r) -> r.optLong("priceLessCostMinor"))
                    .reversed());
          }
          if (mode[0] == 1) items.sort(Comparator.comparingInt(r -> r.optInt("sold")));
          h.label(result, items.size() + " products", 13, h.muted, true);
          JSONArray filtered = new JSONArray(items);
          set(output, "products", filtered);
          rows(result, filtered, code, 0);
        };
    choice(
        "Menu",
        groups.toArray(new String[0]),
        menu[0],
        v -> {
          menu[0] = v;
          refresh.run();
        });
    choice(
        "Rank",
        sort,
        sort[0],
        v -> {
          mode[0] = Arrays.asList(sort).indexOf(v);
          refresh.run();
        });
    button("Apply search", refresh);
    if (h.model.optJSONObject("opts").optBoolean("exports") && !h.hide)
      button("Export catalogue performance", () -> h.files.csv("products", output));
    h.body.removeView(result);
    h.body.addView(result);
    refresh.run();
  }

  void render(JSONObject o, String code, String type) {
    boolean statement = o.has("totals") && o.has("generatedAt");
    if (!statement) metric(o, code);
    else if (o.optJSONObject("totals") != null) {
      head("Totals");
      metric(o.optJSONObject("totals"), code);
    }
    for (Iterator<String> keys = o.keys(); keys.hasNext(); ) {
      String k = keys.next();
      if (statement && k.equals("totals")) continue;
      JSONObject group = o.optJSONObject(k);
      JSONArray list = o.optJSONArray(k);
      if (group != null) {
        head(words(k));
        render(group, code, type);
      }
      if (list == null || k.equals("availableCurrencies")) continue;
      head(words(k) + "  ·  " + list.length());
      if (list.length() == 0) {
        note("No records for this selection.");
        continue;
      }
      if (type.equals("trends") && k.equals("hourly")) continue;
      if (k.equals("daily")
          || k.equals("outlets")
          || k.equals("comparison")
          || k.equals("paymentMethods")) chart(list, code, k.equals("paymentMethods"));
      if (k.equals("stocks")) {
        long total = 0;
        int unknown = 0;
        for (int i = 0; i < list.length(); i++) {
          JSONObject stock = list.optJSONObject(i);
          if (stock.isNull("valueMinor")) unknown++;
          else total += stock.optLong("valueMinor");
        }
        row(
            "Known stock value",
            unknown + " balances without cost",
            format("valueMinor", total, code),
            null);
      }
      rows(h.body, list, code, 0);
    }
    if (statement) {
      head("Statement details");
      metric(o, code);
    }
  }

  void chart(JSONArray rows, String code, boolean donut) {
    if (h.hide) return;
    List<JSONObject> data = new ArrayList<>();
    for (int i = 0; i < rows.length(); i++)
      if (rows.optJSONObject(i) != null) data.add(rows.optJSONObject(i));
    if (data.isEmpty()) return;
    String key = "";
    for (String k :
        new String[] {
          "completedOrderValueMinor",
          "salesMinor",
          "revenueMinor",
          "netRevenueMinor",
          "capturedMinor",
          "amountMinor",
          "orders",
          "count"
        })
      if (data.get(0).has(k)) {
        key = k;
        break;
      }
    if (key.isEmpty()) return;
    String metric = key;
    double[] values = data.stream().mapToDouble(v -> v.optDouble(metric, 0)).toArray();
    if (Arrays.stream(values).max().orElse(0) <= 0) return;
    TextView hint = h.label(h.body, words(key) + " · Tap chart to inspect", 13, h.muted, true);
    hint.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
    h.body.addView(
        new Breakdown(
            h,
            values,
            donut,
            i -> {
              JSONObject v = data.get(i);
              hint.setText(name(v) + "   " + format(metric, v.opt(metric), code));
            }),
        -1,
        h.dp(135));
  }

  String name(JSONObject r) {
    for (String k :
        "name number action staff cashier day label itemName product category supplier destination period provider date method outlet register event channel title reference kind source hour platform room type task"
            .split(" "))
      if (!string(r, k).isEmpty() && !(r.opt(k) instanceof JSONObject))
        return k.equals("outlet") ? outletName(r.optString(k), "") : r.optString(k);
    return r.optJSONObject("order") != null
        ? r.optJSONObject("order").optString("number")
        : "Record";
  }

  void rows(LinearLayout parent, JSONArray list, String currency, int start) {
    for (int i = start; i < Math.min(start + 25, list.length()); i++) {
      JSONObject r = list.optJSONObject(i);
      if (r == null) continue;
      String title = name(r);
      String amount = "";
      for (Iterator<String> it = r.keys(); it.hasNext(); ) {
        String key = it.next();
        if (key.endsWith("Minor") && !r.isNull(key)) {
          amount = format(key, r.opt(key), currency);
          break;
        }
      }
      String detail = string(r, "status");
      if (r.has("propertyName")) detail = string(r, "propertyName");
      if (r.has("sold"))
        detail =
            r.optInt("sold")
                + " sold · "
                + (r.optInt("missingCosts") > 0 ? "Cost incomplete" : string(r, "sku"));
      if (r.has("day") && r.has("paymentMethod"))
        detail = string(r, "category") + " · " + string(r, "supplier");
      if (r.has("salesMinor") && r.has("orders")) detail = r.optInt("orders") + " orders";
      if (r.has("estimatedDaysLeft"))
        detail =
            r.isNull("estimatedDaysLeft")
                ? "No recorded sales"
                : r.optString("estimatedDaysLeft") + " days of cover";
      if (r.has("samples"))
        detail =
            r.isNull("estimateMinor")
                ? "Insufficient history"
                : r.optString("samples") + " comparable days";
      if (r.has("createdAt"))
        detail = format("date", r.opt("createdAt"), currency) + " · " + string(r, "staff");
      if (r.has("task")) detail = string(r, "task") + " · " + r.optInt("orders") + " orders";
      if (r.has("room")) detail = "Room " + string(r, "room") + " · " + detail;
      if (r.has("businessDayId")) detail = string(r, "outlet") + " · " + detail;
      if (r.has("stockOuts"))
        detail = string(r, "location") + " · " + r.optInt("stockOuts") + " stockouts";
      if (r.has("match")) detail = r.optString("match");
      if (r.has("varianceMinor"))
        detail += " · Variance " + format("varianceMinor", r.opt("varianceMinor"), currency);
      h.row(parent, title, detail, amount, () -> detail(r, currency));
    }
    if (start + 25 < list.length()) {
      TextView more = h.button(parent, "Show more", false, () -> {});
      h.tap(
          more,
          () -> {
            parent.removeView(more);
            rows(parent, list, currency, start + 25);
          });
    }
  }

  void detail(JSONObject r, String code) {
    LinearLayout layout = h.box(false);
    h.pad(layout, 18, 10);
    for (Iterator<String> it = r.keys(); it.hasNext(); ) {
      String k = it.next();
      if (k.endsWith("Id") || k.equals("id") || k.equals("order")) continue;
      Object v = r.opt(k);
      if (v instanceof JSONObject) {
        JSONObject nested = (JSONObject) v;
        for (Iterator<String> j = nested.keys(); j.hasNext(); ) {
          String field = j.next();
          pair(layout, words(field), format(field, nested.opt(field), code));
        }
      } else
        pair(
            layout,
            words(k),
            k.equals("outlet") ? outletName(string(r, k), "") : format(k, v, code));
    }
    if (r.has("spentMinor")
        && r.has("propertyName")
        && r.has("id")
        && string(r, "propertyName").equals(string(h.model, "name"))) {
      h.button(
          layout,
          "Approved expenses for this budget",
          true,
          () -> {
            h.current.dismiss();
            get(
                "Budget ledger",
                "insights/budget?from="
                    + h.model.optString("from")
                    + "&to="
                    + h.model.optString("to")
                    + "&budget="
                    + string(r, "id")
                    + "&currency="
                    + code,
                o -> budget(o, r, code, 1));
          });
    }
    if (r.has("amountMinor") && r.optLong("amountMinor") > 0 && r.has("spentMinor"))
      pair(
          layout,
          "Budget used",
          format("usageRate", r.optDouble("spentMinor") / r.optLong("amountMinor"), code));
    String id =
        r.optJSONObject("order") != null
            ? r.optJSONObject("order").optString("id")
            : string(r, "orderId");
    if (!id.isEmpty())
      h.button(
          layout,
          "Open bill",
          true,
          () -> {
            h.current.dismiss();
            bill(id);
          });
    if (!id.isEmpty())
      h.button(
          layout,
          "Transaction timeline",
          false,
          () -> {
            h.current.dismiss();
            load("timeline", "&bill=" + enc(id), 1);
          });
    if (r.has("businessDayId"))
      h.button(
          layout,
          "Open X / Z closeout",
          true,
          () -> {
            h.current.dismiss();
            h.reviewTools.close(string(r, "businessDayId"));
          });
    if (r.has("productId"))
      h.button(
          layout,
          "View bills",
          true,
          () -> {
            h.current.dismiss();
            load("lines", "&product=" + r.optString("productId"), 1);
          });
    else if (r.has("category") && !r.has("spentMinor") && !r.has("paymentMethod"))
      h.button(
          layout,
          "View products",
          true,
          () -> {
            h.current.dismiss();
            load("products", "&category=" + enc(r.optString("category")), 1);
          });
    ScrollView scroll = new ScrollView(h);
    scroll.addView(layout);
    h.current =
        h.dialogBuilder().setTitle(name(r)).setView(scroll).setNegativeButton("Close", null).show();
    h.current.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
  }

  boolean visible(String key) {
    return h.data.pref.getBoolean(pref(key), true);
  }

  void customise() {
    begin("Dashboard preferences");
    CheckBox health = check("Operational checks", visible("health")),
        quick = check("Quick actions", visible("quick")),
        trend = check("Sales chart", visible("trend")),
        target = check("Sales target and outlook", visible("target")),
        glance = check("At a glance", visible("glance"));
    EditText daily =
        edit(
            "Daily sales target · " + h.model.optString("currency"),
            h.data.pref.getString(pref("goal"), ""),
            TYPE_CLASS_NUMBER | TYPE_NUMBER_FLAG_DECIMAL);
    note("Saved on this phone for this property. Leave the target blank to turn it off.");
    primary(
        "Save dashboard",
        () -> {
          try {
            if (!val(daily).isEmpty()
                && (new java.math.BigDecimal(val(daily)).movePointRight(2).longValueExact() < 0
                    || val(daily).length() > 12)) throw new IllegalArgumentException();
          } catch (Exception e) {
            h.message("Enter a positive amount with up to two decimals.");
            return;
          }
          h.data
              .pref
              .edit()
              .putBoolean(pref("health"), health.isChecked())
              .putBoolean(pref("quick"), quick.isChecked())
              .putBoolean(pref("trend"), trend.isChecked())
              .putBoolean(pref("target"), target.isChecked())
              .putBoolean(pref("glance"), glance.isChecked())
              .putString(pref("goal"), val(daily))
              .apply();
          h.open(0);
        });
  }

  void target() {
    if (!visible("target") || h.hide || !h.outlet.isEmpty()) return;
    String value = h.data.pref.getString(pref("goal"), "");
    LocalDate start = LocalDate.parse(h.model.optString("from")),
        end = LocalDate.parse(h.model.optString("to"));
    long days = ChronoUnit.DAYS.between(start, end) + 1, sales = h.model.optLong("sales");
    if (!value.isEmpty()) {
      long goal = new java.math.BigDecimal(value).movePointRight(2).longValue() * days;
      if (goal > 0)
        row(
            "Sales target · " + Math.round(100.0 * sales / goal) + "%",
            h.money(sales) + " of " + h.money(goal),
            "",
            this::customise);
    }
    if (days >= 7)
      row(
          "Next 7 days",
          "Estimate at selected daily average",
          h.money(Math.round(sales * 7.0 / days)),
          () -> show("performance"));
  }

  void budget(JSONObject data, JSONObject budget, String currency, int page) {
    note(
        string(budget, "propertyName")
            + " · "
            + (string(budget, "outletName").isEmpty()
                ? "All outlets"
                : string(budget, "outletName"))
            + " · "
            + currency
            + " · Full budget dates");
    render(data, currency, "budget");
    String path =
        "insights/budget?from="
            + h.model.optString("from")
            + "&to="
            + h.model.optString("to")
            + "&budget="
            + string(budget, "id")
            + "&currency="
            + currency
            + "&page=";
    if (page > 1)
      button(
          "Previous page",
          () ->
              get("Budget ledger", path + (page - 1), o -> budget(o, budget, currency, page - 1)));
    if (more("budget", data, page))
      button(
          "Next page",
          () ->
              get("Budget ledger", path + (page + 1), o -> budget(o, budget, currency, page + 1)));
    if (h.executive.exports())
      button("Export budget ledger", () -> exportAll("budget", path + page, page));
  }

  static String pagesFor(String type) {
    switch (type) {
      case "people":
        return "shifts";
      case "scores":
        return "staff interventions";
      case "hospitality":
        return "services breakfast";
      case "largeBills":
        return "orders";
      case "prices":
        return "changes";
      case "supply":
        return "suppliers balancesByLocation";
      case "tax":
        return "details unpaidBills";
      case "cash":
        return "businessDays offlineBatchesNGN";
      case "treasury":
        return "outstandingNow statement payouts";
      case "health":
        return "devices";
      case "inventory":
        return "movements nonSaleRemovals";
      case "expenses":
        return "recurring ledger";
      case "budget":
        return "ledger";
      case "lines":
        return "bills";
      case "destinations":
        return "sales";
      case "refunds":
        return "refunds";
      case "exceptions":
        return "changes cancelled";
      case "evidence":
        return "verification unmatched postings";
      case "accountability":
        return "events";
      case "operations":
        return "handover";
      default:
        return "";
    }
  }

  static boolean more(String type, JSONObject result, int page) {
    JSONObject budgets = result.optJSONObject("budgets");
    if (budgets != null) return page < budgets.optInt("pageCount");
    for (String key : pagesFor(type).split(" "))
      if (array(result, key).length() >= 100) return true;
    return false;
  }

  void exportAll(String type, String path, int page) {
    if (h.loading) return;
    String token = h.token, root = h.hotel + "/" + path;
    h.run(
        () -> {
          JSONObject all = null;
          int n = 0, length = 0;
          while (true) {
            if (++n > 100) throw new java.io.IOException("Choose a smaller date range for export.");
            JSONObject part = ask(root.replace("&page=" + page, "&page=" + n), token, null, true);
            length += part.toString().length();
            if (length > 4000000)
              throw new java.io.IOException("Choose a smaller date range for export.");
            if (all == null) all = part;
            else {
              boolean budget = part.has("budgets");
              JSONObject target = budget ? all.getJSONObject("budgets") : all,
                  source = budget ? part.getJSONObject("budgets") : part;
              String keys =
                  budget ? "items" : pagesFor(type) + (type.equals("cash") ? " cashiers" : "");
              for (String key : keys.split(" ")) {
                JSONArray entries = source.getJSONArray(key), dest = target.getJSONArray(key);
                for (int i = 0; i < entries.length(); i++) dest.put(entries.get(i));
              }
            }
            if (!more(type, part, n)) return all;
          }
        },
        result -> {
          if (type.equals("inventory")) h.executive.stock(result);
          h.files.csv(type, result);
        },
        null);
  }
}
