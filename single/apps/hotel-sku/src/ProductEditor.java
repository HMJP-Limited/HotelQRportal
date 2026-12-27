package com.hotelqr.sku;

import static com.hotelqr.sku.Main.*;
import static com.hotelqr.sku.Pricing.*;

import android.text.InputType;
import android.widget.*;
import java.util.*;
import org.json.*;

final class ProductEditor {
  final Main app;
  final JSONObject item;
  final Pricing form;
  final Runnable back, previous;

  ProductEditor(Main app, JSONObject item, Runnable previous) {
    this.app = app;
    this.item = item;
    this.previous = previous;
    form = new Pricing(app);
    back = () -> app.details(item, previous);
  }

  JSONObject request(String action) {
    return obj(
        "action", action, "menuItemId", id(item), "expectedRevision", item.optInt("revision"));
  }

  void save(JSONObject payload, String label) {
    form.save(payload, label, result -> form.open(id(item), previous));
  }

  void actions() {
    app.section("Product management");
    if (app.model.has("studio"))
      app.tile(
          app.body,
          "box",
          "Product Studio",
          "Outlets, inventory, extras, languages, history and printing",
          INK,
          MINT,
          new Studio(this)::show);
    app.tile(
        app.body,
        "edit",
        "Edit product",
        "Name, description, category and pack details",
        app.TEAL,
        MINT,
        this::edit);
    app.tile(
        app.body,
        "camera",
        "Product photos",
        rows(item, "photos").size() + " of 5  ·  Camera or gallery",
        INK,
        0xffffefd3,
        this::photos);
    boolean active = item.optBoolean("active");
    app.tile(
        app.body,
        active ? "hide" : "check",
        active ? "Hide product" : "Publish product",
        active ? "Remove from sale across outlets" : "Review outlet prices and availability",
        active ? app.RED : app.TEAL,
        active ? 0xffffebe6 : MINT,
        this::visibility);
  }

  void edit() {
    app.page("Edit product", back);
    app.note(
        val(item, "sku")
            + "  ·  Changes apply across the hotel. Existing barcodes and prices stay in place.");
    EditText title = form.field("Product name", "Product name", name(item), 1, 200);
    EditText desc =
        form.field(
            "Description",
            "Product description",
            val(item, "description"),
            InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_MULTI_LINE,
            4000);
    desc.setSingleLine(false);
    desc.setMinLines(2);
    desc.setMaxLines(6);
    List<String> cats = new ArrayList<>(), ids = new ArrayList<>();
    cats.add("Uncategorised");
    ids.add("");
    for (JSONObject c : rows(app.model, "categories")) {
      cats.add(name(c));
      ids.add(id(c));
    }
    String before = val(item, "categoryId");
    if (!ids.contains(before)) {
      cats.add("Keep inactive category");
      ids.add(before);
    }
    Spinner cat = app.drop("Category", cats);
    cat.setSelection(ids.indexOf(before));
    EditText brand = form.field("Brand", "Brand", val(item, "brand"), 1, 120);
    EditText size = form.field("Pack size", "Pack size", val(item, "size"), 1, 120);
    Spinner alcohol =
        app.drop(
            "Alcohol classification",
            Arrays.asList("Unknown / not applicable", "Alcoholic", "Non-alcoholic"));
    int initialAlcohol = item.isNull("alcoholic") ? 0 : item.optBoolean("alcoholic") ? 1 : 2;
    alcohol.setSelection(initialAlcohol);
    List<String> stations = Arrays.asList("General", "Hot", "Cold", "Bar", "Pastry");
    Spinner station = app.drop("Default preparation station", stations);
    for (int i = 0; i < stations.size(); i++)
      if (stations.get(i).equalsIgnoreCase(val(item, "kitchenStation"))) station.setSelection(i);
    app.note(
        "The default station applies to new outlet listings. Existing station settings stay in"
            + " place.");
    form.reviewButton(
        "Review changes",
        () -> {
          JSONObject changes = obj();
          List<String> review = new ArrayList<>();
          String next = required(title);
          if (!next.equals(name(item))) {
            put(changes, "name", next);
            review.add("Name · " + next);
          }
          if (!value(desc).equals(val(item, "description"))) {
            put(changes, "description", value(desc));
            review.add("Description · " + (value(desc).isEmpty() ? "Clear" : value(desc)));
          }
          String selected = ids.get(cat.getSelectedItemPosition());
          if (!selected.equals(before)) {
            put(changes, "categoryId", selected.isEmpty() ? JSONObject.NULL : selected);
            review.add("Category · " + cat.getSelectedItem());
          }
          if (!value(brand).equals(val(item, "brand"))) {
            put(changes, "brand", value(brand).isEmpty() ? JSONObject.NULL : value(brand));
            review.add("Brand · " + (value(brand).isEmpty() ? "Clear" : value(brand)));
          }
          if (!value(size).equals(val(item, "size"))) {
            put(changes, "packageSize", value(size).isEmpty() ? JSONObject.NULL : value(size));
            review.add("Pack size · " + (value(size).isEmpty() ? "Clear" : value(size)));
          }
          if (alcohol.getSelectedItemPosition() != initialAlcohol) {
            put(
                changes,
                "alcoholic",
                alcohol.getSelectedItemPosition() == 0
                    ? JSONObject.NULL
                    : alcohol.getSelectedItemPosition() == 1);
            review.add("Alcohol · " + alcohol.getSelectedItem());
          }
          String kitchen = station.getSelectedItem().toString().toLowerCase(Locale.ROOT);
          if (!kitchen.equals(val(item, "kitchenStation"))) {
            put(changes, "kitchenStation", kitchen);
            review.add("Default station · " + station.getSelectedItem());
          }
          if (changes.length() == 0) {
            app.toast("No changes to save");
            return;
          }
          JSONObject payload = request("edit");
          put(payload, "changes", changes);
          app.decision(
              "Update " + name(item) + "?",
              String.join("\n", review),
              "Save changes",
              false,
              () -> save(payload, "Product updated"));
        },
        () -> form.open(id(item), previous));
    EditGuard.watch(app, id(item) + "." + item.optInt("revision"));
  }

  void visibility() {
    boolean publish = !item.optBoolean("active");
    JSONObject payload = patch(item);
    put(payload, "action", "visibility");
    put(payload, "active", publish);
    if (!publish) {
      app.decision(
          "Hide " + name(item) + "?",
          "This removes it from sale at all outlets. Prices, photos and barcodes will be kept.",
          "Confirm hide",
          true,
          () -> save(payload, "Product hidden"));
      return;
    }
    app.page("Publish product", back);
    app.productCard(item);
    if (item.optBoolean("reviewRequired")) {
      app.section("Review required");
      app.note(val(item, "reviewNote"));
      app.note("Complete the review in Product Studio before publishing.");
      app.secondary("Back to product", back);
      return;
    }
    List<JSONObject> outlets = rows(app.model, "outlets");
    boolean initial = rows(item, "offers").isEmpty();
    List<CheckBox> checks = new ArrayList<>();
    List<String> lines = new ArrayList<>();
    if (initial) {
      app.section("First outlet listings");
      app.note(
          "Select where this product will be sold. Each selected outlet will use the default"
              + " price.");
    } else {
      app.section("Current listings");
      for (JSONObject outlet : outlets) {
        JSONObject f = binding(item, id(outlet));
        if (f == null) continue;
        String line =
            name(outlet) + " · " + display(f) + (f.optBoolean("isAvailable") ? "" : " · Paused");
        lines.add(line);
        app.text(app.card(app.WHITE), line, 15, INK, true);
      }
      app.note("Publishing keeps existing prices, stock limits, schedules and pauses.");
    }
    if (outlets.isEmpty() || (!initial && lines.isEmpty())) {
      app.note("Assign an active outlet in Product Studio first.");
      return;
    }
    EditText price =
        initial
            ? form.money(
                "Selling price · " + val(app.model, "currency"),
                "Default selling price",
                decimal(item, "basePriceMinor"))
            : null;
    if (initial) for (JSONObject o : outlets) checks.add(form.check(name(o), false));
    form.reviewButton(
        "Review publication",
        () -> {
          String summary = String.join("\n", lines);
          if (initial) {
            int amount = amount(price);
            JSONArray ids = new JSONArray();
            List<String> names = new ArrayList<>();
            for (int i = 0; i < checks.size(); i++)
              if (checks.get(i).isChecked()) {
                ids.put(id(outlets.get(i)));
                names.add(name(outlets.get(i)));
              }
            if (ids.length() == 0) {
              app.toast("Choose at least one outlet");
              return;
            }
            put(payload, "initial", obj("priceMinor", amount, "outletIds", ids));
            summary =
                val(app.model, "currency") + " " + value(price) + "\n" + String.join("\n", names);
          }
          app.decision(
              "Publish " + name(item) + "?",
              summary,
              "Confirm publication",
              false,
              () -> save(payload, "Product published"));
        },
        () -> form.open(id(item), previous));
  }

  void browse(String address) {
    try {
      app.startActivity(
          new android.content.Intent(
              android.content.Intent.ACTION_VIEW, android.net.Uri.parse(address)));
    } catch (RuntimeException e) {
      app.toast("Browser unavailable");
    }
  }

  void photos() {
    app.page("Product photos", back);
    app.secondary(
        "Find product images",
        () ->
            browse(
                "https://www.google.com/search?tbm=isch&q="
                    + android.net.Uri.encode(name(item) + " " + val(item, "size"))));
    for (JSONObject photo : rows(item, "photos"))
      if (val(photo, "sourceUrl").matches("https?://.+"))
        app.secondary(
            "View source · " + android.net.Uri.parse(val(photo, "sourceUrl")).getHost(),
            () -> browse(val(photo, "sourceUrl")));
    List<JSONObject> photos = rows(item, "photos");
    app.section(name(item));
    app.note(photos.size() + " of 5 photos  ·  The cover appears in the product grid.");
    if (photos.size() < 5) {
      app.primary("Take photo", () -> app.capture.choose(this, null, true));
      app.secondary("Choose from gallery", () -> app.capture.choose(this, null, false));
    } else app.note("Replace or remove a photo to add another.");
    if (app.model.has("studio") && !photos.isEmpty())
      app.secondary("Order, image fit & alt text", new Studio(this)::gallery);
    for (int i = 0; i < photos.size(); i++) {
      JSONObject photo = photos.get(i);
      String url = val(photo, "url");
      LinearLayout card = app.card(app.WHITE);
      app.photos.show(card, obj("image", url), 184);
      app.text(card, i == 0 ? "Cover photo" : "Photo " + (i + 1), 16, INK, true);
      if (i > 0) app.button(card, "Make cover", MINT, () -> changePhoto(url, true));
      LinearLayout actions = app.row(card);
      app.button(
          actions,
          "Replace",
          PAPER,
          () -> {
            LinearLayout panel =
                app.sheet(
                    "Replace photo", "The current photo will stay until you save a replacement.");
            app.button(panel, "Take photo", INK, () -> app.capture.choose(this, url, true));
            app.button(
                panel, "Choose from gallery", MINT, () -> app.capture.choose(this, url, false));
          });
      app.button(actions, "Remove", PAPER, () -> changePhoto(url, false)).setTextColor(app.RED);
    }
    app.secondary("Back to product", back);
  }

  void changePhoto(String url, boolean cover) {
    JSONObject payload = request("gallery");
    put(payload, "operation", cover ? "cover" : "remove");
    put(payload, "url", url);
    app.decision(
        cover ? "Change cover photo?" : "Remove photo?",
        name(item)
            + " · "
            + (cover
                ? "This photo will be shown first."
                : "If you remove the cover, the next photo becomes the cover."),
        cover ? "Set cover" : "Remove photo",
        !cover,
        () -> save(payload, "Photos updated"));
  }
}
