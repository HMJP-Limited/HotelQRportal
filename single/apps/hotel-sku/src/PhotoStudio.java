package com.hotelqr.sku;

import static com.hotelqr.sku.Main.*;
import static com.hotelqr.sku.Pricing.*;

import ai.onnxruntime.*;
import android.graphics.*;
import android.util.Base64;
import android.widget.*;
import java.io.*;
import java.nio.FloatBuffer;
import java.util.*;
import org.json.*;

/** U2NetP supplies the alpha channel only. All artwork and label pixels come from the camera. */
final class PhotoStudio {
  static final int SIDE = 320, PIXELS = SIDE * SIDE;

  static float[] predict(Bitmap source, InputStream model) throws Exception {
    Bitmap scaled = Bitmap.createScaledBitmap(source, SIDE, SIDE, true);
    int[] rgb = new int[PIXELS];
    scaled.getPixels(rgb, 0, SIDE, 0, 0, SIDE, SIDE);
    if (scaled != source) scaled.recycle();
    float[] tensor = new float[3 * PIXELS];
    float[] mean = {.485f, .456f, .406f}, sd = {.229f, .224f, .225f};
    for (int c = 0; c < 3; c++)
      for (int i = 0; i < PIXELS; i++)
        tensor[c * PIXELS + i] = (((rgb[i] >> ((2 - c) * 8)) & 255) / 255f - mean[c]) / sd[c];
    ByteArrayOutputStream bytes = new ByteArrayOutputStream();
    byte[] chunk = new byte[32768];
    int n;
    while ((n = model.read(chunk)) != -1) bytes.write(chunk, 0, n);
    OrtEnvironment env = OrtEnvironment.getEnvironment();
    try (OrtSession.SessionOptions opts = new OrtSession.SessionOptions()) {
      opts.setIntraOpNumThreads(2);
      opts.setInterOpNumThreads(1);
      try (OrtSession session = env.createSession(bytes.toByteArray(), opts);
          OnnxTensor t =
              OnnxTensor.createTensor(
                  env, FloatBuffer.wrap(tensor), new long[] {1, 3, SIDE, SIDE});
          OrtSession.Result output =
              session.run(Collections.singletonMap(session.getInputNames().iterator().next(), t))) {
        float[] mask = new float[PIXELS];
        ((OnnxTensor) output.get(0)).getFloatBuffer().get(mask);
        return mask;
      }
    }
  }

  static Bitmap compose(
      Bitmap photo,
      float[] mask,
      int top,
      int bottom,
      int left,
      int right,
      String background,
      boolean shadow)
      throws IOException {
    int w = photo.getWidth(), h = photo.getHeight();
    Bitmap matte = Bitmap.createBitmap(SIDE, SIDE, Bitmap.Config.ARGB_8888);
    int[] pixels = new int[PIXELS];
    for (int i = 0; i < PIXELS; i++)
      pixels[i] = Math.round(255 * Math.min(1, Math.max(0, (mask[i] - .04f) / .92f))) << 24;
    matte.setPixels(pixels, 0, SIDE, 0, 0, SIDE, SIDE);
    Bitmap product = photo.copy(Bitmap.Config.ARGB_8888, true);
    Paint p = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
    p.setXfermode(new PorterDuffXfermode(PorterDuff.Mode.DST_IN));
    product.setHasAlpha(true);
    new Canvas(product).drawBitmap(matte, null, new Rect(0, 0, w, h), p);
    matte.recycle();
    p.setXfermode(null);
    int[] row = new int[w];
    Rect bounds = new Rect(w, h, 0, 0);
    int seen = 0;
    for (int y = 0; y < h; y++) {
      product.getPixels(row, 0, w, 0, y, w, 1);
      for (int x = 0; x < w; x++)
        if ((row[x] >>> 24) > 24) {
          bounds.left = Math.min(x, bounds.left);
          bounds.right = Math.max(x + 1, bounds.right);
          bounds.top = Math.min(y, bounds.top);
          bounds.bottom = Math.max(y + 1, bounds.bottom);
          seen++;
        }
    }
    if (seen < w * h / 100 || seen > w * h * .985 || bounds.isEmpty()) {
      product.recycle();
      throw new IOException("No clear subject");
    }
    Bitmap result = Bitmap.createBitmap(1200, 1200, Bitmap.Config.ARGB_8888);
    Canvas canvas = new Canvas(result);
    if (!"transparent".equals(background))
      canvas.drawColor("white".equals(background) ? Color.WHITE : 0xfff9f6ef);
    float scale =
        Math.min(
            12f * (100 - left - right) / bounds.width(),
            12f * (100 - top - bottom) / bounds.height());
    float cx = 6 * (100 + left - right),
        cy = 6 * (100 + top - bottom),
        dx = scale * bounds.width() / 2,
        dy = scale * bounds.height() / 2;
    if (shadow) {
      p.setColor(0x3f201d17);
      p.setMaskFilter(new BlurMaskFilter(14, BlurMaskFilter.Blur.NORMAL));
      canvas.drawOval(cx - dx * .75f, cy + dy - 17, cx + dx * .75f, cy + dy + 9, p);
      p.setMaskFilter(null);
      p.setColor(Color.BLACK);
    }
    canvas.drawBitmap(product, bounds, new RectF(cx - dx, cy - dy, cx + dx, cy + dy), p);
    product.recycle();
    return result;
  }

  static Bitmap decode(String data) {
    byte[] bytes = Base64.decode(data, Base64.NO_WRAP);
    return BitmapFactory.decodeByteArray(bytes, 0, bytes.length);
  }

  static void setup(ProductEditor e, String url, String original) {
    Main a = e.app;
    Pricing f = e.form;
    JSONObject presets =
        a.model.optJSONObject("studio").optJSONObject("photography").optJSONObject("values");
    String group = val(e.item, "group");
    JSONObject preset = presets.optJSONObject(presets.has(group) ? group : "other");
    a.page("Automatic cutout", () -> a.capture.preview(e, url, original));
    a.note("Processed on this phone. Check glass, reflections and fine edges before saving.");
    ImageView preview = a.place(a.card(a.WHITE), new ImageView(a), a.dp(190));
    preview.setImageBitmap(decode(original));
    List<String> colors = Arrays.asList("transparent", "white", "warm");
    Spinner bg = a.drop("Background", Arrays.asList("Transparent", "White", "Warm neutral"));
    bg.setSelection(colors.indexOf(val(preset, "background")));
    CheckBox shadow = f.check("Soft shadow", preset.optBoolean("shadow"));
    a.section("Minimum spacing");
    a.note("0–35% on each side. Extra space keeps the original proportions.");
    List<EditText> fields = new ArrayList<>();
    for (String side : Arrays.asList("top", "bottom", "left", "right"))
      fields.add(
          f.field(
              side.substring(0, 1).toUpperCase() + side.substring(1) + " %",
              "0",
              val(preset, side),
              2,
              2));
    a.primary(
        "Preview cutout",
        () -> {
          int[] pad = new int[4];
          try {
            for (int i = 0; i < 4; i++) pad[i] = Studio.number(fields.get(i), 0, 35);
          } catch (Invalid ex) {
            return;
          }
          String color = colors.get(bg.getSelectedItemPosition());
          boolean drop = shadow.isChecked();
          a.job(
              () -> {
                Bitmap source = decode(original);
                try (InputStream model = a.getAssets().open("u2netp.onnx")) {
                  Bitmap result =
                      compose(
                          source,
                          predict(source, model),
                          pad[0],
                          pad[1],
                          pad[2],
                          pad[3],
                          color,
                          drop);
                  return obj("data", PhotoCapture.compress(result));
                } catch (Exception | LinkageError | OutOfMemoryError ex) {
                  throw new Exception(
                      "Could not isolate the product. Keep the original or retake on a plain"
                          + " surface.");
                } finally {
                  source.recycle();
                }
              },
              r -> {
                String processed = val(r, "data");
                a.page("Compare photos", () -> setup(e, url, original));
                a.note("Original");
                a.place(a.card(a.WHITE), new ImageView(a), a.dp(140))
                    .setImageBitmap(decode(original));
                a.note("Automatic cutout");
                a.place(a.card(a.WHITE), new ImageView(a), a.dp(258))
                    .setImageBitmap(decode(processed));
                a.primary("Use cutout", () -> a.capture.preview(e, url, processed));
                a.secondary("Adjust spacing", () -> setup(e, url, original));
                a.secondary("Keep original", () -> a.capture.preview(e, url, original));
              },
              null);
        });
    a.secondary("Keep original", () -> a.capture.preview(e, url, original));
  }
}
