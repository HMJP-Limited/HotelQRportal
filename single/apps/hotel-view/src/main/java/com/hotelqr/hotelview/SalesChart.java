package com.hotelqr.hotelview;

import android.graphics.*;
import android.view.*;
import android.widget.TextView;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.time.temporal.ChronoUnit;
import java.util.Locale;
import org.json.*;

// Include empty intervals so a quiet period doesn't disappear from the timeline.
final class SalesChart extends View {
  final Home home;
  final TextView caption;
  final LocalDate first;
  final boolean hourly;
  final int units, step;
  final long[] totals;
  final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
  long peak = 0;
  int selected = -1, touched = -1;

  SalesChart(Home home, JSONObject report, TextView caption) {
    super(home);
    this.home = home;
    this.caption = caption;
    first = LocalDate.parse(report.optString("from"));
    int days = 1 + (int) ChronoUnit.DAYS.between(first, LocalDate.parse(report.optString("to")));
    hourly = days == 1;
    units = hourly ? 24 : days;
    step = (units + 14) / 15;
    totals = new long[(units + step - 1) / step];
    JSONArray series = report.optJSONArray("series");
    for (int i = 0; i < series.length(); i++) {
      JSONObject row = series.optJSONObject(i);
      String key = row.optString("bucket");
      int index =
          hourly
              ? Integer.parseInt(key)
              : (int) ChronoUnit.DAYS.between(first, LocalDate.parse(key));
      if (index < 0 || index >= units) continue;
      totals[index / step] += row.optLong("amount");
      peak = Math.max(peak, totals[index / step]);
    }
    setFocusable(true);
    setClickable(true);
    caption.setAccessibilityLiveRegion(ACCESSIBILITY_LIVE_REGION_POLITE);
    describe();
  }

  void describe() {
    String description;
    if (selected < 0)
      description =
          (hourly ? "2-hour sales" : step == 1 ? "Daily sales" : step + "-day sales")
              + "   ·   Tap a bar for details";
    else {
      int start = selected * step, end = Math.min(units, start + step);
      DateTimeFormatter fmt = DateTimeFormatter.ofPattern("d MMM");
      String range =
          hourly
              ? String.format(Locale.US, "%02d:00 – %02d:00", start, end)
              : first.plusDays(start).format(fmt)
                  + (end == start + 1 ? "" : " – " + first.plusDays(end - 1).format(fmt));
      description = range + "    " + home.money(totals[selected]);
    }
    caption.setText(description);
    setContentDescription(description + ". Activate to cycle through sales intervals.");
  }

  @Override
  public boolean onTouchEvent(MotionEvent e) {
    if (e.getActionMasked() == MotionEvent.ACTION_DOWN)
      touched =
          Math.max(
              0,
              Math.min(
                  totals.length - 1, (int) (e.getX() * totals.length / Math.max(1, getWidth()))));
    if (e.getActionMasked() == MotionEvent.ACTION_CANCEL) touched = -1;
    return super.onTouchEvent(e);
  }

  @Override
  public boolean performClick() {
    super.performClick();
    selected =
        touched < 0
            ? (selected + 1 == totals.length ? -1 : selected + 1)
            : selected == touched ? -1 : touched;
    touched = -1;
    performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK);
    describe();
    invalidate();
    return true;
  }

  @Override
  protected void onDraw(Canvas canvas) {
    float width = (float) getWidth() / totals.length,
        h = getHeight(),
        bar = Math.min(home.dp(23), width * .64f);
    for (int i = 0; i < totals.length; i++) {
      float left = (i + .5f) * width - bar / 2;
      paint.setColor(selected == i ? 0x55ffdc93 : 0x1dcdffea);
      canvas.drawRoundRect(left, 0, left + bar, h, bar / 2, bar / 2, paint);
      paint.setColor(
          selected == i
              ? Color.WHITE
              : totals[i] == 0 ? 0x488fe5c6 : totals[i] == peak ? home.gold : 0xff8be7bd);
      float value = Math.max(home.dp(3), h * ((float) totals[i] / Math.max(1, peak)));
      canvas.drawRoundRect(left, h - value, left + bar, h, bar / 2, bar / 2, paint);
    }
  }
}
