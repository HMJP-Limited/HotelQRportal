package com.hotelqr.sku;

import static com.hotelqr.sku.Main.*;

import android.text.*;
import android.view.*;
import android.widget.*;
import java.util.*;
import org.json.*;

final class Catalogue {
  static final String[] groups = {"all", "red", "blue", "other", "ungrouped", "services"};
  static final String[] menus = {
    "All menus",
    "Red Menu · Drinks & Wine",
    "Blue Menu · Food & Meals",
    "Personal Care & Toiletries",
    "Ungrouped",
    "Hotel Services"
  };
  final Main app;
  final CatalogueTools tools;

  private enum Filter {
    ALL,
    WITH,
    WITHOUT,
    HIDDEN
  }

  private Filter filter;
  private boolean grid;
  private String query = "";
  int group, page;
  final List<JSONObject> matches = new ArrayList<>();
  final Map<String, String> barcodes = new HashMap<>();
  LinearLayout list, gridButton, listButton;
  TextView count;
  Button withCodes, withoutCodes, hiddenFilter;

  Catalogue(Main app, boolean missing) {
    this.app = app;
    tools = new CatalogueTools(this);
    filter = missing ? Filter.WITHOUT : Filter.ALL;
    grid = app.prefs.getBoolean("grid." + app.scope, true);
  }

  void hidden() {
    filter = Filter.HIDDEN;
  }

  void show() {
    app.page("Products", app::home, Main.Tab.PRODUCTS);
    app.visibleCatalogue = this;
    barcodes.clear();
    for (JSONObject link : rows(app.model, "links"))
      if ("active".equals(val(link, "state")))
        barcodes.merge(val(link, "item_id"), val(link, "code"), (a, b) -> a + " " + b);
    if (app.access.optBoolean("admin") && app.model.has("currency")) {
      LinearLayout actions = app.row(app.body);
      app.button(actions, "+  New product", INK, () -> new Pricing(app).create(this));
      app.button(actions, "Bulk pricing", MINT, () -> new Pricing(app).bulk(this));
    }
    LinearLayout searchBar = app.line(app.body, 0);
    EditText search =
        app.input(searchBar, "Search by name, SKU or barcode", query, InputType.TYPE_CLASS_TEXT);
    search.setHint("Name, SKU or barcode");
    LinearLayout lookup =
        app.actionIcon(
            searchBar,
            "scan",
            "Find product by barcode",
            () -> app.scan(null, "lookup", returnHere()));
    lookup.setBackground(app.box(MINT, 14));
    List<String> labels = new ArrayList<>();
    for (int i = 0; i < groups.length - (app.access.optBoolean("admin") ? 0 : 1); i++) {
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
    LinearLayout paired = app.row(app.body);
    paired.setBaselineAligned(false);
    withCodes = app.button(paired, "With codes", MINT, () -> toggle(Filter.WITH));
    withoutCodes = app.button(paired, "Without codes", MINT, () -> toggle(Filter.WITHOUT));
    LinearLayout controls = app.line(app.body, 0);
    hiddenFilter = app.button(controls, "Hidden", MINT, () -> toggle(Filter.HIDDEN));
    gridButton = app.actionIcon(controls, "grid", "Grid view", () -> layout(true));
    listButton = app.actionIcon(controls, "list", "List view", () -> layout(false));
    LinearLayout toolsBar = app.row(app.body);
    app.button(
        toolsBar,
        tools.active() ? "Filters applied" : "Filter & sort",
        tools.active() ? INK : MINT,
        tools::show);
    if (app.access.optBoolean("admin") && app.model.has("studio"))
      app.button(toolsBar, "More actions", MINT, tools::operations);
    if (app.getResources().getConfiguration().screenWidthDp >= 600) {
      CheckBox table =
          new Pricing(app)
              .check("Comparison table", app.prefs.getBoolean("table." + app.scope, false));
      table.setOnCheckedChangeListener(
          (v, b) -> {
            app.prefs.edit().putBoolean("table." + app.scope, b).apply();
            draw();
          });
    }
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

  // Rebuild from the latest model while retaining this visit's menu, filters and position.
  void browse(JSONObject product) {
    int index = matches.indexOf(product);
    if (index >= 0) page = index / tools.limit();
    app.details(product, returnHere());
    if (index >= 0 && matches.size() > 1) {
      app.section("Product " + (index + 1) + " of " + matches.size());
      LinearLayout bar = app.row(app.body);
      if (index > 0)
        app.button(bar, "Previous product", Main.MINT, () -> browse(matches.get(index - 1)));
      if (index + 1 < matches.size())
        app.button(bar, "Next product", Main.MINT, () -> browse(matches.get(index + 1)));
    }
  }

  Runnable returnHere() {
    int y = app.scroll.getScrollY();
    return () -> {
      show();
      ScrollView current = app.scroll;
      current.post(() -> current.scrollTo(0, y));
    };
  }

  void toggle(Filter selected) {
    filter = selected == filter ? Filter.ALL : selected;
    page = 0;
    draw();
  }

  void styleFilter(Button button, Filter mode, String label) {
    boolean selected = mode == filter;
    button.setSelected(selected);
    button.setStateDescription(selected ? "Selected" : "Not selected");
    button.setText(selected ? "✓ " + label : label);
    button.setTextColor(selected ? app.WHITE : INK);
    button.setBackground(app.box(selected ? app.TEAL : app.WHITE, 12));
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
    styleFilter(withCodes, Filter.WITH, "With codes");
    styleFilter(withoutCodes, Filter.WITHOUT, "Without codes");
    styleFilter(hiddenFilter, Filter.HIDDEN, "Hidden");
    matches.clear();
    list.removeAllViews();
    String q = query.trim().toLowerCase(Locale.ROOT);
    for (JSONObject p : app.products()) {
      if (!tools.include(p)) continue;
      if (group != 0 && !groups[group].equals(val(p, "group"))) continue;
      if (filter == Filter.WITH && !barcodes.containsKey(id(p))) continue;
      if (filter == Filter.HIDDEN && p.optBoolean("active")) continue;
      if (filter == Filter.WITHOUT
          && ("services".equals(val(p, "group"))
              || barcodes.containsKey(id(p))
              || !p.optBoolean("active"))) continue;
      if ((name(p)
              + " "
              + val(p, "sku")
              + " "
              + val(p, "brand")
              + " "
              + val(p, "description")
              + " "
              + val(p, "size")
              + " "
              + barcodes.getOrDefault(id(p), ""))
          .toLowerCase(Locale.ROOT)
          .contains(q)) matches.add(p);
    }
    tools.sort();
    int total = matches.size(), limit = tools.limit();
    page = Math.min(page, Math.max(0, (total - 1) / limit));
    int start = page * limit, end = Math.min(total, start + limit);
    count.setText(
        total == 0
            ? "No matching products"
            : (start + 1) + "–" + end + " of " + total + (total == 1 ? " product" : " products"));
    int cols = Math.max(2, Math.min(4, app.getResources().getConfiguration().screenWidthDp / 180));
    if (group == 5)
      app.text(
          list,
          "Zero price is complimentary. Housekeeping, bill requests and team assistance remain"
              + " free.",
          14,
          GRAY,
          false);
    if (app.prefs.getBoolean("table." + app.scope, false)
        && app.getResources().getConfiguration().screenWidthDp >= 600) {
      Dashboard.table(this, start, end);
      return;
    }
    LinearLayout line = null;
    for (int i = start; i < end; i++) {
      JSONObject p = matches.get(i);
      String state =
          !p.optBoolean("active") ? "Hidden" : barcodes.containsKey(id(p)) ? "Linked" : "Unlinked";
      Runnable open = () -> browse(p);
      JSONObject selected = Pricing.binding(p, tools.outlet);
      String price = selected == null ? Pricing.summary(p) : Pricing.display(selected);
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
    if (total > limit) {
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
