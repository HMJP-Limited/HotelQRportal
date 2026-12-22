package com.hotelqr.sku;

import static com.hotelqr.sku.Main.*;

import android.text.*;
import android.view.*;
import android.widget.*;
import java.util.*;
import org.json.*;

final class Catalogue {
  static final String[] groups = {"all", "red", "blue", "other", "ungrouped"};
  static final String[] menus = {
    "All menus",
    "Red Menu · Drinks & Wine",
    "Blue Menu · Food & Meals",
    "Personal Care & Toiletries",
    "Ungrouped"
  };
  final Main app;
  private boolean missing, grid, hidden;
  private String query = "";
  int group, page;
  final List<JSONObject> matches = new ArrayList<>();
  final Map<String, String> barcodes = new HashMap<>();
  LinearLayout list, gridButton, listButton;
  TextView count;
  Button filter, hiddenFilter;

  Catalogue(Main app, boolean missing) {
    this.app = app;
    this.missing = missing;
    grid = app.prefs.getBoolean("grid." + app.scope, true);
  }

  void show() {
    app.purpose = "";
    app.page("Products", app::home, Main.Tab.PRODUCTS);
    barcodes.clear();
    for (JSONObject link : rows(app.model, "links"))
      if ("active".equals(val(link, "state")))
        barcodes.merge(val(link, "item_id"), val(link, "code"), (a, b) -> a + " " + b);
    if (app.access.optBoolean("admin") && app.model.has("currency")) {
      LinearLayout actions = app.row(app.body);
      app.button(actions, "+  New product", INK, () -> new Pricing(app).create(this));
      app.button(actions, "Bulk pricing", MINT, () -> new Pricing(app).bulk(this));
    }
    EditText search = app.input("Search by name, SKU or barcode", query, InputType.TYPE_CLASS_TEXT);
    List<String> labels = new ArrayList<>();
    for (int i = 0; i < groups.length; i++) {
      int size = 0;
      for (JSONObject p : app.products()) if (i == 0 || groups[i].equals(val(p, "group"))) size++;
      labels.add(menus[i] + "  (" + size + ")");
    }
    Spinner menu = app.drop("Group / menu", labels);
    menu.setSelection(group);
    menu.setOnItemSelectedListener(
        new AdapterView.OnItemSelectedListener() {
          public void onItemSelected(AdapterView<?> v, View selected, int position, long id) {
            if (group != position) {
              group = position;
              page = 0;
              draw();
            }
          }

          public void onNothingSelected(AdapterView<?> v) {}
        });
    LinearLayout controls = app.line(app.body, 0);
    filter =
        app.button(
            controls,
            "Without codes",
            MINT,
            () -> {
              hidden = false;
              missing = !missing;
              page = 0;
              draw();
            });
    hiddenFilter =
        app.button(
            controls,
            "Hidden",
            MINT,
            () -> {
              missing = false;
              hidden = !hidden;
              page = 0;
              draw();
            });
    gridButton = app.actionIcon(controls, "grid", "Grid view", () -> layout(true));
    listButton = app.actionIcon(controls, "list", "List view", () -> layout(false));
    count = app.note("");
    list = app.place(app.body, app.layout(1, 0), -2);
    search.addTextChangedListener(
        new TextWatcher() {
          public void beforeTextChanged(CharSequence s, int a, int b, int c) {}

          public void onTextChanged(CharSequence s, int a, int b, int c) {
            query = s.toString();
            page = 0;
            draw();
          }

          public void afterTextChanged(Editable s) {}
        });
    draw();
  }

  void layout(boolean useGrid) {
    grid = useGrid;
    app.prefs.edit().putBoolean("grid." + app.scope, grid).apply();
    draw();
  }

  void draw() {
    app.photos.invalidate();
    gridButton.setSelected(grid);
    listButton.setSelected(!grid);
    gridButton.setBackground(app.box(grid ? MINT : 0, 12));
    listButton.setBackground(app.box(!grid ? MINT : 0, 12));
    hiddenFilter.setSelected(hidden);
    hiddenFilter.setText(hidden ? "✓ Hidden" : "Hidden");
    hiddenFilter.setBackground(app.box(hidden ? GOLD : app.WHITE, 12));
    filter.setSelected(missing);
    filter.setText(missing ? "✓  Without codes" : "Without codes");
    filter.setBackground(app.box(missing ? GOLD : app.WHITE, 12));
    matches.clear();
    list.removeAllViews();
    String q = query.trim().toLowerCase(Locale.ROOT);
    for (JSONObject p : app.products()) {
      if (group != 0 && !groups[group].equals(val(p, "group"))) continue;
      if (hidden && p.optBoolean("active")) continue;
      if (missing && (barcodes.containsKey(id(p)) || !p.optBoolean("active"))) continue;
      if ((name(p)
              + " "
              + val(p, "sku")
              + " "
              + val(p, "size")
              + " "
              + barcodes.getOrDefault(id(p), ""))
          .toLowerCase(Locale.ROOT)
          .contains(q)) matches.add(p);
    }
    int total = matches.size();
    page = Math.min(page, Math.max(0, (total - 1) / 24));
    int start = page * 24, end = Math.min(total, start + 24);
    count.setText(
        total == 0
            ? "No matching products"
            : (start + 1) + "–" + end + " of " + total + (total == 1 ? " product" : " products"));
    int cols = Math.max(2, Math.min(4, app.getResources().getConfiguration().screenWidthDp / 180));
    LinearLayout line = null;
    for (int i = start; i < end; i++) {
      JSONObject p = matches.get(i);
      String state =
          !p.optBoolean("active") ? "Hidden" : barcodes.containsKey(id(p)) ? "Linked" : "Unlinked";
      Runnable open = () -> app.details(p, this::show);
      String price = Pricing.summary(p);
      if (!grid) {
        app.itemTile(list, p, val(p, "sku") + "  ·  " + state + "\n" + price, open);
        continue;
      }
      if ((i - start) % cols == 0) {
        line = app.row(list);
        line.setBaselineAligned(false);
      }
      LinearLayout card = app.place(line, app.layout(1, app.WHITE), -2);
      card.setPadding(app.dp(6), app.dp(5), app.dp(6), app.dp(6));
      app.photos.show(card, p, 112);
      TextView title = app.text(card, name(p), 15, INK, true);
      title.setLines(2);
      title.setEllipsize(TextUtils.TruncateAt.END);
      app.text(card, price, 13, app.TEAL, true);
      app.text(card, val(p, "sku"), 11, GRAY, false);
      TextView badge = app.text(card, state, 12, state.equals("Linked") ? app.TEAL : INK, true);
      badge.setGravity(Gravity.CENTER);
      badge.setBackground(
          app.box(state.equals("Linked") ? MINT : state.equals("Hidden") ? PAPER : 0xfffff1d6, 9));
      badge.setPadding(0, app.dp(4), 0, app.dp(4));
      app.click(card, open);
    }
    if (grid && line != null) while (line.getChildCount() < cols) app.place(line, new View(app), 1);
    if (total > 24) {
      LinearLayout nav = app.row(list);
      if (page > 0) app.button(nav, "Previous", MINT, () -> move(-1));
      if (end < total) app.button(nav, "Next", INK, () -> move(1));
    }
  }

  void move(int step) {
    page += step;
    draw();
    app.scroll.scrollTo(0, 0);
  }
}
