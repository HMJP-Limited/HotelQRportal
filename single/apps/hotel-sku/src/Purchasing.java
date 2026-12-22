package com.hotelqr.sku;

import static com.hotelqr.sku.Inventory.data;
import static com.hotelqr.sku.Main.*;
import static com.hotelqr.sku.Matrix.moneyText;
import static com.hotelqr.sku.Pricing.*;

import android.widget.*;
import java.time.*;
import java.util.*;
import org.json.*;

/** A purchase can be received one delivery at a time. All balances are rechecked on the API. */
final class Purchasing {
  final Inventory inv;
  final Main a;
  final Pricing f;

  Purchasing(Inventory inv) {
    this.inv = inv;
    a = inv.a;
    f = inv.form;
  }

  static ZoneId zone(Main a) {
    try {
      return ZoneId.of(val(a.model, "timeZone"));
    } catch (Exception e) {
      return ZoneId.systemDefault();
    }
  }

  void supplier(JSONObject e) {
    a.page("Supplier details", inv::purchasing);
    EditText company = f.field("Supplier", "Company name", name(data(e)), 1, 120),
        contact = f.field("Contact", "Contact", val(data(e), "contact"), 1, 120);
    f.reviewButton(
        "Update supplier",
        () ->
            inv.send(
                obj(
                    "kind",
                    "supplierEdit",
                    "supplier",
                    id(e),
                    "previous",
                    val(e, "updated"),
                    "name",
                    required(company),
                    "contact",
                    required(contact))),
        inv::purchasing);
    a.section("Purchase history");
    for (JSONObject h : inv.entries)
      if (id(e).equals(val(data(h), "supplier")) && !Inventory.kind(h).equals("supplierEdit"))
        inv.tile(val(h, "created").split("T")[0], val(h, "state"), () -> inv.detail(h));
    EditGuard.watch(a, id(e) + val(e, "updated"));
  }

  void create() {
    a.page("Multi-item purchase", inv::purchasing);
    if (inv.suppliers.isEmpty()) {
      a.note("Add your supplier first.");
      return;
    }
    Spinner supplier = inv.suppliers("");
    EditText memo = f.field("Reference", "Invoice or purchasing note", "", 1, 120);
    a.note(
        "Enter one line per tracked product. Use SKU, quantity and cost per stock unit. Example ·"
            + " DRINK-01, 24, 900.00");
    List<String> names = new ArrayList<>(Collections.singletonList("Shared stock")),
        ids = new ArrayList<>(Collections.singletonList("shared"));
    for (JSONObject o : rows(a.model, "outlets")) {
      names.add(name(o));
      ids.add(id(o));
    }
    Spinner source = a.drop("Destination", names);
    EditText lines = f.field("Product lines", "SKU, quantity, unit cost", "", 131073, 18000);
    lines.setSingleLine(false);
    lines.getLayoutParams().height = a.dp(180);
    a.secondary(
        "Suggest replenishment",
        () -> {
          if (supplier.getSelectedItemPosition() == 0) {
            a.toast("Choose a supplier first");
            return;
          }
          String supplierId = id(inv.suppliers.get(supplier.getSelectedItemPosition() - 1));
          StringBuilder plan = new StringBuilder();
          for (JSONObject p : a.products()) {
            JSONObject profile = inv.profile(id(p));
            if (!supplierId.equals(val(profile, "supplier")) || !p.optBoolean("tracked")) continue;
            for (JSONObject b : rows(p, "balances"))
              if (ids.get(source.getSelectedItemPosition()).equals(val(b, "locationKey"))) {
                int n = profile.optInt("minimum") * 2 - b.optInt("onHand") + b.optInt("reserved");
                if (n >= profile.optInt("minimum") && n > 0 && profile.optInt("minimum") > 0)
                  plan.append(val(p, "sku"))
                      .append(", ")
                      .append(n)
                      .append(", ")
                      .append(decimal(p, "costPriceMinor"))
                      .append("\n");
              }
          }
          if (plan.length() == 0) a.toast("No low balances for this supplier and destination");
          else
            a.decision(
                "Replenish to twice the minimum?",
                plan.toString(),
                "Replace product lines",
                false,
                () -> lines.setText(plan));
        });
    f.reviewButton(
        "Review purchase",
        () -> {
          int vendor = supplier.getSelectedItemPosition() - 1;
          if (vendor < 0) {
            a.toast("Choose a supplier");
            return;
          }
          String target = ids.get(source.getSelectedItemPosition());
          JSONArray list = new JSONArray();
          StringBuilder log = new StringBuilder();
          long total = 0;
          Set<String> used = new HashSet<>();
          for (String raw : required(lines).split("\n")) {
            if (raw.trim().isEmpty()) continue;
            try {
              String[] s = raw.split(",");
              if (s.length != 3 || list.length() >= 100) throw new IllegalArgumentException();
              JSONObject item =
                  a.products().stream()
                      .filter(
                          p ->
                              val(p, "sku").equalsIgnoreCase(s[0].trim())
                                  && p.optBoolean("tracked")
                                  && !inv.service(p))
                      .findFirst()
                      .orElseThrow();
              JSONObject balance =
                  rows(item, "balances").stream()
                      .filter(b -> val(b, "locationKey").equals(target))
                      .findFirst()
                      .orElseThrow();
              int n = Integer.parseInt(s[1].trim()),
                  cost = new java.math.BigDecimal(s[2].trim()).movePointRight(2).intValueExact();
              if (n < 1 || n > 1000000 || cost < 0 || !used.add(id(item)))
                throw new IllegalArgumentException();
              total = Math.addExact(total, (long) n * cost);
              JSONObject line = inv.line(item, balance, n);
              put(line, "unitCost", cost);
              list.put(line);
              log.append(name(item))
                  .append(" × ")
                  .append(n)
                  .append(" · ")
                  .append(moneyText((long) n * cost))
                  .append("\n");
            } catch (RuntimeException ex) {
              invalid(lines, "Check SKU, tracked location, quantity, cost or duplicate · " + raw);
              return;
            }
          }
          JSONObject request =
              obj(
                  "kind",
                  "procurement",
                  "supplier",
                  id(inv.suppliers.get(vendor)),
                  "lines",
                  list,
                  "note",
                  required(memo));
          a.decision(
              "Order from " + supplier.getSelectedItem(),
              source.getSelectedItem()
                  + "\n"
                  + log
                  + "\nTotal "
                  + inv.currency
                  + " "
                  + moneyText(total),
              "Record purchase",
              false,
              () -> inv.send(request));
        },
        inv::purchasing);
    EditGuard.watch(a, "purchase");
  }

  void delivery(JSONObject e) {
    JSONObject r = data(e);
    a.section(inv.label(val(r, "supplier")));
    a.note(val(r, "note"));
    List<JSONObject> order = rows(r, "lines");
    StringBuilder csv =
        new StringBuilder("Supplier,Reference,SKU,Product,Location,Ordered,Received,Unit cost\n");
    long total = 0;
    for (int i = 0; i < order.size(); i++) {
      final int index = i;
      JSONObject line = order.get(i), item = a.product(val(line, "item"));
      int qty = line.optInt("quantity"), done = line.optInt("received"), left = qty - done;
      String source = val(line, "source"), cost = moneyText(line.optLong("unitCost"));
      total += (long) qty * line.optLong("unitCost");
      csv.append(
          Labels.quote(inv.label(val(r, "supplier")))
              + ","
              + Labels.quote(val(r, "note"))
              + ","
              + Labels.quote(item == null ? "" : val(item, "sku"))
              + ","
              + Labels.quote(inv.label(val(line, "item")))
              + ","
              + Labels.quote(inv.label(source))
              + ","
              + qty
              + ","
              + done
              + ","
              + cost
              + "\n");
      inv.tile(
          inv.label(val(line, "item")),
          inv.label(source) + " · " + done + " of " + qty + " received · " + cost + " each",
          () -> {
            if (left == 0 || !val(e, "state").equals("pending") || item == null) {
              a.toast("No open delivery");
              return;
            }
            a.page("Receive " + name(item), () -> inv.detail(e));
            a.note(inv.label(source) + " · " + left + " outstanding");
            EditText n = f.field("Units received", "Units", "" + left, 2, 7),
                lot = f.field("Batch", "Delivery lot", "", 1, 100),
                expiry = f.field("Expiry · optional", "yyyy-MM-dd", "", 1, 10);
            f.reviewButton(
                "Review delivery",
                () -> {
                  JSONObject balance =
                      rows(item, "balances").stream()
                          .filter(b -> source.equals(val(b, "locationKey")))
                          .findFirst()
                          .orElse(null);
                  if (balance == null) {
                    a.toast("Reload inventory");
                    return;
                  }
                  JSONObject req = inv.resolve(e, "receive");
                  put(req, "index", index);
                  put(req, "quantity", Studio.number(n, 1, left));
                  put(req, "lot", required(lot));
                  put(req, "revision", balance.optInt("revision"));
                  if (!value(expiry).isEmpty()) {
                    try {
                      put(req, "expires", LocalDate.parse(value(expiry)).toString());
                    } catch (Exception error) {
                      invalid(expiry, "Use yyyy-MM-dd");
                    }
                  }
                  a.decision(
                      "Receive " + value(n) + " units?",
                      name(item) + " · " + inv.label(source) + " · " + value(lot),
                      "Receive",
                      false,
                      () -> inv.send(req));
                },
                inv::activity);
            EditGuard.watch(a, id(e) + ":" + index + ":" + done);
          });
    }
    a.note("Order total · " + inv.currency + " " + moneyText(total));
    a.secondary(
        "Export purchase CSV",
        () ->
            Labels.export(
                a,
                "csv",
                "text/csv",
                out ->
                    out.write(csv.toString().getBytes(java.nio.charset.StandardCharsets.UTF_8))));
  }

  void loss(JSONObject p) {
    a.page("Report stock loss", inv::show);
    a.section(name(p));
    List<JSONObject> balances = rows(p, "balances");
    List<String> names = new ArrayList<>();
    for (JSONObject b : balances) names.add(inv.label(val(b, "locationKey")));
    Spinner source = a.drop("Location", names),
        why = a.drop("Reason", Arrays.asList("damage", "spoilage", "supplier return", "loss"));
    EditText n = f.field("Units", "Quantity", "1", 2, 7),
        note = f.field("Details", "Explain the adjustment", "", 1, 120);
    f.reviewButton(
        "Request approval",
        () -> {
          JSONObject b = balances.get(source.getSelectedItemPosition());
          int amount = Studio.number(n, 1, b.optInt("onHand") - b.optInt("reserved"));
          JSONObject req =
              obj(
                  "kind",
                  "loss",
                  "line",
                  inv.line(p, b, amount),
                  "category",
                  why.getSelectedItem().toString(),
                  "note",
                  required(note));
          a.decision(
              "Submit for approval?",
              name(p)
                  + " × "
                  + amount
                  + " · "
                  + source.getSelectedItem()
                  + " · "
                  + why.getSelectedItem(),
              "Request approval",
              true,
              () -> inv.send(req));
        },
        inv::show);
    EditGuard.watch(a, id(p));
  }

  void lots(boolean expiring) {
    LocalDate today = LocalDate.now(zone(a));
    int count = 0;
    for (JSONObject lot : rows(a.model.optJSONObject("studio"), "lots")) {
      String date = val(lot, "expires");
      boolean soon = !date.isEmpty() && !LocalDate.parse(date).isAfter(today.plusDays(30));
      if (expiring && !soon) continue;
      String status = !date.isEmpty() && LocalDate.parse(date).isBefore(today) ? "Expired · " : "";
      a.note(
          status
              + inv.label(val(lot, "item"))
              + " · "
              + val(lot, "lot")
              + "\n"
              + inv.label(val(lot, "source"))
              + " · "
              + lot.optInt("remaining")
              + " remaining · "
              + (date.isEmpty() ? "No expiry" : date));
      count++;
    }
    if (count == 0) a.note("No matching tracked batches.");
  }

  void valuation() {
    a.page("Stock value & batches", inv::show);
    Map<String, Long> totals = new TreeMap<>();
    int missing = 0;
    for (JSONObject p : a.products())
      if (p.optBoolean("tracked"))
        for (JSONObject b : rows(p, "balances")) {
          if (p.isNull("costPriceMinor")) {
            missing++;
            continue;
          }
          totals.merge(
              inv.label(val(b, "locationKey")),
              b.optLong("onHand") * p.optLong("costPriceMinor"),
              Long::sum);
        }
    for (String key : totals.keySet())
      a.note(key + " · " + inv.currency + " " + moneyText(totals.get(key)));
    a.note("On hand at current product cost · " + missing + " balances excluded for missing cost.");
    a.section("Remaining lots");
    lots(false);
  }
}
