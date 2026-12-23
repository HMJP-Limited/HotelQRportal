package com.hotelqr.sku;

import android.content.Intent;
import android.util.Xml;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.function.Consumer;
import java.util.zip.*;
import org.xmlpull.v1.XmlPullParser;

/** Local, bounded import. Never resolve links, formulas or embedded file paths. */
final class StockFile {
  static final int REQUEST = 7315;
  Consumer<String> callback;
  boolean statement;

  void open(Main a, Consumer<String> accept) {
    open(a, accept, false);
  }

  void open(Main a, Consumer<String> accept, boolean payments) {
    statement = payments;
    callback = accept;
    Intent intent =
        new Intent(Intent.ACTION_OPEN_DOCUMENT)
            .addCategory(Intent.CATEGORY_OPENABLE)
            .setType("*/*");
    try {
      a.startActivityForResult(intent, REQUEST);
    } catch (RuntimeException e) {
      callback = null;
      a.toast("No file picker available");
    }
  }

  void finish(Main a, int status, Intent data) {
    Consumer<String> apply = callback;
    boolean payments = statement;
    callback = null;
    if (status != Main.RESULT_OK
        || apply == null
        || data == null
        || data.getData() == null
        || !"content".equals(data.getData().getScheme())) return;
    new Thread(
            () -> {
              try (InputStream in = a.getContentResolver().openInputStream(data.getData())) {
                String imported = parse(read(in, 1048576), payments);
                a.runOnUiThread(
                    () -> {
                      if (!a.isDestroyed()) apply.accept(imported);
                    });
              } catch (Exception e) {
                a.runOnUiThread(
                    () ->
                        a.toast(
                            "Check file. Use plain CSV, TSV or XLSX with up to 500 lines and 1"
                                + " MB."));
              }
            })
        .start();
  }

  static byte[] read(InputStream in, int max) throws IOException {
    ByteArrayOutputStream out = new ByteArrayOutputStream();
    byte[] buf = new byte[8192];
    int n;
    while ((n = in.read(buf)) != -1) {
      if (out.size() + n > max) throw new IOException();
      out.write(buf, 0, n);
    }
    return out.toByteArray();
  }

  static String parse(byte[] file) throws Exception {
    return parse(file, false);
  }

  static String parse(byte[] file, boolean payments) throws Exception {
    List<String> lines = new ArrayList<>();
    if (file.length >= 2 && file[0] == 'P' && file[1] == 'K') {
      List<String> strings = new ArrayList<>();
      byte[] sheet = null;
      try (ZipInputStream zip = new ZipInputStream(new ByteArrayInputStream(file))) {
        ZipEntry entry;
        int budget = 4194304, num = 0;
        while ((entry = zip.getNextEntry()) != null) {
          if (++num > 128) throw new IOException();
          byte[] buf = read(zip, budget);
          budget -= buf.length;
          if (entry.getName().equals("xl/sharedStrings.xml")) xml(buf, strings, null);
          if (entry.getName().equals("xl/worksheets/sheet1.xml")) sheet = buf;
        }
      }
      if (sheet == null) throw new IOException();
      xml(sheet, strings, lines);
    } else {
      String raw = new String(file, StandardCharsets.UTF_8).replace("\ufeff", "");
      if (raw.length() > 50000 || raw.indexOf(0) >= 0) throw new IOException();
      for (String r : raw.split("\\r?\\n")) {
        if (r.trim().isEmpty()) continue;
        String[] values = r.trim().split("[,;\\t]", -1);
        for (int i = 0; i < values.length; i++)
          values[i] = values[i].trim().replaceAll("^\"|\"$", "");
        lines.add(String.join(",", values));
      }
    }
    if (payments) {
      if (!lines.isEmpty()
          && lines.get(0).matches("(?i)(payment( id| reference)?|reference|id),amount"))
        lines.remove(0);
      if (lines.isEmpty() || lines.size() > 200) throw new IOException();
      for (String line : lines)
        if (!line.matches("[^=+@,;\\t\\r\\n][^,;\\t\\r\\n]*,-?[0-9]+(\\.[0-9]{1,2})?"))
          throw new IOException();
      String all = String.join("\n", lines);
      if (all.length() > 50000) throw new IOException();
      return all;
    }
    if (!lines.isEmpty()
        && lines.get(0).toLowerCase(Locale.ROOT).startsWith("sku,")
        && !lines.get(0).split(",")[1].matches("[0-9]+")) lines.remove(0);
    int n = 0;
    for (String line : lines) {
      if (!line.matches("[^=+@,;\\t\\r\\n][^,;\\t\\r\\n]*,[ ]*[0-9]+(,[^,;\\t\\r\\n]*){0,3}")
          || (n += line.length() + 1) > 50000) throw new IOException();
    }
    if (lines.isEmpty() || lines.size() > 500) throw new IOException();
    return String.join("\n", lines);
  }

  static void xml(byte[] bytes, List<String> strings, List<String> lines) throws Exception {
    XmlPullParser x = Xml.newPullParser();
    x.setFeature(XmlPullParser.FEATURE_PROCESS_DOCDECL, false);
    x.setInput(new ByteArrayInputStream(bytes), "UTF-8");
    String[] row = null;
    String text = "", type = "";
    int col = 0;
    for (int ev = x.next(); ev != XmlPullParser.END_DOCUMENT; ev = x.next()) {
      String k = x.getName();
      if (ev == XmlPullParser.START_TAG) {
        if ("f".equals(k) || x.getDepth() > 32) throw new IOException();
        if ("row".equals(k)) row = new String[] {"", "", "", "", ""};
        if ("si".equals(k) || "c".equals(k)) text = "";
        if ("c".equals(k)) {
          String ref = x.getAttributeValue(null, "r");
          if (ref == null || !ref.matches("[A-E][0-9]+")) throw new IOException();
          col = ref.charAt(0) - 'A';
          type = x.getAttributeValue(null, "t");
        }
        if ("v".equals(k) || "t".equals(k)) {
          text += x.nextText();
          if (text.length() > 400) throw new IOException();
        }
      } else if (ev == XmlPullParser.END_TAG) {
        if ("si".equals(k) && lines == null) strings.add(text);
        if ("c".equals(k) && row != null) {
          String value = "s".equals(type) ? strings.get(Integer.parseInt(text)) : text;
          if (value.matches("(?s).*[,;\\r\\n\\t].*")) throw new IOException();
          row[col] = value.trim();
        }
        if ("row".equals(k) && row != null && lines != null) {
          String s = String.join(",", row).replaceAll(",+$", "");
          if (!s.isEmpty()) lines.add(s);
          if (lines.size() > 501) throw new IOException();
          row = null;
        }
      }
    }
  }
}
