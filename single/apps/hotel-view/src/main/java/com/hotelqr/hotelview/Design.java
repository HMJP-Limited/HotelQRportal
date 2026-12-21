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
  final int green = 0xff174e40, gold = 0xfff0d397, white = Color.WHITE;

  void colors(boolean dark) {
    ink = dark ? 0xffeff9f2 : 0xff132e29;
    muted = dark ? 0xffb3c9c0 : 0xff536b63;
    bg = dark ? 0xff0d211d : 0xfff7f6f0;
    paper = dark ? 0xff18332d : white;
    line = dark ? 0xff2b493f : 0xffe6e7dd;
    accent = dark ? 0xff92e2bc : 0xff16614b;
    soft = dark ? 0xff214438 : 0xffe5f2e9;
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
    if (color == paper) g.setStroke(1, line);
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
    v.setTypeface(Typeface.create(Typeface.SANS_SERIF, bold ? 650 : 450, false));
    v.setIncludeFontPadding(false);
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
    label(p, value, 18, ink, true);
    space(p, 3);
  }

  TextView button(LinearLayout p, String value, boolean primary, Runnable f) {
    TextView v = text(value, 14, primary ? white : accent, true);
    v.setMinHeight(dp(48));
    pad(v, 10, 10);
    v.setGravity(Gravity.CENTER);
    round(v, primary ? green : soft, 13);
    space(p, 10);
    p.addView(v, MATCH_PARENT, WRAP_CONTENT);
    tap(v, f);
    return v;
  }

  void row(LinearLayout p, String title, String note, String value, Runnable action) {
    space(p, 7);
    LinearLayout b = line(p);
    round(b, paper, 14);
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
      label(b, "›", 20, muted, false);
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

  View plot(JSONArray values) {
    View chart =
        new View(this) {
          protected void onDraw(Canvas c) {
            float w = getWidth() - dp(8), h = getHeight() - dp(12), y = dp(6) + h;
            Paint a = new Paint(1);
            a.setStrokeWidth(dp(1));
            a.setColor(0x33f3eacf);
            for (int j = 0; j < 3; j++) c.drawLine(0, dp(6) + j * h / 2, w, dp(6) + j * h / 2, a);
            double sum = 0;
            for (int i = 0; i < values.length(); i++)
              sum += values.optJSONObject(i).optDouble("amount", 0);
            if (sum <= 0) return;
            Path path = new Path();
            path.moveTo(0, y);
            double agg = 0;
            for (int i = 0; i < values.length(); i++) {
              agg += values.optJSONObject(i).optDouble("amount", 0);
              path.lineTo(w * (i + 1) / values.length(), y - (float) (agg / sum * h));
            }
            a.setColor(gold);
            a.setStyle(Paint.Style.STROKE);
            a.setStrokeWidth(dp(2));
            a.setStrokeJoin(Paint.Join.ROUND);
            c.drawPath(path, a);
            a.setStyle(Paint.Style.FILL);
            c.drawCircle(w, dp(6), dp(4), a);
            path.lineTo(w, y);
            path.close();
            a.setShader(
                new LinearGradient(0, 0, 0, h, 0x57ebcb89, 0x00ebcb89, Shader.TileMode.CLAMP));
            c.drawPath(path, a);
          }
        };
    chart.setContentDescription("Cumulative completed sales by trading period");
    return chart;
  }

  void message(String s) {
    Toast.makeText(this, s, Toast.LENGTH_LONG).show();
  }

  AlertDialog current;

  void choose(String title, String[] options, java.util.function.IntConsumer f) {
    current =
        new AlertDialog.Builder(this)
            .setTitle(title)
            .setItems(options, (d, i) -> f.accept(i))
            .setNegativeButton("Close", null)
            .create();
    current.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
    current.show();
  }
}
