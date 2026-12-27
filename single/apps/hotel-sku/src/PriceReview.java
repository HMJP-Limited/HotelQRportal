package com.hotelqr.sku;

import static com.hotelqr.sku.Main.*;
import static com.hotelqr.sku.Pricing.*;

import java.util.*;
import org.json.*;

final class PriceReview {
  static String describe(Main a, JSONArray proposals) {
    StringBuilder log = new StringBuilder();
    for (int i = 0; i < proposals.length(); i++) {
      JSONObject patch = proposals.optJSONObject(i), p = a.product(val(patch, "menuItemId"));
      if (p == null) {
        log.append("Product unavailable\n");
        continue;
      }
      log.append(name(p) + " · " + val(p, "sku") + "\n");
      if (p.optInt("revision") != patch.optInt("expectedRevision"))
        log.append("Product revision changed\n");
      if (patch.has("basePriceMinor"))
        log.append(
            change("Default", decimal(p, "basePriceMinor"), decimal(patch, "basePriceMinor")));
      for (JSONObject o : rows(a.model, "outlets")) {
        String key = id(o);
        JSONObject f = binding(p, key);
        JSONArray assigned = patch.optJSONArray("assignedOutletIds");
        if (assigned != null
            && Studio.strings(patch, "assignedOutletIds").contains(key) != (f != null))
          log.append(name(o) + (f == null ? " · Assign" : " · Unassign") + "\n");
        for (JSONObject r : rows(patch, "outlets"))
          if (key.equals(val(r, "outletId"))) {
            for (Iterator<String> it = r.keys(); it.hasNext(); ) {
              String field = it.next();
              if (field.equals("outletId") || field.equals("expectedRevision")) continue;
              String old = f == null ? "" : val(f, field), next = val(r, field);
              if (old.equals(next)) continue;
              if (field.equals("priceMinor")) {
                old = f == null ? "" : decimal(f, field);
                next = decimal(r, field);
              }
              log.append(change(name(o) + " · " + field, old, next));
            }
          }
      }
    }
    return log.toString();
  }
}
