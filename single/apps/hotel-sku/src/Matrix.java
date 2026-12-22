package com.hotelqr.sku;

import static com.hotelqr.sku.Main.*;
import static com.hotelqr.sku.Pricing.*;

import android.widget.*;
import java.math.*;
import java.util.*;
import org.json.*;

/** A single review may contain different prices for every product and outlet. */
final class Matrix {
  final Main app;
  final Catalogue c;
  final Pricing form;
  final String currency;
  final List<JSONObject> products = new ArrayList<>(), outlets;
  final Map<String, EditText> cells = new LinkedHashMap<>();
  final Map<String, CheckBox> inherit = new HashMap<>();
  final Map<String, CheckBox> selected = new LinkedHashMap<>();
  final Map<String, CheckBox> chosen = new HashMap<>();
  EditText when, until;
  int offset = -1;
  CheckBox approval;

  Matrix(Catalogue c) {
    this.c = c;
    app = c.app;
    form = new Pricing(app);
    currency = val(app.model, "currency");
    outlets = rows(app.model, "outlets");
  }

  void show() {
    if (offset < 0) offset = c.page * c.tools.limit();
    chosen.clear();
    cells.clear();
    inherit.clear();
    selected.clear();
    products.clear();
    app.page("Price planner", c.returnHere());
    app.note("Choose up to 100 matching products. Custom amounts override shared prices.");
    List<String> sources =
        new ArrayList<>(
            Arrays.asList(
                "Set amount",
                "Increase by %",
                "Decrease by %",
                "Add amount",
                "Minimum gross margin %",
                "Follow default price"));
    for (JSONObject o : outlets) sources.add("Copy from " + name(o));
    Spinner method = app.drop("Calculation", sources);
    EditText delta = form.money("Amount or %", "Amount or percent", "");
    Spinner round = app.drop("Round up to", Arrays.asList("Exact", "50", "100", "500"));
    app.section("Apply calculation to");
    selected.put("", form.check("Hotel default", false));
    for (JSONObject o : outlets) selected.put(id(o), form.check(name(o), false));
    app.note(
        "Only eligible, assigned "
            + currency
            + " prices change. You can also enter individual overrides below.");
    app.primary(
        "Calculate prices",
        () -> {
          try {
            int mode = method.getSelectedItemPosition();
            int arg = mode < 5 ? amount(delta) : 0;
            int step =
                round.getSelectedItemPosition() == 0
                    ? 1
                    : Integer.parseInt(round.getSelectedItem().toString()) * 100;
            int count = 0;
            Map<String, Integer> plan = new LinkedHashMap<>();
            for (JSONObject p : products)
              if (chosen.get(id(p)).isChecked())
                for (String oid : selected.keySet())
                  if (selected.get(oid).isChecked()) {
                    String key = id(p) + oid;
                    if (!cells.containsKey(key)) continue;
                    JSONObject f = binding(p, oid);
                    if (mode == 5) {
                      if (f == null || p.isNull("basePriceMinor")) continue;
                      plan.put(key, -1);
                      continue;
                    }
                    int base = f == null ? p.optInt("basePriceMinor", -1) : f.optInt("priceMinor");
                    if (mode > 0 && mode < 5 && base < 0) continue;
                    if (mode >= 6) {
                      JSONObject src = binding(p, id(outlets.get(mode - 6)));
                      if (src == null || !currency.equals(val(src, "currency"))) continue;
                      arg = src.optInt("priceMinor");
                    }
                    if (mode == 4 && p.isNull("costPriceMinor")) {
                      app.toast("Missing cost · " + name(p));
                      return;
                    }
                    plan.put(key, calculate(mode, base, arg, p.optInt("costPriceMinor"), step));
                  }
            for (Map.Entry<String, Integer> e : plan.entrySet()) {
              String k = e.getKey();
              int n = e.getValue();
              if (inherit.containsKey(k)) inherit.get(k).setChecked(n < 0);
              if (n >= 0) cells.get(k).setText(moneyText(n));
              count++;
            }
            app.toast(
                count == 0 ? "Select products and destinations" : count + " draft prices updated");
          } catch (Invalid ignored) {
          } catch (ArithmeticException | IllegalArgumentException e) {
            app.toast("Check percentage and price limits");
          }
        });
    app.section("Publication");
    when =
        form.field(
            "Schedule · " + Purchasing.zone(app) + " (optional)", "yyyy-MM-dd HH:mm", "", 1, 16);
    until = form.field("Restore previous prices at (optional)", "yyyy-MM-dd HH:mm", "", 1, 16);
    approval = form.check("Require another administrator to approve", false);
    app.note(
        "Proposals and scheduled prices are listed in Inventory → Activity. Changes to the product"
            + " or outlet will block stale prices.");
    CheckBox all = form.check("Select all on this page", false);
    int start = offset;
    int limit = Math.min(100, c.tools.limit());
    app.note(
        "Matches "
            + (start + 1)
            + "–"
            + Math.min(start + limit, c.matches.size())
            + " of "
            + c.matches.size()
            + " · Review one batch at a time.");
    if (start > 0) app.secondary("Previous batch", () -> move(-limit));
    if (start + limit < c.matches.size()) app.secondary("Next batch", () -> move(limit));
    for (int i = start;
        i < Math.min(c.matches.size(), start + Math.min(100, c.tools.limit()));
        i++) {
      JSONObject p = c.matches.get(i);
      if ("services".equals(val(p, "group"))) continue;
      products.add(p);
      LinearLayout outer = app.body;
      app.body = app.card(app.WHITE);
      chosen.put(id(p), form.check(name(p) + " · " + val(p, "sku"), false));
      app.note(
          "Cost "
              + (p.isNull("costPriceMinor") ? "unset" : decimal(p, "costPriceMinor"))
              + " · "
              + currency);
      cell(p, "", "Default", null);
      for (JSONObject o : outlets) {
        JSONObject f = binding(p, id(o));
        if (f != null && currency.equals(val(f, "currency"))) cell(p, id(o), name(o), f);
      }
      app.body = outer;
    }
    all.setOnCheckedChangeListener(
        (v, b) -> {
          for (CheckBox a : chosen.values()) a.setChecked(b);
        });
    app.note(
        "Calculations use selected products. Review includes every manually edited cell on this"
            + " page.");
    form.reviewButton("Review all prices", this::review, c.returnHere());
  }

  void move(int delta) {
    app.decision(
        "Change batch?",
        "Leave this batch without applying edits?",
        "Change batch",
        false,
        () -> {
          offset = Math.max(0, offset + delta);
          show();
        });
  }

  static int calculate(int mode, int base, int arg, int cost, int step) {
    double next = arg;
    if (mode == 1 || mode == 2) next = base * (10000d + (mode == 1 ? arg : -arg)) / 10000d;
    if (mode == 3) next = base + (double) arg;
    if (mode == 4) {
      if (arg >= 10000) throw new IllegalArgumentException();
      next = Math.max(base, cost * 10000d / (10000 - arg));
    }
    if (mode == 2 && arg > 10000 || next < 0) throw new IllegalArgumentException();
    return BigDecimal.valueOf(next)
        .divide(BigDecimal.valueOf(step), 0, RoundingMode.CEILING)
        .multiply(BigDecimal.valueOf(step))
        .intValueExact();
  }

  static String moneyText(long n) {
    return BigDecimal.valueOf(n, 2).toPlainString();
  }

  void cell(JSONObject p, String oid, String label, JSONObject f) {
    String k = id(p) + oid;
    EditText e =
        form.money(
            label, label, f == null ? decimal(p, "basePriceMinor") : decimal(f, "priceMinor"));
    cells.put(k, e);
    if (f == null) return;
    CheckBox linked =
        form.check("Inherit default · " + label, "default".equals(val(f, "priceMode")));
    inherit.put(k, linked);
    e.setEnabled(!linked.isChecked());
    linked.setOnCheckedChangeListener((v, b) -> e.setEnabled(!b));
  }

  void review() {
    JSONArray edits = new JSONArray();
    StringBuilder log = new StringBuilder();
    for (JSONObject p : products) {
      JSONObject request = patch(p);
      int base = p.optInt("basePriceMinor", -1);
      EditText price = cells.get(id(p));
      int next = value(price).isEmpty() && base < 0 ? -1 : amount(price);
      boolean changed = base != next;
      if (changed) {
        put(request, "basePriceMinor", next);
        log.append(change(name(p) + " · default", decimal(p, "basePriceMinor"), moneyText(next)));
      }
      for (JSONObject o : outlets) {
        String k = id(p) + id(o);
        if (!inherit.containsKey(k)) continue;
        JSONObject f = binding(p, id(o));
        boolean linked = inherit.get(k).isChecked();
        if (linked && next < 0) invalid(price, "Enter a default price");
        int previous = f.optInt("priceMinor"), n = linked ? next : amount(cells.get(k));
        boolean was = "default".equals(val(f, "priceMode"));
        if (n == previous && was == linked) continue;
        if (was != linked || !linked) {
          override(request, id(o), !linked, n);
          changed = true;
        }
        log.append(
            change(
                name(p) + " · " + name(o),
                moneyText(previous) + (was ? " shared" : " custom"),
                moneyText(n) + (linked ? " shared" : " custom")));
      }
      if (changed) edits.put(request);
    }
    if (edits.length() == 0) {
      app.toast("No changes");
      return;
    }
    boolean schedule = !value(when).isEmpty();
    if (!schedule && !value(until).isEmpty()) {
      invalid(when, "Schedule a start for this promotion");
      return;
    }
    if (!schedule && !approval.isChecked()) {
      form.confirm(edits, log.toString(), c.returnHere());
      return;
    }
    JSONObject req = obj("kind", "price", "approval", approval.isChecked(), "products", edits);
    if (schedule)
      try {
        java.time.LocalDateTime t = java.time.LocalDateTime.parse(value(when).replace(' ', 'T'));
        java.time.Instant d = t.atZone(Purchasing.zone(app)).toInstant();
        if (!d.isAfter(java.time.Instant.now())) throw new IllegalArgumentException();
        put(req, "due", d.toString());
        log.append("\n").append(t).append(" · ").append(Purchasing.zone(app));
        if (!value(until).isEmpty()) {
          try {
            java.time.Instant end =
                java.time.LocalDateTime.parse(value(until).replace(' ', 'T'))
                    .atZone(Purchasing.zone(app))
                    .toInstant();
            if (!end.isAfter(d)) throw new IllegalArgumentException();
            put(req, "until", end.toString());
            log.append("\nRestore on ").append(value(until));
          } catch (RuntimeException invalidEnd) {
            invalid(until, "Use a time later than the scheduled start");
            return;
          }
        }
      } catch (RuntimeException ex) {
        invalid(when, "Use a future local time · yyyy-MM-dd HH:mm");
        return;
      }
    app.decision(
        "Review " + currency + " prices",
        log.toString(),
        approval.isChecked() ? "Request approval" : "Schedule",
        false,
        () -> new Inventory(app).send(req));
  }
}
