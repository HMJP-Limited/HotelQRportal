package com.hotelqr.sku;

import android.content.Context;
import android.graphics.*;
import android.view.View;

/** Resolution independent line icons, package illustration and scan guides. */
final class Art extends View {
  private final String icon;
  private final int color;
  private final Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
  private final Path path = new Path();

  Art(Context context, String icon, int color) {
    super(context);
    this.icon = icon;
    this.color = color;
    setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
    p.setStrokeCap(Paint.Cap.ROUND);
    p.setStrokeJoin(Paint.Join.ROUND);
  }

  void line(Canvas c, float... pts) {
    path.reset();
    path.moveTo(pts[0], pts[1]);
    for (int i = 2; i < pts.length; i += 2) path.lineTo(pts[i], pts[i + 1]);
    c.drawPath(path, p);
  }

  void stroke(int ink, float width) {
    p.setStyle(Paint.Style.STROKE);
    p.setStrokeWidth(width);
    p.setColor(ink);
  }

  void fill(int ink) {
    p.setStyle(Paint.Style.FILL);
    p.setColor(ink);
  }

  void corners(Canvas c, float x, float y, float w, float h, float k) {
    line(c, x, y + k, x, y, x + k, y);
    line(c, x + w - k, y, x + w, y, x + w, y + k);
    line(c, x, y + h - k, x, y + h, x + k, y + h);
    line(c, x + w - k, y + h, x + w, y + h, x + w, y + h - k);
  }

  void bars(Canvas c) {
    fill(p.getColor());
    for (int i : new int[] {5, 8, 10, 14, 17, 19})
      c.drawRect(i, 6, i + (i == 5 || i == 10 ? 2 : 1), 18, p);
  }

  @Override
  protected void onDraw(Canvas c) {
    float w = getWidth(), h = getHeight();
    if (icon.equals("finder")) {
      fill(0x7a031e21);
      c.drawRect(0, 0, w, h * .25f, p);
      c.drawRect(0, .75f * h, w, h, p);
      c.drawRect(0, .25f * h, .08f * w, .75f * h, p);
      c.drawRect(.92f * w, .25f * h, w, .75f * h, p);
      stroke(Main.GOLD, w * .009f);
      corners(c, w * .08f, h * .25f, w * .84f, h * .5f, w * .07f);
      stroke(0xaa91ffdc, 2);
      line(c, .12f * w, h / 2, .88f * w, h / 2);
      return;
    }
    if (icon.equals("parcel")) {
      float scale = Math.min(w / 320, h / 166);
      c.translate(w / 2 - 160 * scale, h / 2 - 83 * scale);
      c.scale(scale, scale);
      stroke(0x3354dbb3, 1);
      c.drawOval(26, 28, 294, 139, p);
      c.drawOval(8, 15, 312, 152, p);
      for (int i = 0; i < 6; i++) {
        fill(i % 2 == 0 ? Main.GOLD : 0xff79e3c4);
        c.drawCircle(
            new float[] {38, 79, 94, 255, 285, 226}[i],
            new float[] {72, 120, 19, 42, 111, 145}[i],
            i % 2 == 0 ? 2 : 3,
            p);
      }
      fill(0x40022020);
      c.drawOval(88, 122, 232, 151, p);
      fill(0xffb2f0d6);
      line(c, 105, 44, 160, 21, 215, 44, 160, 69);
      fill(0xff60c5a9);
      line(c, 105, 44, 160, 69, 160, 137, 105, 111);
      fill(0xff279b89);
      line(c, 215, 44, 160, 69, 160, 137, 215, 111);
      fill(Main.GOLD);
      line(c, 128, 34, 141, 29, 195, 53, 195, 72, 184, 77, 184, 58);
      c.save();
      c.translate(112, 65);
      c.skew(0, .45f);
      fill(0xfffffdf2);
      c.drawRoundRect(0, 0, 41, 34, 3, 3, p);
      c.translate(-4, -5);
      c.scale(2, 1.6f);
      fill(Main.INK);
      bars(c);
      c.restore();
      stroke(0xffecfff9, 2.8f);
      corners(c, 88, 21, 144, 118, 15);
      stroke(0x8092ffce, 6);
      line(c, 83, 89, 237, 89);
      stroke(0xffdcffed, 1.6f);
      line(c, 83, 89, 237, 89);
      return;
    }
    if (icon.equals("ring")) {
      float d = Math.min(w, h), r = d * .40f;
      stroke(0x35ffffff, d * .08f);
      c.drawCircle(w / 2, h / 2, r, p);
      if (color > 0) {
        stroke(Main.GOLD, d * .08f);
        c.drawArc(w / 2 - r, h / 2 - r, w / 2 + r, h / 2 + r, -90, 3.6f * color, false, p);
      }
      return;
    }
    float scale =
        Math.min(w - getPaddingLeft() - getPaddingRight(), h - getPaddingTop() - getPaddingBottom())
            / 24;
    c.translate(w / 2 - 12 * scale, h / 2 - 12 * scale);
    c.scale(scale, scale);
    stroke(color, 1.8f);
    switch (icon) {
      case "home":
        line(c, 3, 10, 12, 3, 21, 10, 21, 21, 15, 21, 15, 14, 9, 14, 9, 21, 3, 21, 3, 10);
        break;
      case "box":
        line(c, 3, 7, 12, 2, 21, 7, 21, 17, 12, 22, 3, 17, 3, 7, 12, 12, 21, 7);
        line(c, 12, 12, 12, 22);
        line(c, 8, 4.5f, 16.5f, 9);
        break;
      case "queue":
        c.drawArc(3, 3, 21, 21, 210, 306, false, p);
        line(c, 2, 4, 2, 9, 7, 9);
        line(c, 12, 7, 12, 12, 15, 14);
        break;
      case "person":
        c.drawCircle(12, 7, 4, p);
        c.drawArc(4, 14, 20, 27, 180, 180, false, p);
        break;
      case "scan":
        corners(c, 2, 3, 20, 18, 4);
        bars(c);
        break;
      case "refresh":
        c.drawArc(4, 4, 20, 20, 7, 305, false, p);
        line(c, 20, 3, 20, 8, 15, 8);
        break;
      case "right":
        line(c, 9, 6, 15, 12, 9, 18);
        break;
      case "back":
        line(c, 11, 5, 4, 12, 11, 19);
        line(c, 4, 12, 20, 12);
        break;
      case "camera":
        line(c, 2, 7, 7, 7, 9, 4, 15, 4, 17, 7, 22, 7, 22, 20, 2, 20, 2, 7);
        c.drawCircle(12, 13, 4, p);
        break;
      case "edit":
        line(c, 3, 21, 4, 16, 17, 3, 21, 7, 8, 20, 3, 21);
        line(c, 14, 6, 18, 10);
        break;
      case "hide":
        line(c, 2, 12, 6, 7, 12, 5, 18, 7, 22, 12, 18, 17, 12, 19, 6, 17, 2, 12);
        line(c, 3, 3, 21, 21);
        break;
      case "plus":
        line(c, 12, 4, 12, 20);
        line(c, 4, 12, 20, 12);
        break;
      case "grid":
        for (int x : new int[] {3, 14})
          for (int y : new int[] {3, 14}) c.drawRoundRect(x, y, x + 7, y + 7, 1, 1, p);
        break;
      case "list":
        for (int y : new int[] {5, 12, 19}) {
          line(c, 3, y, 5, y);
          line(c, 9, y, 21, y);
        }
        break;
      case "mail":
        c.drawRoundRect(2, 4, 22, 20, 3, 3, p);
        line(c, 3, 6, 12, 13, 21, 6);
        break;
      case "lock":
        c.drawRoundRect(4, 10, 20, 21, 3, 3, p);
        c.drawArc(8, 2, 16, 12, 180, 180, false, p);
        line(c, 8, 7, 8, 10);
        line(c, 16, 7, 16, 10);
        line(c, 12, 15, 12, 17);
        break;
      case "check":
        line(c, 4, 12, 10, 18, 20, 6);
        break;
      case "bars":
        bars(c);
        break;
      case "stock":
        line(c, 4, 19, 4, 12);
        line(c, 11, 19, 11, 5);
        line(c, 18, 19, 18, 9);
        break;
      case "close":
        line(c, 6, 6, 18, 18);
        line(c, 18, 6, 6, 18);
        break;
      case "help":
        c.drawCircle(12, 12, 9, p);
        c.drawArc(9, 7, 15, 12, 185, 260, false, p);
        line(c, 12, 12, 12, 13);
        c.drawPoint(12, 16.5f, p);
        break;
    }
  }
}
