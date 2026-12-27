package com.hotelqr.sku;

import static com.hotelqr.sku.Main.*;

import android.widget.*;
import java.util.*;
import org.json.*;

final class Dashboard {
  static void widgets(Main a) {
    int photos = 0, cost = 0, review = 0, hidden = 0, low = 0, alerts = 0;
    Inventory inventory = new Inventory(a);
    for (JSONObject p : a.products()) {
      if (val(p, "image").isEmpty()) photos++;
      if (p.isNull("costPriceMinor")) cost++;
      if (p.optBoolean("reviewRequired")) review++;
      if (!p.optBoolean("active")) hidden++;
      int minimum = inventory.profile(id(p)).optInt("minimum");
      for (JSONObject b : rows(p, "balances"))
        if (p.optBoolean("tracked") && b.optInt("onHand") - b.optInt("reserved") <= minimum) low++;
    }
    for (JSONObject e : inventory.entries)
      if (Arrays.asList("pending", "conflict", "scheduled").contains(val(e, "state"))) alerts++;
    a.section("Today at a glance");
    LinearLayout row = a.row(a.body);
    metric(a, row, "Low balances", low, 0xffffedd9, inventory::alerts);
    metric(a, row, "Activity", alerts, 0xffe6e5ff, inventory::activity);
    row = a.row(a.body);
    metric(a, row, "Missing photos", photos, MINT, () -> filter(a, 2));
    metric(a, row, "Missing costs", cost, 0xffe4efff, () -> filter(a, 6));
    row = a.row(a.body);
    metric(a, row, "Need review", review, 0xffffeadf, () -> filter(a, 5));
    metric(
        a,
        row,
        "Hidden",
        hidden,
        0xffe6e5ff,
        () -> {
          Catalogue c = new Catalogue(a, false);
          c.hidden();
          c.show();
        });
    a.secondary(
        "Price planner",
        () -> {
          Catalogue c = new Catalogue(a, false);
          c.show();
          new Matrix(c).show();
        });
  }

  static void filter(Main a, int status) {
    Catalogue c = new Catalogue(a, false);
    c.tools.status = status;
    c.show();
  }

  static void metric(Main a, LinearLayout row, String label, int n, int color, Runnable r) {
    LinearLayout tile = a.place(row, a.layout(1, color), -2);
    tile.setBackground(a.box(color, 16));
    tile.setPadding(a.dp(14), a.dp(10), a.dp(6), a.dp(10));
    a.text(tile, "" + n, 23, INK, true);
    a.text(tile, label, 13, INK, true);
    a.click(tile, r);
  }

  static void table(Catalogue c, int from, int to) {
    Main a = c.app;
    HorizontalScrollView sc = a.place(c.list, new HorizontalScrollView(a), -2);
    LinearLayout table = a.layout(1, a.WHITE);
    sc.addView(table);
    for (int i = from - 1; i < to; i++) {
      boolean header = i < from;
      JSONObject p = header ? obj() : c.matches.get(i);
      LinearLayout line = a.line(table, header ? MINT : i % 2 == 0 ? a.WHITE : PAPER);
      List<String> columns =
          new ArrayList<>(
              header
                  ? Arrays.asList("Product", "SKU", "Status", "Price")
                  : Arrays.asList(
                      name(p),
                      val(p, "sku"),
                      p.optBoolean("active") ? "Published" : "Hidden",
                      Pricing.summary(p)));
      for (JSONObject outlet : rows(a.model, "outlets")) {
        JSONObject offer = Pricing.binding(p, id(outlet));
        columns.add(
            header
                ? name(outlet)
                : offer == null
                    ? "—"
                    : Pricing.display(offer)
                        + (offer.optBoolean("isAvailable") ? "" : " · Paused"));
      }
      for (String column : columns) {
        TextView cell = a.text(line, column, 14, INK, header);
        cell.setLayoutParams(new LinearLayout.LayoutParams(a.dp(172), -2));
        cell.setPadding(10, 15, 10, 15);
      }
      if (!header) a.click(line, () -> a.details(p, c.returnHere()));
    }
    LinearLayout nav = a.row(c.list);
    if (from > 0)
      a.button(
          nav,
          "Previous",
          MINT,
          () -> {
            c.page--;
            c.draw();
          });
    if (to < c.matches.size())
      a.button(
          nav,
          "Next",
          MINT,
          () -> {
            c.page++;
            c.draw();
          });
  }
}
