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
          draftingOnly = false;
          rememberForms();
          home();
        },
        this::disconnected);
  }

  boolean draftingOnly;

  void rememberForms() {
    a.storeDraftForms = null;
    if (!a.settings.optBoolean("offline")) return;
    JSONArray forms = new JSONArray();
    for (JSONObject form : rows(data, "forms"))
      if (Arrays.asList(
              "Roster",
              "Shipment",
              "Transfer",
              "Count",
              "Incident",
              "Handover",
              "Loss",
              "Keg",
              "LinenLife",
              "EventPlan",
              "AcknowledgeRisk",
              "PurposeIssue",
              "Loan",
              "Urgent",
              "InviteBids")
          .contains(val(form, "action"))) forms.put(form);
    a.storeDraftForms = obj("scope", a.scope, "forms", forms);
    a.storeDraftTime = android.os.SystemClock.elapsedRealtime();
  }

  boolean allowLocalForms() {
    return a.storeDraftForms != null
        && a.settings.optBoolean("offline")
        && !a.scope.isEmpty()
        && a.scope.equals(val(a.storeDraftForms, "scope"))
        && android.os.SystemClock.elapsedRealtime() - a.storeDraftTime < 900000L;
  }

  void disconnected() {
    draftingOnly = true;
    data = null;
    a.page("Store offline", back);
    a.note("Reconnect before approving or moving stock.");
    if (allowLocalForms()) {
      a.note(
          "Drafts use this session’s recent form choices. Review against current stock after"
              + " reconnecting.");
      for (JSONObject form : rows(a.storeDraftForms, "forms"))
        a.secondary(
            "Draft · " + val(form, "label"),
            () -> {
              if (!allowLocalForms()) {
                disconnected();
                return;
              }
              data = a.storeDraftForms;
              edit(form, null, new JSONObject(), this::disconnected);
            });
    }
    queue();
    a.secondary("Try again", () -> load(back));
  }

  void suggestions(JSONObject form) {
    a.page("Supplier order drafts", this::home);
    a.note(
        "Based on reorder targets and pack sizes. Verify prices, select a budget and review each"
            + " draft.");
    for (JSONObject draft : rows(data, "proposals")) {
      String where = "";
      for (JSONObject l : rows(data, "locations"))
        if (id(l).equals(val(draft, "source"))) where = name(l);
      a.section(val(draft, "name") + " · " + where);
      a.note(val(draft, "lines"));
      a.secondary(
          "Review draft",
          () ->
              edit(
                  form,
                  null,
                  obj(
                      "source",
                      val(draft, "source"),
                      "supplier",
                      val(draft, "supplier"),
                      "lines",
                      val(draft, "lines"),
                      "note",
                      "Replenishment review " + val(data, "today")),
                  () -> suggestions(form)));
    }
  }

  void tile(String name, String hint, Runnable run) {
    a.tile(a.body, "stock", name, hint, INK, MINT, run);
  }

  void setup(int index) {
    List<JSONObject> forms = new ArrayList<>();
    List<String> instructions = new ArrayList<>();
    for (String[] step :
        new String[][] {
          {
            "Classify",
            "Group products",
            "Classify retail, raw and prepared products. Review catalogue checks."
          },
          {
            "Location",
            "Define locations",
            "Outlets are already listed. Add separate stores only where stock changes custody."
          },
          {
            "Delegate",
            "Assign responsibility",
            "Choose a custodian, counter and independent reviewer for each location."
          },
          {
            "CostSheet",
            "Check unit costs",
            "Use verified costs per base unit. The price charged to guests stays unchanged."
          },
          {
            "Intake",
            "Count opening stock",
            "Start with shared stock for untracked items. Approval enables stock deductions. Count"
                + " each unit only once."
          },
          {"Conversion", "Define packages", "Optional. Start with base then add larger packs."},
          {
            "SupplyRoute",
            "Choose a supplying store",
            "Set the actual stock source for each outlet. Skip for shared stock."
          },
          {
            "RouteStock",
            "Connect sales",
            "Use only for outlets with a local opening balance. Skip this step if stock is shared."
          },
          {
            "Rule",
            "Set reorder levels",
            "Choose the pack size, minimum, target and preferred supplier."
          },
          {
            "Controls",
            "Set review limits",
            "Agree invoice tolerance, recount value and lead time with Finance."
          },
          {
            "Recipe",
            "Verify consumption",
            "Choose estimate mode first. Test ingredients and serving sizes before enabling"
                + " deductions."
          },
          {
            "Stocktake",
            "Reconcile a shift",
            "Submit a blind count and review discrepancies before expanding to another outlet."
          },
          {
            "Certificate",
            "Certify balances",
            "An independent manager must countersign before any balance changes."
          }
        }) {
      for (JSONObject f : rows(data, "forms"))
        if (step[0].equals(val(f, "action"))) {
          forms.add(f);
          instructions.add(step[2]);
        }
    }
    if (forms.isEmpty()) {
      list("Setup", "", 0);
      return;
    }
    a.page(say("Guided activation", "Mise en service guidée"), this::home);
    a.section("Step " + (index + 1) + " of " + forms.size());
    JSONObject f = forms.get(index);
    a.note(instructions.get(index));
    a.primary(
        desk(val(f, "action"), val(f, "label")),
        () -> edit(f, null, new JSONObject(), () -> setup(index)));
    a.note(
        say(
            "Check approvals before proceeding. Moving between steps does not change stock.",
            "Vérifiez les approbations avant de poursuivre. Changer d’étape ne modifie pas les"
                + " stocks."));
    a.secondary(say("Review setup gaps", "Vérifier les lacunes"), () -> list("Setup", "", 0));
    a.secondary(say("Check pending requests", "Demandes en attente"), () -> list("Pending", "", 0));
    if (index > 0) a.secondary(say("Previous step", "Étape précédente"), () -> setup(index - 1));
    if (index < forms.size() - 1)
      a.secondary(say("Next step", "Étape suivante"), () -> setup(index + 1));
    else
      a.secondary(say("Review daily close", "Clôture du jour"), () -> list("Daily close", "", 0));
  }

  static android.graphics.Bitmap ticket(String text, int width) {
    if (width != 384 && width != 576 || text.length() > 9000)
      throw new IllegalArgumentException("Use PDF for long documents");
    android.text.TextPaint paint =
        new android.text.TextPaint(android.graphics.Paint.ANTI_ALIAS_FLAG);
    paint.setColor(android.graphics.Color.BLACK);
    paint.setTextSize(21);
    android.text.StaticLayout layout =
        android.text.StaticLayout.Builder.obtain(text, 0, text.length(), paint, width - 24)
            .setIncludePad(true)
            .build();
    int height = layout.getHeight() + 48;
    if (height > 4096) throw new IllegalArgumentException("Use PDF for long documents");
    android.graphics.Bitmap bitmap =
        android.graphics.Bitmap.createBitmap(
            width, height, android.graphics.Bitmap.Config.ARGB_8888);
    android.graphics.Canvas canvas = new android.graphics.Canvas(bitmap);
    canvas.drawColor(android.graphics.Color.WHITE);
    canvas.translate(12, 12);
    layout.draw(canvas);
    return bitmap;
  }

  void thermal(JSONObject doc, Runnable backToDocument) {
    a.page("Thermal document", backToDocument);
    String key = "stock-printer." + a.scope;
    Spinner transport =
        a.drop("Printer", Arrays.asList("Network · port 9100", "Paired Bluetooth", "USB"));
    transport.setSelection(a.prefs.getInt(key + "type", 0));
    EditText address = a.input("Local IP or paired device", a.prefs.getString(key, ""), 1);
    a.secondary("Find paired & USB printers", () -> DirectPrint.discover(a, transport, address));
    Spinner width = a.drop("Paper width", Arrays.asList("58 mm · 384 dots", "80 mm · 576 dots"));
    width.setSelection(a.prefs.getInt(key + "width", 0));
    String text = summary(doc);
    a.note("ESC/POS · 203 dpi. Use PDF for longer documents. Check the printer before retrying.");
    a.secondary(
        "Preview",
        () -> {
          try {
            ImageView preview = new ImageView(a);
            preview.setAdjustViewBounds(true);
            preview.setImageBitmap(ticket(text, width.getSelectedItemPosition() == 0 ? 384 : 576));
            ScrollView scroll = new ScrollView(a);
            scroll.addView(preview);
            new android.app.AlertDialog.Builder(a)
                .setView(scroll)
                .setPositiveButton("Close", null)
                .show();
          } catch (IllegalArgumentException ex) {
            a.toast(ex.getMessage());
          }
        });
    a.primary(
        "Print one copy",
        () -> {
          String target = value(address);
          int type = transport.getSelectedItemPosition(), paper = width.getSelectedItemPosition();
          if (target.isEmpty()) {
            a.toast("Select a printer");
            return;
          }
          a.decision(
              "Send " + val(doc, "ref") + "?",
              target + " · " + width.getSelectedItem(),
              "Print",
              true,
              () ->
                  a.job(
                      () -> {
                        new Labels(new Documents(a, Collections.emptyList(), ""))
                            .send(type, 0, target, ticket(text, paper == 0 ? 384 : 576), 1);
                        return new JSONObject();
                      },
                      r -> {
                        a.prefs
                            .edit()
                            .putInt(key + "type", type)
                            .putInt(key + "width", paper)
                            .putString(key, target)
                            .apply();
                        a.toast("Sent to printer");
                      },
                      () -> a.toast("Check printer and connection before retrying.")));
        });
  }

  static boolean eligible(JSONObject draft) {
    JSONObject body = draft.optJSONObject("body");
    return draft.optBoolean("approvedForSync")
        && body != null
        && !draft.optBoolean("conflict")
        && !body.has("id")
        && !body.optBoolean("preview")
        && Arrays.asList(
                "Count",
                "Transfer",
                "Shipment",
                "Loss",
                "Incident",
                "Handover",
                "Linen",
                "Loan",
                "Urgent",
                "PurposeIssue",
                "AcknowledgeRisk",
                "EventPlan",
                "RoomTask",
                "Issue",
                "Order")
            .contains(val(body, "action"));
  }

  boolean syncOne() {
    JSONObject q = drafts();
    for (Iterator<String> it = q.keys(); it.hasNext(); ) {
      String key = it.next();
      JSONObject draft = q.optJSONObject(key);
      if (draft == null || !eligible(draft)) continue;
      JSONObject cmd = draft.optJSONObject("body");
      String session = a.scope;
      Api api = a.api;
      a.job(
          () -> {
            if (!session.equals(a.scope) || a.api != api) throw new java.io.IOException();
            try {
              return api.call(path, cmd);
            } catch (java.io.IOException | Api.Denied ex) {
              throw ex;
            } catch (Exception e) {
              return obj("needsReview", true);
            }
          },
          result -> {
            if (!session.equals(a.scope)) return;
            if (result.optBoolean("needsReview")) {
              JSONObject current = drafts();
              if (current.has(key)) {
                put(draft, "approvedForSync", false);
                put(draft, "conflict", true);
                put(current, key, draft);
                Vault.write(a, draftKey, current.toString());
              }
              a.toast("Stock request needs review. Open inventory drafts.");
            } else {
              remove(key);
              a.toast("Inventory request synchronized");
            }
          },
          () -> {});
      return true;
    }
    return false;
  }

  JSONObject findReference(String code) {
    for (JSONObject r : rows(data, "records"))
      if (code.equalsIgnoreCase(val(r, "ref")) || code.equalsIgnoreCase("HS-DOC-" + id(r)))
        return r;
    for (JSONObject r : rows(data, "records"))
      if (Arrays.asList("Asset", "Equipment", "LinenLife", "Keg", "LaundryBatch", "Found")
              .contains(val(r, "kind"))
          && "Closed".equals(val(r, "state"))
          && code.equalsIgnoreCase(val(r.optJSONObject("details"), "tag"))) return r;
    return null;
  }

  void scanAny(Runnable previous) {
    back = previous;
    a.job(
        () -> a.api.call(path, null),
        d -> {
          data = d;
          scanner();
        },
        previous);
  }

  void scanner() {
    a.locationResult =
        code -> {
          JSONObject record = findReference(code);
          if (record != null) {
            detail(record, this::home);
            return;
          }
          if (code.startsWith("HS-DOC-") || code.matches("ST-[0-9]+")) {
            home();
            a.toast("This document is not in your current register.");
            return;
          }
          if (code.startsWith("HS-LOC-")) {
            for (JSONObject l : rows(data, "locations"))
              if (code.equals("HS-LOC-" + id(l))) {
                list("Stock", name(l), 0);
                return;
              }
            home();
            a.toast("Location unavailable for this account.");
            return;
          }
          a.storeScan = item -> list("Stock", val(item, "sku"), 0);
          a.capture(null, code, "store", this::home);
        };
    a.scan(
        null,
        "location",
        () -> {
          a.locationResult = null;
          home();
        });
  }

  static JSONObject matchLines(String lines, String location, List<JSONObject> payments) {
    List<String> matched = new ArrayList<>(), review = new ArrayList<>();
    Set<String> used = new HashSet<>();
    java.math.BigDecimal sum = java.math.BigDecimal.ZERO;
    for (String line : lines.split("\n")) {
      String[] fields = line.split(",", -1);
      String hit = null;
      boolean duplicate = false;
      for (JSONObject p : payments) {
        if (!val(p, "source").equals(location)) continue;
        String allocation = val(p, "allocation");
        int comma = allocation.lastIndexOf(',');
        if (comma < 1) continue;
        String key = allocation.substring(0, comma);
        if (!key.equals(fields[0]) && !val(p, "product").equals(fields[0])) continue;
        if (new java.math.BigDecimal(allocation.substring(comma + 1))
                .compareTo(new java.math.BigDecimal(fields[1]))
            != 0) continue;
        if (hit != null) duplicate = true;
        hit = key;
      }
      if (duplicate || hit == null || !used.add(hit)) {
        review.add(line);
        continue;
      }
      matched.add(hit + "," + fields[1]);
      sum = sum.add(new java.math.BigDecimal(fields[1]));
    }
    return obj(
        "allocation",
        String.join("\n", matched),
        "review",
        String.join("\n", review),
        "total",
        sum.toPlainString(),
        "count",
        matched.size());
  }

  void reconcile(String source, String lines, EditText input) {
    if (source.isEmpty()) {
      a.toast(french() ? "Sélectionnez le point de vente" : "Select an outlet first");
      return;
    }
    a.job(
        () -> {
          List<JSONObject> payments = new ArrayList<>();
          for (int page = 0; page < 50; page++) {
            JSONObject result = a.api.call(path + "?history=settlements&page=" + page, null);
            payments.addAll(rows(result, "rows"));
            if (!result.optBoolean("more")) return matchLines(lines, source, payments);
          }
          throw new java.io.IOException("Too many pending payments");
        },
        result -> {
          if (!draftKey.equals("store-drafts:" + a.scope)
              || a.user == null
              || !input.isAttachedToWindow()) return;
          String review = val(result, "review"), allocation = val(result, "allocation");
          String details =
              result.optInt("count")
                  + (french() ? " correspondances · " : " exact matches · ")
                  + val(result, "total")
                  + "\n"
                  + allocation;
          if (!review.isEmpty())
            details +=
                (french()
                        ? "\nÀ examiner ou à fractionner\n"
                        : "\nUnmatched, repeated or partial. Review separately\n")
                    + review;
          if (allocation.isEmpty()) {
            new android.app.AlertDialog.Builder(a)
                .setTitle(french() ? "À vérifier" : "Review payments")
                .setMessage(details)
                .setPositiveButton(android.R.string.ok, null)
                .show();
            return;
          }
          a.decision(
              french() ? "Vérifier les paiements" : "Review payments",
              details,
              french() ? "Remplacer par les correspondances" : "Replace with exact matches only",
              false,
              () -> input.setText(allocation));
        },
        () ->
            a.toast(
                say(
                    "Check the statement online before allocating",
                    "Vérifiez le relevé en ligne avant toute affectation")));
  }

  String say(String english, String fr) {
    return french() ? fr : english;
  }

  void accounting(String day) {
    if (!day.matches("\\d{4}-\\d{2}-\\d{2}")) {
      a.toast("YYYY-MM-DD");
      return;
    }
    a.job(
        () -> a.api.call(path + "?reconcile=" + day, null),
        result -> {
          if (!draftKey.equals("store-drafts:" + a.scope) || a.user == null) return;
          JSONObject finance = result.optJSONObject("finance");
          if (finance == null) {
            a.toast(say("Finance access required", "Accès financier requis"));
            return;
          }
          a.page(say("Reconciliation", "Rapprochement"), this::daily);
          EditText date = a.input("YYYY-MM-DD", day, 1);
          a.secondary(say("Review date", "Vérifier la date"), () -> accounting(value(date)));
          a.section(
              finance.optBoolean("ready")
                  ? say("Ready for review", "Prêt à vérifier")
                  : say("Checks outstanding", "Contrôles en attente"));
          JSONObject checks = finance.optJSONObject("checks");
          if (checks != null)
            a.note(
                say("Uncosted", "Coûts manquants")
                    + " "
                    + checks.optInt("missing")
                    + " · "
                    + say("Unposted", "Non comptabilisés")
                    + " "
                    + checks.optInt("unposted")
                    + " · "
                    + say("FX discrepancies", "Écarts de devise")
                    + " "
                    + checks.optInt("currency"));
          for (JSONObject d : rows(finance, "days")) {
            String state =
                d.optBoolean("signed")
                    ? say("Signed", "Signé")
                    : d.optBoolean("clear")
                        ? say("Awaiting signature", "Signature en attente")
                        : say("Open", "Ouvert");
            a.section(val(d, "day") + " · " + state);
            for (JSONObject r : rows(d, "outlets")) {
              if (!day.equals(val(d, "day"))
                  && r.optInt("unmatched") == 0
                  && r.optInt("issues") == 0
                  && r.optInt("pending") == 0
                  && r.optInt("variance") == 0) continue;
              a.note(
                  name(r)
                      + " · "
                      + say("Pending", "En attente")
                      + " "
                      + r.optInt("pending")
                      + " · "
                      + say("Unmatched", "À rapprocher")
                      + " "
                      + r.optInt("unmatched")
                      + " · "
                      + say("Till variance", "Écart de caisse")
                      + " "
                      + String.format(Locale.ROOT, "%.2f", r.optLong("variance") / 100.0)
                      + " · "
                      + say("Issues", "Problèmes")
                      + " "
                      + r.optInt("issues"));
            }
          }
          a.note(
              say("Late changes", "Changements tardifs")
                  + " "
                  + finance.optInt("driftCount")
                  + " · "
                  + say("Order exceptions", "Commandes à vérifier")
                  + " "
                  + finance.optInt("exceptionCount"));
          a.note(
              say(
                  "Review account mappings and obtain period approval in Hotel controls before"
                      + " closing.",
                  "Vérifiez les comptes et obtenez l’approbation de la période dans les contrôles"
                      + " de l’hôtel."));
          a.secondary(
              say("Open settlement history", "Historique des règlements"),
              () -> history("settlements", 0, ""));
          for (JSONObject r : rows(finance, "statement")) {
            String account = val(r, "account");
            tile(
                account + " · " + val(r, "category"),
                (r.optBoolean("verified")
                        ? say("Verified", "Vérifié")
                        : say("Check balance", "Vérifier le solde"))
                    + (!r.optBoolean("mapped") ? say(" · Unmapped", " · Non associé") : ""),
                () -> history("journal", 0, account));
          }
        },
        () ->
            a.toast(
                say(
                    "Verify finance access and connection",
                    "Vérifiez votre accès et votre connexion")));
  }

  void supplierDesk() {
    a.page(say("Suppliers", "Fournisseurs"), () -> centre(-1));
    a.note(
        say(
            "Compare responses and costs before sending a new order.",
            "Comparez les réponses et les prix avant de passer une commande."));
    for (String[] pair :
        new String[][] {
          {"Supplier inbox", "Boîte de réception"},
          {"Supplier response", "Réponses"},
          {"Supplier contracts", "Contrats"},
          {"Supplier scorecards", "Évaluations"},
          {"Supplier price alerts", "Alertes de prix"},
          {"Supplier statements", "Relevés"},
          {"Supplier performance", "Performance"},
          {"Supplier costs", "Coûts"}
        }) {
      int count = 0;
      for (JSONObject row : rows(data, "rows")) if (pair[0].equals(val(row, "section"))) count++;
      if (count > 0) a.secondary(say(pair[0], pair[1]) + " · " + count, () -> list(pair[0], "", 0));
    }
    for (String action :
        new String[] {
          "Supplier", "VendorImport", "InviteBids", "Order", "VendorBalance", "VendorReturn"
        }) {
      JSONObject form = lookupForm(action);
      if (form != null)
        a.secondary(
            desk(action, val(form, "label")),
            () -> edit(form, null, new JSONObject(), this::supplierDesk));
    }
    if (lookupForm("Order") != null && !rows(data, "proposals").isEmpty())
      a.primary(
          say("Replenishment drafts", "Propositions d’achat"),
          () -> suggestions(lookupForm("Order")));
  }

  void daily() {

    a.page(french() ? "Suivi du jour" : "Store manager today", () -> centre(-1));
    a.note(val(data, "property") + " · " + val(data, "today"));
    if (lookupForm("ClosePeriod") != null)
      a.secondary(
          say("Seven-day reconciliation", "Rapprochement sur sept jours"),
          () -> accounting(val(data, "today")));
    for (JSONObject record : rows(data, "rows"))
      if ("Management brief".equals(val(record, "section"))) {
        a.section(val(record, "location"));
        a.note(val(record, "detail"));
      }
    for (String[] report :
        new String[][] {
          {"Store day", "Bilan du jour"},
          {"Stock planning", "Réapprovisionnement"},
          {"Movement review", "Mouvements à vérifier"},
          {"Expiry action", "Péremption"},
          {"Supplier response", "Réponses fournisseurs"},
          {"Department journal", "Journal par service"},
          {"Catalogue checks", "Qualité du catalogue"},
          {"Digest", "Synthèse"}
        }) {
      int n = 0;
      for (JSONObject r : rows(data, "rows")) if (report[0].equals(val(r, "section"))) n++;
      if (n > 0)
        a.secondary((french() ? report[1] : report[0]) + " · " + n, () -> list(report[0], "", 0));
    }
  }

  void basket(Map<String, Integer> lines) {
    a.page(french() ? "Demande de stock" : "Stock request basket", () -> centre(-1));
    List<JSONObject> items = new ArrayList<>();
    List<String> labels = new ArrayList<>();
    for (JSONObject p : rows(data, "products"))
      if (p.optBoolean("tracked")) {
        items.add(p);
        labels.add(name(p) + " · " + val(p, "sku") + " · " + val(p, "unit"));
      }
    if (items.isEmpty()) {
      a.note(french() ? "Aucun stock suivi" : "Open tracked stock first");
      return;
    }
    Spinner item = a.drop(french() ? "Produit" : "Product", labels);
    EditText qty = a.input(french() ? "Unités" : "Base units", "1", 2);
    a.secondary(
        french() ? "Ajouter" : "Add to basket",
        () -> {
          try {
            String sku = val(items.get(item.getSelectedItemPosition()), "sku");
            int total = Math.addExact(lines.getOrDefault(sku, 0), Integer.parseInt(value(qty)));
            if (total <= lines.getOrDefault(sku, 0) || total > 1000000)
              throw new IllegalArgumentException();
            lines.put(sku, total);
            basket(lines);
          } catch (Exception err) {
            a.toast(say("Check quantity", "Vérifiez la quantité"));
          }
        });
    List<String> request = new ArrayList<>();
    for (String sku : lines.keySet()) {
      request.add(sku + "," + lines.get(sku));
      a.secondary(
          sku + " × " + lines.get(sku) + (french() ? " · Retirer" : " · Remove"),
          () -> {
            lines.remove(sku);
            basket(lines);
          });
    }
    if (!request.isEmpty())
      a.primary(
          french() ? "Choisir les emplacements" : "Choose stores and review",
          () ->
              edit(
                  lookupForm("Shipment"),
                  null,
                  obj("lines", String.join("\n", request)),
                  () -> basket(lines)));
  }

  void history(String mode, int page, String term) {
    a.job(
        () ->
            a.api.call(
                path
                    + "?history="
                    + mode
                    + "&page="
                    + page
                    + "&search="
                    + android.net.Uri.encode(term),
                null),
        result -> {
          if (!draftKey.equals("store-drafts:" + a.scope) || a.user == null) return;
          a.page(
              mode.equals("stock")
                  ? "Stock movements"
                  : mode.equals("settlements") ? "All unsettled payments" : "Accounting journal",
              this::shiftDesk);
          EditText field =
              a.input(mode.equals("stock") ? "Product or SKU" : "Account or reference", term, 1);
          a.primary("Search history", () -> history(mode, 0, value(field)));
          a.note("Page " + (page + 1) + " · " + rows(result, "rows").size() + " records");
          if (page > 0) a.secondary("Previous 100", () -> history(mode, page - 1, term));
          for (JSONObject r : rows(result, "rows")) {
            a.section(val(r, "product"));
            a.note(val(r, "location") + " · " + val(r, "date"));
            a.note(val(r, "detail"));
            if (mode.equals("settlements") && r.has("allocation"))
              for (JSONObject form : rows(data, "forms"))
                if ("BankBatch".equals(val(form, "action"))) {
                  String allocation = val(r, "allocation");
                  a.secondary(
                      "Review allocation",
                      () ->
                          edit(
                              form,
                              null,
                              obj(
                                  "source",
                                  val(r, "source"),
                                  "allocation",
                                  allocation,
                                  "fees",
                                  "0",
                                  "net",
                                  allocation.substring(allocation.lastIndexOf(',') + 1)),
                              () -> history(mode, page, term)));
                }
          }
          if (result.optBoolean("more"))
            a.secondary("Next 100", () -> history(mode, page + 1, term));
        },
        null);
  }

  boolean french() {
    return "fr".equals(Locale.getDefault().getLanguage());
  }

  String desk(String key, String fallback) {
    if (!french()) return fallback;
    switch (key) {
      case "Supplier":
        return "Ajouter un fournisseur";
      case "VendorImport":
        return "Importer des fournisseurs";
      case "VendorBalance":
        return "Rapprocher un relevé fournisseur";
      case "VendorReturn":
        return "Retour au fournisseur";
      case "Order":
        return "Bon de commande";
      case "Intake":
        return "Importer les soldes initiaux";
      case "Opening":
        return "Enregistrer le stock initial";
      case "Shipment":
        return "Demande de stock";
      case "Stocktake":
        return "Inventaire physique";
      case "Count":
        return "Compter le stock";
      case "Transfer":
        return "Transfert de stock";
      case "Handover":
        return "Passation de service";
      case "Location":
        return "Créer un emplacement";
      case "CostSheet":
        return "Importer les coûts";
      case "Rule":
        return "Seuil de réapprovisionnement";
      case "Controls":
        return "Paramètres de contrôle";
      case "Recipe":
        return "Enregistrer la recette";
      case "Delegate":
        return "Attribuer une responsabilité";
      case "ClosePeriod":
        return "Clôturer la période";
      case "Classify":
        return "Classer les produits";
      case "Certificate":
        return "Certifier les soldes";
      case "StatementCase":
        return "Vérifier un paiement non rapproché";
      case "OpeningLedger":
        return "Vérifier le journal d’ouverture";
      case "Conversion":
        return "Définir un conditionnement";
      case "SupplyRoute":
        return "Choisir le lieu d’approvisionnement";
      case "Roster":
        return "Prise de poste";
      case "Emergency":
        return "Transfert urgent";
      case "Award":
        return "Choisir une offre";
      case "Buffet":
        return "Service buffet";
      case "Breakdown":
        return "Signaler une panne";
      case "Claim":
        return "Déclarer un litige";
      case "BankBatch":
        return "Rapprochement bancaire";
      case "RecipeChange":
        return "Modifier une recette";
      case "Replacement":
        return "Prévoir un remplacement";
      case "AutoDep":
        return "Amortissement mensuel";
      case "BottleRound":
        return "Ouvrir le registre des bouteilles";
      case "UsageShift":
        return "Suivre les ingrédients";
      case "BinRound":
        return "Compter par emplacement";
      case "InviteBids":
        return "Demander plusieurs devis";
      case "MenuTarget":
        return "Définir le coût cible";
      case "GuestAdvance":
        return "Enregistrer un acompte";
      case "CompanyBill":
        return "Facturer une entreprise";
      case "CompanyReceipt":
        return "Encaisser une facture";
      case "CashAllocation":
        return "Répartir les dépôts";
      case "SpreadCost":
        return "Répartir les charges";
      case "EventPlan":
        return "Planifier un événement";
      case "AcknowledgeRisk":
        return "Suivre une alerte";
      case "LinkCorrection":
        return "Associer une correction";
      case "CaseFile":
        return "Attribuer une enquête";
      case "CountZone":
        return "Inventaire par rayon";
      case "Tender":
        return "Demander deux devis";
      case "TempSwap":
        return "Remplacer un ingrédient";
      case "PostStay":
        return "Rapprocher un séjour";
      case "DepositTill":
        return "Vérifier un dépôt";
      case "Closing25":
        return "Vérifier la journée";
      case "Briefing":
        return "Rapport quotidien";
      case "Route25":
        return "Règles d’approbation";
      default:
        return fallback;
    }
  }

  void diagnostics() {
    a.page(say("Inventory diagnostics", "Diagnostic du stock"), this::shiftDesk);
    JSONObject local = drafts();
    int waiting = 0, issues = 0;
    for (Iterator<String> it = local.keys(); it.hasNext(); ) {
      JSONObject entry = local.optJSONObject(it.next());
      if (entry == null) continue;
      if (eligible(entry)) waiting++;
      if (entry.optBoolean("conflict")) issues++;
    }
    a.section("Store & Inventory 2.8");
    android.content.pm.PackageManager pm = a.getPackageManager();
    a.note(
        (french() ? "Caméra" : "Camera")
            + " · "
            + (pm.hasSystemFeature("android.hardware.camera.any") ? "✓" : "—")
            + "    USB · "
            + (pm.hasSystemFeature("android.hardware.usb.host") ? "✓" : "—")
            + "    Bluetooth · "
            + (pm.hasSystemFeature("android.hardware.bluetooth") ? "✓" : "—"));
    a.secondary(french() ? "Vérifier le scanner" : "Test scanner", this::scanner);
    a.secondary(
        french() ? "Tester l’imprimante" : "Test thermal printer",
        () ->
            thermal(
                obj(
                    "ref",
                    "TEST",
                    "kind",
                    "Printer test",
                    "state",
                    "Hotel SKU " + BuildInfo.VERSION,
                    "location",
                    val(data, "property"),
                    "details",
                    obj("check", "0123456789 · 100.00")),
                this::diagnostics));
    a.secondary(
        french() ? "Paramètres des notifications" : "Notification settings",
        () ->
            a.startActivity(
                new android.content.Intent(
                        android.provider.Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                    .putExtra(android.provider.Settings.EXTRA_APP_PACKAGE, a.getPackageName())));

    a.note(
        val(data, "property")
            + " · "
            + val(data, "today")
            + "\n"
            + rows(data, "locations").size()
            + " locations · "
            + rows(data, "forms").size()
            + " available workflows");
    a.note(
        "Android "
            + android.os.Build.VERSION.RELEASE
            + " · "
            + a.getResources().getConfiguration().screenWidthDp
            + " dp");
    a.note(
        (a.getSystemService(android.app.NotificationManager.class).areNotificationsEnabled()
                ? "Notifications allowed"
                : "Notifications blocked")
            + " · "
            + (allowLocalForms() ? "Recent forms ready" : "Reconnect to refresh forms"));
    a.note(local.length() + " drafts · " + waiting + " queued · " + issues + " conflicts");
    if (waiting > 0)
      a.secondary(
          "Retry confirmed requests",
          () -> {
            InventorySync.schedule(a);
            syncOne();
          });
    queue();
    a.secondary(say("Refresh inventory", "Actualiser le stock"), () -> load(back));
  }

  static final String[][] workspaces = {
    {
      "Activate",
      "Mise en service",
      "Classify",
      "Certificate",
      "Conversion",
      "SupplyRoute",
      "Escalation",
      "Location",
      "Delegate",
      "Intake",
      "Opening",
      "Material",
      "CostSheet",
      "Rule",
      "RouteStock",
      "Policy"
    },
    {
      "Stock & shifts",
      "Stock et équipes",
      "Loan",
      "Urgent",
      "PurposeIssue",
      "Transfer",
      "Shipment",
      "BinRound",
      "Stocktake",
      "AcknowledgeRisk",
      "LinkCorrection",
      "Loss",
      "Issue",
      "Roster"
    },
    {
      "Kitchen & bar",
      "Cuisine et bar",
      "ServingPlan",
      "UsageShift",
      "BottleRound",
      "EventPlan",
      "Recipe",
      "RecipeChange",
      "Production",
      "MenuTarget",
      "Simulation",
      "Keg"
    },
    {
      "Purchasing",
      "Achats",
      "VendorImport",
      "Supplier",
      "InviteBids",
      "Award",
      "Order",
      "TenderReview",
      "VendorBalance",
      "VendorReturn"
    },
    {
      "Finance",
      "Finances",
      "OpeningLedger",
      "StatementCase",
      "CashAllocation",
      "BankBatch",
      "GuestAdvance",
      "PostStay",
      "CompanyBill",
      "CompanyReceipt",
      "SpreadCost",
      "ClosePeriod"
    }
  };

  JSONObject lookupForm(String action) {
    for (JSONObject f : rows(data, "forms")) if (action.equals(val(f, "action"))) return f;
    return null;
  }

  void centre(int index) {
    a.page(
        french() ? "Centre de contrôle" : "Control centre",
        index < 0 ? this::home : () -> centre(-1));
    a.note(val(data, "property") + " · " + val(data, "today"));
    if (index < 0) {
      int unread = 0;
      for (JSONObject r : rows(data, "records"))
        if (r.optBoolean("open") && !r.optBoolean("seen") && !rows(r, "actions").isEmpty())
          unread++;
      a.secondary(
          (french() ? "Boîte de réception · " : "Inventory inbox · ") + unread, this::inbox);
      if (lookupForm("Shipment") != null)
        a.primary(
            french() ? "Demande de stock" : "Stock request basket",
            () -> basket(new LinkedHashMap<>()));
      if (lookupForm("Order") != null || lookupForm("VendorBalance") != null)
        a.secondary(say("Supplier workspace", "Espace fournisseurs"), this::supplierDesk);
      if (data.has("valuation") && !data.isNull("valuation"))
        a.secondary(french() ? "Suivi du jour" : "Store manager today", this::daily);
      if (!rows(data, "activation").isEmpty())
        a.secondary(
            french() ? "État des points de vente" : "Outlet readiness", this::outletReadiness);
      if (lookupForm("Opening") != null) {
        tile(
            french() ? "Mise en service" : "Activation checklist",
            data.optInt("readiness")
                + "% · "
                + (french() ? "Couverture des données" : "Setup coverage"),
            () -> setup(0));
        a.primary(french() ? "Scanner le stock initial" : "Scan opening stock", this::scanOpening);
      }
      for (int i = 0; i < workspaces.length; i++) {
        String[] group = workspaces[i];
        int n = 0;
        for (int j = 2; j < group.length; j++) if (lookupForm(group[j]) != null) n++;
        final int pos = i;
        if (n > 0)
          tile(
              group[french() ? 1 : 0],
              n + (french() ? " actions disponibles" : " available actions"),
              () -> centre(pos));
      }
      a.section(french() ? "Suivi" : "Monitor");
      Map<String, Integer> counts = new LinkedHashMap<>();
      for (JSONObject r : rows(data, "rows")) counts.merge(val(r, "section"), 1, Integer::sum);
      for (String name :
          Arrays.asList(
              "Exception inbox",
              "Stock",
              "Expiry centre",
              "Reorder",
              "Loss analysis",
              "Count accuracy",
              "Ingredient shifts",
              "Open bottles",
              "Production sheets",
              "Supplier scorecards",
              "Purchase price watch",
              "Menu price review",
              "Daily operating trend",
              "Account activity",
              "Receivables and advances",
              "Paid services",
              "Cash to deposit",
              "Correction trail")) {
        if (counts.containsKey(name))
          a.secondary(name + "  ·  " + counts.get(name), () -> list(name, "", 0));
      }
      return;
    }
    String[] group = workspaces[index];
    a.section(group[french() ? 1 : 0]);
    LinearLayout pair = null;
    boolean wide = a.getResources().getConfiguration().screenWidthDp >= 600;
    for (int i = 2; i < group.length; i++) {
      JSONObject f = lookupForm(group[i]);
      if (f == null) continue;
      if (wide && (pair == null || pair.getChildCount() == 2))
        pair = a.place(a.body, a.layout(0, 0), -2);
      a.button(
          wide ? pair : a.body,
          desk(group[i], val(f, "label")),
          MINT,
          () -> edit(f, null, new JSONObject(), () -> centre(index)));
    }
    if (index == 1 && lookupForm("Transfer") != null)
      for (JSONObject r : rows(data, "redistributions")) {
        String from = val(r, "source"), to = val(r, "destination"), product = val(r, "item");
        for (JSONObject place : rows(data, "locations")) {
          if (id(place).equals(from)) from = name(place);
          if (id(place).equals(to)) to = name(place);
        }
        for (JSONObject i : rows(data, "products")) if (id(i).equals(product)) product = name(i);
        tile(
            product + " × " + val(r, "qty"),
            from + " → " + to,
            () -> edit(lookupForm("Transfer"), null, r, () -> centre(index)));
      }
  }

  void scanOpening() {
    a.storeScan =
        p -> {
          for (JSONObject product : rows(data, "products")) {
            if (!id(product).equals(id(p))) continue;
            String source = "shared";
            JSONArray opened = product.optJSONArray("opened");
            if (opened != null && opened.toString().contains("\"shared\"")) source = "";
            JSONObject start =
                obj(
                    "item",
                    id(product),
                    "source",
                    source,
                    "note",
                    "Opening count " + val(data, "today"));
            if (product.optLong("costMinor") > 0)
              put(
                  start,
                  "cost",
                  String.format(Locale.ROOT, "%.2f", product.optLong("costMinor") / 100.0));
            if (a.scanUnits > 1) put(start, "qty", Integer.toString(a.scanUnits));
            edit(lookupForm("Opening"), null, start, () -> centre(-1));
            return;
          }
          a.toast("Product unavailable in this register");
          centre(-1);
        };
    a.scan(null, "store", () -> centre(-1));
  }

  void recipeEntry(EditText input) {
    List<String> labels = new ArrayList<>();
    List<JSONObject> items = new ArrayList<>();
    labels.add("Select a tracked ingredient");
    for (JSONObject p : rows(data, "products"))
      if (p.optBoolean("tracked")) {
        labels.add(name(p) + " · " + val(p, "sku") + " · " + val(p, "unit"));
        items.add(p);
      }
    Spinner selection = a.drop("Ingredient", labels);
    EditText quantity = a.input("Base units per batch", "", 2);
    a.secondary(
        "Add ingredient",
        () -> {
          int i = selection.getSelectedItemPosition() - 1;
          if (i < 0 || !value(quantity).matches("[1-9][0-9]{0,8}")) {
            a.toast("Select an ingredient and enter whole units");
            return;
          }
          String sku = val(items.get(i), "sku");
          for (String l : value(input).split("\n"))
            if (l.split("=", -1)[0].trim().equals(sku)) {
              a.toast("Edit the existing ingredient above");
              return;
            }
          input.setText(
              (value(input).isEmpty() ? "" : value(input) + "\n") + sku + " = " + value(quantity));
          selection.setSelection(0);
          quantity.setText("");
        });
  }

  void shiftDesk() {
    a.page(french() ? "Tableau de service" : "Shift desk", this::home);
    boolean wide = a.getResources().getConfiguration().screenWidthDp >= 600;
    LinearLayout pair = null;
    a.note(val(data, "property") + " · " + val(data, "today"));
    for (JSONObject form : rows(data, "forms")) {
      String action = val(form, "action");
      if (Arrays.asList(
              "Roster",
              "CountZone",
              "CaseFile",
              "Tender",
              "TempSwap",
              "PostStay",
              "DepositTill",
              "Closing25",
              "Briefing",
              "Route25",
              "Emergency",
              "Award",
              "Buffet",
              "Breakdown",
              "Claim",
              "BankBatch",
              "RecipeChange",
              "Replacement",
              "AutoDep")
          .contains(action)) {
        if (wide && (pair == null || pair.getChildCount() == 2))
          pair = a.place(a.body, a.layout(0, 0), -2);
        a.button(
            wide ? pair : a.body,
            desk(action, val(form, "label")),
            MINT,
            () -> edit(form, null, new JSONObject(), this::shiftDesk));
      }
    }
    a.section("Review");
    for (String name :
        Arrays.asList(
            "Investigation desk",
            "Custody exceptions",
            "Supplier inbox",
            "Till reconciliation",
            "Department results",
            "Guest balances",
            "Stock recovery",
            "Notification devices",
            "Briefing delivery",
            "Combined purchasing",
            "Shift sheets",
            "Demand outlook",
            "Usage exceptions",
            "Settlement queue",
            "Ingredient comparison",
            "Department ledger",
            "Period exceptions")) {
      int n = 0;
      for (JSONObject r : rows(data, "rows")) if (name.equals(val(r, "section"))) n++;
      if (n > 0) a.secondary(name + " · " + n, () -> list(name, "", 0));
    }
    a.secondary("Stock movement history", () -> history("stock", 0, ""));
    for (JSONObject form : rows(data, "forms"))
      if ("BankBatch".equals(val(form, "action"))) {
        a.secondary("Journal history", () -> history("journal", 0, ""));
        a.secondary("All unsettled payments", () -> history("settlements", 0, ""));
      }
    a.secondary(say("Inventory diagnostics", "Diagnostic du stock"), this::diagnostics);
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
    a.primary(french() ? "Centre de contrôle" : "Control centre", () -> centre(-1));
    if (!rows(data, "forms").isEmpty())
      a.secondary(french() ? "Nouveau document" : "New document", this::actions);
    a.secondary(french() ? "Tableau de service" : "Shift desk", this::shiftDesk);
    if (!rows(data, "proposals").isEmpty())
      for (JSONObject form : rows(data, "forms"))
        if ("Order".equals(val(form, "action")))
          a.secondary(
              "Supplier order drafts · " + rows(data, "proposals").size(), () -> suggestions(form));
    a.secondary("Scan document or asset", this::scanner);
    for (JSONObject form : rows(data, "forms"))
      if ("Custody".equals(val(form, "action"))) {
        tile(
            "Shift accountability",
            "Count an item at handover and check the ledger",
            () -> edit(form, null, new JSONObject(), this::home));
        break;
      }
    if (data.optJSONArray("extraReports") != null
        && data.optJSONArray("extraReports").toString().contains("Shift accountability"))
      a.secondary("Review counted shifts", () -> list("Shift accountability", "", 0));
    for (JSONObject form : rows(data, "forms"))
      if (val(form, "action").equals("Intake")) {
        a.secondary("Guided activation", () -> setup(0));
        break;
      }
    a.secondary("Picking list", () -> list("Picking list", "", 0));
    a.secondary("Review exceptions", () -> list("Exceptions", "", 0));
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
    tile(
        "Product readiness",
        "Find gaps in costs, rules, tracking and barcodes",
        () -> list("Product readiness", "", 0));
    a.secondary("Inbox & reminders", this::inbox);
    a.secondary("Compare periods", this::dates);
    a.secondary(say("Practice shift", "Exercice de service"), () -> practice(0, new ArrayList<>()));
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
            "Picking list",
            "Routes",
            "Suggestions",
            "Work orders",
            "Exceptions",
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
              "At risk",
              "Schedules",
              "Purchase prices",
              "Scenarios",
              "Asset values",
              "Accounting entries",
              "Trial balance",
              "Supplier statements",
              "Supplier performance",
              "Menu analysis",
              "Petty cash"));
    JSONArray extra = data.optJSONArray("extraReports");
    if (extra != null)
      for (int i = 0; i < extra.length(); i++) {
        String name = extra.optString(i);
        if (!sections.contains(name)) sections.add(name);
      }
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
              "Tender",
              "Briefing",
              "PostStay",
              "Route25",
              "Closing25",
              "DepositTill",
              "BankBatch",
              "Award",
              "TenderReview",
              "Depreciation",
              "MatchBank",
              "Simulation",
              "BuyPlan",
              "CashCount",
              "Order",
              "Purchase",
              "Supplier",
              "Offer",
              "VendorReturn",
              "Payment",
              "Petty",
              "Deposit")
          .contains(key)) group = "Purchasing & finance";
      else if (Arrays.asList(
              "CountZone",
              "CaseFile",
              "Roster",
              "Custody",
              "Keg",
              "Handover",
              "Count",
              "Stocktake",
              "Seal",
              "Incident",
              "Isolate",
              "Recall",
              "Loss")
          .contains(key)) group = "Stock checks & handover";
      else if (Arrays.asList(
              "Issue",
              "Refill",
              "Equipment",
              "LinenLife",
              "ClearRoom",
              "Spare",
              "Asset",
              "ServiceAsset",
              "Minibar",
              "GuestCharge",
              "RoomTask",
              "Depreciate",
              "Linen",
              "Par")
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
    if (!docs) {
      a.secondary("Save filtered CSV", () -> exportRows(section, value(q), false));
      a.secondary("Save filtered Excel", () -> exportRows(section, value(q), true));
    }
    if (section.equals("Stock cards")) a.note("Up to 1,000 recent movements");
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
    for (int i = 0; audit != null && i < audit.length(); i++) b.append("\n" + audit.optString(i));
    return b.toString();
  }

  void detail(JSONObject d, Runnable previous) {
    a.page(val(d, "ref"), previous);
    a.note(summary(d));
    if (!d.optBoolean("seen") && d.optBoolean("open"))
      a.secondary(
          french() ? "Marquer comme lu" : "Mark read",
          () ->
              a.job(
                  () ->
                      a.api.call(
                          path,
                          obj(
                              "action",
                              "MarkSeen",
                              "request",
                              UUID.randomUUID().toString(),
                              "values",
                              new JSONObject(),
                              "id",
                              id(d),
                              "revision",
                              d.optInt("revision"))),
                  r -> {
                    put(d, "seen", true);
                    detail(d, previous);
                  },
                  null));
    if ("Order".equals(val(d, "kind")) && "Ordered".equals(val(d, "state"))) {
      String lines = val(d.optJSONObject("details"), "lines");
      if (!lines.isEmpty())
        a.secondary(
            "Prepare supplier message",
            () -> {
              String subject = "Purchase order " + val(d, "ref");
              android.content.Intent share =
                  new android.content.Intent(android.content.Intent.ACTION_SEND)
                      .setType("text/plain")
                      .putExtra(android.content.Intent.EXTRA_SUBJECT, subject)
                      .putExtra(
                          android.content.Intent.EXTRA_TEXT,
                          subject
                              + "\n"
                              + lines
                              + "\nPlease confirm quantities and delivery date.");
              try {
                a.startActivity(
                    android.content.Intent.createChooser(share, "Review supplier and send"));
              } catch (android.content.ActivityNotFoundException e) {
                a.toast("Install an email or messaging app.");
              }
            });
    }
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
    a.secondary("Thermal printer", () -> thermal(d, () -> detail(d, previous)));
    a.secondary(
        "Print or save PDF",
        () -> {
          Documents doc = new Documents(a, Collections.emptyList(), "");
          doc.storeRef = "HS-DOC-" + id(d);
          doc.storeText = summary(d);
          doc.print(null, false, 1);
        });
  }

  interface Read {
    String get();
  }

  static int scaleGrams(String raw, String unit) {
    if (!Arrays.asList("g", "gram", "grams").contains(unit.toLowerCase(Locale.ROOT)))
      throw new IllegalArgumentException();
    String v = raw.trim().toLowerCase(Locale.ROOT);
    if (!v.matches("[0-9]{1,9}([.,][0-9]{1,3})? *([k]?g)?")) throw new IllegalArgumentException();
    int n =
        new java.math.BigDecimal(v.replaceAll(" *k?g$", "").replace(',', '.'))
            .movePointRight(v.endsWith("kg") ? 3 : 0)
            .intValueExact();
    if (n > 1000000000) throw new IllegalArgumentException();
    return n;
  }

  static String priceCheck(String[] fields, String original) {
    if (fields.length < 3 || !fields[2].matches("[0-9]{1,7}([.][0-9]{1,2})?")) return "";
    for (String line : original.split("\\r?\\n")) {
      String[] source = line.split("[,;\\t]");
      if (source.length > 2
          && source[0].trim().equalsIgnoreCase(fields[0])
          && source[2].trim().matches("[0-9]+([.][0-9]+)?")) {
        boolean same =
            new java.math.BigDecimal(fields[2])
                    .compareTo(new java.math.BigDecimal(source[2].trim()))
                == 0;
        return fields[0]
            + " · "
            + fields[2]
            + (same ? " matches PO" : " differs from PO " + source[2].trim())
            + "\n";
      }
    }
    return "";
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
    if (action.equals("Classify") || action.equals("SupplyRoute")) {
      for (String line : raw.split("\\r?\\n")) if (line.trim().equalsIgnoreCase(sku)) return raw;
      return raw.isEmpty() ? sku : raw + "\n" + sku;
    }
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

  static int countedUnits(String packs, String loose, int size) {
    long result = Long.parseLong(packs) * size + Long.parseLong(loose);
    if (!packs.matches("[0-9]{1,9}")
        || !loose.matches("[0-9]{1,9}")
        || size <= 0
        || size > 1000000
        || result > 1000000000) throw new IllegalArgumentException();
    return (int) result;
  }

  static String replaceCount(String lines, String sku, int number) {
    List<String> cleaned = new ArrayList<>();
    for (String line : lines.split("\n"))
      if (!line.trim().isEmpty() && !line.split("[,;\\t]", 2)[0].trim().equalsIgnoreCase(sku))
        cleaned.add(line);
    cleaned.add(sku + "," + number);
    return String.join("\n", cleaned);
  }

  void rapid(JSONObject form, JSONObject doc, JSONObject values, Runnable previous) {
    Runnable restore = () -> edit(form, doc, values, previous);
    a.storeScan =
        p -> {
          String sku = val(p, "sku");
          try {
            put(
                values,
                "lines",
                addLine(val(values, "lines"), sku, a.scanUnits, val(form, "action")));
            if (doc != null)
              Vault.write(
                  a,
                  draftKey + ":count:" + id(doc) + ":" + doc.optInt("revision"),
                  val(values, "lines"));
            a.toast(sku + " +" + a.scanUnits);
            a.ui.post(
                () -> {
                  if (a.user != null && draftKey.equals("store-drafts:" + a.scope))
                    rapid(form, doc, values, previous);
                });
          } catch (IllegalArgumentException e) {
            a.toast("Review quantities");
            restore.run();
          }
        };
    a.scan(null, "store", restore);
  }

  void dates() {
    a.page("Compare periods", this::home);
    a.note(
        "Enter local dates to compare stock and usage with the previous period of the same"
            + " length.");
    EditText start = a.input("From · YYYY-MM-DD", val(data, "today"), 1);
    EditText end = a.input("Through · YYYY-MM-DD", val(data, "today"), 1);
    a.primary(
        "Compare",
        () -> {
          String from = value(start), to = value(end);
          try {
            java.time.LocalDate.parse(from);
            java.time.LocalDate.parse(to);
          } catch (Exception e) {
            a.toast("Check dates");
            return;
          }
          if (from.compareTo(to) > 0 || to.compareTo(val(data, "today")) > 0) {
            a.toast("Check date range");
            return;
          }
          a.job(
              () -> a.api.call(path + "?start=" + from + "&end=" + to, null),
              r -> {
                data = r;
                list("Period comparison", "", 0);
              },
              null);
        });
  }

  static String cell(String s) {
    return "\"" + (s.matches("(?s)^[\\s=+@-].*") ? "'" : "") + s.replace("\"", "\"\"") + "\"";
  }

  void exportRows(String section, String search, boolean excel) {
    List<List<String>> sheet = new ArrayList<>();
    sheet.add(Arrays.asList("Report", "Product", "Location", "Details", "Alert", "Date"));
    StringBuilder out = new StringBuilder("\ufeffReport,Product,Location,Details,Alert,Date\r\n");
    for (JSONObject r : rows(data, "rows")) {
      if (section.equals("Alerts") ? val(r, "alert").isEmpty() : !section.equals(val(r, "section")))
        continue;
      if (!r.toString().toLowerCase(Locale.ROOT).contains(search.toLowerCase(Locale.ROOT)))
        continue;
      List<String> cells = new ArrayList<>();
      for (String key : new String[] {"section", "product", "location", "detail", "alert", "date"})
        cells.add(excel ? val(r, key) : cell(val(r, key)));
      if (excel) {
        sheet.add(cells);
        continue;
      }
      out.append(String.join(",", cells)).append("\r\n");
    }
    if (excel) {
      try {
        a.exportStock(
            StockWorkbook.write(sheet),
            "Hotel SKU " + section + " " + val(data, "today") + ".xlsx");
      } catch (java.io.IOException e) {
        a.toast("Could not prepare workbook. Try CSV.");
      }
      return;
    }
    a.exportStock(out.toString(), "Hotel SKU " + section + " " + val(data, "today") + ".csv");
  }

  void practice(int stock, List<String> history) {
    a.page(say("Practice shift", "Exercice de service"), this::home);
    a.note("Sample units only · Nothing is posted. Leaving this screen resets practice.");
    a.section(stock + " units available");
    if (history.isEmpty())
      a.secondary(
          french() ? "Simuler un transfert" : "Practice a transfer with sign-off",
          () -> simulate(20, 0, 0, 0, new ArrayList<>()));

    EditText field = a.input("Units", "1", InputType.TYPE_CLASS_NUMBER);
    for (String label : new String[] {"Receive", "Sell", "Waste", "Count"}) {
      a.secondary(
          label,
          () -> {
            try {
              int n = countedUnits("0", value(field), 1);
              int delta = label.equals("Count") ? n - stock : label.equals("Receive") ? n : -n;
              if (stock + delta < 0 || stock + delta > 1000000000)
                throw new IllegalArgumentException();
              history.add(0, label + " " + n + " · Change " + delta);
              practice(stock + delta, history);
            } catch (Exception e) {
              a.toast("Check available units");
            }
          });
    }
    a.secondary("Reset practice", () -> practice(0, new ArrayList<>()));
    for (String line : history) a.note(line);
  }

  void simulate(int store, int transit, int outlet, int stage, List<String> log) {
    a.page(french() ? "Exercice" : "Practice transfer", () -> practice(0, new ArrayList<>()));
    a.note(
        french()
            ? "Simulation locale · Aucun mouvement réel"
            : "Local simulation · No live stock changes");
    a.section("Store " + store + " · Transit " + transit + " · Outlet " + outlet);
    String[] steps = {
      "Request 6",
      "Approve request",
      "Dispatch 6",
      "Receive 5",
      "Investigate shortage",
      "Return 1 to store",
      "Sell 3",
      "Record waste 1",
      "Count and countersign"
    };
    String[] fr = {
      "Demander 6",
      "Approuver",
      "Expédier 6",
      "Recevoir 5",
      "Vérifier l’écart",
      "Retourner 1",
      "Vendre 3",
      "Enregistrer une perte",
      "Compter et contresigner"
    };
    if (stage < steps.length) {
      String next = (french() ? fr : steps)[stage];
      a.primary(
          next,
          () -> {
            log.add(next);
            simulate(
                store + (stage == 2 ? -6 : stage == 5 ? 1 : 0),
                transit + (stage == 2 ? 6 : stage == 3 ? -5 : stage == 5 ? -1 : 0),
                outlet + (stage == 3 ? 5 : stage == 6 ? -3 : stage == 7 ? -1 : 0),
                stage + 1,
                log);
          });
    } else
      a.note(
          french()
              ? "Clôture · 16 restants, 3 vendus, 1 perdu"
              : "Balanced · 16 remaining, 3 sold, 1 wasted");
    for (String line : log) a.note("✓ " + line);
  }

  void outletReadiness() {
    a.page(french() ? "État des points de vente" : "Outlet readiness", () -> centre(-1));
    for (JSONObject o : rows(data, "activation")) {
      tile(
          name(o),
          o.optInt("ready")
              + "/"
              + o.optInt("total")
              + (french() ? " prêts · " : " ready · ")
              + o.optInt("shared")
              + (french() ? " partagés" : " using shared stock"),
          () -> {
            a.page(name(o), this::outletReadiness);
            JSONArray gaps = o.optJSONArray("gaps");
            if (gaps != null) for (int i = 0; i < gaps.length(); i++) a.note(gaps.optString(i));
            if (gaps == null || gaps.length() == 0)
              a.note(french() ? "Aucun écart" : "No outstanding checks");
          });
    }
  }

  void inbox() {
    a.page(say("Inventory inbox", "Boîte de réception"), this::home);

    int count = 0;
    for (JSONObject record : rows(data, "records")) {
      if (!record.optBoolean("open") || rows(record, "actions").isEmpty()) continue;
      boolean unseen = !record.optBoolean("seen");
      if (unseen) count++;
      tile(
          (unseen ? "● " : "") + val(record, "ref") + " · " + val(record, "kind"),
          val(record, "state") + " · " + val(record, "location"),
          () -> {
            detail(record, this::inbox);
          });
    }
    a.note(count + " unread · Mark read to acknowledge this revision across your devices.");
    a.secondary(
        "Sound & notification settings",
        () -> {
          android.content.Intent i =
              new android.content.Intent(android.provider.Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                  .putExtra(android.provider.Settings.EXTRA_APP_PACKAGE, a.getPackageName());
          if (i.resolveActivity(a.getPackageManager()) != null) a.startActivity(i);
        });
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
    a.page(desk(action, title), previous);
    if (action.equals("BottleRound"))
      a.note(
          "Choose an ml ingredient and its serving SKU. Measure before the first sale and close"
              + " after completing all orders.");
    if (action.equals("GuestAdvance"))
      a.note(
          "Only for payments outside POS. Update the folio and reconcile to apply the available"
              + " advance.");
    if (action.equals("BinRound"))
      a.note(
          "Separate bin names with commas. Counters sign one bin at a time. Stock movement requires"
              + " a recount.");
    if (action.equals("CashAllocation"))
      a.note(
          "Select a till and adjust the amount for a partial deposit. The bank credit must equal"
              + " the allocated total.");
    if (action.equals("InviteBids"))
      a.note("Choose 2–10 suppliers and up to 20 items. The invitation is sent after review.");
    if (action.equals("CountZone"))
      a.note(
          "Assign a shelf using SKU,0 per row. Each product may have only one active counter at"
              + " this location.");
    if (action.equals("Count25"))
      a.note("Count every assigned SKU once. Corrections require a separate approval.");
    if (action.equals("TempSwap"))
      a.note(
          "Temporary substitution for new sales through the selected date. Review allergens and"
              + " verify the base units.");
    if (action.equals("PostStay"))
      a.note(
          "Post changes in room charges, extras and payments. Restaurant sales already billed to"
              + " the room are excluded.");
    if (action.equals("Tender"))
      a.note(
          "Choose two suppliers with email addresses. Private quotation links are sent after"
              + " independent approval.");
    if (action.equals("Briefing"))
      a.note(
          "Send a daily summary to your registered email after 07:00 hotel time. Select Off to"
              + " stop.");
    if (action.equals("Route25"))
      a.note(
          "Threshold in major currency units. Two reviews require three people including the"
              + " requester.");
    if (action.equals("DepositTill"))
      a.note("Confirm the exact counted amount less the opening float.");
    if (action.equals("Closing25"))
      a.note(
          "Trading date in YYYY-MM-DD format. Verify sales, variance and deposits after closing all"
              + " tills.");
    if (doc != null)
      a.note(val(doc, "ref") + " · " + val(doc, "product") + " · " + val(doc, "location"));
    if (doc != null)
      for (String key : Arrays.asList("lines", "outstanding", "products", "varianceReport")) {
        String value = val(doc.optJSONObject("details"), key);
        if (!value.isEmpty()) a.note(value);
      }
    if (action.equals("Roster") || action.equals("EndRoster"))
      a.note(
          "Count all products in base units. Use one row per SKU. A second person signs off at"
              + " handover.");
    if (action.equals("BankBatch"))
      a.note(
          "Enter payment references and signed amounts. Use negatives for refunds. Check fees and"
              + " net against the statement.");
    if (action.equals("Award"))
      a.note("Requires current quotes from two suppliers. Order separately after approval.");
    if (action.equals("Custody"))
      a.note(
          "Count physical units before accepting responsibility. A second person must investigate a"
              + " closing difference.");
    if (action.equals("MatchBank"))
      a.note(
          "Use the exact payment reference and bank credit ID. Check the amount against your bank"
              + " statement before submitting.");
    if (action.equals("Substitute"))
      a.note(
          "Approves a proposed ingredient change only. Review allergens and update your production"
              + " recipe separately.");
    if (action.equals("Controls"))
      a.note(
          "Invoice tolerance applies to the total only. Quantities must match goods received. Zero"
              + " keeps exact matching. Set a recount value in whole currency units.");
    if (action.equals("Simulation"))
      a.note(
          "Enter the cost and selling price per unit and the number of units. This model never"
              + " changes live prices.");
    if (action.equals("GuestCharge"))
      a.note(
          "Only for a local guest folio. Enter the approved final amount and a unique receipt"
              + " reference. Approval deducts stock and adds the amount to the room bill once. Do"
              + " not also enter a POS sale.");
    if (action.equals("CashCount"))
      a.note(
          "Enter cash counted in minor units. For NGN, enter 100000 for ₦1,000. Differences are"
              + " recorded for review.");
    if (action.equals("Isolate"))
      a.note(
          "Isolate one unique lot at this location. Other lots remain available. An independent"
              + " administrator can release or write off the isolated units.");
    if (action.equals("Supply"))
      a.note(
          "Generate transfer requests from source to destination using destination reorder levels."
              + " Requests require approval. Choose Off to stop.");
    if (action.equals("BuyPlan"))
      a.note(
          "Generate purchase requests from supplier rules using current unit costs. Requires a"
              + " current budget. A new approved plan replaces the location’s previous one.");
    if (action.equals("Cycle"))
      a.note(
          "Schedule a blind location count without pausing sales. A separate reviewer must approve"
              + " the count. Choose Off to cancel future runs.");
    if (action.equals("Depreciate"))
      a.note(
          "Straight-line estimate from approval date with zero residual value. Enter the"
              + " acquisition cost and useful life in months. No automatic financial posting.");
    if (action.equals("Zone"))
      a.note(
          "Enter the aisle, bin label and numerical picking order. Approved shipments appear in"
              + " Picking list.");
    if (action.equals("Dispose"))
      a.note(
          "Permanently write off this isolated quantity. Check the physical batch and enter the"
              + " reason.");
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
    if (action.equals("VendorBalance"))
      a.note(
          "Statement balance in minor units. Review compares posted invoices, payments and"
              + " credits.");
    if (action.equals("LaundryBatch"))
      a.note("Custody only. Use linen shipments for stock movements.");
    if (action.equals("Serving"))
      a.note(
          "Enter batch ingredient cost, portion count, loss allowance and overhead in minor units."
              + " Selling price is per portion.");
    if (action.equals("Gift"))
      a.note("Approval deducts these items once. Do not also sell them at the till.");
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
        if (k.equals("recipe") && !draftingOnly) recipeEntry(input);
        if (k.equals("vendors") && !draftingOnly) {
          JSONArray vendors = data.optJSONArray("supplierNames");
          List<String> labels = new ArrayList<>();
          labels.add("Choose an active supplier");
          if (vendors != null)
            for (int j = 0; j < vendors.length(); j++) labels.add(vendors.optString(j));
          Spinner selected = a.drop("Quote invitations", labels);
          a.secondary(
              "Include supplier",
              () -> {
                if (selected.getSelectedItemPosition() < 1) return;
                String vendor = selected.getSelectedItem().toString();
                if (!Arrays.asList(value(input).split("\n")).contains(vendor))
                  input.setText((value(input).isEmpty() ? "" : value(input) + "\n") + vendor);
              });
        }
        if (k.equals("allocation") && action.equals("CashAllocation")) {
          List<JSONObject> tills = rows(data, "outstanding");
          List<String> labels = new ArrayList<>();
          labels.add("Select an outstanding till");
          for (JSONObject t : tills) {
            String dept = val(t, "loc");
            for (JSONObject location : rows(data, "locations"))
              if (id(location).equals(dept)) dept = name(location);
            labels.add(
                dept
                    + " · "
                    + val(t, "label")
                    + " · "
                    + val(t, "day")
                    + " · "
                    + String.format(Locale.ROOT, "%.2f", t.optLong("amount") / 100.0));
          }
          Spinner selected = a.drop("Closed tills", labels);
          a.secondary(
              "Add till to deposit",
              () -> {
                if (selected.getSelectedItemPosition() < 1) return;
                JSONObject t = tills.get(selected.getSelectedItemPosition() - 1);
                if (!val(values(read), "source").equals(val(t, "loc"))) {
                  a.toast("Select the same outlet above");
                  return;
                }
                if (!value(input).contains(id(t)))
                  input.setText(
                      (value(input).isEmpty() ? "" : value(input) + "\n")
                          + id(t)
                          + ","
                          + String.format(Locale.ROOT, "%.2f", t.optLong("amount") / 100.0));
              });
        }
        if (k.equals("allocation") && action.equals("BankBatch") && !draftingOnly)
          a.secondary(
              french() ? "Rapprocher un relevé" : "Map and match bank statement",
              () -> {
                String loc = read.get("source").get();
                if (loc.isEmpty()) {
                  a.toast(say("Select an outlet first", "Sélectionnez un point de vente"));
                  return;
                }
                a.stockFile.open(a, lines -> reconcile(loc, lines, input), true);
              });
        if (k.equals("allocation") && !action.equals("CashAllocation"))
          a.secondary(
              "Import settlement CSV or XLSX",
              () ->
                  a.stockFile.open(
                      a,
                      lines ->
                          a.decision(
                              "Review payments",
                              lines,
                              "Use these lines",
                              false,
                              () -> input.setText(lines)),
                      true));
        if (k.equals("lines") && draftingOnly)
          a.note("Enter SKU,quantity on each line. Reconnect for product lookup.");
        if (k.equals("lines") && !draftingOnly && !action.equals("OpeningLedger")) {
          boolean receipt = Arrays.asList("Intake", "Unload").contains(action);
          a.note(
              action.equals("VendorImport")
                  ? "Supplier,email,contact · 100 maximum"
                  : action.equals("Classify")
                      ? "One SKU per line · tracking stays unchanged"
                      : action.equals("SupplyRoute")
                          ? "Selling outlet first, supplying location second · one SKU per line"
                          : receipt
                              ? "SKU,quantity,cost,batch,expiry · YYYY-MM-DD · expiry optional"
                              : Arrays.asList("Offer", "Order", "CostSheet", "Amend")
                                      .contains(action)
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
                              () ->
                                  input.setText(
                                      lines.replaceFirst(
                                          "(?i)^(sku|supplier,email,contact)\\r?\\n", "")))));
          if (!action.equals("VendorImport")) {
            a.secondary("Scan products", () -> scanLines(form, doc, values(read), previous));
            if (Arrays.asList(
                    "Classify",
                    "SupplyRoute",
                    "Roster",
                    "EndRoster",
                    "Count25",
                    "Enter",
                    "ReviewCount",
                    "Shipment",
                    "Issue",
                    "Gift",
                    "Linen")
                .contains(action)) {
              a.secondary(
                  "Rapid scan · back to review", () -> rapid(form, doc, values(read), previous));
              if (doc != null) {
                String checkpoint = draftKey + ":count:" + id(doc) + ":" + doc.optInt("revision");
                String counted = Vault.read(a, checkpoint, "");
                if (!counted.isEmpty())
                  a.secondary("Restore last rapid count", () -> input.setText(counted));
              }
            }
            ArrayList<String> names = new ArrayList<>();
            names.add("Choose a product");
            List<JSONObject> items = rows(data, "products");
            for (JSONObject p : items)
              names.add(val(p, "name") + " · " + val(p, "sku") + " · " + val(p, "unit"));
            Spinner picker = a.drop("Product", names);
            if (Arrays.asList("Enter", "ReviewCount", "Count25", "Roster", "EndRoster")
                .contains(action)) {
              EditText weight = a.input("Scale reading · g or kg", "", InputType.TYPE_CLASS_TEXT);
              a.secondary(
                  "Use scale reading",
                  () -> {
                    try {
                      JSONObject product = items.get(picker.getSelectedItemPosition() - 1);
                      int grams = scaleGrams(value(weight), val(product, "unit"));
                      input.setText(replaceCount(value(input), val(product, "sku"), grams));
                      weight.setText("");
                    } catch (RuntimeException ex) {
                      a.toast(
                          "Choose a gram-based product. Use a whole gram value or kg with up to"
                              + " three decimals.");
                    }
                  });
              EditText packs = a.input("Full packs", "0", InputType.TYPE_CLASS_NUMBER);
              EditText pack = a.input("Units per pack", "1", InputType.TYPE_CLASS_NUMBER);
              EditText loose = a.input("Loose units", "0", InputType.TYPE_CLASS_NUMBER);
              a.secondary(
                  "Set product count",
                  () -> {
                    try {
                      String sku = val(items.get(picker.getSelectedItemPosition() - 1), "sku");
                      int n =
                          countedUnits(value(packs), value(loose), Integer.parseInt(value(pack)));
                      input.setText(replaceCount(value(input), sku, n));
                      a.toast(sku + " · " + n + " units");
                    } catch (Exception e) {
                      a.toast("Choose a product and check units");
                    }
                  });
            }
            a.secondary(
                action.equals("Classify") || action.equals("SupplyRoute")
                    ? "Add SKU"
                    : "Add one unit",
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
        }
        if (k.equals("invoice")) {
          java.util.function.Consumer<String> accept =
              raw -> {
                String suggested = invoiceSuggestion(raw);
                String total = invoiceTotal(raw);
                StringBuilder matches = new StringBuilder(), comparison = new StringBuilder();
                Set<String> seen = new HashSet<>();
                for (String line : raw.split("\\r?\n")) {
                  String[] parts = line.trim().split("[ ,;\\t]+");
                  if (parts.length < 2 || !parts[1].matches("[1-9][0-9]{0,7}")) continue;
                  for (JSONObject prod : rows(data, "products")) {
                    String sku = val(prod, "sku");
                    if (sku.equalsIgnoreCase(parts[0]) && !seen.add(sku)) {
                      a.toast("Repeated invoice SKU. Check quantities manually.");
                      return;
                    }
                    if (sku.equalsIgnoreCase(parts[0])) {
                      matches.append(sku).append(",").append(parts[1]).append("\n");
                      if (doc != null)
                        comparison.append(
                            priceCheck(parts, val(doc.optJSONObject("details"), "lines")));
                    }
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
                        + "\nTotal "
                        + total
                        + "\n"
                        + matches.toString()
                        + comparison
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
            "Invoice",
            "Bill",
            "Incident",
            "Loss",
            "Unload",
            "Investigate",
            "CheckIn",
            "Finish",
            "Explain25",
            "Count25",
            "CaseFile",
            "DepositTill")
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
    if (!draftingOnly) a.body.addView(practice);
    else a.note("Offline draft only · Review after reconnecting.");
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
          JSONObject draft =
              obj("body", command, "text", text, "savedAt", System.currentTimeMillis());
          if (offline) {
            if (draftingOnly && !allowLocalForms()) {
              a.toast("Reconnect to refresh your stock permissions.");
              return;
            }
            save(draft);
            return;
          }
          put(draft, "approvedForSync", true);
          if (eligible(draft) && a.settings.optBoolean("offline"))
            text +=
                "\n"
                    + "If disconnected, this confirmed request will retry when Hotel SKU is open"
                    + " and signed in.";
          put(draft, "approvedForSync", false);
          a.decision(title, text, "Confirm", true, () -> send(draft, doc == null));
        };
    if (!draftingOnly)
      a.primary("Review " + title.toLowerCase(Locale.ROOT), () -> submit.accept(false));
    if (a.settings.optBoolean("offline")
        && (doc == null || action.equals("Enter") || action.equals("Count25"))
        && Arrays.asList(
                "Loan",
                "Urgent",
                "PurposeIssue",
                "Count25",
                "EventPlan",
                "AcknowledgeRisk",
                "InviteBids",
                "Roster",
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
                "Keg",
                "LinenLife",
                "Equipment",
                "ForecastPlan",
                "TenderReview",
                "Spare",
                "Refill",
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
      JSONObject queue = new JSONObject(Vault.read(a, draftKey, "{}"));
      ArrayList<String> done = new ArrayList<>();
      for (Iterator<String> it = queue.keys(); it.hasNext(); ) {
        String k = it.next(), result = InventorySync.RECEIVED + k;
        if (a.prefs.contains(result)) {
          if (a.prefs.getBoolean(result, false)) it.remove();
          else {
            JSONObject d = queue.getJSONObject(k);
            put(d, "conflict", true);
            put(d, "approvedForSync", false);
          }
          done.add(result);
        }
      }
      if (!done.isEmpty() && Vault.write(a, draftKey, queue.toString()))
        for (String key : done) a.prefs.edit().remove(key).apply();
      return queue;
    } catch (JSONException e) {
      throw new IllegalStateException(e);
    }
  }

  void save(JSONObject draft) {
    JSONObject q = drafts();
    put(q, val(draft.optJSONObject("body"), "request"), draft);
    if (Vault.write(a, draftKey, q.toString())) {
      if (eligible(draft)) InventorySync.schedule(a);
      a.toast("Draft saved. Check the register before retrying.");
      if (draftingOnly) disconnected();
      else home();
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
          if (allowDraft && a.settings.optBoolean("offline")) {
            put(draft, "approvedForSync", true);
            save(draft);
          } else a.toast("Check the register before retrying. Approval requires a connection.");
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
      if (draft.has("savedAt"))
        a.note(
            java.text.DateFormat.getDateTimeInstance().format(new Date(draft.optLong("savedAt"))));
      a.note(val(draft, "text"));
      if (eligible(draft)) a.note("Network retry queued · Reopen if the session expires");
      if (draft.optBoolean("conflict"))
        a.note("Server declined this request. Review before retrying.");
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
      if (data != null && !draft.optBoolean("conflict"))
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
