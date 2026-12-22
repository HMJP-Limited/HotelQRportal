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
      a.note("Moving-average stock value · " + data.optInt("missing") + " missing costs");
    }
    a.primary("New document", this::actions);
    tile(
        "Catalogue coverage · " + data.optInt("readiness") + "%",
        "Review tracking, opening quantities and product data",
        () -> list("Setup", "", 0));
    tile(
        "Daily briefing",
        "Open tasks, overdue work and today's activity",
        () -> list("Briefing", "", 0));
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
                "Documents",
                "Pending",
                "Stock",
                "Movements",
                "Batches",
                "Reorder",
                "Consumption",
                "Daily close",
                "Bins",
                "Incidents"));
    if (!data.isNull("valuation"))
      sections.addAll(
          Arrays.asList(
              "Supplier costs",
              "Recipes",
              "Margins",
              "Journal",
              "Valuation",
              "Payables",
              "Quotes",
              "Access",
              "Digest"));
    sections.addAll(
        Arrays.asList(
            "Forecast",
            "Loss analysis",
            "Bar checks",
            "Yield",
            "Quarantine",
            "Handovers",
            "Closings",
            "Laundry",
            "Equipment",
            "Amenities",
            "Minibar"));
    if (!data.isNull("valuation"))
      sections.addAll(
          Arrays.asList(
              "Supplier statements", "Supplier performance", "Menu analysis", "Petty cash"));
    Spinner reports = a.drop("Choose report", sections);
    a.primary("Open report", () -> list(sections.get(reports.getSelectedItemPosition()), "", 0));
    InventoryAlerts.controls(a, path);
    a.secondary("Refresh store", () -> load(back));
  }

  void actions() {
    a.page("New document", this::home);
    a.note(
        "Record physical units. Opening balances and changes to stock require independent review.");
    Map<String, List<JSONObject>> groups = new LinkedHashMap<>();
    for (JSONObject form : rows(data, "forms")) {
      String key = val(form, "action"), group = "Stock movements";
      if (Arrays.asList(
              "Delegate",
              "Location",
              "Material",
              "Intake",
              "Opening",
              "RouteStock",
              "CostSheet",
              "Policy",
              "Bin",
              "Rule",
              "Pack",
              "Limit",
              "Target",
              "Subscribe")
          .contains(key)) group = "Setup & controls";
      else if (Arrays.asList(
              "Order",
              "Purchase",
              "Supplier",
              "Offer",
              "VendorReturn",
              "Payment",
              "Petty",
              "Deposit")
          .contains(key)) group = "Purchasing & finance";
      else if (Arrays.asList("Handover", "Count", "Stocktake", "Seal", "Incident", "Recall", "Loss")
          .contains(key)) group = "Stock checks & handover";
      else if (Arrays.asList("Issue", "Asset", "ServiceAsset", "Minibar", "Linen", "Par")
          .contains(key)) group = "Departments & rooms";
      else if (Arrays.asList("Recipe", "Production", "Pour").contains(key)) group = "Kitchen & bar";
      groups.computeIfAbsent(group, x -> new ArrayList<>()).add(form);
    }
    for (String group : groups.keySet()) {
      a.section(group);
      for (JSONObject form : groups.get(group))
        a.secondary(val(form, "label"), () -> edit(form, null, new JSONObject(), this::actions));
    }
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
    JSONArray evidence = d.optJSONArray("evidence");
    if (evidence != null)
      for (int i = 0; i < evidence.length(); i++) {
        String id = evidence.optString(i);
        a.secondary(
            "View attachment " + (i + 1),
            () ->
                a.job(
                    () -> a.api.call(path + "?photo=" + id, null),
                    result -> {
                      byte[] bytes = android.util.Base64.decode(val(result, "image"), 0);
                      ImageView image = new ImageView(a);
                      image.setAdjustViewBounds(true);
                      image.setImageBitmap(
                          android.graphics.BitmapFactory.decodeByteArray(bytes, 0, bytes.length));
                      new android.app.AlertDialog.Builder(a)
                          .setView(image)
                          .setPositiveButton("Close", null)
                          .show();
                    },
                    null));
      }
    for (JSONObject form : rows(d, "actions"))
      a.primary(
          val(form, "label"), () -> edit(form, d, new JSONObject(), () -> detail(d, previous)));
    a.secondary(
        "Print or save PDF",
        () -> {
          Documents doc = new Documents(a, Collections.emptyList(), "");
          doc.storeRef = val(d, "ref");
          doc.storeText = summary(d);
          doc.print(null, false, 1);
        });
  }

  interface Read {
    String get();
  }

  static String invoiceTotal(String text) {
    java.util.regex.Matcher m =
        java.util.regex.Pattern.compile(
                "(?im)^\\s*(?:grand\\s+)?total\\s*[:=-]?\\s*(?:₦|NGN)?\\s*([0-9]{1,3}(?:,[0-9]{3})+|[0-9]{1,8})(\\.[0-9]{1,2})?\\s*$")
            .matcher(text);
    String result = "";
    while (m.find()) result = m.group(1).replace(",", "") + (m.group(2) == null ? "" : m.group(2));
    return result;
  }

  static String invoiceSuggestion(String source) {
    java.util.regex.Matcher m =
        java.util.regex.Pattern.compile(
                "(?im)\\b(?:invoice|inv)\\s*(?:number|no\\.?)?\\s*[:#-]?\\s*([A-Z0-9/-]{3,50})\\b")
            .matcher(source);
    while (m.find()) if (m.group(1).matches(".*[0-9].*")) return m.group(1);
    return "";
  }

  static String addLine(String raw, String sku, int qty, String action) {
    String[] lines = raw.isEmpty() ? new String[0] : raw.split("\\r?\\n");
    for (int i = 0; i < lines.length; i++) {
      String[] cols = lines[i].split("[,;\\t]", -1);
      if (!cols[0].trim().equalsIgnoreCase(sku)) continue;
      if (cols.length < 2) throw new IllegalArgumentException();
      long n = Long.parseLong(cols[1].trim()) + qty;
      if (n < 1 || n > 1000000000L) throw new IllegalArgumentException();
      cols[1] = String.valueOf(n);
      lines[i] = String.join(",", cols);
      return String.join("\n", lines);
    }
    return raw
        + (raw.isEmpty() ? "" : "\n")
        + sku
        + ","
        + qty
        + (Arrays.asList("Intake", "Unload").contains(action)
            ? ",,"
            : Arrays.asList("Offer", "Order", "CostSheet", "Amend").contains(action) ? "," : "");
  }

  void scanLines(JSONObject form, JSONObject doc, JSONObject v, Runnable previous) {
    Runnable restore = () -> edit(form, doc, v, previous);
    a.storeScan =
        p -> {
          try {
            String sku = val(p, "sku");
            put(v, "lines", addLine(val(v, "lines"), sku, a.scanUnits, val(form, "action")));
            restore.run();
            a.decision(
                "Added " + sku,
                "+" + a.scanUnits + " base units\n" + val(v, "lines"),
                "Scan next",
                false,
                () -> scanLines(form, doc, v, previous));
          } catch (IllegalArgumentException ex) {
            a.toast("Check quantity first.");
            restore.run();
          }
        };
    a.scan(null, "store", restore);
  }

  void edit(JSONObject form, JSONObject doc, JSONObject initial, Runnable previous) {
    String title = val(form, "label"), action = val(form, "action");
    a.page(title, previous);
    if (doc != null)
      a.note(val(doc, "ref") + " · " + val(doc, "product") + " · " + val(doc, "location"));
    if (doc != null)
      for (String key : Arrays.asList("lines", "outstanding", "products", "varianceReport")) {
        String value = val(doc.optJSONObject("details"), key);
        if (!value.isEmpty()) a.note(value);
      }
    if (action.equals("Recipe"))
      a.note("Use SKU=quantity for base ingredients or @SKU=2 for two batches of a saved recipe.");
    if (action.equals("Seal"))
      a.note(
          "Approval stops sales and stock movements at this location until midnight. Resolve open"
              + " reservations first.");
    if (action.equals("Recall"))
      a.note(
          "Immediately blocks this product at every location with the batch. A separate reviewer"
              + " must release it.");
    if (action.equals("CostSheet")) a.note("Use SKU,1,unit cost. Selling prices stay unchanged.");
    if (action.equals("RouteStock"))
      a.note("Use SKU,1 to move sales to existing outlet balances. This does not transfer stock.");
    if (action.equals("Minibar"))
      a.note("Only for separately billed items. Do not post the same stock through POS.");
    if (action.equals("Restock"))
      a.note("Prepare a requisition for destination items at or below minimum.");
    if (action.equals("VendorReturn"))
      a.note(
          "Returns units from the invoice location and credits the outstanding balance on"
              + " approval.");
    if (action.equals("Stocktake"))
      a.note(
          "A pause blocks stock movements including sales. Release the pause after counting. If"
              + " stock changes, reopen and count again.");
    if (action.equals("Payment"))
      a.note("Record an existing payment only. A second person must confirm it.");
    if (action.equals("Delegate"))
      a.note("Grant inventory access first. Outlet assignments still apply.");
    if (action.equals("Pack")) a.note("Stock-only pack. For sales use Barcode assignment.");
    if (action.equals("Subscribe")) a.note("View scheduled summaries in Digest.");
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
    Map<String, EditText> textFields = new HashMap<>();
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
        if (Arrays.asList("source", "destination", "fromStore").contains(k))
          a.secondary(
              "Scan " + label.toLowerCase(Locale.ROOT) + " QR",
              () -> {
                JSONObject v = values(read);
                Runnable restore =
                    () -> {
                      a.locationResult = null;
                      edit(form, doc, v, previous);
                    };
                a.locationResult =
                    code -> {
                      for (JSONObject o : options)
                        if (("HS-LOC-" + id(o)).equals(code)) {
                          put(v, k, id(o));
                          restore.run();
                          a.toast(name(o));
                          return;
                        }
                      restore.run();
                      a.toast("Location unavailable for this action.");
                    };
                a.scan(null, "location", restore);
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
        textFields.put(k, input);
        read.put(k, () -> value(input));
        if (k.equals("lines")) {
          boolean receipt = Arrays.asList("Intake", "Unload").contains(action);
          a.note(
              receipt
                  ? "SKU,quantity,cost,batch,expiry · YYYY-MM-DD · expiry optional"
                  : Arrays.asList("Offer", "Order", "CostSheet", "Amend").contains(action)
                      ? "SKU,quantity,cost"
                      : "SKU,quantity · base units");
          a.secondary(
              "Import CSV or XLSX",
              () ->
                  a.stockFile.open(
                      a,
                      lines ->
                          a.decision(
                              "Review imported quantities",
                              lines,
                              "Use these lines",
                              false,
                              () -> input.setText(lines))));
          a.secondary("Scan products", () -> scanLines(form, doc, values(read), previous));
          ArrayList<String> names = new ArrayList<>();
          names.add("Choose a product");
          List<JSONObject> items = rows(data, "products");
          for (JSONObject p : items)
            names.add(val(p, "name") + " · " + val(p, "sku") + " · " + val(p, "unit"));
          Spinner picker = a.drop("Product", names);
          a.secondary(
              "Add one unit",
              () -> {
                int index = picker.getSelectedItemPosition() - 1;
                if (index < 0) {
                  a.toast("Choose a product");
                  return;
                }
                try {
                  input.setText(addLine(value(input), val(items.get(index), "sku"), 1, action));
                } catch (IllegalArgumentException ex) {
                  a.toast("Check existing quantity");
                }
              });
        }
        if (k.equals("invoice")) {
          java.util.function.Consumer<String> accept =
              raw -> {
                String suggested = invoiceSuggestion(raw);
                String total = invoiceTotal(raw);
                StringBuilder matches = new StringBuilder();
                Set<String> seen = new HashSet<>();
                for (String line : raw.split("\\r?\n")) {
                  String[] parts = line.trim().split("[ ,;\\t]+");
                  if (parts.length < 2 || !parts[1].matches("[1-9][0-9]{0,7}")) continue;
                  for (JSONObject prod : rows(data, "products")) {
                    String sku = val(prod, "sku");
                    if (sku.equalsIgnoreCase(parts[0]) && seen.add(sku))
                      matches.append(sku).append(",").append(parts[1]).append("\n");
                  }
                }
                if (suggested.isEmpty() && total.isEmpty() && matches.length() == 0) {
                  a.toast("No reliable match. Enter the invoice manually.");
                  return;
                }
                a.decision(
                    "Check against supplier invoice",
                    "Invoice "
                        + suggested
                        + "\\nTotal "
                        + total
                        + "\n"
                        + matches
                        + "\nOnly empty fields will be filled. Verify each line before posting.",
                    "Fill blanks",
                    false,
                    () -> {
                      if (value(input).isEmpty()) input.setText(suggested);
                      if (textFields.containsKey("total")
                          && value(textFields.get("total")).isEmpty())
                        textFields.get("total").setText(total);
                      if (textFields.containsKey("lines")
                          && value(textFields.get("lines")).isEmpty())
                        textFields.get("lines").setText(matches.toString().trim());
                    });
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
    final String[] evidence = {""};
    if (Arrays.asList(
            "Invoice", "Bill", "Incident", "Loss", "Unload", "Investigate", "CheckIn", "Finish")
        .contains(action)) {
      TextView status = new TextView(a);
      status.setTextColor(INK);
      a.body.addView(status);
      java.util.function.Consumer<String> attach =
          jpeg -> {
            evidence[0] = jpeg;
            status.setText("Photo attached");
          };
      a.secondary("Take evidence photo", () -> a.capture.evidence(true, attach));
      a.secondary("Attach from gallery", () -> a.capture.evidence(false, attach));
      a.secondary(
          "Remove attachment",
          () -> {
            evidence[0] = "";
            status.setText("");
          });
    }
    CheckBox practice = new CheckBox(a);
    practice.setText("Practice only · do not save");
    practice.setTextColor(INK);
    a.body.addView(practice);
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
          if (!evidence[0].isEmpty()) put(command, "evidence", evidence[0]);
          if (doc != null) {
            put(command, "id", id(doc));
            put(command, "revision", doc.optInt("revision"));
          }
          if (practice.isChecked()) {
            put(command, "preview", true);
            a.job(
                () -> a.api.call(path, command),
                r -> a.toast("Practice · " + val(r, "state") + " · Nothing saved"),
                null);
            return;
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
        && (doc == null || action.equals("Enter"))
        && Arrays.asList(
                "Loss",
                "Handover",
                "Minibar",
                "Linen",
                "CostSheet",
                "Asset",
                "ServiceAsset",
                "Issue",
                "Par",
                "Transfer",
                "Count",
                "Shipment",
                "Incident",
                "Intake",
                "Order",
                "Offer",
                "Enter",
                "Pour")
            .contains(action)) a.secondary("Save offline draft", () -> submit.accept(true));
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
      JSONObject cmd = draft.optJSONObject("body");
      if (data != null && cmd != null && cmd.has("action")) {
        JSONObject target = null;
        if (cmd.has("id"))
          for (JSONObject record : rows(data, "records"))
            if (id(record).equals(id(cmd))) target = record;
        final JSONObject current = target;
        for (JSONObject f :
            rows(current == null ? data : current, current == null ? "forms" : "actions")) {
          if (!val(f, "action").equals(val(cmd, "action"))) continue;
          a.secondary(
              "Edit a copy against current stock",
              () -> edit(f, current, cmd.optJSONObject("values"), this::home));
          a.note(
              "Check the register first. Discard the original after correcting a conflict. Photos"
                  + " must be reattached.");
        }
      }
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
