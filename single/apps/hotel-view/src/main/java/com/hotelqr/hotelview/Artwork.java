package com.hotelqr.hotelview;

import android.content.Context;
import android.graphics.*;
import android.view.View;
import androidx.core.graphics.PathParser;

/** Single-stroke icons on a shared 24-unit grid. */
enum Symbol {
  CLOSE("M5 5L19 19M5 19L19 5"),
  BILL("M5 3H19V21L15.5 19L12 21L8.5 19L5 21ZM9 8H15M9 12H13"),
  TEAM(
      "M3 20V18Q3 14 9 14Q15 14 15 18V20M5.5 7A3.5 3.5 0 1 1 12.5 7A3.5 3.5 0 1 1 5.5 7M16 4Q22 7"
          + " 16 10M18 14Q22 15 21 20"),
  BRIEF("M12 2Q13 10 22 12Q13 13 12 22Q11 13 2 12Q11 10 12 2ZM4 2V6M2 4H6"),
  TRAY("M4 16Q4 7 12 7Q20 7 20 16ZM2 19H22M12 4V7M10 4H14"),
  PLUS("M12 4V20M4 12H20"),
  CLOCK("M21 12A9 9 0 1 1 3 12A9 9 0 1 1 21 12M12 7V12L15 14"),
  TODAY("M3 4Q3 3 4 3H9V12H3ZM15 3H21V8H15ZM3 16H9V21H3ZM15 12H21V21H15Z"),
  STORE("M4 11V21H20V11M3 8L5 3H19L21 8V9Q19 14 15 10Q12 14 9 10Q5 14 3 9ZM9 21V16H15V21"),
  WALLET(
      "M20 7V5Q20 3 18 3H6Q3 3 3 6V18Q3 21 6 21H20V17M3 6Q3 8 6 8H20V11M21 12H16A2.5 2.5 0 0 0 16"
          + " 17H21Z"),
  BELL("M5 10A7 7 0 0 1 19 10Q19 15 21 17H3Q5 15 5 10M10 20Q12 22 14 20"),
  REPORT("M3 3V21H21M8 16V11M13 16V5M18 16V8"),
  DOWN("M6 9L12 15L18 9"),
  NEXT("M9 6L15 12L9 18"),
  BACK("M20 12H4M11 5L4 12L11 19"),
  CALENDAR("M4 5H20V21H4ZM8 3V7M16 3V7M4 10H20M8 14H10M14 14H16M8 17H10"),
  LOCK("M5 10H19V21H5ZM8 10V7A4 4 0 0 1 16 7V10M12 14V17"),
  EMAIL("M3 5H21V19H3ZM3 6L12 13L21 6"),
  SHIELD("M12 2L20 5V11Q20 18 12 22Q4 18 4 11V5ZM8.5 11.5L11 14L16 9"),
  EYE("M2 12Q12 -2 22 12Q12 26 2 12ZM15 12A3 3 0 1 1 9 12A3 3 0 1 1 15 12"),
  HIDDEN("M3 3L21 21M6 7Q3 9 2 12Q8 21 16 18M10 5Q17 4 22 12L19 15"),
  FINGER(
      "M4 8C7 1 17 1 20 8M3 15C5 13 3 7 12 6C23 6 16 14 21 17M6 18C10 14 6 10 12 9C18 9 13 15 18"
          + " 20M9 21C12 18 12 15 12 12M13 19L15 22"),
  IN("M5 5L19 19M8 19H19V8"),
  OUT("M5 19L19 5M8 5H19V16"),
  LOGO(
      "M1.5 1.5H10.5V2.65C8.55 2.8 8 3.15 8 5V10.9H16V5C16 3.15 15.45 2.8 13.5"
          + " 2.65V1.5H22.5V2.65C20.55 2.8 20 3.15 20 5V19C20 20.85 20.55 21.2 22.5"
          + " 21.35V22.5H13.5V21.35C15.45 21.2 16 20.85 16 19V12.8H8V19C8 20.85 8.55 21.2 10.5"
          + " 21.35V22.5H1.5V21.35C3.45 21.2 4 20.85 4 19V5C4 3.15 3.45 2.8 1.5 2.65Z");
  final Path path;

  Symbol(String commands) {
    path = PathParser.createPathFromPathData(commands);
  }
}

final class Artwork extends View {
  private final Paint pen = new Paint(Paint.ANTI_ALIAS_FLAG);
  private final Symbol symbol;

  Artwork(Context context, Symbol symbol, int color) {
    super(context);
    this.symbol = symbol;
    pen.setColor(color);
    pen.setStrokeWidth(1.8f);
    pen.setStyle(symbol == Symbol.LOGO ? Paint.Style.FILL : Paint.Style.STROKE);
    pen.setStrokeJoin(Paint.Join.ROUND);
    pen.setStrokeCap(Paint.Cap.ROUND);
    setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
  }

  @Override
  protected void onDraw(Canvas c) {
    float size =
        Math.min(
            getWidth() - getPaddingLeft() - getPaddingRight(),
            getHeight() - getPaddingTop() - getPaddingBottom());
    c.translate((getWidth() - size) / 2, (getHeight() - size) / 2);
    c.scale(size / 24, size / 24);
    c.drawPath(symbol.path, pen);
  }

  // An architectural elevation anchored to the right edge of the login banner.
  static View skyline(Context context) {
    return new View(context) {
      final Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);

      @Override
      protected void onDraw(Canvas c) {
        float scale = getHeight() / 176f;
        c.translate(getWidth() - 202 * scale, 0);
        c.scale(scale, scale);
        p.setStyle(Paint.Style.FILL);
        p.setShader(new RadialGradient(129, 77, 84, 0x44fbd996, 0x00fbd996, Shader.TileMode.CLAMP));
        c.drawCircle(129, 77, 84, p);
        p.setShader(null);
        p.setColor(0xffffdb92);
        c.drawCircle(132, 69, 30, p);
        p.setStyle(Paint.Style.STROKE);
        p.setStrokeWidth(.6f);
        p.setColor(0x55ffe5af);
        for (int i = 38; i <= 68; i += 10) c.drawCircle(132, 69, i, p);
        p.setColor(0x7089b5a4);
        for (int y = 99; y < 167; y += 6) c.drawLine(24 + (y % 13), y, 202, y, p);
        tower(c, 42, 111, 48, 0xff245448);
        tower(c, 77, 86, 41, 0xff133e36);
        tower(c, 111, 102, 63, 0xff1c5143);
        tower(c, 154, 52, 37, 0xff124337);
        tower(c, 181, 76, 35, 0xff245448);
        tower(c, 14, 134, 72, 0xff133e36);
        p.setColor(0x99ffdead);
        c.drawLine(172, 52, 172, 28, p);
      }

      void tower(Canvas c, int left, int top, int width, int fill) {
        p.setStyle(Paint.Style.FILL);
        p.setColor(fill);
        c.drawRect(left, top, left + width, 176, p);
        p.setStyle(Paint.Style.STROKE);
        p.setColor(0x99ffdead);
        c.drawRect(left, top, left + width, 176, p);
        for (int x = left + 4; x < left + width - 2; x += 6) {
          for (int y = top + 6; y < 170; y += 10) {
            p.setColor((x + y) % 7 < 2 ? 0xfff1cb82 : 0x6675ad98);
            c.drawRect(x, y, x + 2, y + 5, p);
          }
        }
      }
    };
  }
}
