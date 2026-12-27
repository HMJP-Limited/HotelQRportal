package com.hotelqr.sku;

import android.graphics.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.zip.DeflaterOutputStream;

/**
 * A page at a time to bound memory on low-end phones. Embed Android's rendered glyphs so names and
 * currency symbols also print on devices without the hotel fonts.
 */
final class SheetPdf {
  private final OutputStream output;
  private final List<Long> offsets = new ArrayList<>(Arrays.asList(0L, 0L, 0L));
  private final StringBuilder kids = new StringBuilder();
  private long bytes;
  private int pages, w, h;
  private Bitmap image;

  SheetPdf(OutputStream output) throws IOException {
    this.output = output;
    write("%PDF-1.4\n%âãÏÓ\n");
    object(1, "<< /Type /Catalog /Pages 2 0 R >>");
  }

  private void write(String s) throws IOException {
    byte[] data = s.getBytes(StandardCharsets.ISO_8859_1);
    output.write(data);
    bytes += data.length;
  }

  private void start(int id) throws IOException {
    if (id == offsets.size()) offsets.add(bytes);
    else offsets.set(id, bytes);
    write(id + " 0 obj\n");
  }

  private void object(int id, String value) throws IOException {
    start(id);
    write(value + "\nendobj\n");
  }

  Canvas startPage(int w, int h, int scale) {
    this.w = w;
    this.h = h;
    image = Bitmap.createBitmap(w * scale, h * scale, Bitmap.Config.ARGB_8888);
    image.eraseColor(Color.WHITE);
    Canvas c = new Canvas(image);
    c.scale(scale, scale);
    return c;
  }

  void finishPage() throws IOException {
    int id = offsets.size();
    pages++;
    kids.append(id).append(" 0 R ");
    object(
        id,
        "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 "
            + w
            + " "
            + h
            + "] /Resources << /XObject << /Sheet "
            + (id + 2)
            + " 0 R >> >> /Contents "
            + (id + 1)
            + " 0 R >>");
    String draw = "q " + w + " 0 0 " + h + " 0 0 cm /Sheet Do Q\n";
    object(id + 1, "<< /Length " + draw.length() + " >>\nstream\n" + draw + "endstream");
    int width = image.getWidth(), height = image.getHeight();
    ByteArrayOutputStream buffer = new ByteArrayOutputStream();
    try (DeflaterOutputStream compressed = new DeflaterOutputStream(buffer)) {
      int[] pixels = new int[width];
      byte[] row = new byte[width];
      for (int y = 0; y < height; y++) {
        image.getPixels(pixels, 0, width, 0, y, width, 1);
        for (int i = 0; i < width; i++) row[i] = (byte) Color.green(pixels[i]);
        compressed.write(row);
      }
    }
    close();
    start(id + 2);
    write(
        "<< /Type /XObject /Subtype /Image /Width "
            + width
            + " /Height "
            + height
            + " /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode /Length "
            + buffer.size()
            + " >>\nstream\n");
    buffer.writeTo(output);
    bytes += buffer.size();
    write("\nendstream\nendobj\n");
  }

  void finish() throws IOException {
    if (pages == 0) throw new IOException("No pages selected");
    object(2, "<< /Type /Pages /Count " + pages + " /Kids [" + kids + "] >>");
    long xref = bytes;
    write("xref\n0 " + offsets.size() + "\n0000000000 65535 f \n");
    for (int i = 1; i < offsets.size(); i++)
      write(String.format(Locale.US, "%010d 00000 n \n", offsets.get(i)));
    write(
        "trailer\n<< /Size "
            + offsets.size()
            + " /Root 1 0 R >>\nstartxref\n"
            + xref
            + "\n%%EOF\n");
  }

  void close() {
    if (image != null) image.recycle();
    image = null;
  }
}
