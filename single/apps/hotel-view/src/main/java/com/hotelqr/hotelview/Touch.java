package com.hotelqr.hotelview;

import static android.view.ViewGroup.LayoutParams.*;

import android.animation.ValueAnimator;
import android.app.Dialog;
import android.graphics.*;
import android.graphics.drawable.*;
import android.view.*;
import android.widget.*;

final class Touch {
  private Touch() {}

  static void enter(View v, int offset) {
    if (!ValueAnimator.areAnimatorsEnabled()) return;
    v.animate().cancel();
    v.setTranslationX(offset);
    v.setAlpha(.55f);
    v.animate()
        .translationX(0)
        .alpha(1)
        .setDuration(190)
        .setInterpolator(new android.view.animation.DecelerateInterpolator())
        .start();
  }

  /** Lock each gesture to one axis so normal vertical scrolling stays native. */
  static final class Pages extends ScrollView {
    final Home home;
    float x, y;
    int axis;

    Pages(Home host) {
      super(host);
      home = host;
      setVerticalScrollBarEnabled(false);
      setOverScrollMode(OVER_SCROLL_IF_CONTENT_SCROLLS);
    }

    @Override
    public boolean dispatchTouchEvent(MotionEvent e) {
      int a = e.getActionMasked();
      float dx = e.getX() - x, dy = e.getY() - y;
      if (a == MotionEvent.ACTION_DOWN) {
        x = e.getX();
        y = e.getY();
        axis = 0;
        if (home.locked
            || home.model == null
            || !home.section.isEmpty()
            || x < home.dp(24)
            || x > getWidth() - home.dp(24)) axis = 2;
      }
      if (axis == 0 && e.getPointerCount() > 1) axis = 2;
      if (axis == 0
          && a == MotionEvent.ACTION_MOVE
          && Math.max(Math.abs(dx), Math.abs(dy)) > home.dp(14)) {
        axis = Math.abs(dx) > 1.65f * Math.abs(dy) ? 1 : 2;
        if (axis == 1) {
          MotionEvent cancel = MotionEvent.obtain(e);
          cancel.setAction(MotionEvent.ACTION_CANCEL);
          super.dispatchTouchEvent(cancel);
          cancel.recycle();
        }
      }
      if (axis != 1) return super.dispatchTouchEvent(e);
      View page = getChildAt(0);
      if (a == MotionEvent.ACTION_MOVE) {
        page.setTranslationX(dx * .28f);
      } else if (a == MotionEvent.ACTION_CANCEL || a == MotionEvent.ACTION_UP) {
        int next = home.tab + (dx > 0 ? -1 : 1);
        if (a == MotionEvent.ACTION_UP
            && Math.abs(dx) > Math.min(home.dp(84), getWidth() * .19f)
            && next >= 0
            && next < 5
            && home.scroll == this
            && !home.locked
            && home.section.isEmpty()) {
          home.switchTab(next);
        } else page.animate().translationX(0).setDuration(140).start();
        axis = 0;
      }
      return true;
    }
  }

  /** Modal choices share the app palette and are reachable from the bottom edge. */
  static Dialog sheet(
      Design h, String title, String[] options, java.util.function.IntConsumer select) {
    Dialog dialog = new Dialog(h, android.R.style.Theme_Material_Dialog_NoActionBar);
    Window w = dialog.getWindow();
    w.addFlags(WindowManager.LayoutParams.FLAG_SECURE);
    w.setGravity(Gravity.BOTTOM);
    w.setBackgroundDrawable(new ColorDrawable(Color.TRANSPARENT));
    w.setDimAmount(.44f);
    w.setWindowAnimations(android.R.style.Animation_InputMethod);
    LinearLayout panel = h.box(false);
    GradientDrawable surface = new GradientDrawable();
    float r = h.dp(28);
    surface.setCornerRadii(new float[] {r, r, r, r, 0, 0, 0, 0});
    surface.setColor(h.paper);
    panel.setBackground(surface);
    panel.setPadding(h.dp(20), 0, h.dp(20), h.dp(16));
    LinearLayout handle = h.line(panel);
    handle.setGravity(Gravity.CENTER);
    handle.setMinimumHeight(h.dp(28));
    View grip = new View(h);
    handle.addView(grip, h.dp(40), h.dp(4));
    h.round(grip, h.line, 2);
    LinearLayout head = h.line(panel);
    TextView text = h.text(title, 21, h.ink, true);
    text.setAccessibilityHeading(true);
    h.grow(head, text);
    h.iconButton(head, Symbol.CLOSE, h.muted, "Close", dialog::dismiss);
    View.OnTouchListener drag =
        new View.OnTouchListener() {
          float start;

          public boolean onTouch(View v, MotionEvent e) {
            switch (e.getActionMasked()) {
              case MotionEvent.ACTION_DOWN:
                start = e.getRawY();
                break;
              case MotionEvent.ACTION_MOVE:
                panel.setTranslationY(Math.max(0, e.getRawY() - start));
                break;
              case MotionEvent.ACTION_UP:
                if (panel.getTranslationY() > h.dp(54)) {
                  dialog.dismiss();
                  break;
                }
              case MotionEvent.ACTION_CANCEL:
                panel.animate().translationY(0).setDuration(145).start();
                break;
            }
            return true;
          }
        };
    handle.setOnTouchListener(drag);
    text.setOnTouchListener(drag);
    ScrollView sc = new ScrollView(h);
    panel.addView(sc, new LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT, 1));
    LinearLayout rows = h.box(false);
    sc.addView(rows, MATCH_PARENT, WRAP_CONTENT);
    for (int i = 0; i < options.length; i++) {
      final int n = i;
      LinearLayout row = h.line(rows);
      row.setMinimumHeight(h.dp(54));
      h.pad(row, 6, 10);
      h.grow(row, h.text(options[i], 16, h.ink, false));
      h.icon(row, Symbol.NEXT, h.muted, 16);
      h.tap(
          row,
          () -> {
            if (!dialog.isShowing()) return;
            dialog.dismiss();
            select.accept(n);
          });
      if (i + 1 < options.length) {
        View rule = new View(h);
        rule.setBackgroundColor(h.line);
        rows.addView(rule, MATCH_PARENT, 1);
      }
    }
    dialog.setContentView(panel);
    dialog.setCanceledOnTouchOutside(true);
    int width = Math.min(h.dp(560), h.getResources().getDisplayMetrics().widthPixels);
    int height = (int) (h.getResources().getDisplayMetrics().heightPixels * .82f);
    panel.measure(
        View.MeasureSpec.makeMeasureSpec(width, View.MeasureSpec.EXACTLY),
        View.MeasureSpec.makeMeasureSpec(height, View.MeasureSpec.AT_MOST));
    w.setLayout(width, Math.min(panel.getMeasuredHeight(), height));
    dialog.show();
    return dialog;
  }
}
