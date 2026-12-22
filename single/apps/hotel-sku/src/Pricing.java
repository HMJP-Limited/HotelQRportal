package com.hotelqr.sku;

import static com.hotelqr.sku.Main.*;

import android.text.InputType;
import android.view.View;
import android.widget.*;
import java.math.BigDecimal;
import java.util.*;
import java.util.function.Consumer;
import org.json.*;

final class Pricing {
  private final Main app;
  private final String currency;
  private final List<JSONObject> outlets;
  private static final int MONEY = InputType.TYPE_CLASS_NUMBER | InputType.TYPE_NUMBER_FLAG_DECIMAL;

  Pricing(Main app) {
    this.app = app;
    currency = val(app.model, "currency");
    outlets = rows(app.model, "outlets");
  }

  static String decimal(JSONObject p, String key) {
    return p.isNull(key) ? "" : BigDecimal.valueOf(p.optLong(key), 2).toPlainString();
  }

  static String display(JSONObject f) {
    return val(f, "currency")
        + " "
        + String.format(Locale.US, "%,.2f", BigDecimal.valueOf(f.optLong("priceMinor"), 2));
  }

  static String summary(JSONObject p) {
    String price = "";
    for (JSONObject f : rows(p, "offers")) {
      if (!f.optBoolean("assigned", true)) continue;
      String current = display(f);
      if (!price.isEmpty() && !price.equals(current)) return "Varies by outlet";
      price = current;
    }
    return price.isEmpty() ? "No outlet price" : price;
  }

  static int minor(String value) {
    if (!value.matches("[0-9]{1,8}([.][0-9]{1,2})?")) throw new IllegalArgumentException();
    return new BigDecimal(value).movePointRight(2).intValueExact();
  }

  static String value(EditText e) {
    return e.getText().toString().trim();
  }

  static class Invalid extends RuntimeException {}

  static void invalid(EditText e, String message) {
    e.setError(message);
    e.requestFocus();
    throw new Invalid();
  }

  static int amount(EditText e) {
    try {
      return minor(value(e));
    } catch (ArithmeticException | IllegalArgumentException ex) {
      invalid(e, "Enter 0 to 21474836.47 with up to two decimal places");
      throw new Invalid();
    }
  }

  static String required(EditText e) {
    if (value(e).isEmpty()) invalid(e, "Required");
    return value(e);
  }

  EditText field(String title, String hint, String value, int type, int max) {
    app.text(app.body, title, 14, INK, true);
    EditText entry = app.input(hint, value, type);
    if (type != MONEY)
      entry.setFilters(
          new android.text.InputFilter[] {new android.text.InputFilter.LengthFilter(max)});
    return entry;
  }

  EditText money(String title, String hint, String value) {
    return field(title, hint, value, MONEY, 16);
  }

  CheckBox check(String label, boolean initial) {
    CheckBox c = app.place(app.body, new CheckBox(app), -2);
    c.setText(label);
    c.setTextColor(INK);
    c.setButtonTintList(app.tint(app.TEAL));
    c.setMinHeight(app.dp(46));
    c.setChecked(initial);
    return c;
  }

  Button reviewButton(String label, Runnable validate, Runnable refresh) {
    app.error = app.text(app.body, "", 14, app.RED, true);
    app.error.setVisibility(View.GONE);
    app.error.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
    Button review =
        app.primary(
            label,
            () -> {
              app.hideKeyboard();
              try {
                validate.run();
              } catch (Invalid ignored) {
              }
            });
    app.secondary(
        "Reload catalogue",
        () ->
            app.decision(
                "Reload catalogue?",
                "Unsaved changes will be discarded.",
                "Reload",
                false,
                () -> {
                  if (app.guard != null) app.guard.clear();
                  reload(refresh);
                }));
    return review;
  }

  void reload(Runnable success) {
    Api client = app.api;
    String path = app.path();
    app.job(
        () -> client.call(path, null),
        model -> {
          app.model = model;
          app.settings = model.optJSONObject("settings");
          app.access = model.optJSONObject("access");
          success.run();
        },
        null);
  }

  void save(JSONObject payload, String message, Consumer<JSONObject> after) {
    Api client = app.api;
    String path = app.path();
    app.job(
        () -> client.save(path, payload),
        result -> {
          if (app.guard != null) app.guard.clear();
          app.page(message, null);
          app.section(message);
          app.note("Refresh the catalogue to see the latest prices and outlet details.");
          Runnable refresh = () -> reload(() -> after.accept(result));
          app.primary("Refresh catalogue", refresh);
          refresh.run();
        },
        () -> new Drafts(app).offer(payload));
  }

  void open(String id, Runnable previous) {
    JSONObject p = app.product(id);
    if (p == null) {
      app.home();
      return;
    }
    app.details(p, previous);
  }

  void create(Catalogue directory) {
    create(directory, obj());
  }

  void create(Catalogue directory, JSONObject source) {
    app.page("New product", directory::show);
    List<String> options = new ArrayList<>(Arrays.asList(Catalogue.menus).subList(1, 4));
    options.add(0, "Choose a menu");
    Spinner group = app.drop("Group / menu", options);
    if (directory.group > 0 && directory.group <= 3) group.setSelection(directory.group);
    EditText title = field("Product name", "Product name", "", InputType.TYPE_CLASS_TEXT, 200);
    EditText sku = field("Internal SKU", "Unique SKU", "", InputType.TYPE_CLASS_TEXT, 80);
    app.secondary(
        "Suggest unused SKU",
        () -> {
          String generated =
              "SKU-"
                  + java.util
                      .UUID
                      .randomUUID()
                      .toString()
                      .substring(0, 8)
                      .toUpperCase(java.util.Locale.ROOT);
          if (value(sku).isEmpty()) sku.setText(generated);
          else
            app.decision(
                "Replace draft SKU?",
                generated,
                "Use suggestion",
                false,
                () -> sku.setText(generated));
        });
    app.note("Use a separate internal reference. Link the package barcode after saving.");
    List<JSONObject> categories = rows(app.model, "categories");
    List<String> labels = new ArrayList<>();
    labels.add("Uncategorised");
    for (JSONObject c : categories) labels.add(name(c));
    Spinner category = app.drop("Category", labels);
    EditText brand = field("Brand · optional", "Brand", "", 1, 120);
    EditText size = field("Pack size · optional", "e.g. 330 ml", "", 1, 120);
    Spinner alcohol =
        app.drop(
            "Alcohol classification",
            Arrays.asList("Unknown / not applicable", "Alcoholic", "Non-alcoholic"));
    List<String> stations = Arrays.asList("General", "Hot", "Cold", "Bar", "Pastry");
    Spinner station = app.drop("Preparation station", stations);
    app.section("Pricing & availability");
    boolean copied = source.has("id");
    CheckBox managed = check("Use shared catalogue pricing", true);
    EditText base = money("Selling price · " + currency, "Default selling price", "");
    EditText cost = money("Cost · " + currency + " · optional", "Cost price", "");
    List<String> scope = new ArrayList<>();
    scope.add("All active outlets");
    for (JSONObject o : outlets) scope.add(name(o));
    Spinner target = app.drop("Available to", scope);
    managed.setOnCheckedChangeListener(
        (v, b) -> {
          target.setEnabled(b);
          base.setEnabled(b);
        });
    EditText description =
        field(
            "Description",
            "Description",
            "",
            InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_MULTI_LINE,
            4000);
    CheckBox track = check("Track stock", false);
    EditText units = field("Stock unit", "Stock unit", "unit", 1, 40);
    CheckBox review = check("Requires review", false);
    EditText notes = field("Review notes", "Review notes", "", 1, 2000);
    JSONObject studio = app.model.optJSONObject("studio");
    List<String> diet = studio == null ? new ArrayList<>() : Studio.strings(studio, "dietary"),
        tags = studio == null ? new ArrayList<>() : Studio.strings(studio, "allergens");
    List<CheckBox> diets = new ArrayList<>(), allergens = new ArrayList<>();
    if (!diet.isEmpty()) app.section("Dietary labels");
    for (String k : diet) diets.add(check(k, Studio.strings(source, "dietaryTags").contains(k)));
    if (!tags.isEmpty()) app.section("Confirmed allergens");
    for (String k : tags)
      allergens.add(check(k, Studio.strings(source, "allergenTags").contains(k)));
    if (copied) {
      title.setText(name(source) + " · copy");
      brand.setText(val(source, "brand"));
      size.setText(val(source, "size"));
      int g = Arrays.asList(Catalogue.groups).indexOf(val(source, "group"));
      if (g > 0 && g < 4) group.setSelection(g);
      for (int j = 0; j < categories.size(); j++)
        if (id(categories.get(j)).equals(val(source, "categoryId"))) category.setSelection(j + 1);
      for (int j = 0; j < stations.size(); j++)
        if (stations.get(j).equalsIgnoreCase(val(source, "kitchenStation")))
          station.setSelection(j);
      base.setText(decimal(source, "basePriceMinor"));
      cost.setText(decimal(source, "costPriceMinor"));
      description.setText(val(source, "description"));
      units.setText(val(source, "stockUnit"));
      alcohol.setSelection(source.isNull("alcoholic") ? 0 : source.optBoolean("alcoholic") ? 1 : 2);
      app.note(
          "Enter a new SKU. Stock, photos, barcodes and outlet overrides stay with the original.");
    }
    CheckBox publish = check("Publish for sale now", false);
    app.note("Leave unchecked to save a hidden product. Add photos and publish from its details.");
    reviewButton(
        "Review product",
        () -> {
          int selected = group.getSelectedItemPosition();
          if (selected < 1) {
            app.toast("Choose a menu");
            return;
          }
          String productName = required(title), code = required(sku);
          for (JSONObject p : app.products())
            if (code.equalsIgnoreCase(val(p, "sku"))) invalid(sku, "SKU already exists");
          int outlet = target.getSelectedItemPosition(), cat = category.getSelectedItemPosition();
          int price = managed.isChecked() ? amount(base) : 0;
          if (review.isChecked() && publish.isChecked()) {
            app.toast("Clear review before publishing");
            return;
          }
          if (!managed.isChecked() && publish.isChecked()) {
            app.toast("Save hidden, then set outlet prices before publishing.");
            return;
          }
          JSONArray selectedDiet = new JSONArray(), selectedTags = new JSONArray();
          for (int j = 0; j < diet.size(); j++)
            if (diets.get(j).isChecked()) selectedDiet.put(diet.get(j));
          for (int j = 0; j < tags.size(); j++)
            if (allergens.get(j).isChecked()) selectedTags.put(tags.get(j));
          for (JSONObject similar : app.products())
            if (name(similar).equalsIgnoreCase(productName)
                && val(similar, "size").equalsIgnoreCase(value(size))) {
              invalid(
                  title, "An item with this name and size exists. Check " + val(similar, "sku"));
            }

          JSONObject product =
              obj(
                  "sku",
                  code,
                  "baseNameI18n",
                  obj("en", productName),
                  "catalogueGroup",
                  Catalogue.groups[selected],
                  "categoryId",
                  cat == 0 ? null : id(categories.get(cat - 1)),
                  "brand",
                  value(brand).isEmpty() ? null : value(brand),
                  "packageSize",
                  value(size).isEmpty() ? null : value(size),
                  "alcoholic",
                  alcohol.getSelectedItemPosition() == 0
                      ? JSONObject.NULL
                      : alcohol.getSelectedItemPosition() == 1,
                  "dietaryTags",
                  selectedDiet,
                  "allergenTags",
                  selectedTags,
                  "stockTracked",
                  track.isChecked(),
                  "stockUnit",
                  required(units),
                  "reviewRequired",
                  review.isChecked(),
                  "reviewNote",
                  value(notes),
                  "baseDescI18n",
                  obj("en", value(description)),
                  "catalogManaged",
                  managed.isChecked(),
                  "kitchenStation",
                  station.getSelectedItem().toString().toLowerCase(Locale.ROOT),
                  "basePriceMinor",
                  managed.isChecked() ? Integer.valueOf(price) : null,
                  "costPriceMinor",
                  value(cost).isEmpty() ? null : amount(cost),
                  "catalogOutletId",
                  !managed.isChecked() || outlet == 0 ? null : id(outlets.get(outlet - 1)),
                  "isActive",
                  publish.isChecked());
          app.decision(
              "Create this product?",
              productName
                  + "  ·  "
                  + code
                  + "\n"
                  + Catalogue.menus[selected]
                  + "  ·  "
                  + category.getSelectedItem()
                  + "\n"
                  + (managed.isChecked()
                      ? scope.get(outlet)
                          + " · "
                          + currency
                          + " "
                          + decimal(product, "basePriceMinor")
                      : "Outlet-managed · no price")
                  + "\nTracking "
                  + track.isChecked()
                  + " · "
                  + value(units)
                  + "\nDietary "
                  + selectedDiet
                  + " · Allergens "
                  + selectedTags
                  + (value(cost).isEmpty()
                      ? ""
                      : "\nCost  " + currency + " " + decimal(product, "costPriceMinor"))
                  + "\n"
                  + (publish.isChecked() ? "Published for sale" : "Hidden from sale"),
              "Create product",
              false,
              () ->
                  save(
                      obj("action", "create", "product", product),
                      "Product created",
                      result -> {
                        directory.group = selected;
                        directory.page = 0;
                        open(id(result), directory::show);
                      }));
        },
        directory::show);
    EditGuard.watch(app, id(source));
  }

  static JSONObject binding(JSONObject item, String outlet) {
    for (JSONObject f : rows(item, "offers"))
      if (outlet.equals(val(f, "outletId")) && f.optBoolean("assigned", true)) return f;
    return null;
  }

  static void put(JSONObject o, String key, Object value) {
    try {
      o.put(key, value);
    } catch (JSONException ex) {
      throw new IllegalArgumentException(ex);
    }
  }

  static JSONObject patch(JSONObject item) {
    JSONArray edits = new JSONArray();
    for (JSONObject f : rows(item, "offers"))
      edits.put(obj("outletId", val(f, "outletId"), "expectedRevision", f.optInt("revision")));
    return obj(
        "menuItemId", id(item), "expectedRevision", item.optInt("revision"), "outlets", edits);
  }

  static void override(JSONObject patch, String outlet, boolean custom, int price) {
    for (JSONObject edit : rows(patch, "outlets"))
      if (outlet.equals(val(edit, "outletId"))) {
        put(edit, "priceMode", custom ? "custom" : "default");
        if (custom) put(edit, "priceMinor", price);
        return;
      }
    throw new IllegalArgumentException("Missing outlet");
  }

  static String change(String label, String oldValue, String newValue) {
    return label
        + "   "
        + (oldValue.isEmpty() ? "Unset" : oldValue)
        + " → "
        + (newValue.isEmpty() ? "Unset" : newValue)
        + "\n";
  }

  void confirm(JSONArray changes, String summary, Runnable after) {
    if (changes.length() == 0) {
      app.toast("No price changes yet");
      return;
    }
    int edits = 0;
    for (int i = 0; i < changes.length(); i++)
      edits += changes.optJSONObject(i).optJSONArray("outlets").length();
    if (changes.length() > 100 || edits > 1000) {
      app.toast("Select a smaller batch of products.");
      return;
    }
    app.decision(
        "Review prices",
        summary.trim(),
        "Save prices",
        false,
        () ->
            save(
                obj("action", "prices", "products", changes),
                "Prices saved",
                result -> after.run()));
  }

  void edit(JSONObject item, Runnable previous) {
    Runnable back = () -> open(id(item), previous);
    app.page("Manage prices", back);
    app.section(name(item));
    app.note(val(item, "sku") + "   ·   " + currency);
    EditText base =
        money("Default selling price", "Default selling price", decimal(item, "basePriceMinor"));
    EditText cost =
        money("Cost price · clear to unset", "Cost price", decimal(item, "costPriceMinor"));
    app.section("Outlet prices");
    app.note(
        "A new default updates linked prices. Custom prices stay fixed. Availability and stock stay"
            + " unchanged.");
    List<CheckBox> toggles = new ArrayList<>();
    List<EditText> prices = new ArrayList<>();
    List<JSONObject> locations = new ArrayList<>();
    for (JSONObject o : outlets) {
      JSONObject f = binding(item, id(o));
      if (f == null) continue;
      locations.add(o);
      LinearLayout outer = app.body;
      app.body = app.card(app.WHITE);
      app.text(app.body, name(o), 16, INK, true);
      String unit = val(f, "currency");
      boolean foreign = !currency.equals(unit);
      app.note(
          unit + " " + decimal(f, "priceMinor") + (f.optBoolean("isAvailable") ? "" : " · Paused"));
      CheckBox custom = check("Custom price", foreign || "custom".equals(val(f, "priceMode")));
      custom.setEnabled(!foreign);
      EditText price = app.input(name(o) + " price", decimal(f, "priceMinor"), MONEY);
      price.setVisibility(custom.isChecked() ? View.VISIBLE : View.GONE);
      custom.setOnCheckedChangeListener(
          (v, on) -> price.setVisibility(on ? View.VISIBLE : View.GONE));
      toggles.add(custom);
      prices.add(price);
      app.body = outer;
    }
    if (locations.isEmpty()) app.note("No active outlets assigned.");
    reviewButton(
        "Review prices",
        () -> {
          JSONObject patch = patch(item);
          StringBuilder summary = new StringBuilder();
          boolean changed = false;
          String old = decimal(item, "basePriceMinor");
          Integer next = value(base).isEmpty() && old.isEmpty() ? null : amount(base);
          if (next != null && (old.isEmpty() || next != item.optInt("basePriceMinor"))) {
            put(patch, "basePriceMinor", next);
            changed = true;
            summary.append(change("Default · " + currency, old, decimal(patch, "basePriceMinor")));
          }
          Integer newCost = value(cost).isEmpty() ? null : amount(cost);
          if (!Objects.equals(
              newCost,
              item.isNull("costPriceMinor")
                  ? null
                  : Integer.valueOf(item.optInt("costPriceMinor")))) {
            put(patch, "costPriceMinor", newCost == null ? JSONObject.NULL : newCost);
            changed = true;
            summary.append(
                change(
                    "Cost · " + currency,
                    decimal(item, "costPriceMinor"),
                    decimal(patch, "costPriceMinor")));
          }
          for (int i = 0; i < locations.size(); i++) {
            JSONObject o = locations.get(i), f = binding(item, id(o));
            boolean custom = toggles.get(i).isChecked(),
                wasCustom = "custom".equals(val(f, "priceMode"));
            if (!custom && next == null) {
              if (wasCustom) invalid(base, "Set the default before linking an outlet");
              continue;
            }
            int price = custom ? amount(prices.get(i)) : next;
            if (custom != wasCustom || custom && price != f.optInt("priceMinor")) {
              override(patch, id(o), custom, price);
              changed = true;
            }
            if (custom != wasCustom || price != f.optInt("priceMinor"))
              summary.append(
                  change(
                      name(o) + " · " + val(f, "currency"),
                      decimal(f, "priceMinor"),
                      BigDecimal.valueOf(price, 2).toPlainString()
                          + (custom ? " custom" : " default")));
          }
          confirm(
              changed ? new JSONArray().put(patch) : new JSONArray(),
              name(item) + "\n" + summary,
              back);
        },
        back);
    EditGuard.watch(app, patch(item).toString());
  }

  void bulk(Catalogue directory) {
    app.page("Bulk pricing", directory::show);
    app.section(Catalogue.menus[directory.group]);
    app.note("Choose products from your filtered results. Review all changes before saving.");
    List<String> targets = new ArrayList<>();
    targets.add("Hotel default · " + currency);
    for (JSONObject o : outlets) targets.add(name(o) + " · " + currency);
    Spinner target = app.drop("Price to change", targets);
    CheckBox link = check("Restore the hotel default", false);
    EditText price = app.input("New price", "", MONEY);
    link.setVisibility(View.GONE);
    link.setOnCheckedChangeListener((v, on) -> price.setVisibility(on ? View.GONE : View.VISIBLE));
    TextView selected = app.note("Choose products below");
    LinearLayout top = app.place(app.body, app.layout(1, 0), -2);
    LinearLayout host = app.place(app.body, app.layout(1, 0), -2);
    List<JSONObject> eligible = new ArrayList<>();
    List<CheckBox> checks = new ArrayList<>();
    target.setOnItemSelectedListener(
        new AdapterView.OnItemSelectedListener() {
          public void onNothingSelected(AdapterView<?> parent) {}

          public void onItemSelected(AdapterView<?> parent, View v, int position, long unused) {
            link.setChecked(false);
            link.setVisibility(position == 0 ? View.GONE : View.VISIBLE);
            price.setText("");
            eligible.clear();
            checks.clear();
            host.removeAllViews();
            LinearLayout outer = app.body;
            app.body = host;
            CheckBox all = check("Select all eligible", false);
            for (JSONObject p : directory.matches) {
              JSONObject f = position == 0 ? null : binding(p, id(outlets.get(position - 1)));
              if (position != 0 && (f == null || !currency.equals(val(f, "currency")))) continue;
              String current =
                  position == 0 ? decimal(p, "basePriceMinor") : decimal(f, "priceMinor");
              eligible.add(p);
              checks.add(
                  check(
                      name(p)
                          + "  ·  "
                          + val(p, "sku")
                          + "\n"
                          + (current.isEmpty() ? "Unset" : currency + " " + current),
                      false));
            }
            int[] selectedCount = {0};
            selected.setText("0 of " + checks.size() + " selected");
            for (CheckBox entry : checks)
              entry.setOnCheckedChangeListener(
                  (v1, on) -> {
                    selectedCount[0] += on ? 1 : -1;
                    selected.setText(selectedCount[0] + " of " + checks.size() + " selected");
                  });
            all.setText("Select all eligible (" + eligible.size() + ")");
            all.setEnabled(!eligible.isEmpty() && eligible.size() <= 100);
            all.setOnCheckedChangeListener(
                (b, on) -> {
                  for (CheckBox c : checks) c.setChecked(on);
                });
            if (eligible.isEmpty())
              app.note("No eligible products. Choose another outlet or change your filters.");
            if (eligible.size() > 100) app.note("Select up to 100 products or narrow your search.");
            app.body = outer;
          }
        });
    Button review =
        reviewButton(
            "Review batch",
            () -> {
              int position = target.getSelectedItemPosition();
              boolean restore = position > 0 && link.isChecked();
              int next = restore ? 0 : amount(price);
              JSONArray changes = new JSONArray();
              StringBuilder summary =
                  new StringBuilder(
                      targets.get(position)
                          + "\n"
                          + (position == 0
                              ? "Custom outlet prices stay fixed."
                              : restore
                                  ? "Link to each product’s default."
                                  : "Apply as a custom price.")
                          + "\n\n");
              for (int i = 0; i < checks.size(); i++) {
                if (!checks.get(i).isChecked()) continue;
                JSONObject p = eligible.get(i), patch = patch(p);
                String old;
                if (position == 0) {
                  old = decimal(p, "basePriceMinor");
                  if (!old.isEmpty() && next == p.optInt("basePriceMinor")) continue;
                  put(patch, "basePriceMinor", next);
                } else {
                  String outlet = id(outlets.get(position - 1));
                  JSONObject f = binding(p, outlet);
                  if (restore) {
                    if (p.isNull("basePriceMinor")) {
                      app.toast(name(p) + " has no default price.");
                      return;
                    }
                    next = p.optInt("basePriceMinor");
                  }
                  if (next == f.optInt("priceMinor")
                      && (restore ? "default" : "custom").equals(val(f, "priceMode"))) continue;
                  old = decimal(f, "priceMinor");
                  override(patch, outlet, !restore, next);
                }
                changes.put(patch);
                summary.append(
                    change(
                        name(p) + " · " + val(p, "sku"),
                        old,
                        BigDecimal.valueOf(next, 2).toPlainString()));
              }
              confirm(changes, summary.toString(), directory::show);
            },
            directory::show);
    app.button(top, "Review selection", MINT, review::performClick);
  }
}
