package com.hotelqr.sku;

import static com.hotelqr.sku.Main.*;

import android.graphics.Bitmap;
import android.widget.*;
import com.googlecode.tesseract.android.TessBaseAPI;
import java.io.*;
import java.util.regex.*;
import org.json.JSONObject;

/** OCR runs on the device. Product changes still require a review and an optimistic revision. */
final class PackReader {
  static String quantity(String text) {
    Matcher m =
        Pattern.compile("(?i)\\b[0-9]{1,5}(?:[.,][0-9]{1,3})?\\s*(ml|cl|litres?|l|kg|g|oz|pcs)\\b")
            .matcher(text);
    return m.find() ? m.group().trim() : "";
  }

  static synchronized JSONObject read(Main a, Bitmap original) throws IOException {
    File dir = new File(a.getFilesDir(), "tessdata"), dest = new File(dir, "eng.traineddata");
    if (!dir.isDirectory() && !dir.mkdirs())
      throw new IOException("Cannot prepare text recognition");
    if (!dest.exists()) {
      File tmp = new File(dir, "eng.tmp");
      try (InputStream in = a.getAssets().open("eng.traineddata");
          FileOutputStream out = new FileOutputStream(tmp)) {
        byte[] buf = new byte[65536];
        int n;
        while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
      }
      if (!tmp.renameTo(dest)) throw new IOException("Cannot install text recognition");
    }
    try {
      TessBaseAPI api = new TessBaseAPI();
      try {
        if (!api.init(a.getFilesDir().getAbsolutePath() + "/", "eng"))
          throw new IOException("Pack reader unavailable");
        api.setPageSegMode(11);
        api.setImage(original);
        String text = api.getUTF8Text();
        if (text == null) text = "";
        return obj("text", text.trim(), "confidence", api.meanConfidence());
      } finally {
        api.recycle();
      }
    } catch (LinkageError | OutOfMemoryError e) {
      throw new IOException("Text recognition unavailable on this device", e);
    }
  }

  static void open(ProductEditor target, Bitmap photo) {
    Main a = target.app;
    a.job(
        () -> read(a, photo),
        r -> {
          String result = val(r, "text");
          if (result.isEmpty()) {
            a.toast("No label text found. Crop the photo or improve the lighting.");
            return;
          }
          LinearLayout panel =
              a.sheet(
                  "Read package · " + r.optInt("confidence") + "% confidence",
                  "Check the English text before use. Save the photo separately.");
          a.text(panel, result.substring(0, Math.min(result.length(), 520)), 14, INK, false);
          String amount = quantity(result);
          if (!amount.isEmpty()) {
            a.button(
                panel,
                "Review pack size · " + amount,
                MINT,
                () -> {
                  a.closeSheet();
                  JSONObject request = target.request("edit");
                  Pricing.put(request, "changes", obj("packageSize", amount));
                  a.decision(
                      "Update " + name(target.item) + "?",
                      "Pack size · "
                          + val(target.item, "size")
                          + " → "
                          + amount
                          + "\nThis leaves the photo unsaved.",
                      "Update pack size",
                      false,
                      () -> target.save(request, "Pack size updated"));
                });
          }
          a.button(
              panel,
              "Copy text for product details",
              MINT,
              () -> {
                a.getSystemService(android.content.ClipboardManager.class)
                    .setPrimaryClip(android.content.ClipData.newPlainText("Package text", result));
                a.closeSheet();
                a.toast("Copied. Verify the wording before publishing.");
              });
        },
        null);
  }
}
