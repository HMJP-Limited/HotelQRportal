package com.hotelqr.sku;

import static com.hotelqr.sku.Main.*;

import android.graphics.*;
import android.os.*;
import android.print.*;
import android.widget.*;
import com.google.zxing.oned.Code128Writer;
import java.io.*;
import java.util.*;
import org.json.*;

/** Product reports and one label per sheet through Android Print / Save as PDF. */
final class Documents {
  final Main app;
  final List<JSONObject> items;
  final String outlet;
  final JSONObject model;
  final int width, height;

  Documents(Main app, JSONObject p) {
    this(app, Collections.singletonList(p), "");
  }

  Documents(Main app, List<JSONObject> products, String outlet) {
    this.app = app;
    this.items = new ArrayList<>(products);
    this.outlet = outlet;
    this.model = app.model;
    width = app.settings.optInt("labelWidth", 50);
    height = app.settings.optInt("labelHeight", 30);
  }

  void show(Runnable back) {
    app.page("Print & PDF", back);
    app.section(items.size() == 1 ? name(items.get(0)) : items.size() + " matching products");
    app.note(
        "Choose Save as PDF or your installed Android print service. Detailed sheets include"
            + " internal costs.");
    CheckBox download = new Pricing(app).check("Save directly to Downloads", false);
    download.setOnCheckedChangeListener((v, on) -> saveOnly = on);
    app.primary("Product summary", () -> print(null, false, 1));
    app.secondary("Detailed sheets", () -> print(null, true, 1));
    if (!app.settings.optBoolean("labels", true)) return;
    app.secondary(
        "Label studio · A4, image or thermal", () -> new Labels(this).show(() -> show(back)));
    app.section("Barcode labels · " + width + " × " + height + " mm");
    app.note("Select matching paper and actual size. Test one label before printing a batch.");
    EditText n = app.input("Copies per code", "1", 2);
    int count = 0;
    for (JSONObject item : items)
      for (JSONObject link : rows(model, "links")) {
        if (!id(item).equals(val(link, "item_id")) || !"active".equals(val(link, "state")))
          continue;
        count++;
        String code = val(link, "code");
        app.secondary(
            name(item) + " · " + code,
            () -> {
              try {
                int copies = Integer.parseInt(Pricing.value(n));
                if (copies < 1 || copies > 50) throw new IllegalArgumentException();
                print(link, false, copies);
              } catch (IllegalArgumentException ex) {
                n.setError("Choose 1–50 copies");
              }
            });
      }
    if (count == 0) app.note("Link an active barcode to print a label.");
  }

  private boolean saveOnly;

  void download(String title, JSONObject link, boolean detail, int copies) {
    app.job(
        () -> {
          android.content.ContentResolver resolver = app.getContentResolver();
          android.content.ContentValues values = new android.content.ContentValues();
          String file = title + "-" + System.currentTimeMillis() + ".pdf";
          values.put("_display_name", file);
          values.put("mime_type", "application/pdf");
          values.put("is_pending", 1);
          android.net.Uri uri =
              resolver.insert(android.provider.MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
          if (uri == null) throw new IOException();
          try {
            try (OutputStream out = resolver.openOutputStream(uri)) {
              if (out == null) throw new IOException();
              render(
                  out,
                  link,
                  detail,
                  copies,
                  new CancellationSignal(),
                  new PageRange[] {PageRange.ALL_PAGES});
            }
            values.clear();
            values.put("is_pending", 0);
            if (resolver.update(uri, values, null, null) != 1) throw new IOException();
          } catch (Exception e) {
            resolver.delete(uri, null, null);
            throw e;
          }
          return obj("filename", file);
        },
        result -> app.toast("Downloads · " + val(result, "filename")),
        () -> app.toast("Cannot save PDF. Check free space."));
  }

  String storeText, storeRef;

  void print(JSONObject link, boolean detail, int copies) {
    String title =
        storeText != null
            ? "Store document"
            : link == null ? "Hotel SKU products" : "Hotel SKU label";
    try {
      PrintAttributes.MediaSize media = PrintAttributes.MediaSize.ISO_A4;
      if (link != null) {
        boolean[] bars = new Code128Writer().encode(val(link, "code"));
        if ((bars.length + 20) * 0.19 > width - 3 || height < 20) {
          app.toast("Choose a wider label for this code.");
          return;
        }
        media =
            new PrintAttributes.MediaSize(
                "hotel_sku_label",
                width + " × " + height + " mm",
                Math.round(width * 1000 / 25.4f),
                Math.round(height * 1000 / 25.4f));
      }
      if (saveOnly) {
        download(title, link, detail, copies);
        return;
      }
      PrintManager service = app.getSystemService(PrintManager.class);
      if (service == null) {
        app.toast("Enable Android printing in device settings.");
        return;
      }
      service.print(
          title,
          new PrintDocumentAdapter() {
            public void onLayout(
                PrintAttributes previous,
                PrintAttributes attrs,
                CancellationSignal cancel,
                LayoutResultCallback cb,
                Bundle extras) {
              if (cancel.isCanceled()) {
                cb.onLayoutCancelled();
                return;
              }
              cb.onLayoutFinished(
                  new PrintDocumentInfo.Builder(title + ".pdf")
                      .setContentType(PrintDocumentInfo.CONTENT_TYPE_DOCUMENT)
                      .setPageCount(link == null ? PrintDocumentInfo.PAGE_COUNT_UNKNOWN : copies)
                      .build(),
                  true);
            }

            public void onWrite(
                PageRange[] range,
                ParcelFileDescriptor dest,
                CancellationSignal cancel,
                WriteResultCallback cb) {
              new Thread(
                      () -> {
                        try (OutputStream out =
                            new ParcelFileDescriptor.AutoCloseOutputStream(dest)) {
                          render(out, link, detail, copies, cancel, range);
                          if (cancel.isCanceled()) cb.onWriteCancelled();
                          else cb.onWriteFinished(range);
                        } catch (Exception e) {
                          cb.onWriteFailed("Document unavailable. Try again.");
                        }
                      },
                      "SKU document")
                  .start();
            }
          },
          new PrintAttributes.Builder()
              .setMediaSize(media)
              .setMinMargins(PrintAttributes.Margins.NO_MARGINS)
              .build());
    } catch (RuntimeException ex) {
      app.toast("Cannot print this format. Check the barcode and Android print service.");
    }
  }

  static boolean included(PageRange[] ranges, int page) {
    for (PageRange r : ranges) if (page >= r.getStart() && page <= r.getEnd()) return true;
    return false;
  }

  static void fit(Canvas c, Paint p, String text, float x, float y, float max, float size) {
    p.setTextSize(size);
    int end = p.breakText(text, true, max, null);
    if (end < text.length()) text = text.substring(0, Math.max(0, end - 2)) + "…";
    c.drawText(text, x, y, p);
  }

  Bitmap artwork(String url) {
    if (url == null || url.isEmpty()) return null;
    try {
      android.net.Uri u = android.net.Uri.parse(url);
      String path = u.getPath();
      if (path == null || !path.startsWith("/api/v1/") || path.contains("..")) return null;
      return Photos.read(app.api.root + u.getEncodedPath().substring("/api/v1/".length()));
    } catch (Exception ex) {
      return null;
    }
  }

  static void picture(Canvas canvas, Bitmap b, float x, float y, float w, float h) {
    if (b == null) return;
    float ratio = Math.min(w / b.getWidth(), h / b.getHeight()),
        dx = b.getWidth() * ratio / 2,
        dy = b.getHeight() * ratio / 2;
    canvas.drawBitmap(
        b, null, new RectF(x - dx, y - dy, x + dx, y + dy), new Paint(Paint.FILTER_BITMAP_FLAG));
  }

  void render(
      OutputStream out,
      JSONObject link,
      boolean detail,
      int copies,
      CancellationSignal cancel,
      PageRange[] ranges)
      throws IOException {
    SheetPdf pdf = new SheetPdf(out);
    try {
      Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
      paint.setTypeface(Typeface.DEFAULT_BOLD);
      if (storeText != null) {
        ArrayList<String> lines = new ArrayList<>();
        paint.setTextSize(12);
        for (String raw : storeText.split("\\n")) {
          do {
            int n = Math.min(raw.length(), Math.max(1, paint.breakText(raw, true, 508, null)));
            lines.add(raw.substring(0, n));
            raw = raw.substring(n);
          } while (!raw.isEmpty());
        }
        for (int i = 0; i * 36 < lines.size() && !cancel.isCanceled(); i++) {
          if (!included(ranges, i)) continue;
          Canvas c = pdf.startPage(595, 842, 2);
          paint.setColor(INK);
          if (storeRef != null) {
            try {
              com.google.zxing.common.BitMatrix qr =
                  new com.google.zxing.qrcode.QRCodeWriter()
                      .encode(storeRef, com.google.zxing.BarcodeFormat.QR_CODE, 58, 58);
              paint.setAntiAlias(false);
              for (int y = 0; y < 58; y++)
                for (int x = 0; x < 58; x++)
                  if (qr.get(x, y)) c.drawRect(493 + x, 10 + y, 494 + x, 11 + y, paint);
              paint.setAntiAlias(true);
            } catch (com.google.zxing.WriterException e) {
              throw new IOException(e);
            }
          }
          paint.setTextSize(17);
          c.drawText("Store & Inventory   /   " + (i + 1), 40, 48, paint);
          paint.setTextSize(12);
          for (int j = 0; j < 36 && 36 * i + j < lines.size(); j++)
            c.drawText(lines.get(36 * i + j), 40, 87 + 20 * j, paint);
          pdf.finishPage();
        }
      } else if (link != null) {
        int w = Math.round(width * 72 / 25.4f), h = Math.round(height * 72 / 25.4f);
        String code = val(link, "code");
        boolean[] bars = new Code128Writer().encode(code);
        JSONObject item =
            items.stream()
                .filter(i -> id(i).equals(val(link, "item_id")))
                .findFirst()
                .orElseThrow(IllegalArgumentException::new);
        for (int i = 0; i < copies && !cancel.isCanceled(); i++) {
          if (!included(ranges, i)) continue;
          Canvas c = pdf.startPage(w, h, 6);
          paint.setColor(Color.BLACK);
          fit(c, paint, name(item), 5, 11, w - 10, 8);
          float step = (w - 8f) / (bars.length + 20);
          paint.setAntiAlias(false);
          for (int x = 0; x < bars.length; x++)
            if (bars[x]) c.drawRect(4 + (x + 10) * step, 16, 4 + (x + 11) * step, h - 15, paint);
          paint.setAntiAlias(true);
          paint.setTextSize(8);
          paint.setTextSize(Math.min(8, 8 * (w - 8) / paint.measureText(code)));
          c.drawText(code, (w - paint.measureText(code)) / 2, h - 5, paint);
          pdf.finishPage();
        }
      } else {
        Map<Integer, JSONObject> headings = new HashMap<>();
        List<String> lines = new ArrayList<>();
        for (JSONObject p : items) {
          JSONObject listing = Pricing.binding(p, outlet);
          String price =
              listing == null
                  ? val(model, "currency")
                      + " "
                      + (p.isNull("basePriceMinor")
                          ? "Unset"
                          : Pricing.decimal(p, "basePriceMinor"))
                  : Pricing.display(listing);
          headings.put(lines.size(), p);
          lines.add(
              "#"
                  + name(p)
                  + " · "
                  + val(p, "sku")
                  + " · "
                  + price
                  + " · "
                  + (p.optBoolean("active") ? "Published" : "Hidden"));
          for (JSONObject category : rows(model, "categories"))
            if (id(category).equals(val(p, "categoryId"))) lines.add(name(category));
          if (!detail) continue;
          lines.add(
              val(p, "brand")
                  + " "
                  + val(p, "size")
                  + " · Cost "
                  + Pricing.decimal(p, "costPriceMinor")
                  + " · "
                  + val(p, "kitchenStation"));
          lines.add(
              "Menu · "
                  + val(p, "group")
                  + "   ·   "
                  + (p.optBoolean("tracked") ? "Stock tracked" : "Tracking off")
                  + (p.optBoolean("alcoholic") ? "   ·   Alcoholic" : ""));
          lines.add(val(p, "description"));
          lines.add(
              "Dietary · "
                  + Studio.strings(p, "dietaryTags")
                  + "    Allergens · "
                  + Studio.strings(p, "allergenTags"));
          if (p.optBoolean("reviewRequired")) lines.add("Needs review · " + val(p, "reviewNote"));
          for (JSONObject o : rows(model, "outlets")) {
            if (!outlet.isEmpty() && !id(o).equals(outlet)) continue;
            JSONObject f = Pricing.binding(p, id(o));
            if (f != null)
              lines.add(
                  name(o)
                      + " · "
                      + Pricing.display(f)
                      + " · "
                      + (f.optBoolean("isAvailable") ? "Available" : "Paused")
                      + " · "
                      + (f.optBoolean("routed") ? "Routed supply" : val(f, "stockMode"))
                      + " stock · "
                      + val(f, "kitchenStation")
                      + " · "
                      + Studio.strings(f, "availabilityWindows")
                      + (f.optBoolean("featured") ? " · Featured" : ""));
          }
          for (JSONObject b : rows(p, "balances")) {
            String where = val(b, "locationKey");
            if (!outlet.isEmpty() && !outlet.equals(where) && !"shared".equals(where)) continue;
            for (JSONObject o : rows(model, "outlets")) if (id(o).equals(where)) where = name(o);
            lines.add(
                where
                    + " · "
                    + b.optInt("onHand")
                    + " on hand · "
                    + b.optInt("reserved")
                    + " reserved · "
                    + (b.optInt("onHand") - b.optInt("reserved"))
                    + " "
                    + val(p, "stockUnit")
                    + " available");
          }
          for (JSONObject g : rows(p, "modifierGroups")) {
            lines.add(
                Studio.text(g, "nameI18n")
                    + " · "
                    + val(g, "type")
                    + " · "
                    + rows(g, "options").size()
                    + " choices");
            for (JSONObject option : rows(g, "options"))
              lines.add(
                  "    "
                      + Studio.text(option, "nameI18n")
                      + "   ·   "
                      + val(model, "currency")
                      + " "
                      + Pricing.decimal(option, "priceDeltaMinor")
                      + "   "
                      + String.join(", ", Studio.strings(option, "allergenTags")));
          }
        }
        List<String> wrapped = new ArrayList<>();
        paint.setTextSize(11);
        Map<Integer, JSONObject> starts = new HashMap<>();
        Set<Integer> titles = new HashSet<>();
        int index = 0;
        for (String raw : lines) {
          JSONObject heading = headings.get(index++);
          if (heading != null) {
            if (wrapped.size() % 39 > 34) while (wrapped.size() % 39 != 0) wrapped.add("");
            starts.put(wrapped.size(), heading);
          }
          String line = raw.replace('\n', ' ');
          while (!line.isEmpty()) {
            int end = Math.max(1, paint.breakText(line, true, heading == null ? 510 : 437, null));
            if (heading != null) titles.add(wrapped.size());
            wrapped.add(line.substring(0, end));
            line = line.substring(end);
          }
          if (heading != null) {
            wrapped.add("");
            wrapped.add("");
          }
        }
        JSONObject studio = model.optJSONObject("studio");
        Bitmap logo = studio == null ? null : artwork(val(studio, "logoUrl"));
        for (int i = 0; i * 39 < wrapped.size() && !cancel.isCanceled(); i++) {
          if (!included(ranges, i)) continue;
          Canvas c = pdf.startPage(595, 842, 2);
          paint.setColor(INK);
          picture(c, logo, 84, 31, 100, 37);
          fit(
              c,
              paint,
              val(model, "property") + "  /  Product Studio",
              logo == null ? 35 : 148,
              38,
              logo == null ? 524 : 400,
              16);
          paint.setColor(0xff0b7663);
          c.drawRect(35, 52, 560, 54, paint);
          fit(
              c,
              paint,
              "Hotel SKU   ·   " + items.size() + " products   ·   Page " + (i + 1),
              35,
              810,
              525,
              10);
          for (int j = 0; j < 39 && i * 39 + j < wrapped.size(); j++) {
            String line = wrapped.get(i * 39 + j);
            JSONObject item = starts.get(i * 39 + j);
            boolean title = titles.contains(i * 39 + j);
            if (item != null) {
              paint.setColor(MINT);
              c.drawRoundRect(34, 60 + j * 18, 560, 109 + j * 18, 6, 6, paint);
              Bitmap thumb = artwork(val(item, "image"));
              picture(c, thumb, 65, 85 + j * 18, 46, 44);
              if (thumb != null) thumb.recycle();
            }
            paint.setColor(title ? INK : GRAY);
            fit(
                c,
                paint,
                item != null ? line.substring(1) : line,
                title ? 98 : 45,
                75 + j * 18,
                title ? 450 : 510,
                title ? 11 : 10);
          }
          pdf.finishPage();
        }
      }
      if (!cancel.isCanceled()) pdf.finish();
    } finally {
      pdf.close();
    }
  }
}
