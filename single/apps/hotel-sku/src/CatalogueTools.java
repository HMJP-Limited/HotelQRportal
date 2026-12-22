package com.hotelqr.sku;

import static com.hotelqr.sku.Main.*;
import static com.hotelqr.sku.Pricing.*;

import android.widget.*;
import java.util.*;
import org.json.*;

final class CatalogueTools {
  final Catalogue c;
  final Main app;
  String outlet = "", category = "";
  int status, sort, size;
  final List<String> sizes = Arrays.asList("24", "12", "48", "96", "All");

  int limit() {
    return size == 4 ? Math.max(1, c.matches.size()) : Integer.parseInt(sizes.get(size));
  }

  CatalogueTools(Catalogue catalogue) {
    c = catalogue;
    app = c.app;
  }

  boolean active() {
    return !outlet.isEmpty() || !category.isEmpty() || status + sort + size != 0;
  }

  boolean include(JSONObject p) {
    if (!category.isEmpty()
        && !(category.equals("none")
            ? val(p, "categoryId").isEmpty()
            : category.equals(val(p, "categoryId")))) return false;
    if (!outlet.isEmpty() && binding(p, outlet) == null) return false;
    switch (status) {
      case 1:
        return p.optBoolean("active");
      case 2:
        return val(p, "image").isEmpty();
      case 3:
        return p.optBoolean("tracked");
      case 4:
        return !p.optBoolean("tracked");
      case 5:
        return p.optBoolean("reviewRequired");
      case 6:
        return p.isNull("costPriceMinor");
      default:
        return true;
    }
  }

  void sort() {
    Comparator<JSONObject> byName = Comparator.comparing(Main::name, String.CASE_INSENSITIVE_ORDER);
    if (sort == 5)
      c.matches.sort(
          Comparator.<JSONObject>comparingInt(p -> p.optBoolean("reviewRequired") ? 0 : 1)
              .thenComparing(byName));
    if (sort == 6)
      c.matches.sort(
          Comparator.<JSONObject, String>comparing(p -> val(p, "createdAt"))
              .reversed()
              .thenComparing(byName));
    if (sort == 1) c.matches.sort(byName);
    if (sort == 2) c.matches.sort(byName.reversed());
    if (sort == 3 || sort == 4) {
      Comparator<JSONObject> byPrice = Comparator.comparingLong(this::price);
      c.matches.sort((sort == 4 ? byPrice.reversed() : byPrice).thenComparing(byName));
    }
  }

  long price(JSONObject p) {
    JSONObject o = binding(p, outlet);
    return o != null ? o.optLong("priceMinor") : p.optLong("basePriceMinor", -1);
  }

  Spinner choose(String title, String key, String value, List<String> ids) {
    List<String> names = new ArrayList<>();
    names.add("All");
    ids.add("");
    if (key.equals("categories")) {
      ids.add("none");
      names.add("Uncategorised");
    }
    for (JSONObject row : rows(app.model, key)) {
      names.add(name(row));
      ids.add(id(row));
    }
    Spinner control = app.drop(title, names);
    control.setSelection(Math.max(ids.indexOf(value), 0));
    return control;
  }

  void show() {
    Runnable back = c.returnHere();
    app.page("Filters & sorting", back);
    List<String> categories = new ArrayList<>(), outlets = new ArrayList<>();
    Spinner cat = choose("Category", "categories", category, categories),
        scope = choose("Outlet", "outlets", outlet, outlets);
    List<String> flags =
        new ArrayList<>(
            Arrays.asList(
                "Any status", "Published", "Missing image", "Stock tracked", "Tracking off"));
    List<String> sorts = new ArrayList<>(Arrays.asList("SKU", "Name A–Z", "Name Z–A"));
    if (app.access.optBoolean("admin")) {
      flags.addAll(Arrays.asList("Needs review", "Missing cost price"));
      sorts.addAll(
          Arrays.asList(
              "Price · low first", "Price · high first", "Needs review first", "Recently added"));
    }
    Spinner flag = app.drop("Show", flags), order = app.drop("Sort by", sorts);
    Spinner count = app.drop("Items per page", sizes);
    count.setSelection(size);
    flag.setSelection(status);
    order.setSelection(sort);
    app.primary(
        "Apply filters",
        () -> {
          size = count.getSelectedItemPosition();
          category = categories.get(cat.getSelectedItemPosition());
          outlet = outlets.get(scope.getSelectedItemPosition());
          status = flag.getSelectedItemPosition();
          sort = order.getSelectedItemPosition();
          c.page = 0;
          c.show();
        });
    String key = "catalogue.view." + app.scope;
    app.secondary(
        "Save preferred filters",
        () -> {
          app.prefs
              .edit()
              .putString(
                  key,
                  obj(
                          "category",
                          categories.get(cat.getSelectedItemPosition()),
                          "outlet",
                          outlets.get(scope.getSelectedItemPosition()),
                          "sort",
                          order.getSelectedItemPosition(),
                          "size",
                          count.getSelectedItemPosition(),
                          "status",
                          flag.getSelectedItemPosition())
                      .toString())
              .apply();
          app.toast("Filters saved");
        });
    if (app.prefs.contains(key))
      app.secondary(
          "Use saved filters",
          () -> {
            try {
              JSONObject data = new JSONObject(app.prefs.getString(key, "{}"));
              category = val(data, "category");
              outlet = val(data, "outlet");
              sort = data.optInt("sort");
              status = data.optInt("status");
              size = data.optInt("size");
              c.page = 0;
              c.show();
            } catch (JSONException ignored) {
              app.toast("Save the filters again");
            }
          });
    app.secondary(
        "Reset filters",
        () -> {
          category = outlet = "";
          size = status = sort = c.page = 0;
          c.show();
        });
  }

  void operations() {
    app.page("Catalogue actions", c.returnHere());
    app.note(c.matches.size() + " matching products · " + Catalogue.menus[c.group]);
    if (c.matches.isEmpty()) return;
    app.primary(
        "Print or save PDF", () -> new Documents(app, c.matches, outlet).show(c.returnHere()));
    List<JSONObject> outlets = rows(app.model, "outlets");
    if (outlets.isEmpty()) return;
    app.secondary("Price planner", () -> new Matrix(c).show());
    app.secondary("Export CSV", () -> Labels.csv(app, c.matches));
    app.section("Bulk outlet changes");
    List<String> names = new ArrayList<>();
    int pos = 0;
    for (JSONObject o : outlets) {
      if (id(o).equals(outlet)) pos = names.size();
      names.add(name(o));
    }
    Spinner at = app.drop("Outlet", names);
    at.setSelection(pos);
    Spinner action =
        app.drop(
            "Action",
            Arrays.asList(
                "Pause at outlet",
                "Resume at outlet",
                "Mark featured",
                "Remove featured status",
                "Assign using default price",
                "Unassign from outlet"));
    app.note("Choose up to 100 products. Existing outlet prices stay intact.");
    Pricing form = new Pricing(app);
    List<CheckBox> selected = new ArrayList<>();
    CheckBox all = form.check("Select first 100", false);
    for (JSONObject item : c.matches)
      selected.add(form.check(name(item) + " · " + val(item, "sku"), false));
    all.setOnCheckedChangeListener(
        (v, b) -> {
          for (int i = 0; i < selected.size(); i++) selected.get(i).setChecked(b && i < 100);
        });
    app.primary(
        "Review bulk changes",
        () -> {
          int mode = action.getSelectedItemPosition();
          String oid = id(outlets.get(at.getSelectedItemPosition()));
          JSONArray products = new JSONArray();
          List<String> list = new ArrayList<>();
          for (int i = 0; i < selected.size(); i++)
            if (selected.get(i).isChecked()) {
              JSONObject p = c.matches.get(i), f = binding(p, oid);
              if ((f == null) != (mode == 4)) continue;
              JSONObject row = patch(p), entry = null;
              for (JSONObject x : rows(row, "outlets"))
                if (oid.equals(val(x, "outletId"))) entry = x;
              if (mode >= 4) {
                JSONArray ids = new JSONArray();
                for (JSONObject x : rows(p, "offers"))
                  if (!oid.equals(val(x, "outletId")) && x.optBoolean("assigned"))
                    ids.put(val(x, "outletId"));
                if (mode == 4) {
                  ids.put(oid);
                  if (entry == null) {
                    if (p.isNull("basePriceMinor")) {
                      app.toast("Set a default price for " + name(p));
                      return;
                    }
                    row.optJSONArray("outlets")
                        .put(
                            obj(
                                "outletId",
                                oid,
                                "expectedRevision",
                                JSONObject.NULL,
                                "priceMode",
                                "default"));
                  }
                }
                put(row, "assignedOutletIds", ids);
              } else put(entry, mode < 2 ? "isAvailable" : "featured", mode == 1 || mode == 2);
              products.put(row);
              list.add(name(p));
            }
          if (list.isEmpty() || list.size() > 100) {
            app.toast("Choose 1–100 eligible products for this outlet");
            return;
          }
          app.decision(
              action.getSelectedItem() + " · " + at.getSelectedItem(),
              list.size() + " eligible products\n" + String.join("\n", list),
              "Apply changes",
              true,
              () ->
                  form.save(
                      obj("action", "workspace", "products", products),
                      "Outlet updated",
                      r -> c.show()));
        });
  }
}
