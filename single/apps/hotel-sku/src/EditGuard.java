package com.hotelqr.sku;

import android.view.*;
import android.widget.*;
import java.util.*;
import org.json.*;

/** Recover form inputs only in the same administrator, property, revision and option context. */
final class EditGuard {
  final Main app;
  final List<View> controls = new ArrayList<>();
  final JSONArray layout = new JSONArray();
  final String key, original;
  String last;
  final Runnable tick =
      new Runnable() {
        public void run() {
          if (app.guard != EditGuard.this || app.isDestroyed()) return;
          checkpoint();
          app.ui.postDelayed(this, 5000);
        }
      };

  static void watch(Main app, String identity) {
    if (app.back == null) return;
    app.guard = new EditGuard(app, identity);
  }

  private EditGuard(Main a, String identity) {
    app = a;
    collect(app.body);
    key = "form." + app.scope + "." + app.heading + "." + identity;
    original = last = state().toString();
    Runnable exit = app.back;
    app.back =
        () -> {
          if (original.equals(state().toString())) {
            exit.run();
            return;
          }
          LinearLayout sheet =
              app.sheet("Unsaved changes", "Return to the form or discard your changes.");
          if (allowed())
            app.button(
                sheet,
                "Keep on this device",
                Main.MINT,
                () -> {
                  if (checkpoint()) exit.run();
                });
          app.button(
              sheet,
              "Discard changes",
              Main.PAPER,
              () -> {
                clear();
                exit.run();
              });
          app.button(sheet, "Continue editing", Main.INK, app::closeSheet);
        };
    if (!allowed()) return;
    String saved = Vault.read(app, key, "");
    if (!saved.isEmpty()) {
      try {
        JSONObject doc = new JSONObject(saved);
        JSONArray values = doc.getJSONArray("values");
        if (!layout.toString().equals(doc.getJSONArray("layout").toString())
            || !original.equals(doc.getString("base"))
            || values.length() != controls.size()) throw new JSONException("changed");
        app.decision(
            "Resume your draft?",
            "An interrupted edit is saved on this device. Review it before submitting. Editing"
                + " without restoring will replace the draft.",
            "Restore fields",
            false,
            () -> {
              for (int i = 0; i < controls.size(); i++) {
                View v = controls.get(i);
                if (v instanceof EditText) ((EditText) v).setText(values.optString(i));
                else if (v instanceof CheckBox) ((CheckBox) v).setChecked(values.optBoolean(i));
                else ((Spinner) v).setSelection(values.optInt(i));
              }
              last = state().toString();
            });
      } catch (JSONException e) {
        app.toast("The catalogue changed. Start a new edit.");
        clear();
      }
    }
    app.ui.postDelayed(tick, 5000);
  }

  void collect(View v) {
    if (v instanceof Spinner) {
      Spinner spinner = (Spinner) v;
      JSONArray choices = new JSONArray();
      for (int i = 0; i < spinner.getCount(); i++)
        choices.put(String.valueOf(spinner.getItemAtPosition(i)));
      layout.put(choices);
      controls.add(v);
    } else if (v instanceof EditText || v instanceof CheckBox) {
      layout.put(
          v instanceof EditText
              ? "field." + ((EditText) v).getHint()
              : "check." + ((CheckBox) v).getText());
      controls.add(v);
    } else if (v instanceof ViewGroup) {
      ViewGroup parent = (ViewGroup) v;
      for (int i = 0; i < parent.getChildCount(); i++) collect(parent.getChildAt(i));
    }
  }

  JSONArray state() {
    JSONArray values = new JSONArray();
    for (View v : controls) {
      if (v instanceof EditText) values.put(((EditText) v).getText().toString());
      else if (v instanceof CheckBox) values.put(((CheckBox) v).isChecked());
      else values.put(((Spinner) v).getSelectedItemPosition());
    }
    return values;
  }

  boolean allowed() {
    return new Drafts(app).allowed() && !app.scope.isEmpty();
  }

  void clear() {
    app.prefs.edit().remove(key).apply();
    last = original;
  }

  boolean checkpoint() {
    if (!allowed()) return false;
    JSONArray values = state();
    String current = values.toString();
    if (current.equals(last)) return true;
    if (current.equals(original)) {
      clear();
      return true;
    }
    if (!Vault.write(
        app, key, Main.obj("base", original, "layout", layout, "values", values).toString()))
      return false;
    last = current;
    return true;
  }
}
