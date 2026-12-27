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
                String imported = parse(read(in, 1048576), false, payments);
                a.runOnUiThread(
                    () -> {
                      if (!a.isDestroyed() && !a.isFinishing()) {
                        if (payments) mapStatement(a, imported, apply);
                        else apply.accept(imported);
                      }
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
    return parse(file, payments, false);
  }

  static String mapColumns(List<String> rows, int reference, int amount, int first)
      throws IOException {
    if (reference == amount
        || reference < 0
        || amount < 0
        || rows.size() - first > 200
        || rows.size() <= first) throw new IOException();
    List<String> result = new ArrayList<>();
    for (String line : rows.subList(first, rows.size())) {
      String[] values = line.split(",", -1);
      if (values.length <= Math.max(reference, amount)) throw new IOException();
      String ref = values[reference].trim(), value = values[amount].trim();
      if (!ref.matches("[^=+@,;\\t\\r\\n-][^,;\\t\\r\\n]{0,159}")
          || !value.matches("-?[0-9]{1,12}(\\.[0-9]{1,2})?")
          || new java.math.BigDecimal(value).signum() == 0) throw new IOException();
      result.add(ref + "," + value);
    }
    return String.join("\n", result);
  }

  static void mapStatement(Main a, String raw, Consumer<String> accept) {
    List<String> rows = Arrays.asList(raw.split("\n"));
    String[] cells = rows.get(0).split(",", -1);
    if (cells.length < 2 || cells.length > 26) {
      a.toast("Choose a file with 2–26 columns");
      return;
    }
    android.widget.LinearLayout box = new android.widget.LinearLayout(a);
    box.setPadding(32, 12, 32, 12);
    box.setOrientation(android.widget.LinearLayout.VERTICAL);
    List<String> labels = new ArrayList<>();
    int ref = 0, amount = 1;
    boolean header = false;
    for (int i = 0; i < cells.length; i++) {
      labels.add((char) ('A' + i) + " · " + cells[i]);
      if (cells[i].matches(
          "(?i)(payment( id| reference)?|reference|ref|id|transaction reference)")) {
        ref = i;
        header = true;
      }
      if (cells[i].matches("(?i)(amount|credit|gross|value|amount paid)")) {
        amount = i;
        header = true;
      }
    }
    android.widget.Spinner[] selectors = {
      new android.widget.Spinner(a), new android.widget.Spinner(a)
    };
    boolean fr = "fr".equals(Locale.getDefault().getLanguage());
    for (int j = 0; j < 2; j++) {
      android.widget.TextView label = new android.widget.TextView(a);
      label.setText(
          j == 0
              ? (fr ? "Référence du paiement" : "Payment reference")
              : (fr ? "Montant signé" : "Signed amount"));
      box.addView(label);
      selectors[j].setAdapter(
          new android.widget.ArrayAdapter<String>(
              a, android.R.layout.simple_spinner_dropdown_item, labels));
      selectors[j].setSelection(j == 0 ? ref : amount);
      box.addView(selectors[j]);
    }
    android.widget.CheckBox skip = new android.widget.CheckBox(a);
    skip.setText(fr ? "Ignorer la ligne d’en-tête" : "Skip header row");
    skip.setChecked(header);
    box.addView(skip);
    android.app.AlertDialog dialog =
        new android.app.AlertDialog.Builder(a)
            .setTitle(fr ? "Colonnes du relevé" : "Map bank columns")
            .setView(box)
            .setNegativeButton(android.R.string.cancel, null)
            .setPositiveButton(fr ? "Vérifier" : "Review", null)
            .show();
    dialog
        .getButton(-1)
        .setOnClickListener(
            v -> {
              try {
                String mapped =
                    mapColumns(
                        rows,
                        selectors[0].getSelectedItemPosition(),
                        selectors[1].getSelectedItemPosition(),
                        skip.isChecked() ? 1 : 0);
                dialog.dismiss();
                accept.accept(mapped);
              } catch (IOException e) {
                a.toast(
                    fr
                        ? "Vérifiez les références et les montants"
                        : "Check reference and amount columns. Use plain amounts without"
                            + " separators.");
              }
            });
  }

  static String parse(byte[] file, boolean payments, boolean rawStatement) throws Exception {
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
    if (rawStatement) {
      String joined = String.join("\n", lines);
      if (lines.isEmpty() || lines.size() > 201 || joined.length() > 50000) throw new IOException();
      return joined;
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
        if ("row".equals(k)) {
          row = new String[26];
          Arrays.fill(row, "");
        }
        if ("si".equals(k) || "c".equals(k)) text = "";
        if ("c".equals(k)) {
          String ref = x.getAttributeValue(null, "r");
          if (ref == null || !ref.matches("[A-Z][0-9]+")) throw new IOException();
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
