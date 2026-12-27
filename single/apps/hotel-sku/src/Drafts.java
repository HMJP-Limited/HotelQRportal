package com.hotelqr.sku;

import static com.hotelqr.sku.Main.*;

import android.widget.*;
import java.util.*;
import org.json.*;

/**
 * Deliberately separate from automatic barcode retries. Financial and catalogue writes need review.
 */
final class Drafts {
  final Main app;
  final String key;

  Drafts(Main app) {
    this.app = app;
    key = "studio.drafts." + app.scope;
  }

  boolean allowed() {
    return app.access != null
        && app.access.optBoolean("admin")
        && app.settings.optBoolean("offline");
  }

  JSONObject all() {
    try {
      return new JSONObject(Vault.read(app, key, "{}"));
    } catch (JSONException e) {
      return obj();
    }
  }

  boolean store(JSONObject drafts) {
    return Vault.write(app, key, drafts.toString());
  }

  void offer(JSONObject payload) {
    String action = val(payload, "action");
    if (!allowed() || action.equals("operation")) {
      app.toast("Connection lost. Reload the catalogue to verify whether the save completed.");
      return;
    }
    app.decision(
        "Keep a local draft?",
        "Review server changes before submitting. Drafts are available under"
            + " Queue after signing back into this hotel.",
        "Keep draft",
        false,
        () -> {
          JSONObject drafts = all();
          String data = payload.toString();
          for (Iterator<String> i = drafts.keys(); i.hasNext(); )
            if (data.equals(drafts.optString(i.next()))) {
              app.queue();
              return;
            }
          if (drafts.length() >= 25 || drafts.toString().length() + data.length() > 8000000) {
            app.toast("Resolve older drafts first.");
            return;
          }
          Pricing.put(drafts, UUID.randomUUID().toString(), payload);
          if (store(drafts)) app.queue();
        });
  }

  void remove(String id) {
    JSONObject drafts = all();
    drafts.remove(id);
    store(drafts);
  }

  void list() {
    if (!allowed()) return;
    JSONObject drafts = all();
    if (drafts.length() == 0) return;
    app.section("Product drafts · " + drafts.length());
    for (Iterator<String> i = drafts.keys(); i.hasNext(); ) {
      String k = i.next();
      JSONObject data = drafts.optJSONObject(k);
      JSONObject p = app.product(val(data, "menuItemId"));
      app.tile(
          app.body,
          "edit",
          val(data, "action")
              + " · "
              + (data.has("product")
                  ? val(data.optJSONObject("product"), "sku")
                  : p == null ? rows(data, "products").size() + " products" : name(p)),
          "Check latest version before sending",
          INK,
          MINT,
          () -> review(k, data, false));
    }
    app.section("Barcode scans");
  }

  static String describe(Main app, Object value) {
    if (value instanceof JSONArray) {
      JSONArray a = (JSONArray) value;
      List<String> details = new ArrayList<>();
      for (int i = 0; i < a.length(); i++) details.add(describe(app, a.opt(i)));
      return String.join("\n", details);
    }
    if (value instanceof JSONObject) {
      JSONObject o = (JSONObject) value;
      List<String> details = new ArrayList<>();
      for (Iterator<String> i = o.keys(); i.hasNext(); ) {
        String k = i.next();
        if (k.equals("data")) continue;
        if (k.equals("url") || k.equals("idempotencyKey")) continue;
        String label = k.replaceAll("([A-Z])", " $1");
        String detail = describe(app, o.opt(k));
        if (k.endsWith("Minor") && !o.isNull(k)) {
          label = label.replace(" Minor", "");
          detail = Pricing.decimal(o, k);
        }
        details.add(label + " · " + detail);
      }
      return String.join("\n", details);
    }
    String s = String.valueOf(value);
    if (s.length() == 36) {
      for (JSONObject o : rows(app.model, "outlets")) if (id(o).equals(s)) return name(o);
      JSONObject p = app.product(s);
      if (p != null) return name(p);
    }
    return s;
  }

  void review(String key, JSONObject data, boolean fresh) {
    app.page("Review draft", app::queue);
    if ("photo".equals(val(data, "action")))
      app.place(app.card(app.WHITE), new ImageView(app), app.dp(185))
          .setImageBitmap(PhotoStudio.decode(val(data, "data")));
    app.note(describe(app, data));
    if (data.has("products")) app.note(PriceReview.describe(app, data.optJSONArray("products")));
    Pricing form = new Pricing(app);
    if (!fresh)
      app.primary(
          "Check server version",
          () ->
              form.reload(
                  () -> {
                    if (allowed()) review(key, data, true);
                    else app.home();
                  }));
    else {
      List<JSONObject> targets =
          data.has("products") ? rows(data, "products") : Collections.singletonList(data);
      boolean conflict = false;
      if (data.has("product")) {
        targets = Collections.emptyList();
        String sku = val(data.optJSONObject("product"), "sku");
        for (JSONObject item : app.products())
          if (sku.equalsIgnoreCase(val(item, "sku"))) {
            conflict = true;
            app.secondary(
                "Current · " + name(item), () -> app.details(item, () -> review(key, data, false)));
          }
      }
      for (JSONObject target : targets) {
        JSONObject p = app.product(val(target, "menuItemId"));
        if (p == null || p.optInt("revision") != target.optInt("expectedRevision")) conflict = true;
        if (p == null) continue;
        for (JSONObject change : rows(target, "outlets")) {
          int current = -1;
          for (JSONObject f : rows(p, "offers"))
            if (val(f, "outletId").equals(val(change, "outletId"))) current = f.optInt("revision");
          if (current != change.optInt("expectedRevision", -1)) conflict = true;
        }
        app.secondary("Current · " + name(p), () -> app.details(p, () -> review(key, data, false)));
      }
      if (conflict)
        app.note(
            "The server version changed. Check whether this save already arrived. Reapply any"
                + " remaining edits on the current product, then discard this draft.");
      else
        app.primary(
            "Submit reviewed draft",
            () ->
                app.decision(
                    "Submit these changes?",
                    "Revision checks still apply.",
                    "Submit",
                    false,
                    () ->
                        form.save(
                            data,
                            "Draft submitted",
                            r -> {
                              remove(key);
                              app.queue();
                            })));
    }
    app.secondary(
        "Discard draft",
        () ->
            app.decision(
                "Discard draft?",
                "This only removes the local copy.",
                "Discard",
                true,
                () -> {
                  remove(key);
                  app.queue();
                }));
  }
}
