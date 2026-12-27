package com.hotelqr.sku;

import static com.hotelqr.sku.Main.*;
import static com.hotelqr.sku.Matrix.moneyText;
import static com.hotelqr.sku.Pricing.*;

import android.widget.*;
import java.util.*;
import org.json.*;

/**
 * Inventory approval and supplier workflows. Physical counts remain proposals until a second
 * administrator confirms.
 */
final class Inventory {
  final Main a;
  final Pricing form;
  final List<JSONObject> entries, suppliers = new ArrayList<>();
  final String currency;

  Inventory(Main app) {
    a = app;
    form = new Pricing(a);
    currency = val(a.model, "currency");
    JSONObject config = a.model.optJSONObject("studio");
    entries = config == null ? new ArrayList<>() : rows(config, "operations");
    entries.sort(Comparator.comparing((JSONObject o) -> val(o, "updated")).reversed());
    for (JSONObject e : entries) if (kind(e).equals("supplier")) suppliers.add(e);
  }

  static JSONObject data(JSONObject e) {
    return e.optJSONObject("payload");
  }

  static String kind(JSONObject e) {
    return val(data(e), "kind");
  }

  String label(String k) {
    JSONObject p = a.product(k);
    if (p != null) return name(p);
    for (JSONObject supplier : suppliers) if (id(supplier).equals(k)) return name(data(supplier));
    for (String type : new String[] {"people", "outlets"})
      for (JSONObject entry : rows(a.model, type)) if (k.equals(id(entry))) return name(entry);
    return k;
  }

  JSONObject profile(String key) {
    for (JSONObject e : entries)
      if (kind(e).equals("profile") && key.equals(val(data(e), "item"))) return data(e);
    return obj();
  }

  void send(JSONObject request) {
    form.save(
        obj("action", "operation", "request", request), "Recorded", v -> new Inventory(a).show());
  }

  void show() {
    a.page("Inventory", a::home, Main.Tab.QUEUE);
    if (a.access.optBoolean("stock"))
      tile(
          "Store & Inventory",
          "Transfers, production, approvals and stock cards",
          () -> new Stores(a).load(this::show));
    a.primary("Scan to receive, count or transfer", () -> a.scan(null, "stock", this::show));
    a.secondary("Offline queue · " + a.pending().length(), a::queue);
    if (!a.access.optBoolean("admin")) return;
    int pending = 0;
    for (JSONObject e : entries)
      if (Arrays.asList("pending", "scheduled", "conflict").contains(val(e, "state"))) pending++;
    a.section("Stock control");
    tile(
        "Activity · " + pending + " for review",
        "Approvals, purchases, schedules and conflicts",
        this::activity);
    tile(
        "Stock value & batches",
        "On-hand value, lots and expiry dates",
        () -> new Purchasing(this).valuation());
    tile(
        "Report stock loss",
        "Record damage, spoilage and supplier returns",
        () -> selectProduct(p -> new Purchasing(this).loss(p)));
    tile("Stocktake", "Scan multiple packs and reconcile variances", this::count);
    tile(
        "Suppliers & purchasing", "Contacts, orders, goods received and batches", this::purchasing);
    tile("Replenishment & expiry", "Minimum quantities and approaching dates", this::alerts);
    tile("Sales & margins", "Last 30 days · by outlet and product", this::sales);
    a.secondary("Refresh inventory", () -> form.reload(() -> new Inventory(a).show()));
  }

  void tile(String title, String description, Runnable click) {
    a.tile(a.body, "stock", title, description, INK, MINT, click);
  }

  void purchasing() {
    a.page("Suppliers & purchasing", this::show);
    a.primary("Create purchase order", () -> selectProduct(this::purchase));
    a.secondary("Multi-item purchase", () -> new Purchasing(this).create());
    a.secondary("Orders & deliveries", this::activity);
    a.section("Add supplier");
    EditText title = form.field("Supplier name", "Supplier name", "", 1, 120),
        details = form.field("Contact", "Telephone or email", "", 1, 120);
    form.reviewButton(
        "Save supplier",
        () -> send(obj("kind", "supplier", "name", required(title), "contact", required(details))),
        this::show);
    for (JSONObject s : suppliers)
      tile(name(data(s)), val(data(s), "contact"), () -> new Purchasing(this).supplier(s));
    EditGuard.watch(a, "supplier-add");
  }

  void selectProduct(java.util.function.Consumer<JSONObject> use) {
    a.page("Choose a tracked product", this::purchasing);
    a.note("Enable tracking and record opening balances in Product Studio first.");
    for (JSONObject p : a.products())
      if (p.optBoolean("tracked") && !rows(p, "balances").isEmpty() && !service(p))
        a.itemTile(a.body, p, val(p, "sku"), () -> use.accept(p));
  }

  boolean service(JSONObject p) {
    return "services".equals(val(p, "group"));
  }

  void purchase(JSONObject p) {
    purchase(p, val(profile(id(p)), "supplier"));
  }

  Spinner suppliers(String current) {
    List<String> names = new ArrayList<>();
    names.add("Choose supplier");
    int index = 0;
    for (JSONObject e : suppliers) {
      names.add(name(data(e)));
      if (id(e).equals(current)) index = names.size() - 1;
    }
    Spinner s = a.drop("Supplier", names);
    s.setSelection(index);
    return s;
  }

  void purchase(JSONObject p, String preferred) {
    a.page("Purchase order", this::purchasing);
    a.section(name(p));
    if (suppliers.isEmpty()) {
      a.note("Add a supplier first.");
      return;
    }
    Spinner vendor = suppliers(preferred);
    List<JSONObject> balances = rows(p, "balances");
    if (balances.isEmpty()) {
      a.note("No stock balance");
      return;
    }
    List<String> names = new ArrayList<>();
    for (JSONObject b : balances) names.add(label(val(b, "locationKey")));
    Spinner source = a.drop("Receive into", names);
    EditText units = form.field("Units", "Quantity", "1", 2, 7),
        cost = form.money("Unit cost · " + currency, "Cost", decimal(p, "costPriceMinor"));
    form.reviewButton(
        "Review purchase order",
        () -> {
          int n = Studio.number(units, 1, 1000000),
              price = amount(cost),
              i = vendor.getSelectedItemPosition();
          if (i == 0) {
            a.toast("Select supplier");
            return;
          }
          JSONObject req =
              obj(
                  "kind",
                  "purchase",
                  "line",
                  line(p, balances.get(source.getSelectedItemPosition()), n),
                  "supplier",
                  id(suppliers.get(i - 1)),
                  "unitCost",
                  price);
          a.decision(
              "Order from " + vendor.getSelectedItem(),
              n
                  + " × "
                  + name(p)
                  + " · "
                  + source.getSelectedItem()
                  + "\nTotal "
                  + currency
                  + " "
                  + moneyText((long) n * price)
                  + "\nReceive goods in Activity after delivery.",
              "Record order",
              false,
              () -> send(req));
        },
        this::show);
  }

  JSONObject line(JSONObject p, JSONObject b, int n) {
    return obj(
        "item",
        id(p),
        "source",
        val(b, "locationKey"),
        "quantity",
        n,
        "revision",
        b.optInt("revision"));
  }

  JSONArray ingredients(JSONObject parent, EditText recipe, boolean estimate) {
    JSONArray parts = new JSONArray();
    Set<String> used = new HashSet<>();
    double total = 0;
    List<String> missing = new ArrayList<>();
    for (String line : value(recipe).split("\n")) {
      if (line.trim().isEmpty()) continue;
      int sep = line.lastIndexOf('=');
      JSONObject selected = null;
      double amount = 0;
      if (sep > 0) {
        String sku = line.substring(0, sep).trim();
        for (JSONObject p : a.products())
          if (val(p, "sku").equalsIgnoreCase(sku)) {
            selected = p;
            break;
          }
        try {
          amount = Double.parseDouble(line.substring(sep + 1).trim());
        } catch (NumberFormatException ignored) {
        }
      }
      if (selected == null
          || id(selected).equals(id(parent))
          || !used.add(id(selected))
          || parts.length() >= 100
          || !(amount > 0 && amount <= 100000)) {
        recipe.setError(
            "Check the SKU and quantity · "
                + line
                + " · use up to 100 distinct ingredients, excluding this product.");
        recipe.requestFocus();
        throw new Invalid();
      }
      if (selected.isNull("costPriceMinor")) missing.add(name(selected));
      else total += amount * selected.optInt("costPriceMinor");
      parts.put(obj("item", id(selected), "quantity", amount));
    }
    if (estimate)
      a.decision(
          "Recipe estimate",
          missing.isEmpty()
              ? currency
                  + " "
                  + moneyText(Math.round(total))
                  + " · "
                  + parts.length()
                  + " ingredients"
              : "Missing cost prices · " + String.join(", ", missing),
          "Close",
          false,
          () -> {});
    return parts;
  }

  void profile(JSONObject p, Runnable back) {
    a.page("Storage & variants", back);
    a.section(name(p));
    JSONObject old = profile(id(p));
    EditText family =
        form.field("Variant family", "Example · Malta Guinness", val(old, "family"), 1, 120);
    EditText shelf =
        form.field("Storage location", "Store · rack · shelf", val(old, "shelf"), 1, 100);
    EditText minimum =
        form.field(
            "Minimum units per balance",
            "0 disables low-stock alerts",
            "" + old.optInt("minimum"),
            2,
            7);
    Spinner supplier = suppliers(val(old, "supplier"));
    StringBuilder lines = new StringBuilder();
    for (JSONObject part : rows(old, "ingredients")) {
      JSONObject linked = a.product(val(part, "item"));
      lines
          .append(linked == null ? val(part, "item") : val(linked, "sku"))
          .append(" = ")
          .append(val(part, "quantity"))
          .append("\n");
    }
    EditText recipe =
        form.field(
            "Recipe · one SKU = quantity per line",
            "Example · TDH-RED-001 = 0.5",
            lines.toString().trim(),
            android.text.InputType.TYPE_CLASS_TEXT
                | android.text.InputType.TYPE_TEXT_FLAG_MULTI_LINE,
            13000);
    recipe.getLayoutParams().height = a.dp(105);
    recipe.setSingleLine(false);
    a.note(
        "Use quantities in each ingredient’s stock unit. Cost estimates use current cost prices."
            + " Automatic deduction requires whole stock units. For 25 ml portions, track the"
            + " bottle contents in ml. Tracked parent stock is also reserved.");
    CheckBox consume = form.check("Deduct ingredients when selling", old.optBoolean("consume"));
    a.secondary(
        "Estimate recipe cost",
        () -> {
          try {
            ingredients(p, recipe, true);
          } catch (Invalid ignored) {
          }
        });

    a.note(
        "Group independently priced sizes by family. Set the units per package when linking each"
            + " barcode.");
    a.primary(
        "Save stock profile",
        () -> {
          try {
            JSONObject request =
                obj(
                    "kind",
                    "profile",
                    "item",
                    id(p),
                    "minimum",
                    Studio.number(minimum, 0, 1000000),
                    "shelf",
                    value(shelf),
                    "family",
                    value(family));
            if (supplier.getSelectedItemPosition() > 0)
              put(request, "supplier", id(suppliers.get(supplier.getSelectedItemPosition() - 1)));
            put(request, "consume", consume.isChecked());
            put(request, "ingredients", ingredients(p, recipe, false));
            for (JSONObject e : entries)
              if (kind(e).equals("profile") && id(p).equals(val(data(e), "item"))) {
                put(request, "previous", id(e));
                break;
              }
            send(request);
          } catch (Invalid ignored) {
          }
        });
    if (!val(old, "family").isEmpty())
      for (JSONObject item : a.products())
        if (val(old, "family").equalsIgnoreCase(val(profile(id(item)), "family")))
          a.itemTile(
              a.body,
              item,
              summary(item) + " · " + val(item, "size"),
              () -> a.details(item, () -> profile(p, back)));
    EditGuard.watch(
        a, "profile." + id(p) + "." + val(p, "revision") + "." + old.toString().hashCode());
  }

  void alerts() {
    a.page("Replenishment & expiry", this::show);
    new Purchasing(this).lots(true);
    a.section("Reorder reminders");
    int total = 0;
    for (JSONObject p : a.products()) {
      JSONObject profile = profile(id(p));
      int min = profile.optInt("minimum");
      for (JSONObject b : rows(p, "balances")) {
        int available = b.optInt("onHand") - b.optInt("reserved");
        if (p.optBoolean("tracked") && available <= min) {
          total++;
          tile(
              name(p) + " · " + available + " left",
              label(val(b, "locationKey"))
                  + " · "
                  + val(profile, "shelf")
                  + " · Reorder "
                  + Math.max(1, min - available),
              () -> purchase(p));
        }
      }
    }
    if (total == 0) a.note("No low balances.");
  }

  void sales() {
    a.page("Sales & margins", this::show);
    a.note(
        "Fulfilled orders · 30 days. Estimated gross profit uses cost at sale. Missing costs"
            + " and different currencies are excluded from estimates.");
    List<JSONObject> sales = rows(a.model.optJSONObject("studio"), "sales");
    sales.sort(Comparator.comparingInt((JSONObject v) -> v.optInt("units")).reversed());
    if (sales.isEmpty()) a.note("No fulfilled sales during this period.");
    for (JSONObject s : sales) {
      JSONObject p = a.product(val(s, "item"));
      if (p == null) continue;
      long total = s.optLong("revenue"), units = s.optLong("units");
      String profit =
          currency.equals(val(s, "currency")) && !s.isNull("cost")
              ? " · Est. profit " + moneyText(total - s.optLong("cost"))
              : "";
      tile(
          name(p) + " × " + units,
          label(val(s, "outlet")) + " · " + val(s, "currency") + " " + moneyText(total) + profit,
          () -> a.details(p, this::sales));
    }
  }

  void activity() {
    a.page("Activity", this::show);
    a.secondary("Refresh", () -> form.reload(() -> new Inventory(a).activity()));
    for (JSONObject e : entries) {
      String k = kind(e);
      if (k.equals("profile") || k.equals("supplier")) continue;
      JSONObject line = data(e).optJSONObject("line");
      tile(
          (line == null ? k : label(val(line, "item")) + " × " + line.optInt("quantity"))
              + " · "
              + val(e, "state"),
          label(val(e, "actor")) + " · " + val(e, "created").split("T")[0],
          () -> detail(e));
    }
  }

  String report(JSONArray lines) {
    StringBuilder log = new StringBuilder();
    long total = 0;
    boolean missing = false;
    for (int i = 0; i < lines.length(); i++) {
      JSONObject l = lines.optJSONObject(i), p = a.product(val(l, "item"));
      if (p == null) continue;
      int count = l.optInt("quantity"), n = l.optInt("expected"), diff = count - n;
      log.append(
          name(p)
              + " · "
              + label(val(l, "source"))
              + "\nExpected "
              + n
              + " → "
              + count
              + " · Δ "
              + diff
              + "\n");
      if (p.isNull("costPriceMinor")) missing = true;
      else total += p.optLong("costPriceMinor") * diff;
    }
    return log
        + "\nNet variance at current cost · "
        + currency
        + " "
        + moneyText(total)
        + (missing ? " (missing costs excluded)" : "");
  }

  void detail(JSONObject e) {
    a.page("Review " + kind(e), this::activity);
    JSONObject r = data(e);
    String state = val(e, "state");
    a.section(state + " · " + label(val(e, "actor")));
    a.note(val(e, "created") + " · " + id(e));
    if (!e.isNull("reviewer")) a.note("Processed by " + label(val(e, "reviewer")));
    if (kind(e).equals("count")) a.note(val(r, "note") + "\n" + report(r.optJSONArray("lines")));
    else if (kind(e).equals("procurement")) new Purchasing(this).delivery(e);
    else if (kind(e).equals("loss") || kind(e).equals("supplierEdit"))
      a.note(Drafts.describe(a, r));
    else if (kind(e).equals("price"))
      a.note(
          PriceReview.describe(a, r.optJSONArray("products"))
              + "\n"
              + val(e, "due")
              + (r.has("until") ? " to " + val(r, "until") : ""));
    else {
      JSONObject l = r.optJSONObject("line");
      a.note(
          label(val(r, "supplier"))
              + "\n"
              + label(val(l, "item"))
              + " × "
              + l.optInt("quantity")
              + " · "
              + label(val(l, "source"))
              + "\nTotal "
              + currency
              + " "
              + moneyText(l.optLong("quantity") * r.optLong("unitCost"))
              + "\n"
              + val(r, "lot")
              + " "
              + val(r, "expires"));
      if (state.equals("pending")) {
        EditText lot = form.field("Batch or delivery reference", "Batch", "", 1, 120),
            expiry = form.field("Expiry · optional", "yyyy-MM-dd", "", 1, 10);
        form.reviewButton(
            "Receive delivery",
            () -> {
              for (JSONObject b : rows(a.product(val(l, "item")), "balances"))
                if (val(b, "locationKey").equals(val(l, "source"))) {
                  JSONObject req = resolve(e, "receive");
                  put(req, "revision", b.optInt("revision"));
                  put(req, "lot", required(lot));
                  if (!value(expiry).isEmpty()) put(req, "expires", value(expiry));
                  a.decision(
                      "Receive entire order?",
                      "Add "
                          + l.optInt("quantity")
                          + " units to "
                          + label(val(l, "source"))
                          + " · "
                          + value(lot),
                      "Receive",
                      false,
                      () -> send(req));
                  return;
                }
              a.toast("Balance unavailable");
            },
            this::activity);
      }
    }
    if (state.equals("pending")
        && !kind(e).equals("purchase")
        && !kind(e).equals("procurement")
        && !id(a.user).equals(val(e, "actor")))
      a.primary(
          "Approve",
          () ->
              a.decision(
                  "Confirm approval",
                  "Apply this reviewed request?",
                  "Approve request",
                  false,
                  () -> send(resolve(e, "approve"))));
    if (state.equals("scheduled") || state.equals("pending"))
      a.secondary(
          "Cancel request",
          () ->
              a.decision(
                  "Cancel request?",
                  "Existing receipts remain posted.",
                  "Cancel request",
                  true,
                  () -> send(resolve(e, "cancel"))));
  }

  JSONObject resolve(JSONObject e, String choice) {
    return obj("kind", "resolve", "id", id(e), "decision", choice);
  }

  String key() {
    return "stocktake." + a.scope;
  }

  JSONObject sheet() {
    try {
      return new JSONObject(Vault.read(a, key(), "{}"));
    } catch (Exception e) {
      return obj();
    }
  }

  void count() {
    a.page("Stocktake", this::show);
    JSONObject counts = sheet();
    a.note(
        "Count physical units, including reserved items. Only counted lines are reconciled. Changes"
            + " require another administrator.");
    if (a.settings.optBoolean("offline"))
      a.primary("Scan and count", () -> a.scan(null, "count", this::count));
    else {
      a.note("Enable offline capture to store a physical count on this device.");
      return;
    }
    JSONArray lines = new JSONArray();
    for (Iterator<String> it = counts.keys(); it.hasNext(); )
      lines.put(counts.optJSONObject(it.next()));
    if (lines.length() > 0) {
      a.section("Counted · " + lines.length());
      a.note(report(lines));
      EditText note = form.field("Count reference", "Shift or store", "", 1, 120);
      form.reviewButton(
          "Submit for approval",
          () -> {
            JSONArray clean = new JSONArray();
            for (int i = 0; i < lines.length(); i++) {
              JSONObject l = lines.optJSONObject(i);
              l.remove("expected");
              clean.put(l);
            }
            JSONObject req =
                obj(
                    "action",
                    "operation",
                    "request",
                    obj("kind", "count", "lines", clean, "note", required(note)));
            a.decision(
                "Submit stocktake?",
                report(sheetLines()),
                "Submit",
                false,
                () ->
                    form.save(
                        req,
                        "Count submitted",
                        v -> {
                          Vault.write(a, key(), "{}");
                          new Inventory(a).show();
                        }));
          },
          this::show);
      a.secondary(
          "Discard local count",
          () ->
              a.decision(
                  "Discard count?",
                  "Clear this local session.",
                  "Discard",
                  true,
                  () -> {
                    Vault.write(a, key(), "{}");
                    count();
                  }));
    }
    a.section("Manual counts");
    for (JSONObject p : a.products())
      if (p.optBoolean("tracked") && !service(p))
        a.itemTile(a.body, p, val(p, "sku"), () -> record(p, 0));
  }

  JSONArray sheetLines() {
    JSONObject o = sheet();
    JSONArray l = new JSONArray();
    for (Iterator<String> it = o.keys(); it.hasNext(); ) l.put(o.optJSONObject(it.next()));
    return l;
  }

  void record(JSONObject p, int pack) {
    a.page("Count " + name(p), this::count);
    JSONObject counts = sheet();
    for (JSONObject b : rows(p, "balances")) {
      String k = id(p) + val(b, "locationKey");
      JSONObject old = counts.optJSONObject(k);
      a.section(label(val(b, "locationKey")));
      EditText n =
          form.field(
              "Counted units",
              "Quantity",
              "" + ((old == null ? 0 : old.optInt("quantity")) + pack),
              2,
              7);
      form.reviewButton(
          pack > 0 ? "Save & scan next" : "Save count",
          () -> {
            if (old == null && counts.length() >= 100) {
              a.toast("Submit this batch before adding more");
              return;
            }
            if (old != null && old.optInt("revision") != b.optInt("revision")) {
              a.toast("Balance changed. Recount before submitting.");
              return;
            }
            JSONObject l = line(p, b, Studio.number(n, 0, 1000000));
            put(l, "expected", b.optInt("onHand"));
            put(counts, k, l);
            if (!Vault.write(a, key(), counts.toString())) return;
            if (pack > 0) a.scan(null, "count", this::count);
            else count();
          },
          this::count);
    }
    if (rows(p, "balances").isEmpty())
      a.note("No balance to count. Enable tracking and receive stock first.");
  }
}
