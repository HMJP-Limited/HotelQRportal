package com.hotelqr.hotelview;

import static android.view.ViewGroup.LayoutParams.*;

import android.app.*;
import android.graphics.*;
import android.graphics.drawable.*;
import android.view.*;
import android.widget.*;
import org.json.*;

abstract class Design extends Activity {
  int ink, muted, bg, paper, line, accent, soft, warning;
  final int green = 0xff0b493e, gold = 0xffffd790, white = Color.WHITE;

  void colors(boolean dark) {
    ink = dark ? 0xffeff9f2 : 0xff0b2c26;
    muted = dark ? 0xffb3c9c0 : 0xff536b63;
    bg = dark ? 0xff0d211d : 0xfff3f5f2;
    paper = dark ? 0xff18332d : white;
    line = dark ? 0xff2b493f : 0xffdbe6e1;
    accent = dark ? 0xff92e2bc : 0xff16614b;
    soft = dark ? 0xff214438 : 0xffe0f1e9;
    warning = dark ? 0xffffb997 : 0xffa43b24;
    getWindow()
        .getDecorView()
        .setSystemUiVisibility(
            dark
                ? 0
                : View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
    getWindow().setNavigationBarColor(paper);
    getWindow().setStatusBarColor(bg);
  }

  int dp(int n) {
    return Math.round(n * getResources().getDisplayMetrics().density);
  }

  void pad(View v, int x, int y) {
    v.setPadding(dp(x), dp(y), dp(x), dp(y));
  }

  LinearLayout box(boolean row) {
    LinearLayout l = new LinearLayout(this);
    l.setOrientation(row ? 0 : 1);
    l.setGravity(row ? Gravity.CENTER_VERTICAL : Gravity.START);
    return l;
  }

  LinearLayout stack(LinearLayout p) {
    LinearLayout l = box(false);
    p.addView(l, MATCH_PARENT, WRAP_CONTENT);
    return l;
  }

  LinearLayout line(LinearLayout p) {
    LinearLayout l = box(true);
    p.addView(l, MATCH_PARENT, WRAP_CONTENT);
    return l;
  }

  void grow(LinearLayout p, View v) {
    p.addView(v, new LinearLayout.LayoutParams(0, WRAP_CONTENT, 1));
  }

  void space(LinearLayout p, int n) {
    p.addView(new Space(this), dp(n), dp(n));
  }

  void round(View v, int color, int radius) {
    GradientDrawable g = new GradientDrawable();
    g.setColor(color);
    g.setCornerRadius(dp(radius));
    if (color == paper) g.setStroke(dp(1), line);
    v.setBackground(g);
  }

  LinearLayout card(LinearLayout p) {
    space(p, 10);
    LinearLayout b = stack(p);
    round(b, paper, 17);
    pad(b, 15, 14);
    return b;
  }

  TextView text(String value, int size, int color, boolean bold) {
    TextView v = new TextView(this);
    v.setText(value);
    v.setTextSize(size);
    v.setTextColor(color);
    v.setTypeface(Typeface.create(Typeface.SANS_SERIF, bold ? 670 : 400, false));
    v.setIncludeFontPadding(false);
    if (size >= 18) v.setLetterSpacing(-.025f);
    v.setLineSpacing(dp(2), 1);
    return v;
  }

  TextView label(LinearLayout p, String value, int size, int color, boolean bold) {
    TextView v = text(value, size, color, bold);
    p.addView(v);
    return v;
  }

  void tap(View v, Runnable f) {
    v.setFocusable(true);
    v.setClickable(true);
    v.setOnClickListener(x -> f.run());
    v.setForeground(
        new RippleDrawable(
            android.content.res.ColorStateList.valueOf(0x2634a778),
            null,
            new ColorDrawable(white)));
  }

  void heading(LinearLayout p, String value) {
    space(p, 20);
    label(p, value, 19, ink, true).setAccessibilityHeading(true);
    space(p, 3);
  }

  TextView button(LinearLayout p, String value, boolean primary, Runnable f) {
    TextView v = text(value, 14, primary ? white : accent, true);
    v.setMinHeight(dp(48));
    pad(v, 10, 10);
    v.setGravity(Gravity.CENTER);
    round(v, primary ? green : soft, 26);
    space(p, 10);
    p.addView(v, MATCH_PARENT, WRAP_CONTENT);
    tap(v, f);
    return v;
  }

  void row(LinearLayout p, String title, String note, String value, Runnable action) {
    View previous = p.getChildCount() == 0 ? null : p.getChildAt(p.getChildCount() - 1);
    LinearLayout group;
    if (previous instanceof LinearLayout && "grouped-rows".equals(previous.getTag())) {
      group = (LinearLayout) previous;
      View divider = new View(this);
      divider.setBackgroundColor(line);
      LinearLayout.LayoutParams rule = new LinearLayout.LayoutParams(MATCH_PARENT, 1);
      rule.setMarginStart(dp(16));
      group.addView(divider, rule);
    } else {
      space(p, 8);
      group = stack(p);
      group.setTag("grouped-rows");
      round(group, paper, 19);
      group.setClipToOutline(true);
    }
    LinearLayout b = line(group);
    pad(b, 13, 13);
    b.setMinimumHeight(dp(56));
    LinearLayout left = box(false);
    grow(b, left);
    label(left, title, 14, ink, true);
    if (!note.isEmpty()) {
      space(left, 4);
      label(left, note, 12, muted, false);
    }
    if (!value.isEmpty()) {
      space(b, 8);
      TextView val = label(b, value, 14, accent, true);
      val.setMaxWidth(dp(132));
    }
    if (action != null) {
      space(b, 8);
      icon(b, Symbol.NEXT, muted, 16);
      tap(b, action);
    }
  }

  EditText field(LinearLayout p, String title, int type) {
    space(p, 14);
    label(p, title, 13, ink, true);
    space(p, 6);
    EditText e = new EditText(this);
    e.setSingleLine();
    e.setInputType(type);
    e.setTextSize(16);
    e.setTextColor(ink);
    e.setHintTextColor(muted);
    e.setTypeface(Typeface.DEFAULT);
    round(e, paper, 12);
    pad(e, 14, 12);
    e.setMinimumHeight(dp(50));
    e.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO);
    p.addView(e, MATCH_PARENT, WRAP_CONTENT);
    return e;
  }

  Artwork icon(LinearLayout parent, Symbol symbol, int color, int size) {
    Artwork glyph = new Artwork(this, symbol, color);
    parent.addView(glyph, dp(size), dp(size));
    return glyph;
  }

  void chip(LinearLayout parent, String title, int color, int tint) {
    TextView status = label(parent, title, 12, color, true);
    round(status, tint, 20);
    pad(status, 10, 5);
  }

  Artwork iconButton(
      LinearLayout parent, Symbol symbol, int color, String description, Runnable action) {
    Artwork view = icon(parent, symbol, color, 48);
    view.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_YES);
    view.setContentDescription(description);
    pad(view, 13, 13);
    tap(view, action);
    return view;
  }

  LinearLayout action(
      LinearLayout parent, String title, Symbol mark, boolean primary, Runnable onTap) {
    space(parent, 12);
    LinearLayout action = line(parent);
    round(action, primary ? green : soft, 16);
    action.setGravity(Gravity.CENTER);
    action.setMinimumHeight(dp(54));
    pad(action, 8, 8);
    icon(action, mark, primary ? gold : accent, 22);
    space(action, 9);
    label(action, title, 15, primary ? white : accent, true).setGravity(Gravity.CENTER);
    action.setContentDescription(title);
    tap(action, onTap);
    return action;
  }

  EditText entry(
      LinearLayout parent, String title, String hint, Symbol symbol, int type, boolean reveal) {
    space(parent, 16);
    TextView caption = label(parent, title, 13, ink, true);
    space(parent, 7);
    LinearLayout border = line(parent);
    pad(border, 14, 0);
    border.setPaddingRelative(dp(14), 0, dp(reveal ? 2 : 14), 0);
    icon(border, symbol, muted, 20);
    EditText e = new EditText(this);
    e.setId(View.generateViewId());
    caption.setLabelFor(e.getId());
    e.setTextColor(ink);
    e.setHintTextColor(muted);
    e.setTextSize(15);
    e.setSingleLine(true);
    e.setInputType(type);
    e.setHint(hint);
    e.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO);
    e.setTypeface(Typeface.DEFAULT);
    e.setBackground(null);
    e.setMinHeight(dp(54));
    pad(e, 11, 10);
    e.setSaveEnabled(false);
    grow(border, e);
    e.setOnFocusChangeListener(
        (v, focus) -> {
          GradientDrawable background = new GradientDrawable();
          background.setColor(paper);
          background.setCornerRadius(dp(15));
          background.setStroke(dp(focus ? 2 : 1), focus ? accent : line);
          border.setBackground(background);
        });
    e.getOnFocusChangeListener().onFocusChange(e, false);
    if (reveal) {
      iconButton(border, Symbol.EYE, muted, "Show password", () -> togglePassword(border, e));
    }
    return e;
  }

  void togglePassword(LinearLayout parent, EditText e) {
    boolean show = e.getTransformationMethod() != null;
    int cursor = e.getSelectionEnd();
    e.setTransformationMethod(
        show ? null : android.text.method.PasswordTransformationMethod.getInstance());
    e.setSelection(Math.max(0, cursor));
    parent.removeViewAt(parent.getChildCount() - 1);
    iconButton(
        parent,
        show ? Symbol.HIDDEN : Symbol.EYE,
        muted,
        show ? "Hide password" : "Show password",
        () -> togglePassword(parent, e));
  }

  void banner(LinearLayout parent) {
    FrameLayout hero = new FrameLayout(this);
    hero.setBackground(
        new GradientDrawable(
            GradientDrawable.Orientation.TL_BR, new int[] {0xff092d2a, 0xff116450}));
    int height = getResources().getConfiguration().screenHeightDp < 700 ? 140 : 164;
    parent.addView(hero, MATCH_PARENT, dp(height));
    hero.addView(Artwork.skyline(this), MATCH_PARENT, MATCH_PARENT);
    LinearLayout brand = box(false);
    FrameLayout.LayoutParams params =
        new FrameLayout.LayoutParams(
            MATCH_PARENT, WRAP_CONTENT, Gravity.CENTER_VERTICAL | Gravity.START);
    params.setMarginStart(dp(24));
    params.bottomMargin = dp(14);
    hero.addView(brand, params);
    Artwork logo = icon(brand, Symbol.LOGO, gold, 41);
    pad(logo, 5, 5);
    round(logo, 0x22ffffff, 13);
    space(brand, 7);
    TextView word = label(brand, "Hotel View", 25, white, true);
    word.setLetterSpacing(-.035f);
    word.setSingleLine();
    space(brand, 4);
    label(brand, "OWNER ACCESS", 10, gold, true).setLetterSpacing(.16f);
  }

  void message(String s) {
    Toast.makeText(this, s, Toast.LENGTH_LONG).show();
  }

  Dialog current;

  AlertDialog.Builder dialogBuilder() {
    return new AlertDialog.Builder(
        this,
        paper == white
            ? android.R.style.Theme_Material_Light_Dialog_Alert
            : android.R.style.Theme_Material_Dialog_Alert);
  }

  void choose(String title, String[] options, java.util.function.IntConsumer f) {
    current = Touch.sheet(this, title, options, f);
  }
}
