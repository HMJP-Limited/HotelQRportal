package com.hotelqr.sku;

import static com.hotelqr.sku.Main.*;
import static com.hotelqr.sku.Pricing.*;

import android.bluetooth.*;
import android.content.*;
import android.graphics.*;
import android.widget.*;
import com.google.zxing.oned.Code128Writer;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import org.json.*;

/** The same integer barcode modules feed PDFs, raster labels and direct ESC/POS output. */
final class Labels {
  final Documents d;
  final Main a;
  int w, h;
  String outlet = "";
  final List<JSONObject> links = new ArrayList<>();

  Labels(Documents docs) {
    d = docs;
    a = d.app;
    w = d.width;
    h = d.height;
    for (JSONObject p : d.items)
      for (JSONObject l : rows(d.model, "links"))
        if (id(p).equals(val(l, "item_id")) && "active".equals(val(l, "state"))) links.add(l);
  }

  interface Write {
    void run(OutputStream out) throws Exception;
  }

  static void export(Main a, String ext, String type, Write job) {
    a.job(
        () -> {
          ContentResolver resolver = a.getContentResolver();
          ContentValues v = new ContentValues();
          String file = "Hotel-SKU-" + System.currentTimeMillis() + "." + ext;
          v.put("_display_name", file);
          v.put("mime_type", type);
          v.put("is_pending", 1);
          android.net.Uri uri =
              resolver.insert(android.provider.MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
          if (uri == null) throw new IOException("Downloads unavailable");
          try {
            try (OutputStream out = resolver.openOutputStream(uri)) {
              if (out == null) throw new IOException();
              job.run(out);
            }
            v.clear();
            v.put("is_pending", 0);
            if (resolver.update(uri, v, null, null) != 1) throw new IOException();
          } catch (Exception e) {
            resolver.delete(uri, null, null);
            throw e;
          }
          return obj("file", file);
        },
        r -> a.toast("Saved in Downloads · " + val(r, "file")),
        null);
  }

  static String quote(String s) {
    return "\"" + (s.matches("(?s)^\\s*[=+@-].*") ? "'" : "") + s.replace("\"", "\"\"") + "\"";
  }

  static void csv(Main a, List<JSONObject> products) {
    export(
        a,
        "csv",
        "text/csv",
        out -> {
          PrintWriter writer = new PrintWriter(new OutputStreamWriter(out, StandardCharsets.UTF_8));
          writer.println("\ufeffSKU,Product,Menu,Size,Default price,Cost,Published");
          for (JSONObject p : products)
            writer.println(
                String.join(
                    ",",
                    quote(val(p, "sku")),
                    quote(name(p)),
                    quote(val(p, "group")),
                    quote(val(p, "size")),
                    decimal(p, "basePriceMinor"),
                    decimal(p, "costPriceMinor"),
                    val(p, "active")));
          writer.flush();
          if (writer.checkError()) throw new IOException();
        });
  }

  void show(Runnable back) {
    a.page("Label studio", back);
    if (links.isEmpty()) {
      a.note("Link an active barcode first.");
      return;
    }
    List<String> names = new ArrayList<>(), places = new ArrayList<>();
    places.add("No price");
    for (JSONObject l : links)
      names.add(name(a.product(val(l, "item_id"))) + " · " + val(l, "code"));
    for (JSONObject o : rows(d.model, "outlets")) places.add(name(o));
    Spinner item = a.drop("Active code", names), location = a.drop("Print selling price", places);
    Pricing form = new Pricing(a);
    EditText width = form.field("Width · mm", "Width", "" + w, 2, 3),
        height = form.field("Height · mm", "Height", "" + h, 2, 3);
    Spinner format =
        a.drop(
            "Label format",
            Arrays.asList("PNG", "JPEG", "SVG", "A4 · all matching codes", "A4 · selected code"));
    EditText copies = form.field("Copies per barcode", "Copies", "1", 2, 2);
    a.note("A4 uses the selected dimensions with a 5 mm page margin. Print at actual size.");
    String key = "printer." + a.scope;
    Spinner transport =
        a.drop(
            "Direct printer",
            Arrays.asList("Local network · port 9100", "Paired Bluetooth · SPP", "USB printer"));
    transport.setSelection(a.prefs.getInt(key + "type", 0));
    EditText address =
        form.field(
            "Printer address",
            "LAN IPv4 or paired Bluetooth address",
            a.prefs.getString(key, ""),
            1,
            48);
    Spinner protocol = a.drop("Printer language", DirectPrint.protocols);
    protocol.setSelection(a.prefs.getInt(key + "language", 0));
    a.secondary("Find paired & USB printers", () -> DirectPrint.discover(a, transport, address));
    a.note("203 dpi raster printers only. Check roll width and alignment before sending a batch.");
    ImageView sample = a.place(a.card(a.WHITE), new ImageView(a), a.dp(126));
    for (int j = 0; j < 4; j++) {
      int mode = j;
      formButton(
          mode == 0
              ? "Preview label"
              : mode == 1
                  ? "Save label file"
                  : mode == 2 ? "Send one test label" : "Print copies of selected code",
          () -> {
            w = Studio.number(width, 30, 150);
            h = Studio.number(height, 20, 150);
            outlet =
                location.getSelectedItemPosition() == 0
                    ? ""
                    : id(rows(d.model, "outlets").get(location.getSelectedItemPosition() - 1));
            JSONObject l = links.get(item.getSelectedItemPosition());
            int f = format.getSelectedItemPosition(), n = Studio.number(copies, 1, 50);
            if (mode == 0) {
              sample.setImageBitmap(image(l));
              return;
            }
            if (mode == 1) {
              if (f >= 3) {
                List<JSONObject> batch = f == 3 ? links : Collections.singletonList(l);
                if (n * batch.size() > 1000)
                  throw new IllegalArgumentException("Limit this export to 1,000 labels");
                export(a, "pdf", "application/pdf", out -> sheet(out, batch, n));
                return;
              }
              if (f == 2) {
                export(
                    a,
                    "svg",
                    "image/svg+xml",
                    out -> out.write(svg(l).getBytes(StandardCharsets.UTF_8)));
                return;
              }
              export(
                  a,
                  f == 0 ? "png" : "jpg",
                  f == 0 ? "image/png" : "image/jpeg",
                  out -> {
                    Bitmap b = image(l);
                    try {
                      if (!b.compress(
                          f == 0 ? Bitmap.CompressFormat.PNG : Bitmap.CompressFormat.JPEG, 97, out))
                        throw new IOException();
                    } finally {
                      b.recycle();
                    }
                  });
              return;
            }
            int type = transport.getSelectedItemPosition();
            String target = required(address);
            int language = protocol.getSelectedItemPosition();
            if (type == 1
                && android.os.Build.VERSION.SDK_INT >= 31
                && a.checkSelfPermission("android.permission.BLUETOOTH_CONNECT") != 0) {
              a.requestPermissions(new String[] {"android.permission.BLUETOOTH_CONNECT"}, 809);
              return;
            }
            a.decision(
                mode == 2 ? "Print test label?" : "Print " + n + " copies?",
                names.get(item.getSelectedItemPosition())
                    + " · "
                    + w
                    + " × "
                    + h
                    + " mm\n"
                    + target
                    + " · "
                    + DirectPrint.protocols.get(language),
                mode == 2 ? "Send one" : "Send " + n + " copies",
                false,
                () ->
                    a.job(
                        () -> {
                          send(type, language, target, image(l), mode == 2 ? 1 : n);
                          return obj();
                        },
                        r -> {
                          a.prefs
                              .edit()
                              .putInt(key + "language", language)
                              .putInt(key + "type", type)
                              .putString(key, target)
                              .apply();
                          a.toast("Sent to printer. Verify output and scan the label.");
                        },
                        null));
          });
    }
  }

  void formButton(String title, Runnable r) {
    a.secondary(
        title,
        () -> {
          try {
            r.run();
          } catch (Invalid ignored) {
          } catch (IllegalArgumentException e) {
            a.toast(e.getMessage());
          }
        });
  }

  String title(JSONObject link) {
    JSONObject p = a.product(val(link, "item_id"));
    if (outlet.isEmpty()) return name(p);
    JSONObject offer = binding(p, outlet);
    if (offer == null || !offer.optBoolean("isAvailable") || !p.optBoolean("active"))
      throw new IllegalArgumentException(name(p) + " unavailable at this outlet");
    return display(offer) + " · " + name(p);
  }

  static String xml(String t) {
    return t.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;");
  }

  String svg(JSONObject l) {
    String code = val(l, "code");
    boolean[] bars = new Code128Writer().encode(code);
    int step = w * 8 / (bars.length + 20);
    if (step < 2) throw new IllegalArgumentException("Choose a wider label");
    StringBuilder svg =
        new StringBuilder(
            "<svg xmlns='http://www.w3.org/2000/svg' width='"
                + w
                + "mm' height='"
                + h
                + "mm' viewBox='0 0 "
                + w * 8
                + " "
                + h * 8
                + "'><rect width='100%' height='100%' fill='white'/>");
    for (int i = 0; i < bars.length; i++)
      if (bars[i])
        svg.append(
            "<rect x='"
                + ((w * 8 - step * bars.length) / 2 + i * step)
                + "' y='39' width='"
                + step
                + "' height='"
                + (h * 8 - 80)
                + "'/>");
    String label = title(l);
    return svg
        + "<g font-family='sans-serif' text-anchor='middle'><text x='"
        + w * 4
        + "' y='27' font-size='"
        + Math.min(24, (w * 8 - 10) / Math.max(1, label.length()))
        + "'>"
        + xml(label)
        + "</text><text x='"
        + w * 4
        + "' y='"
        + (h * 8 - 12)
        + "' font-size='23'>"
        + xml(code)
        + "</text></g></svg>";
  }

  Bitmap image(JSONObject l) {
    String code = val(l, "code"), label = title(l);
    boolean[] bars = new Code128Writer().encode(code);
    int width = w * 8, height = h * 8, step = width / (bars.length + 20);
    if (step < 2) throw new IllegalArgumentException("Choose a wider label for " + code);
    Bitmap b = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888);
    Canvas c = new Canvas(b);
    c.drawColor(Color.WHITE);
    Paint p = new Paint();
    p.setTextAlign(Paint.Align.CENTER);
    Documents.fit(c, p, label, width / 2f, 29, width - 16, 25);
    for (int i = 0; i < bars.length; i++)
      if (bars[i]) {
        int x = (width - bars.length * step) / 2 + i * step;
        c.drawRect(x, 39, x + step, height - 41, p);
      }
    Documents.fit(c, p, code, width / 2f, height - 10, width - 16, 24);
    return b;
  }

  void sheet(OutputStream out, List<JSONObject> batch, int copies) throws Exception {
    int cols = 200 / w, per = cols * (287 / h);
    SheetPdf pdf = new SheetPdf(out);
    try {
      for (int i = 0; i < batch.size() * copies; ) {
        Canvas canvas = pdf.startPage(595, 842, 3);
        for (int j = 0; j < per && i < batch.size() * copies; j++, i++) {
          Bitmap b = image(batch.get(i / copies));
          float mm = 72 / 25.4f, x = (5 + j % cols * w) * mm, y = (5 + j / cols * h) * mm;
          canvas.drawBitmap(b, null, new RectF(x, y, x + w * mm, y + h * mm), null);
          b.recycle();
        }
        pdf.finishPage();
      }
      pdf.finish();
    } finally {
      pdf.close();
    }
  }

  static byte[] raster(Bitmap b) {
    int w = b.getWidth() / 8, h = b.getHeight();
    byte[] result = new byte[8 + w * h + 2];
    result[0] = 29;
    result[1] = 118;
    result[2] = 48;
    result[4] = (byte) w;
    result[5] = (byte) (w >> 8);
    result[6] = (byte) h;
    result[7] = (byte) (h >> 8);
    for (int y = 0; y < h; y++)
      for (int x = 0; x < w * 8; x++)
        if (Color.red(b.getPixel(x, y)) < 128) result[8 + y * w + x / 8] |= (byte) (128 >> (x % 8));
    result[result.length - 1] = 10;
    result[result.length - 2] = 10;
    return result;
  }

  void send(int type, int language, String target, Bitmap b, int copies) throws Exception {
    byte[] bytes;
    try {
      bytes = DirectPrint.encode(language, raster(b), b.getWidth(), b.getHeight());
    } finally {
      b.recycle();
    }
    if (type == 2) {
      DirectPrint.usb(a, target, bytes, copies);
      return;
    }
    if (type == 0) {
      if (!target.matches("(?:[0-9]{1,3}\\.){3}[0-9]{1,3}"))
        throw new IOException("Enter a local IPv4 address");
      InetAddress ip = InetAddress.getByName(target);
      if (!ip.isSiteLocalAddress()) throw new IOException("Use a private LAN printer");
      try (Socket socket = new Socket()) {
        socket.connect(new InetSocketAddress(ip, 9100), 5000);
        for (int i = 0; i < copies; i++) socket.getOutputStream().write(bytes);
        socket.getOutputStream().flush();
      }
    } else {
      BluetoothManager m = a.getSystemService(BluetoothManager.class);
      if (m == null || m.getAdapter() == null) throw new IOException("Bluetooth unavailable");
      BluetoothDevice device = m.getAdapter().getRemoteDevice(target.toUpperCase(Locale.ROOT));
      if (device.getBondState() != BluetoothDevice.BOND_BONDED)
        throw new IOException("Pair the printer in Android settings first");
      try (BluetoothSocket socket =
          device.createRfcommSocketToServiceRecord(
              UUID.fromString("00001101-0000-1000-8000-00805F9B34FB"))) {
        socket.connect();
        for (int i = 0; i < copies; i++) socket.getOutputStream().write(bytes);
        socket.getOutputStream().flush();
      }
    }
  }
}
