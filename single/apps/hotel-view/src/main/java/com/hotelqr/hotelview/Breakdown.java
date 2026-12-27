package com.hotelqr.hotelview;

import android.graphics.*;
import android.view.*;
import java.util.Arrays;
import java.util.function.IntConsumer;

final class Breakdown extends View {
  final double[] values;
  final boolean ring;
  final Home h;
  final IntConsumer onPick;
  int picked = -1, point = -1;
  final Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
  final double sum, peak;

  Breakdown(Home home, double[] numbers, boolean donut, IntConsumer callback) {
    super(home);
    h = home;
    values = numbers;
    ring = donut;
    onPick = callback;
    peak = Arrays.stream(values).max().orElse(1);
    sum = Arrays.stream(values).sum();
    setClickable(true);
    setFocusable(true);
    setContentDescription("Explore chart. Activate to select the next value.");
  }

  @Override
  public boolean onTouchEvent(MotionEvent e) {
    if (e.getActionMasked() == MotionEvent.ACTION_DOWN) {
      if (ring) {
        double t =
            ((Math.toDegrees(Math.atan2(e.getY() - getHeight() / 2., e.getX() - getWidth() / 2.))
                        + 450)
                    % 360)
                * sum
                / 360;
        point = 0;
        while (point < values.length - 1 && t >= values[point]) t -= values[point++];
      } else
        point =
            Math.max(
                0,
                Math.min(
                    values.length - 1, (int) (values.length * e.getX() / Math.max(1, getWidth()))));
    } else if (e.getActionMasked() == MotionEvent.ACTION_CANCEL) point = -1;
    return super.onTouchEvent(e);
  }

  @Override
  public boolean performClick() {
    super.performClick();
    picked = point < 0 ? (picked + 1) % values.length : point;
    point = -1;
    onPick.accept(picked);
    invalidate();
    return true;
  }

  @Override
  protected void onDraw(Canvas c) {
    float x = getWidth() / 2f,
        y = getHeight() / 2f,
        r = Math.min(x, y) * .72f,
        dx = getWidth() / (float) values.length,
        start = -90;
    p.setStyle(Paint.Style.STROKE);
    p.setStrokeWidth(h.dp(ring ? 20 : 3));
    float last = 0;
    for (int i = 0; i < values.length; i++) {
      if (ring) {
        float sweep = (float) (values[i] * 360 / sum);
        p.setColor(
            i == picked
                ? h.gold
                : Color.HSVToColor(new float[] {(155 + i * 77) % 360, .68f, .78f}));
        c.drawArc(x - r, y - r, x + r, y + r, start, sweep, false, p);
        start += sweep;
      } else {
        float
            top =
                (float)
                    (getHeight()
                        - h.dp(8)
                        - (getHeight() - h.dp(16)) * Math.max(0, values[i]) / peak),
            center = (i + .5f) * dx;
        p.setColor(h.accent);
        if (i > 0) c.drawLine(center - dx, last, center, top, p);
        last = top;
        if (i == picked || values.length < 40) {
          if (i == picked) p.setColor(h.warning);
          c.drawCircle(center, top, h.dp(i == picked ? 5 : 2), p);
        }
      }
    }
  }
}
