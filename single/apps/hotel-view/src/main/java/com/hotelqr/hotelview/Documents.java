package com.hotelqr.hotelview;

import static com.hotelqr.hotelview.Data.*;

import android.content.*;
import android.net.Uri;
import android.os.*;
import android.print.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.security.*;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.atomic.AtomicReference;
import javax.crypto.*;
import javax.crypto.spec.GCMParameterSpec;
import org.json.*;

final class Documents extends Studio {
  Documents(Home h) {
    super(h);
  }

  static final int BLOCK = 128 * 1024;

  static final class Document {
    final File path;
    final String filename;
    final long expires;
    final long size;

    Document(File path, String name, long expires, long size) {
      this.path = path;
      filename = name;
      this.expires = expires;
      this.size = size;
    }

    String mime() {
      return android.webkit.MimeTypeMap.getSingleton()
          .getMimeTypeFromExtension(filename.substring(filename.lastIndexOf('.') + 1));
    }

    void write(OutputStream to) throws Exception {
      if (expires <= System.currentTimeMillis()) throw new IOException("Expired");
      try (DataInputStream in =
          new DataInputStream(new BufferedInputStream(new FileInputStream(path)))) {
        long count = 0;
        for (int index = 0; ; index++) {
          byte[] iv = new byte[12];
          in.readFully(iv);
          int n = in.readInt();
          if (n < 16 || n > BLOCK + 16) throw new IOException();
          byte[] data = new byte[n];
          in.readFully(data);
          Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
          c.init(Cipher.DECRYPT_MODE, Data.key(), new GCMParameterSpec(128, iv));
          c.updateAAD((path.getName() + "/" + index).getBytes(StandardCharsets.UTF_8));
          byte[] out = c.doFinal(data);
          if (out.length == 0) {
            if (count != size) throw new IOException();
            return;
          }
          to.write(out);
          count += out.length;
        }
      }
    }
  }

  static Document store(File dir, InputStream input, String filename, long expires, String hash)
      throws Exception {
    File f = File.createTempFile("report-", ".enc", dir);
    boolean ok = false;
    MessageDigest digest = MessageDigest.getInstance("SHA-256");
    try {
      long size = 0;
      try (DataOutputStream stream =
          new DataOutputStream(new BufferedOutputStream(new FileOutputStream(f)))) {
        byte[] buf = new byte[BLOCK];
        for (int index = 0; ; index++) {
          int read = 0, n;
          while (read < BLOCK && (n = input.read(buf, read, BLOCK - read)) > 0) read += n;
          Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
          c.init(Cipher.ENCRYPT_MODE, Data.key());
          c.updateAAD((f.getName() + "/" + index).getBytes(StandardCharsets.UTF_8));
          digest.update(buf, 0, read);
          byte[] bytes = c.doFinal(buf, 0, read);
          stream.write(c.getIV());
          stream.writeInt(bytes.length);
          stream.write(bytes);
          size += read;
          if (read == 0) break;
        }
      }
      if (size == 0
          || (!hash.isEmpty()
              && !hash.equalsIgnoreCase(
                  String.format(
                      Locale.ROOT, "%064x", new java.math.BigInteger(1, digest.digest())))))
        throw new IOException("Incomplete file");
      ok = true;
      return new Document(f, filename, expires, size);
    } finally {
      if (!ok) f.delete();
    }
  }

  File dir(boolean permanent) {
    File f = new File(permanent ? h.getFilesDir() : h.getCacheDir(), "owner-docs");
    f.mkdirs();
    return f;
  }

  void purge() {
    ShareReport.clear();
    for (boolean permanent : new boolean[] {true, false}) {
      File[] files = dir(permanent).listFiles();
      if (files != null) for (File f : files) f.delete();
    }
  }

  void fetch(JSONObject run, String format, String dataset) {
    if (h.loading) return;
    String
        path =
            h.hotel
                + "/files/"
                + run.optString("id")
                + "/"
                + format
                + (dataset.isEmpty() ? "" : "?dataset=" + enc(dataset)),
        token = h.token;
    String name =
        "Hotel-View-"
            + run.optString("pack")
            + "-"
            + run.optString("localFrom")
            + "-v"
            + run.optInt("revision")
            + (dataset.isEmpty() ? "" : "-" + dataset)
            + "."
            + format;
    JSONArray files = array(run, "artifacts");
    String hash = "";
    for (int i = 0; i < files.length(); i++)
      if (dataset.isEmpty() && files.optJSONObject(i).optString("format").equals(format))
        hash = files.optJSONObject(i).optString("sha256");
    String expected = hash;
    long expiry = Instant.parse(run.optString("expiresAt")).toEpochMilli();
    AtomicReference<Document> result = new AtomicReference<>();
    h.message("Preparing " + format.toUpperCase(Locale.ROOT));
    h.run(
        () -> {
          Data.transfer(
              path,
              token,
              null,
              true,
              input -> result.set(store(dir(false), input, name, expiry, expected)));
          return obj();
        },
        ok -> actions(result.get(), true),
        null);
  }

  void actions(Document doc, boolean cache) {
    List<String> items = new ArrayList<>(Arrays.asList("Save to device", "Share a private copy"));
    if (doc.filename.endsWith(".pdf")) items.add("Print PDF");
    if (cache) items.add("Keep encrypted offline");
    h.choose(
        doc.filename,
        items.toArray(new String[0]),
        n -> {
          if (items.get(n).startsWith("Keep")) {
            keep(doc);
            return;
          }
          h.current =
              h.dialogBuilder()
                  .setTitle(items.get(n) + "?")
                  .setMessage(
                      "Only send to a trusted destination. Copies outside Hotel View cannot be"
                          + " revoked.")
                  .setNegativeButton("Cancel", null)
                  .setPositiveButton(
                      "Continue",
                      (d, i) -> {
                        try {
                          if (n == 0) {
                            h.pendingFile = doc;
                            h.startActivityForResult(
                                new Intent(Intent.ACTION_CREATE_DOCUMENT)
                                    .addCategory(Intent.CATEGORY_OPENABLE)
                                    .setType(
                                        doc.mime() == null
                                            ? "application/octet-stream"
                                            : doc.mime())
                                    .putExtra(Intent.EXTRA_TITLE, doc.filename),
                                91);
                          } else if (n == 1) {
                            Uri uri = ShareReport.grant(h, doc);
                            Intent share =
                                new Intent(Intent.ACTION_SEND)
                                    .setType(
                                        doc.mime() == null
                                            ? "application/octet-stream"
                                            : doc.mime())
                                    .putExtra(Intent.EXTRA_STREAM, uri)
                                    .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                            share.setClipData(ClipData.newRawUri(doc.filename, uri));
                            h.startActivity(Intent.createChooser(share, "Share report"));
                          } else print(doc);
                        } catch (Exception e) {
                          h.pendingFile = null;
                          h.message("This phone could not open that destination.");
                        }
                      })
                  .show();
        });
  }

  void print(Document doc) {
    printPdf(doc.filename, doc, null);
  }

  void printBytes(String name, byte[] data) {
    printPdf(name, null, data);
  }

  private void printPdf(String filename, Document doc, byte[] bytes) {
    h.getSystemService(PrintManager.class)
        .print(
            filename,
            new PrintDocumentAdapter() {
              @Override
              public void onLayout(
                  PrintAttributes old,
                  PrintAttributes next,
                  CancellationSignal cancel,
                  LayoutResultCallback cb,
                  Bundle extras) {
                if (cancel.isCanceled()) cb.onLayoutCancelled();
                else
                  cb.onLayoutFinished(
                      new PrintDocumentInfo.Builder(filename)
                          .setContentType(PrintDocumentInfo.CONTENT_TYPE_DOCUMENT)
                          .build(),
                      true);
              }

              @Override
              public void onWrite(
                  PageRange[] pages,
                  ParcelFileDescriptor dest,
                  CancellationSignal cancel,
                  WriteResultCallback cb) {
                h.workers.execute(
                    () -> {
                      try (OutputStream out =
                          new ParcelFileDescriptor.AutoCloseOutputStream(dest)) {
                        if (!cancel.isCanceled()) {
                          if (bytes != null) out.write(bytes);
                          else doc.write(out);
                        }
                      } catch (Exception e) {
                        cb.onWriteFailed("Could not print the PDF.");
                        return;
                      }
                      if (cancel.isCanceled()) cb.onWriteCancelled();
                      else cb.onWriteFinished(new PageRange[] {PageRange.ALL_PAGES});
                    });
              }
            },
            null);
  }

  void keep(Document doc) {
    if (h.data.read("session").isEmpty()) {
      h.message("Set up device lock for offline copies.");
      return;
    }
    String key = pref("archive"), name = doc.path.getName();
    JSONObject index = object(h.data.read(key));
    if (index.length() >= 12) {
      h.message("Remove an older offline file first.");
      return;
    }
    set(index, name, obj("name", doc.filename, "expires", doc.expires, "size", doc.size));
    File target = new File(dir(true), name);
    if (!doc.path.renameTo(target)) {
      h.message("Could not store report.");
      return;
    }
    try {
      h.data.save(key, index.toString());
      h.message("Saved in Offline files");
    } catch (Exception e) {
      target.delete();
      h.message("Secure storage unavailable.");
    }
  }

  void offline() {
    begin("Offline files");
    note("Up to 12 encrypted files per hotel. Expired reports cannot be opened.");
    String key = pref("archive");
    JSONObject index = object(h.data.read(key));
    List<String> names = new ArrayList<>();
    index.keys().forEachRemaining(names::add);
    for (String name : names) {
      JSONObject meta = index.optJSONObject(name);
      Document doc =
          new Document(
              new File(dir(true), name),
              meta.optString("name"),
              meta.optLong("expires"),
              meta.optLong("size"));
      if (!doc.path.isFile() || doc.expires <= System.currentTimeMillis()) {
        doc.path.delete();
        index.remove(name);
        continue;
      }
      row(
          doc.filename,
          "Expires " + format("date", Instant.ofEpochMilli(doc.expires).toString(), ""),
          "",
          () ->
              h.choose(
                  doc.filename,
                  new String[] {"Open file options", "Remove offline copy"},
                  i -> {
                    if (i == 0) actions(doc, false);
                    else {
                      doc.path.delete();
                      offline();
                    }
                  }));
    }
    if (index.length() == 0) note("Choose Keep encrypted offline after downloading a report.");
    if (index.length() != names.size())
      try {
        h.data.save(key, index.toString());
      } catch (Exception ignored) {
      }
    if (h.hotel.equals(h.data.read("reportHotel")) && !h.data.read("reportName").isEmpty())
      button(
          "Save previous version’s cached file",
          () -> {
            h.export = android.util.Base64.decode(h.data.read("report"), 2);
            h.exportName = h.data.read("reportName");
            h.saveFile();
          });
  }

  static String quote(Object v) {
    String s = v == null || v == JSONObject.NULL ? "" : v.toString();
    if (!(v instanceof Number) && s.trim().matches("(?s)^[=+@-].*")) s = "'" + s;
    return "\"" + s.replace("\"", "\"\"") + "\"";
  }

  void csv(String type, JSONObject o) {
    StringBuilder b = new StringBuilder("\uFEFFSection,Row,Field,Value\r\n");
    flatten(b, type, 1, o);
    h.export = b.toString().getBytes(StandardCharsets.UTF_8);
    h.exportName = "Hotel-View-" + type + "-" + h.model.optString("to") + ".csv";
    h.saveFile();
  }

  static void flatten(StringBuilder b, String section, int row, JSONObject o) {
    for (Iterator<String> it = o.keys(); it.hasNext(); ) {
      String k = it.next();
      Object v = o.opt(k);
      if (v instanceof JSONObject) flatten(b, section + "/" + k, row, (JSONObject) v);
      else if (v instanceof JSONArray) {
        JSONArray a = (JSONArray) v;
        for (int i = 0; i < a.length(); i++)
          if (a.optJSONObject(i) != null) flatten(b, section + "/" + k, i + 1, a.optJSONObject(i));
      } else
        b.append(quote(section))
            .append(",")
            .append(row)
            .append(",")
            .append(quote(k))
            .append(",")
            .append(quote(v))
            .append("\r\n");
    }
  }
}
