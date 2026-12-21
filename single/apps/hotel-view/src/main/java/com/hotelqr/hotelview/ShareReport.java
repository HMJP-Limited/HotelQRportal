package com.hotelqr.hotelview;

import android.content.*;
import android.database.*;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;
import java.io.*;
import java.util.*;

public final class ShareReport extends ContentProvider {
  private static volatile Grant grant;

  private static class Grant {
    final Uri uri;
    final Documents.Document doc;
    final long until = android.os.SystemClock.elapsedRealtime() + 300000;

    Grant(Uri uri, Documents.Document doc) {
      this.uri = uri;
      this.doc = doc;
    }
  }

  static Uri grant(Context c, Documents.Document doc) {
    Uri uri =
        new Uri.Builder()
            .scheme("content")
            .authority(c.getPackageName() + ".files")
            .appendPath(UUID.randomUUID().toString())
            .appendPath(doc.filename)
            .build();
    grant = new Grant(uri, doc);
    return uri;
  }

  static void clear() {
    grant = null;
  }

  static Documents.Document file(Uri uri) {
    Grant g = grant;
    if (g == null
        || !g.uri.equals(uri)
        || g.until < android.os.SystemClock.elapsedRealtime()
        || g.doc.expires <= System.currentTimeMillis())
      throw new SecurityException("Expired share");
    return g.doc;
  }

  @Override
  public boolean onCreate() {
    return true;
  }

  @Override
  public String getType(Uri uri) {
    return file(uri).mime();
  }

  @Override
  public Cursor query(Uri uri, String[] projection, String selection, String[] args, String sort) {
    Documents.Document d = file(uri);
    String[] cols =
        projection == null
            ? new String[] {OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE}
            : projection;
    MatrixCursor cursor = new MatrixCursor(cols);
    MatrixCursor.RowBuilder row = cursor.newRow();
    for (String c : cols) {
      if (OpenableColumns.DISPLAY_NAME.equals(c)) row.add(d.filename);
      else if (OpenableColumns.SIZE.equals(c)) row.add(d.size);
      else row.add(null);
    }
    return cursor;
  }

  @Override
  public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
    if (!mode.equals("r")) throw new FileNotFoundException();
    Documents.Document d = file(uri);
    return openPipeHelper(
        uri,
        d.mime(),
        null,
        d,
        (dest, u, m, b, doc) -> {
          try (OutputStream out = new ParcelFileDescriptor.AutoCloseOutputStream(dest)) {
            doc.write(out);
          } catch (Exception ignored) {
          }
        });
  }

  @Override
  public int delete(Uri u, String a, String[] b) {
    throw new UnsupportedOperationException();
  }

  @Override
  public Uri insert(Uri u, ContentValues v) {
    throw new UnsupportedOperationException();
  }

  @Override
  public int update(Uri u, ContentValues v, String a, String[] b) {
    throw new UnsupportedOperationException();
  }
}
