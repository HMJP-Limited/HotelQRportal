package com.hotelqr.sku;

import static com.hotelqr.sku.Main.*;

import android.graphics.*;
import android.util.LruCache;
import android.view.*;
import android.widget.*;
import java.io.*;
import java.net.*;
import org.json.JSONObject;

final class Photos {
  private final Main app;
  private volatile int epoch;
  private final LruCache<String, Bitmap> cache =
      new LruCache<String, Bitmap>(8 * 1024 * 1024) {
        protected int sizeOf(String url, Bitmap image) {
          return image.getAllocationByteCount();
        }
      };

  Photos(Main app) {
    this.app = app;
  }

  void invalidate() {
    epoch++;
  }

  void clear() {
    invalidate();
    cache.evictAll();
  }

  void show(LinearLayout panel, JSONObject p, int height) {
    FrameLayout frame = app.place(panel, new FrameLayout(app), app.dp(height));
    frame.setBackground(app.box(PAPER, 13));
    frame.setClipToOutline(true);
    Art fallback = new Art(app, "box", 0xff799994);
    frame.addView(fallback, new FrameLayout.LayoutParams(app.dp(34), app.dp(34), Gravity.CENTER));
    String src = val(p, "image");
    if (src.startsWith("/")) src = "https://staff.ternopildew.ltd.ng" + src;
    if (!src.startsWith("https://staff.ternopildew.ltd.ng/")
        && !src.startsWith("https://order.ternopildew.com/")) {
      // A private guest origin may also publish the same immutable image via the staff API.
      String path = android.net.Uri.parse(src).getPath();
      if (path == null
          || !path.matches("/api/v1/catalog/images/[0-9a-fA-F-]{36}/[a-f0-9]{64}[.]webp")) return;
      src = app.api.root + path.substring("/api/v1/".length());
    }
    String address = src;
    ImageView view = new ImageView(app);
    view.setScaleType(ImageView.ScaleType.FIT_CENTER);
    frame.addView(view, -1, -1);
    Bitmap found = cache.get(address);
    if (found != null) {
      frame.removeView(fallback);
      view.setImageBitmap(found);
      return;
    }
    int stamp = epoch;
    app.pictures.submit(
        () -> {
          if (stamp != epoch) return;
          try {
            Bitmap image = read(address);
            if (image != null && stamp == epoch)
              app.ui.post(
                  () -> {
                    if (stamp != epoch || app.isDestroyed()) return;
                    cache.put(address, image);
                    frame.removeView(fallback);
                    view.setImageBitmap(image);
                  });
          } catch (IOException | RuntimeException ignored) {
            /* Keep the package placeholder. */
          }
        });
  }

  static Bitmap read(String address) throws IOException {
    HttpURLConnection link = (HttpURLConnection) new URL(address).openConnection();
    link.setInstanceFollowRedirects(false);
    link.setConnectTimeout(4000);
    link.setReadTimeout(5000);
    try (InputStream in = link.getInputStream()) {
      ByteArrayOutputStream out = new ByteArrayOutputStream();
      byte[] buffer = new byte[8192];
      int n;
      while ((n = in.read(buffer)) != -1) {
        if (out.size() + n > 4 * 1024 * 1024) return null;
        out.write(buffer, 0, n);
      }
      byte[] bytes = out.toByteArray();
      BitmapFactory.Options opts = new BitmapFactory.Options();
      opts.inJustDecodeBounds = true;
      BitmapFactory.decodeByteArray(bytes, 0, bytes.length, opts);
      opts.inJustDecodeBounds = false;
      opts.inSampleSize = 1;
      while (Math.max(opts.outWidth, opts.outHeight) / opts.inSampleSize > 512)
        opts.inSampleSize *= 2;
      return BitmapFactory.decodeByteArray(bytes, 0, bytes.length, opts);
    } finally {
      link.disconnect();
    }
  }
}
