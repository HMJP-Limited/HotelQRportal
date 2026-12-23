package com.hotelqr.sku;

import static com.hotelqr.sku.Main.*;
import static com.hotelqr.sku.Pricing.*;

import android.text.InputType;
import android.widget.*;
import java.util.*;
import org.json.*;

/** Reuses the current product snapshot. Every mutation carries the revision being reviewed. */
final class Studio {
  final ProductEditor editor;
  final Main app;
  final JSONObject p, config;
  final Pricing form;
  final Runnable back;
  final List<JSONObject> outlets;

  Studio(ProductEditor e) {
    editor = e;
    app = e.app;
    p = e.item;
    form = e.form;
    config = app.model.optJSONObject("studio");
    back = e.back;
    outlets = rows(app.model, "outlets");
  }

  void show() {
    app.page("Product Studio", back);
    app.productCard(p);
    LinearLayout actions = app.row(app.body);
    app.button(actions, "Edit details", MINT, editor::edit);
    app.button(
        actions,
        p.optBoolean("active") ? "Hide product" : "Publish product",
        INK,
        editor::visibility);
    app.tile(
        app.body,
        "stock",
        "Outlets & service",
        "Assignment, availability, stock source and service periods",
        INK,
        MINT,
        this::locations);
    app.tile(
        app.body,
        "edit",
        "SKU & review",
        "Internal reference, review status and notes",
        INK,
        MINT,
        this::review);
    app.tile(
        app.body,
        "box",
        "Inventory",
        "Tracking, units, receipts, returns and adjustments",
        INK,
        MINT,
        this::inventory);
    app.tile(
        app.body,
        "camera",
        "Images",
        "Camera, gallery, photo order and display",
        INK,
        MINT,
        editor::photos);
    app.tile(
        app.body,
        "check",
        "Dietary & allergens",
        "Dietary labels and hotel allergen policy",
        INK,
        MINT,
        this::tags);
    app.tile(
        app.body,
        "plus",
        "Modifiers",
        "Options, extra charges and limits",
        INK,
        MINT,
        this::modifiers);
    app.tile(
        app.body,
        "edit",
        "Translations",
        "Localised names and descriptions",
        INK,
        MINT,
        this::translations);
    app.tile(
        app.body,
        "queue",
        "Change history",
        "Changes, stock movements and reservations",
        INK,
        MINT,
        this::history);
    app.secondary("Print or save PDF", () -> new Documents(app, p).show(this::show));
  }

  void open(String title) {
    app.page(title, this::show);
    app.note(name(p) + "   ·   " + val(p, "sku"));
  }

  void submit(JSONObject payload, String summary) {
    app.decision(
        "Review " + name(p),
        summary,
        "Confirm changes",
        false,
        () -> editor.save(payload, "Product updated"));
  }

  void edit(JSONObject changes, String summary) {
    if (changes.length() == 0) {
      app.toast("No changes to save");
      return;
    }
    JSONObject request = editor.request("edit");
    put(request, "changes", changes);
    submit(request, summary);
  }

  void button(Runnable validate) {
    form.reviewButton("Review changes", validate, () -> form.open(id(p), editor.previous));
    EditGuard.watch(app, id(p) + "." + val(p, "revision") + "." + pending.toString().hashCode());
  }

  EditText field(String label, String content, int max) {
    return form.field(label, label, content, 1, max);
  }

  static List<String> strings(JSONObject o, String key) {
    List<String> result = new ArrayList<>();
    JSONArray a = o.optJSONArray(key);
    if (a != null) for (int i = 0; i < a.length(); i++) result.add(a.optString(i));
    return result;
  }

  static String human(String s) {
    return s.replace('_', ' ');
  }

  Spinner selection(String label, List<String> values, String value) {
    List<String> titles = new ArrayList<>();
    for (String v : values) titles.add(human(v));
    Spinner control = app.drop(label, titles);
    control.setSelection(Math.max(0, values.indexOf(value)));
    return control;
  }

  static int number(EditText field, int min, int max) {
    try {
      int n = Integer.parseInt(value(field));
      if (n >= min && n <= max) return n;
    } catch (NumberFormatException ignored) {
    }
    invalid(field, "Enter a whole number from " + min + " to " + max);
    throw new Invalid();
  }

  EditText integer(String label, int n) {
    return form.field(
        label,
        label,
        String.valueOf(n),
        InputType.TYPE_CLASS_NUMBER | InputType.TYPE_NUMBER_FLAG_SIGNED,
        9);
  }

  static String text(JSONObject obj, String key) {
    JSONObject values = obj.optJSONObject(key);
    return values == null ? "" : val(values, "en");
  }

  void review() {
    open("SKU & review");
    EditText sku = field("Internal SKU", val(p, "sku"), 80);
    app.note(
        "Changing the internal reference keeps existing barcode links. Hide a published product"
            + " before marking it for review.");
    CheckBox review = form.check("Requires review", p.optBoolean("reviewRequired"));
    EditText notes = field("Review notes", val(p, "reviewNote"), 2000);
    button(
        () -> {
          JSONObject patch = obj();
          if (!required(sku).equals(val(p, "sku"))) put(patch, "sku", value(sku));
          if (review.isChecked() && p.optBoolean("active")) {
            app.toast("Hide this product first");
            return;
          }
          if (review.isChecked() != p.optBoolean("reviewRequired"))
            put(patch, "reviewRequired", review.isChecked());
          if (!value(notes).equals(val(p, "reviewNote")))
            put(patch, "reviewNote", value(notes).isEmpty() ? JSONObject.NULL : value(notes));
          edit(
              patch,
              "SKU · "
                  + value(sku)
                  + "\n"
                  + (review.isChecked() ? "Review required" : "Review cleared")
                  + "\n"
                  + value(notes));
        });
  }

  final List<String> stations = Arrays.asList("general", "bar", "hot", "cold", "pastry");
  final List<String> windows = Arrays.asList("breakfast", "lunch", "dinner", "late_night");

  final Map<String, JSONObject> pending = new LinkedHashMap<>();
  String outletFilter = "All";

  Integer stagedBase;

  JSONObject base() {
    return stagedBase == null ? p : obj("basePriceMinor", stagedBase);
  }

  JSONObject combined() {
    JSONObject product = patch(p);
    if (stagedBase != null) put(product, "basePriceMinor", stagedBase);
    List<String> ids = new ArrayList<>();
    for (JSONObject f : rows(p, "offers"))
      if (f.optBoolean("assigned")) ids.add(val(f, "outletId"));
    List<JSONObject> edits = rows(product, "outlets");
    for (String key : pending.keySet()) {
      JSONObject row = pending.get(key);
      boolean now = strings(row, "assignedOutletIds").contains(key);
      if (row.has("assignedOutletIds")) {
        ids.remove(key);
        if (now) ids.add(key);
      }
      for (JSONObject f : rows(row, "outlets"))
        if (key.equals(val(f, "outletId"))) {
          edits.removeIf(o -> key.equals(val(o, "outletId")));
          edits.add(f);
        }
    }
    if (pending.values().stream().anyMatch(o -> o.has("assignedOutletIds")))
      put(product, "assignedOutletIds", new JSONArray(ids));
    put(product, "outlets", new JSONArray(edits));
    return product;
  }

  void locations() {
    open("Outlets & service");
    EditText defaultPrice =
        form.money(
            "Shared default · " + val(app.model, "currency"),
            "Price",
            decimal(base(), "basePriceMinor"));
    app.secondary(
        "Stage default price",
        () -> {
          try {
            int n = amount(defaultPrice);
            stagedBase = p.optInt("basePriceMinor", -1) == n ? null : n;
            locations();
          } catch (Pricing.Invalid ignored) {
          }
        });
    if (stagedBase != null)
      app.secondary(
          "Undo staged default",
          () -> {
            stagedBase = null;
            locations();
          });
    if (pending.isEmpty() && stagedBase == null)
      app.primary("Manage prices", () -> form.edit(p, editor.previous));
    else {
      app.primary(
          stagedBase == null
              ? "Review " + pending.size() + " outlet changes"
              : "Review default & " + pending.size() + " outlet changes",
          () -> {
            JSONArray entries = new JSONArray().put(combined());
            submit(
                obj("action", "workspace", "products", entries),
                PriceReview.describe(app, entries));
          });
      app.secondary(
          "Discard outlet draft",
          () ->
              app.decision(
                  "Discard draft?",
                  "All staged outlet changes will be lost.",
                  "Discard",
                  true,
                  () -> {
                    pending.clear();
                    stagedBase = null;
                    locations();
                  }));
      app.back =
          () ->
              app.decision(
                  "Discard draft?",
                  "All staged outlet changes will be lost.",
                  "Discard",
                  true,
                  () -> {
                    pending.clear();
                    stagedBase = null;
                    show();
                  });
    }
    LinearLayout bar = app.row(app.body);
    for (String k : Arrays.asList("All", "Assigned", "Custom"))
      app.button(
          bar,
          k,
          k.equals(outletFilter) ? INK : MINT,
          () -> {
            outletFilter = k;
            locations();
          });
    for (JSONObject inactive : rows(config, "inactive")) {
      JSONObject f = Pricing.binding(p, id(inactive));
      app.note(
          text(inactive, "nameI18n")
              + " · Inactive outlet"
              + (f == null
                  ? " · Unassigned"
                  : " · "
                      + display(f)
                      + " · "
                      + (f.optBoolean("assigned") ? "Assigned" : "Unassigned")));
    }

    app.note(
        "Open an outlet to change where and when this product is sold. Pausing or unassigning"
            + " preserves prices and stock.");
    for (JSONObject o : outlets) {
      JSONObject listing = null;
      for (JSONObject f : rows(p, "offers")) if (id(o).equals(val(f, "outletId"))) listing = f;
      if (outletFilter.equals("Assigned") && (listing == null || !listing.optBoolean("assigned")))
        continue;
      if (outletFilter.equals("Custom")
          && (listing == null || !"custom".equals(val(listing, "priceMode")))) continue;
      JSONObject offer = listing;
      if (pending.containsKey(id(o))) {
        app.secondary(name(o) + " · Edit draft", () -> location(o, offer));
        app.secondary(
            name(o) + " · Undo draft",
            () -> {
              pending.remove(id(o));
              locations();
            });
        continue;
      }

      app.tile(
          app.body,
          "box",
          name(o),
          offer == null || !offer.optBoolean("assigned")
              ? "Unassigned"
              : display(offer)
                  + "  ·  "
                  + (offer.optBoolean("isAvailable") ? "Available" : "Paused")
                  + "  ·  "
                  + (offer.optBoolean("routed") ? "Routed supply" : human(val(offer, "stockMode")))
                  + " stock"
                  + (offer.has("capacity") ? " · " + offer.optLong("capacity") + " sellable" : ""),
          INK,
          MINT,
          () -> location(o, offer));
    }
  }

  JSONObject copyOffer(JSONObject o) {
    JSONObject result = obj();
    Iterator<String> keys = o.keys();
    while (keys.hasNext()) {
      String k = keys.next();
      put(result, k, o.opt(k));
    }
    return result;
  }

  void location(JSONObject outlet, JSONObject offer) {
    app.page(name(outlet), this::locations);
    app.section(name(p));
    boolean existing = offer != null, assigned = existing && offer.optBoolean("assigned");
    JSONObject f =
        existing
            ? copyOffer(offer)
            : obj(
                "kitchenStation",
                val(p, "kitchenStation"),
                "stockMode",
                "shared",
                "isAvailable",
                true);
    JSONObject staged = pending.get(id(outlet));
    if (staged != null)
      for (JSONObject row : rows(staged, "outlets"))
        if (id(outlet).equals(val(row, "outletId"))) {
          Iterator<String> keys = row.keys();
          while (keys.hasNext()) {
            String k = keys.next();
            put(f, k, row.opt(k));
          }
        }
    CheckBox assign =
        form.check(
            "Assigned to this outlet",
            staged != null && staged.has("assignedOutletIds")
                ? strings(staged, "assignedOutletIds").contains(id(outlet))
                : assigned);
    CheckBox available = form.check("Available for orders", f.optBoolean("isAvailable"));
    CheckBox custom =
        form.check(
            "Use a custom price",
            existing || staged != null
                ? "custom".equals(val(f, "priceMode"))
                : base().isNull("basePriceMinor"));
    app.note(
        "Default price · "
            + (base().isNull("basePriceMinor")
                ? "Not set"
                : val(app.model, "currency") + " " + decimal(base(), "basePriceMinor")));
    EditText price =
        form.money(
            "Outlet price · "
                + (existing || staged != null
                    ? f.optString("currency", val(app.model, "currency"))
                    : val(app.model, "currency")),
            "Price",
            existing || staged != null
                ? decimal(f, "priceMinor")
                : decimal(base(), "basePriceMinor"));
    price.setEnabled(custom.isChecked());
    custom.setOnCheckedChangeListener((v, b) -> price.setEnabled(b));
    Spinner station = selection("Preparation station", stations, val(f, "kitchenStation"));
    CheckBox local = form.check("Use separate outlet stock", "outlet".equals(val(f, "stockMode")));
    if (f != null && f.optBoolean("routed")) {
      local.setEnabled(false);
      app.note("This outlet uses a supplying store. Manage routing in Store setup.");
    }
    app.note(
        "Switching source keeps existing balances. Count new outlet stock before taking orders.");
    CheckBox featured = form.check("Featured product", f.optBoolean("featured"));
    EditText order = integer("Display order", f.optInt("sortOrder"));
    app.section("Service periods");
    List<String> times = strings(f, "availabilityWindows");
    CheckBox all = form.check("All day", times.isEmpty() || times.contains("all_day"));
    List<CheckBox> day = new ArrayList<>();
    for (String period : windows) {
      CheckBox c = form.check(human(period), times.contains(period));
      c.setEnabled(!all.isChecked());
      day.add(c);
    }
    all.setOnCheckedChangeListener(
        (v, b) -> {
          for (CheckBox c : day) c.setEnabled(!b);
        });
    CheckBox stage = form.check("Keep in draft and edit other outlets", false);
    button(
        () -> {
          JSONObject product = patch(p), edit = null;
          JSONArray assignments = new JSONArray();
          for (JSONObject old : rows(p, "offers"))
            if (!id(outlet).equals(val(old, "outletId")) && old.optBoolean("assigned"))
              assignments.put(val(old, "outletId"));
          for (JSONObject entry : rows(product, "outlets"))
            if (id(outlet).equals(val(entry, "outletId"))) edit = entry;
          if (assign.isChecked()) assignments.put(id(outlet));
          if (assign.isChecked() != assigned) put(product, "assignedOutletIds", assignments);
          if (!assign.isChecked() && !assigned) {
            app.toast("Select this outlet to assign it");
            return;
          }
          String summary = name(outlet) + " · Remove assignment";
          if (assign.isChecked()) {
            if (edit == null) {
              edit = obj("outletId", id(outlet), "expectedRevision", JSONObject.NULL);
              product.optJSONArray("outlets").put(edit);
            }
            if (!custom.isChecked() && base().isNull("basePriceMinor")) {
              app.toast("Set a default price or use a custom price");
              return;
            }
            int amount = custom.isChecked() ? amount(price) : base().optInt("basePriceMinor");
            String mode = custom.isChecked() ? "custom" : "default";
            if (!existing
                || !mode.equals(val(offer, "priceMode"))
                || custom.isChecked() && amount != offer.optInt("priceMinor")) {
              put(edit, "priceMode", mode);
              if (custom.isChecked()) put(edit, "priceMinor", amount);
            }
            put(edit, "isAvailable", available.isChecked());
            put(edit, "featured", featured.isChecked());
            put(edit, "sortOrder", number(order, -100000, 100000));
            put(edit, "stockMode", local.isChecked() ? "outlet" : "shared");
            put(edit, "kitchenStation", stations.get(station.getSelectedItemPosition()));
            List<String> periods = new ArrayList<>();
            if (all.isChecked()) periods.add("all_day");
            else
              for (int i = 0; i < day.size(); i++)
                if (day.get(i).isChecked()) periods.add(windows.get(i));
            if (periods.isEmpty()) {
              app.toast("Select a service period");
              return;
            }
            put(edit, "availabilityWindows", new JSONArray(periods));
            summary =
                name(outlet)
                    + " · "
                    + (available.isChecked() ? "Available" : "Paused")
                    + "\n"
                    + mode
                    + " price · "
                    + java.math.BigDecimal.valueOf(amount, 2)
                    + "\n"
                    + human(String.join(", ", periods))
                    + "\n"
                    + val(edit, "kitchenStation")
                    + " · "
                    + val(edit, "stockMode")
                    + " stock\nOrder "
                    + value(order)
                    + (featured.isChecked() ? " · Featured" : "");
          }
          if (stage.isChecked() || !pending.isEmpty() || stagedBase != null) {
            pending.put(id(outlet), product);
            locations();
            return;
          }
          submit(obj("action", "workspace", "products", new JSONArray().put(product)), summary);
        });
  }

  void inventory() {
    open("Inventory");
    CheckBox track = form.check("Track stock", p.optBoolean("tracked"));
    EditText unit = field("Stock unit", val(p, "stockUnit"), 40);
    app.note("New balances start at zero. Record the opening stock before sale.");
    form.reviewButton(
        "Review tracking",
        () -> {
          JSONObject changes = obj();
          if (track.isChecked() != p.optBoolean("tracked"))
            put(changes, "stockTracked", track.isChecked());
          if (!required(unit).equals(val(p, "stockUnit"))) put(changes, "stockUnit", value(unit));
          edit(changes, (track.isChecked() ? "Enable" : "Disable") + " tracking · " + value(unit));
        },
        () -> form.open(id(p), editor.previous));
    app.section("Balances");
    if (p.optBoolean("tracked"))
      app.secondary("Count, receive or transfer", () -> app.stock(p, 1, this::inventory));
    List<String> keys = new ArrayList<>(), labels = new ArrayList<>();
    keys.add("shared");
    labels.add("Shared");
    for (JSONObject o : outlets) {
      JSONObject f = binding(p, id(o));
      if ((f != null && "outlet".equals(val(f, "stockMode")))
          || rows(p, "offers").stream()
              .anyMatch(binding -> id(o).equals(val(binding, "supplyLocation")))) {
        keys.add(id(o));
        labels.add(name(o));
      }
    }
    for (JSONObject b : rows(p, "balances")) {
      int index = keys.indexOf(val(b, "locationKey"));
      if (index < 0) continue;
      app.note(
          labels.get(index)
              + " · "
              + b.optInt("onHand")
              + " on hand · "
              + b.optInt("reserved")
              + " reserved · "
              + (b.optInt("onHand") - b.optInt("reserved"))
              + " free");
    }
    Spinner location = app.drop("Stock location", labels);
    List<String> kinds = Arrays.asList("receipt", "adjustment", "return");
    Spinner kind = selection("Movement", kinds, "receipt");
    EditText qty = integer("Quantity", 1), reason = field("Reason for movement", "", 500);
    String key = UUID.randomUUID().toString();
    app.note("Receipts and returns enable tracking. Use a negative adjustment to record a loss.");
    button(
        () -> {
          String code = keys.get(location.getSelectedItemPosition()),
              type = kinds.get(kind.getSelectedItemPosition());
          int n = number(qty, type.equals("adjustment") ? -1000000 : 1, 1000000);
          if (n == 0) invalid(qty, "Enter a nonzero adjustment");
          if (required(reason).length() < 3)
            invalid(reason, "Give a reason of at least three characters");
          int rev = 0;
          for (JSONObject b : rows(p, "balances"))
            if (code.equals(val(b, "locationKey"))) rev = b.optInt("revision");
          JSONObject request = editor.request("balance");
          put(
              request,
              "entry",
              obj(
                  "locationKey",
                  code,
                  "kind",
                  type,
                  "quantity",
                  n,
                  "reason",
                  value(reason),
                  "expectedRevision",
                  rev,
                  "idempotencyKey",
                  key));
          submit(
              request,
              location.getSelectedItem() + " · " + type + " · " + n + "\n" + value(reason));
        });
  }

  List<CheckBox> choices(List<String> labels, List<String> checked) {
    List<CheckBox> boxes = new ArrayList<>();
    for (String label : labels) boxes.add(form.check(human(label), checked.contains(label)));
    return boxes;
  }

  List<String> checked(List<CheckBox> boxes, List<String> values) {
    List<String> result = new ArrayList<>();
    for (int i = 0; i < boxes.size(); i++) if (boxes.get(i).isChecked()) result.add(values.get(i));
    return result;
  }

  void tags() {
    open("Dietary & allergens");
    List<String> a = strings(config, "allergens"), d = strings(config, "dietary");
    List<String> outside = strings(p, "allergenTags");
    outside.removeAll(a);
    if (!a.isEmpty() && !outside.isEmpty()) app.note("Outside current hotel policy · " + outside);
    CheckBox clear =
        !a.isEmpty() && !outside.isEmpty()
            ? form.check("I reviewed and want to remove these historical tags", false)
            : null;
    if (!a.isEmpty()) app.section("Contains");
    List<CheckBox> allergens = choices(a, strings(p, "allergenTags"));
    app.section("Dietary labels");
    List<CheckBox> dietary = choices(d, strings(p, "dietaryTags"));
    button(
        () -> {
          if (clear != null && !clear.isChecked()) {
            app.toast("Review historical allergens before saving");
            return;
          }
          List<String> ac = checked(allergens, a), dc = checked(dietary, d);
          JSONObject changes = obj();
          if (!a.isEmpty() && !new HashSet<>(ac).equals(new HashSet<>(strings(p, "allergenTags"))))
            put(changes, "allergenTags", new JSONArray(ac));
          if (!new HashSet<>(dc).equals(new HashSet<>(strings(p, "dietaryTags"))))
            put(changes, "dietaryTags", new JSONArray(dc));
          edit(changes, (a.isEmpty() ? "" : "Contains · " + ac + "\n") + "Dietary · " + dc);
        });
  }

  void modifiers() {
    open("Modifiers");
    app.primary("Add modifier group", this::newModifier);
    app.secondary(
        "Copy from another product",
        () -> {
          app.page("Choose modifier template", this::modifiers);
          for (JSONObject item : app.products())
            for (JSONObject g : rows(item, "modifierGroups"))
              app.secondary(name(item) + " · " + text(g, "nameI18n"), () -> modifier(g, false));
        });
    for (JSONObject group : rows(p, "modifierGroups")) {
      app.secondary("Edit " + text(group, "nameI18n"), () -> modifier(group, true));
      app.section(text(group, "nameI18n"));
      app.note(
          val(group, "type")
              + " · minimum "
              + group.optInt("min")
              + " · maximum "
              + (group.isNull("max") ? "any" : val(group, "max")));
      for (JSONObject option : rows(group, "options"))
        app.note(
            text(option, "nameI18n")
                + " · "
                + decimal(option, "priceDeltaMinor")
                + " "
                + String.join(", ", strings(option, "allergenTags")));
    }
  }

  void newModifier() {
    modifier(obj(), false);
  }

  void modifier(JSONObject source, boolean revise) {
    app.page("Add modifier group", this::modifiers);
    EditText label = field("Group name", "", 150);
    Spinner type = app.drop("Selection", Arrays.asList("Single", "Multiple"));
    EditText min = integer("Minimum choices", 0), max = integer("Maximum choices", 1);
    List<String> allergens = strings(config, "allergens");
    label.setText(text(source, "nameI18n"));
    type.setSelection("multiple".equals(val(source, "type")) ? 1 : 0);
    min.setText("" + source.optInt("min"));
    max.setText("" + source.optInt("max", 1));
    class Option {
      String key = "";
      EditText title = field("Option name", "", 160);
      EditText price =
          form.field(
              "Price adjustment",
              "0.00",
              "0.00",
              2 | InputType.TYPE_NUMBER_FLAG_DECIMAL | InputType.TYPE_NUMBER_FLAG_SIGNED,
              14);
      List<CheckBox> tags = new ArrayList<>();

      Option() {
        if (!allergens.isEmpty()) {
          Button b =
              app.secondary(
                  "Choose allergens",
                  () -> {
                    for (CheckBox box : tags) box.setVisibility(box.isShown() ? 8 : 0);
                  });
          tags = choices(allergens, Collections.emptyList());
          for (CheckBox box : tags) box.setVisibility(8);
        }
      }

      JSONObject entry() {
        String s = value(price);
        int n;
        try {
          n = s.startsWith("-") ? -minor(s.substring(1)) : minor(s);
        } catch (Exception e) {
          invalid(price, "Use a valid amount");
          throw new Invalid();
        }
        return obj(
            "nameI18n",
            obj("en", required(title)),
            "priceDeltaMinor",
            n,
            "allergenTags",
            new JSONArray(checked(tags, allergens)));
      }
    }
    List<Option> options = new ArrayList<>();
    LinearLayout host = app.place(app.body, app.layout(1, 0), -2);
    Runnable add =
        () -> {
          LinearLayout outer = app.body;
          app.body = host;
          app.section("Option " + (options.size() + 1));
          options.add(new Option());
          app.body = outer;
        };
    List<JSONObject> existing = rows(source, "options");
    if (existing.isEmpty()) add.run();
    for (JSONObject entry : existing) {
      add.run();
      Option o = options.get(options.size() - 1);
      o.key = id(entry);
      o.title.setText(text(entry, "nameI18n"));
      o.price.setText(decimal(entry, "priceDeltaMinor"));
      for (int k = 0; k < o.tags.size(); k++)
        o.tags.get(k).setChecked(strings(entry, "allergenTags").contains(allergens.get(k)));
    }
    app.secondary("Add choice", add);
    app.note("Leave unwanted option names blank to omit them.");
    button(
        () -> {
          int low = number(min, 0, 100), high = number(max, 1, 100);
          JSONArray entries = new JSONArray();
          List<String> lines = new ArrayList<>();
          for (Option o : options)
            if (!value(o.title).isEmpty()) {
              entries.put(o.entry());
              lines.add(value(o.title) + " · " + value(o.price));
            }
          if (high > entries.length()
              || high < low
              || type.getSelectedItemPosition() == 0 && high != 1)
            invalid(max, "Check the minimum, maximum and number of choices");
          JSONObject req = editor.request(revise ? "reviseModifier" : "modifier");
          if (revise) {
            JSONArray ids = new JSONArray();
            for (Option o : options)
              if (!value(o.title).isEmpty()) ids.put(o.key.isEmpty() ? JSONObject.NULL : o.key);
            put(req, "optionIds", ids);
            put(req, "groupId", id(source));
            lines.add("Blank options will be removed from this group.");
          }
          put(
              req,
              "group",
              obj(
                  "nameI18n",
                  obj("en", required(label)),
                  "type",
                  type.getSelectedItemPosition() == 0 ? "single" : "multiple",
                  "min",
                  low,
                  "max",
                  high,
                  "options",
                  entries));
          submit(
              req,
              value(label) + " · choose " + low + "–" + high + "\n" + String.join("\n", lines));
        });
  }

  void translations() {
    open("Translations");
    List<String> languages = strings(config, "languages");
    for (String lang : languages) {
      JSONObject latest = null;
      for (JSONObject t : rows(p, "translations"))
        if (lang.equals(val(t, "language"))) {
          latest = t;
          break;
        }
      JSONObject current = latest == null ? obj() : latest;
      app.tile(
          app.body,
          "edit",
          Locale.forLanguageTag(lang).getDisplayLanguage(Locale.ENGLISH) + " · " + lang,
          latest == null
              ? "Add translation"
              : name(latest) + " · " + val(latest, "status") + " · v" + latest.optInt("version"),
          INK,
          MINT,
          () -> translation(lang, current));
    }
  }

  void translation(String lang, JSONObject current) {
    app.page("Translation · " + lang, this::translations);
    app.note("Original · " + name(p) + "\n" + val(p, "description"));
    EditText title = field("Translated name", name(current), 200),
        desc = field("Translated description", val(current, "description"), 4000);
    EditText disclosure =
        strings(config, "allergens").isEmpty()
            ? null
            : field("Allergen disclosure", val(current, "allergenDisclosure"), 4000);
    CheckBox approved = form.check("Approve this version", false);
    button(
        () -> {
          JSONObject req = editor.request("translation");
          JSONObject entry =
              obj(
                  "language",
                  lang,
                  "name",
                  required(title),
                  "description",
                  value(desc),
                  "status",
                  approved.isChecked() ? "approved" : "pending");
          if (disclosure != null) put(entry, "allergenDisclosure", value(disclosure));
          put(req, "version", current.optInt("version"));
          put(req, "entry", entry);
          submit(
              req, lang + " · " + val(entry, "status") + "\n" + value(title) + "\n" + value(desc));
        });
    for (JSONObject t : rows(p, "translations"))
      if (lang.equals(val(t, "language")))
        app.note(
            "v"
                + t.optInt("version")
                + " · "
                + val(t, "status")
                + " · "
                + name(t)
                + "\n"
                + val(t, "description")
                + (disclosure == null ? "" : "\n" + val(t, "allergenDisclosure")));
  }

  void history() {
    open("Change history");
    app.note("Most recent 100 changes and 30 movements per balance");
    Api api = app.api;
    String path = app.path();
    JSONObject req = editor.request("history");
    app.job(
        () -> api.save(path, req),
        result -> {
          if (rows(result, "events").isEmpty()) app.note("No product changes recorded.");
          for (JSONObject b : rows(result, "balances")) {
            String key = val(b, "locationKey");
            for (JSONObject outlet : outlets) if (id(outlet).equals(key)) key = name(outlet);
            app.section(key + " · " + b.optInt("onHand") + " on hand");
            for (JSONObject r : rows(b, "reservations"))
              app.note("Reserved · " + r.optInt("quantity") + " · " + val(r, "orderId"));
            for (JSONObject m : rows(b, "movements"))
              app.note(
                  val(m, "createdAt")
                      + " · "
                      + val(m, "kind")
                      + " · "
                      + m.optInt("quantity")
                      + "\n"
                      + val(m, "reason"));
          }
          for (JSONObject e : rows(result, "events")) {
            LinearLayout card = app.card(app.WHITE);
            app.text(
                card,
                human(val(e, "action").replace("catalog.", "").replace('.', ' ')),
                16,
                INK,
                true);
            String actor = val(e, "actorId");
            for (JSONObject u : rows(app.model, "people")) if (id(u).equals(actor)) actor = name(u);
            app.text(card, val(e, "createdAt") + "  ·  " + actor, 13, GRAY, false);
            TextView details =
                app.text(
                    card,
                    "Before\n"
                        + Drafts.describe(app, e.opt("before"))
                        + "\nAfter\n"
                        + Drafts.describe(app, e.opt("after")),
                    14,
                    INK,
                    false);
            details.setVisibility(8);
            app.button(
                card,
                "Before & after",
                MINT,
                () -> details.setVisibility(details.isShown() ? 8 : 0));
            JSONObject before = e.optJSONObject("before"), after = e.optJSONObject("after");
            JSONObject saved = before == null ? null : before.optJSONObject("details"),
                fields = after == null ? null : after.optJSONObject("changes");
            if (saved != null && fields != null) {
              JSONObject restore = obj();
              for (java.util.Iterator<String> keys = fields.keys(); keys.hasNext(); ) {
                String key = keys.next();
                if (saved.has(key)) put(restore, key, saved.opt(key));
              }
              if (restore.length() > 0)
                app.button(
                    card,
                    "Review restoration",
                    MINT,
                    () ->
                        edit(
                            restore,
                            "Replace these fields with their earlier values?\n"
                                + Drafts.describe(app, restore)));
            }
          }
        },
        null);
  }

  void gallery() {
    open("Gallery layout");
    List<String> modes = Arrays.asList("Hotel default", "contain", "cover");
    Spinner fit = selection("Image fit", modes, val(p, "imageFit"));
    List<JSONObject> images = rows(p, "photos");
    List<EditText> alts = new ArrayList<>();
    List<Spinner> positions = new ArrayList<>();
    List<String> labels = new ArrayList<>();
    for (int i = 1; i <= images.size(); i++) labels.add(i == 1 ? "1 · Cover" : "" + i);
    for (JSONObject photo : images) {
      app.photos.show(app.card(app.WHITE), obj("image", val(photo, "url")), 128);
      Spinner position = app.drop("Display position", labels);
      position.setSelection(positions.size());
      positions.add(position);
      alts.add(field("Alternative text", val(photo, "alt"), 200));
      if (!val(photo, "sourceUrl").isEmpty()) app.note(val(photo, "sourceUrl"));
    }
    button(
        () -> {
          JSONObject[] result = new JSONObject[images.size()];
          for (int i = 0; i < images.size(); i++) {
            int pos = positions.get(i).getSelectedItemPosition();
            if (result[pos] != null) {
              app.toast("Choose a different position for each photo");
              return;
            }
            result[pos] = obj("url", val(images.get(i), "url"), "alt", value(alts.get(i)));
          }
          JSONObject req = editor.request("arrange");
          put(
              req,
              "imageFit",
              fit.getSelectedItemPosition() == 0 ? JSONObject.NULL : fit.getSelectedItem());
          put(req, "photos", new JSONArray(Arrays.asList(result)));
          submit(req, "Update " + result.length + " photos · " + fit.getSelectedItem());
        });
  }
}
