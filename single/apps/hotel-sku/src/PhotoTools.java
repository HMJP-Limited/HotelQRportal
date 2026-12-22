package com.hotelqr.sku;

import static com.hotelqr.sku.Main.*;

import android.graphics.*;
import android.view.*;
import android.widget.*;
import java.util.*;

final class PhotoTools {
  static String quality(Bitmap b) {
    int w = b.getWidth(), h = b.getHeight(), sum = 0, white = 0, dark = 0, diff = 0, n = 0;
    for (int y = 1; y < h; y += Math.max(1, h / 130))
      for (int x = 1; x < w; x += Math.max(1, w / 130)) {
        int rgb = b.getPixel(x, y);
        if (Color.alpha(rgb) < 128) continue;
        int l = Color.green(rgb);
        sum += l;
        if (l > 250 && Color.red(rgb) > 250 && Color.blue(rgb) > 250) white++;
        if (l < 22) dark++;
        diff += Math.abs(l - Color.green(b.getPixel(x - 1, y)));
        n++;
      }
    if (n == 0) return "No subject detected";
    if (sum < 65 * n || dark > n * .6) return "Very dark · try more light";
    if (white > n * .65) return "Bright highlights · check glare and white edges";
    if (diff < 2 * n) return "Low detail · check focus";
    return "Check the label and edges before saving";
  }

  static void edit(ProductEditor e, String url, String original, String mask) {
    Main a = e.app;
    a.page("Retouch photo", () -> a.capture.preview(e, url, original));
    Bitmap source = PhotoStudio.decode(original);
    Bitmap working = PhotoStudio.decode(mask).copy(Bitmap.Config.ARGB_8888, true);
    working.setHasAlpha(true);
    ImageView image = a.place(a.card(a.WHITE), new ImageView(a), a.dp(315));
    image.setImageBitmap(working);
    image.setBackgroundColor(0xffbecdcb);
    image.setScaleType(ImageView.ScaleType.FIT_CENTER);
    a.note("Brush over an area to erase it or restore the matching original pixels.");
    CheckBox restore = new Pricing(a).check("Restore pixels", false);
    SeekBar brush = slider(a, "Brush size", 60, 15);
    Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
    BitmapShader shader = new BitmapShader(source, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP);
    Canvas canvas = new Canvas(working);
    image.setOnTouchListener(
        (v, event) -> {
          int action = event.getActionMasked();
          if (action == MotionEvent.ACTION_UP || action == MotionEvent.ACTION_CANCEL) {
            v.getParent().requestDisallowInterceptTouchEvent(false);
            return true;
          }
          v.getParent().requestDisallowInterceptTouchEvent(true);
          android.graphics.Matrix transform = new android.graphics.Matrix();
          image.getImageMatrix().invert(transform);
          float[] point = {event.getX(), event.getY()};
          transform.mapPoints(point);
          paint.setShader(restore.isChecked() ? shader : null);
          paint.setXfermode(
              new PorterDuffXfermode(
                  restore.isChecked() ? PorterDuff.Mode.SRC : PorterDuff.Mode.CLEAR));
          canvas.drawCircle(
              point[0], point[1], (brush.getProgress() + 2) * working.getWidth() / 500f, paint);
          image.invalidate();
          return true;
        });
    SeekBar brightness = slider(a, "Brightness", 200, 100),
        contrast = slider(a, "Contrast", 200, 100),
        zoom = slider(a, "Centre crop · %", 45, 0);
    Spinner rotate = a.drop("Rotate", Arrays.asList("0°", "90°", "180°", "270°"));
    Runnable update = () -> image.setColorFilter(filter(brightness, contrast));
    for (SeekBar bar : new SeekBar[] {brightness, contrast})
      bar.setOnSeekBarChangeListener(
          new SeekBar.OnSeekBarChangeListener() {
            public void onStartTrackingTouch(SeekBar b) {}

            public void onStopTrackingTouch(SeekBar b) {}

            public void onProgressChanged(SeekBar b, int p, boolean u) {
              update.run();
            }
          });
    a.primary(
        "Preview edits",
        () -> {
          int w = working.getWidth(),
              h = working.getHeight(),
              dx = w * zoom.getProgress() / 200,
              dy = h * zoom.getProgress() / 200;
          Bitmap result = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
          Paint tone = new Paint(Paint.ANTI_ALIAS_FLAG);
          tone.setColorFilter(filter(brightness, contrast));
          new Canvas(result).drawBitmap(working, 0, 0, tone);
          android.graphics.Matrix m = new android.graphics.Matrix();
          m.setRotate(rotate.getSelectedItemPosition() * 90f);
          Bitmap out = Bitmap.createBitmap(result, dx, dy, w - 2 * dx, h - 2 * dy, m, true);
          a.job(
              () -> obj("data", PhotoCapture.compress(out)),
              r -> a.capture.preview(e, url, val(r, "data")),
              null);
        });
    a.secondary("Reset edits", () -> edit(e, url, original, mask));
  }

  static SeekBar slider(Main a, String label, int max, int def) {
    a.note(label);
    SeekBar v = a.place(a.body, new SeekBar(a), a.dp(46));
    v.setMax(max);
    v.setProgress(def);
    return v;
  }

  static ColorMatrixColorFilter filter(SeekBar brightness, SeekBar contrast) {
    float c = contrast.getProgress() / 100f, k = brightness.getProgress() - 100 + 128 * (1 - c);
    return new ColorMatrixColorFilter(
        new float[] {c, 0, 0, 0, k, 0, c, 0, 0, k, 0, 0, c, 0, k, 0, 0, 0, 1, 0});
  }
}
