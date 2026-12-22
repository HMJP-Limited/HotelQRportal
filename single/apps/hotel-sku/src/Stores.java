package com.hotelqr.sku;

import static com.hotelqr.sku.Main.*;
import static com.hotelqr.sku.Pricing.*;

import android.text.InputType;
import android.widget.*;
import java.util.*;
import org.json.*;

/** Property-bound store forms. The server provides allowed actions and validates each revision. */
final class Stores {
  final Main a;
  final String draftKey, path;
  JSONObject data;
  Runnable back;

  Stores(Main a) {
    this.a = a;
    draftKey = "store-drafts:" + a.scope;
    path = a.path() + "/stores";
  }

  void load(Runnable previous) {
    back = previous;
    a.job(
        () -> a.api.call(path, null),
        d -> {
          data = d;
          home();
        },
        () -> {
          a.page("Store offline", back);
          a.note("Reconnect before approving or moving stock.");
          queue();
          a.secondary("Try again", () -> load(previous));
        });
  }

  void tile(String name, String hint, Runnable run) {
    a.tile(a.body, "stock", name, hint, INK, MINT, run);
  }

  void home() {
    a.storeScan = null;
    a.page("Store & Inventory", back, Main.Tab.QUEUE);
    int count = 0, late = 0, alerts = 0;
    for (JSONObject d : rows(data, "records")) {
      if (!rows(d, "actions").isEmpty()) count++;
      if (d.optBoolean("late")) late++;
    }
    for (JSONObject r : rows(data, "rows")) if (!val(r, "alert").isEmpty()) alerts++;
    a.note(val(data, "property") + " · " + val(data, "today"));
    if (!data.isNull("valuation")) {
      a.section(val(data, "valuation"));
      a.note("Batch and loose stock value · " + data.optInt("missing") + " missing costs");
    }
    a.primary("New document", this::actions);
    tile(
        "Your actions · " + count,
        late + " overdue across open documents",
        () -> list("To do", "", 0));
    tile("Stock alerts · " + alerts, "Low stock, expiry and variance", () -> list("Alerts", "", 0));
    a.secondary(
        "Scan stock card",
        () -> {
          a.storeScan = p -> list("Stock", val(p, "sku"), 0);
          a.scan(null, "store", this::home);
        });
    queue();
    a.section("Reports & registers");
    List<String> sections =
        new ArrayList<>(
            Arrays.asList(
                "Documents", "Pending", "Stock", "Movements", "Batches", "Reorder", "Consumption"));
    if (!data.isNull("valuation"))
      sections.addAll(Arrays.asList("Supplier costs", "Recipes", "Margins"));
    for (String s : sections) a.secondary(s, () -> list(s, "", 0));
    a.secondary("Refresh store", () -> load(back));
  }

  void actions() {
    a.page("New document", this::home);
    a.note(
        "Record physical units. Opening balances and changes to stock require independent review.");
    for (JSONObject form : rows(data, "forms"))
      a.secondary(val(form, "label"), () -> edit(form, null, new JSONObject(), this::actions));
  }

  void list(String section, String search, int page) {
    a.page(section, this::home);
    boolean docs = Arrays.asList("To do", "Pending", "Documents").contains(section);
    EditText q = a.input("Product, SKU, location or reference", search, 1);
    a.primary("Search", () -> list(section, value(q), 0));
    if (section.equals("Movements")) a.note("Last 90 days · up to 5,000 movements");
    int n = 0;
    for (JSONObject r : rows(data, docs ? "records" : "rows")) {
      if (docs) {
        if (section.equals("To do") && rows(r, "actions").isEmpty()
            || section.equals("Pending") && !r.optBoolean("open")) continue;
      } else if (section.equals("Alerts")
          ? val(r, "alert").isEmpty()
          : !section.equals(val(r, "section"))) continue;
      if (!r.toString().toLowerCase(Locale.ROOT).contains(search.toLowerCase(Locale.ROOT)))
        continue;
      if (n++ < page * 15) continue;
      if (n > page * 15 + 15) {
        a.secondary("Next 15", () -> list(section, search, page + 1));
        break;
      }
      String where = val(r, "product") + " · " + val(r, "location");
      if (docs)
        tile(
            val(r, "ref") + " · " + val(r, "kind") + " · " + val(r, "state"),
            (r.optBoolean("late") ? "Overdue · " : "")
                + where
                + " "
                + val(r.optJSONObject("details"), "name"),
            () -> detail(r, () -> list(section, search, page)));
      else {
        LinearLayout card = a.card(android.graphics.Color.WHITE);
        a.text(card, where, 15, INK, true);
        a.text(card, val(r, "detail"), 14, GRAY, false);
        if (!val(r, "alert").isEmpty()) a.text(card, val(r, "alert"), 13, 0xff9c461c, true);
        if (!val(r, "date").isEmpty()) a.text(card, val(r, "date"), 12, GRAY, false);
      }
    }
    if (n == 0) a.note("No matching records.");
    if (page > 0) a.secondary("Previous 15", () -> list(section, search, page - 1));
  }

  String summary(JSONObject d) {
    StringBuilder b =
        new StringBuilder(
            val(data, "property")
                + " · "
                + val(d, "date")
                + "\n"
                + val(d, "ref")
                + " · "
                + val(d, "kind")
                + " · "
                + val(d, "state")
                + "\n"
                + val(d, "product")
                + "\n"
                + val(d, "location")
                + "\n");
    JSONObject details = d.optJSONObject("details");
    for (Iterator<String> it = details.keys(); it.hasNext(); ) {
      String k = it.next();
      b.append(k + " · " + val(details, k) + "\n");
    }
    JSONArray audit = d.optJSONArray("audit");
    for (int i = 0; i < audit.length(); i++) b.append("\n" + audit.optString(i));
    return b.toString();
  }

  void detail(JSONObject d, Runnable previous) {
    a.page(val(d, "ref"), previous);
    a.note(summary(d));
    for (JSONObject form : rows(d, "actions"))
      a.primary(
          val(form, "label"), () -> edit(form, d, new JSONObject(), () -> detail(d, previous)));
    a.secondary(
        "Print or save PDF",
        () -> {
          Documents doc = new Documents(a, Collections.emptyList(), "");
          doc.storeText = summary(d);
          doc.print(null, false, 1);
        });
  }

  interface Read {
    String get();
  }

  static String invoiceSuggestion(String source) {
    java.util.regex.Matcher m =
        java.util.regex.Pattern.compile(
                "(?im)\\b(?:invoice|inv)\\s*(?:number|no\\.?)?\\s*[:#-]?\\s*([A-Z0-9/-]{3,50})\\b")
            .matcher(source);
    while (m.find()) if (m.group(1).matches(".*[0-9].*")) return m.group(1);
    return "";
  }

  void edit(JSONObject form, JSONObject doc, JSONObject initial, Runnable previous) {
    String title = val(form, "label"), action = val(form, "action");
    a.page(title, previous);
    if (doc != null)
      a.note(val(doc, "ref") + " · " + val(doc, "product") + " · " + val(doc, "location"));
    Map<String, Read> read = new LinkedHashMap<>();
    if (action.equals("Policy") && initial.length() == 0) {
      initial = obj("threshold", "0", "notice", "24");
      JSONObject policy = data.optJSONObject("policy");
      if (policy.length() > 0) initial = policy;
    }
    if (action.equals("Issue"))
      a.note("This records consumption only. Post any guest charge through the till.");
    if (action.equals("Deposit"))
      a.note(
          "Choose a dedicated container SKU. Enter the deposit per container and record the credit"
              + " when returned.");
    if (action.equals("Opening"))
      a.note(
          "Use once per location. Approval enables tracking. Check your sales location in Product"
              + " Studio.");
    if (action.equals("Production")) a.note("Quantity is the number of recipe batches.");
    if (action.equals("Purchase"))
      a.note("Choose a current Finance budget. Enter the price per base unit.");
    List<JSONObject> fields = rows(form, "fields");
    for (JSONObject field : fields) {
      String k = val(field, "key"),
          type = val(field, "type"),
          label = val(field, "label") + (field.optBoolean("optional") ? " (optional)" : "");
      String start = val(initial, k);
      if (type.equals("select")) {
        List<JSONObject> options = rows(field, "options");
        List<String> names = new ArrayList<>();
        names.add(options.isEmpty() ? "No options available" : "Select…");
        int index = 0;
        for (JSONObject o : options) {
          names.add(name(o));
          if (id(o).equals(start)) index = names.size() - 1;
        }
        Spinner spinner = a.drop(label, names);
        spinner.setSelection(index);
        read.put(
            k,
            () -> {
              int i = spinner.getSelectedItemPosition();
              return i > 0 ? id(options.get(i - 1)) : "";
            });
        if (k.equals("item"))
          a.secondary(
              "Scan product",
              () -> {
                JSONObject v = values(read);
                Runnable restore = () -> edit(form, doc, v, previous);
                a.storeScan =
                    p -> {
                      put(v, "item", id(p));
                      restore.run();
                    };
                a.scan(null, "store", restore);
              });
      } else {
        boolean date = type.equals("date");
        a.note(
            label
                + (date
                    ? " · YYYY-MM-DD"
                    : type.equals("decimal") ? " · " + val(data, "currency") : ""));
        EditText input =
            a.input(
                date ? "YYYY-MM-DD" : label,
                start,
                type.equals("number")
                    ? 2
                    : type.equals("decimal")
                        ? 8194
                        : type.equals("lines")
                            ? InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_MULTI_LINE
                            : 1);
        if (type.equals("lines")) {
          input.setSingleLine(false);
          input.setMinLines(3);
        }
        read.put(k, () -> value(input));
        if (k.equals("invoice")) {
          java.util.function.Consumer<String> accept =
              raw -> {
                String suggested = invoiceSuggestion(raw);
                if (suggested.isEmpty()) {
                  a.toast("No invoice number recognised. Enter it manually.");
                  return;
                }
                a.decision(
                    "Check invoice number",
                    suggested
                        + " · Compare this with the original invoice. Enter the total"
                        + " independently.",
                    "Use number",
                    false,
                    () -> input.setText(suggested));
              };
          a.secondary("Read invoice with camera", () -> a.capture.invoice(true, accept));
          a.secondary("Read invoice from photo", () -> a.capture.invoice(false, accept));
        }

        if (k.equals("qty"))
          a.secondary(
              "Convert packs to units",
              () -> {
                JSONObject v = values(read);
                for (JSONObject rule : rows(data, "rules"))
                  if (val(rule, "item").equals(val(v, "item"))
                      && val(rule, "source").equals(val(v, "source"))) {
                    try {
                      long n = Long.parseLong(value(input)) * rule.optInt("pack");
                      if (n < 1 || n > 1000000000) throw new NumberFormatException();
                      input.setText("" + n);
                      a.toast(rule.optInt("pack") + " units per pack");
                    } catch (NumberFormatException ex) {
                      a.toast("Enter a whole number of packs first.");
                    }
                    return;
                  }
                a.toast("Select an item and location with a replenishment rule first.");
              });
      }
    }
    final String[] prior = {"", ""};
    java.util.function.Consumer<Boolean> submit =
        offline -> {
          JSONObject v = values(read);
          StringBuilder description =
              new StringBuilder(
                  doc == null ? "" : val(doc, "ref") + " · " + val(doc, "product") + "\n");
          for (JSONObject f : fields) {
            String k = val(f, "key"), x = val(v, k);
            if (x.isEmpty() && !f.optBoolean("optional")) {
              a.toast("Complete " + val(f, "label"));
              return;
            }
            for (JSONObject o : rows(f, "options")) if (id(o).equals(x)) x = name(o);
            if (!x.isEmpty()) description.append(val(f, "label") + " · " + x + "\n");
          }
          if (!v.toString().equals(prior[0])) {
            prior[0] = v.toString();
            prior[1] = UUID.randomUUID().toString();
          }
          JSONObject command = obj("request", prior[1], "action", action, "values", v);
          if (doc != null) {
            put(command, "id", id(doc));
            put(command, "revision", doc.optInt("revision"));
          }
          String text = title + "\n" + description;
          JSONObject draft = obj("body", command, "text", text);
          if (offline) {
            save(draft);
            return;
          }
          a.decision(title, text, "Confirm", true, () -> send(draft, doc == null));
        };
    a.primary("Review " + title.toLowerCase(Locale.ROOT), () -> submit.accept(false));
    if (a.settings.optBoolean("offline")
        && doc == null
        && Arrays.asList("Loss", "Transfer", "Count").contains(action))
      a.secondary("Save offline draft", () -> submit.accept(true));
  }

  JSONObject values(Map<String, Read> readers) {
    JSONObject v = new JSONObject();
    for (String key : readers.keySet()) put(v, key, readers.get(key).get());
    return v;
  }

  JSONObject drafts() {
    try {
      return new JSONObject(Vault.read(a, draftKey, "{}"));
    } catch (JSONException e) {
      throw new IllegalStateException(e);
    }
  }

  void save(JSONObject draft) {
    JSONObject q = drafts();
    put(q, val(draft.optJSONObject("body"), "request"), draft);
    if (Vault.write(a, draftKey, q.toString())) {
      a.toast("Draft saved. Check the register before retrying.");
      home();
    }
  }

  void send(JSONObject draft, boolean allowDraft) {
    JSONObject command = draft.optJSONObject("body");
    String key = val(command, "request");
    a.job(
        () -> a.api.call(path, command),
        response -> {
          remove(key);
          a.toast("Recorded");
          load(back);
        },
        () -> {
          if (allowDraft && a.settings.optBoolean("offline")) save(draft);
          else a.toast("Check the register before retrying. Approval requires a connection.");
        });
  }

  void remove(String k) {
    JSONObject q = drafts();
    if (q.has(k)) {
      q.remove(k);
      Vault.write(a, draftKey, q.toString());
    }
  }

  void queue() {
    JSONObject list = drafts();
    if (list.length() == 0) return;
    a.section("Saved drafts · " + list.length());
    for (Iterator<String> it = list.keys(); it.hasNext(); ) {
      String key = it.next();
      JSONObject draft = list.optJSONObject(key);
      a.note(val(draft, "text"));
      if (data != null)
        a.secondary(
            "Review submission",
            () ->
                a.decision(
                    "Submit draft", val(draft, "text"), "Send", true, () -> send(draft, true)));
      a.secondary(
          "Discard",
          () ->
              a.decision(
                  "Remove this draft?",
                  val(draft, "text"),
                  "Discard",
                  true,
                  () -> {
                    remove(key);
                    load(back);
                  }));
    }
  }
}
