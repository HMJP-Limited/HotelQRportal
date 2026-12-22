package com.hotelqr.sku;

import android.content.*;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;
import java.io.*;

// The camera receives a temporary grant to one existing, randomly named cache file.
public final class CaptureProvider extends ContentProvider {
  static final String AUTHORITY = "com.hotelqr.sku.capture";

  public boolean onCreate() {
    return true;
  }

  public String getType(Uri uri) {
    return "image/jpeg";
  }

  private File file(Uri uri) throws FileNotFoundException {
    if (!AUTHORITY.equals(uri.getAuthority())
        || uri.getPath() == null
        || !uri.getPath().matches("/capture-[0-9a-f-]{36}[.]jpg"))
      throw new FileNotFoundException();
    File f = new File(getContext().getCacheDir(), uri.getLastPathSegment());
    if (!f.isFile()) throw new FileNotFoundException();
    return f;
  }

  public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
    return ParcelFileDescriptor.open(
        file(uri), ParcelFileDescriptor.parseMode(mode) & ~ParcelFileDescriptor.MODE_CREATE);
  }

  public Cursor query(Uri uri, String[] projection, String selection, String[] args, String order) {
    try {
      File f = file(uri);
      String[] cols =
          projection == null
              ? new String[] {OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE}
              : projection;
      MatrixCursor result = new MatrixCursor(cols);
      MatrixCursor.RowBuilder row = result.newRow();
      for (String col : cols)
        row.add(
            OpenableColumns.DISPLAY_NAME.equals(col)
                ? f.getName()
                : OpenableColumns.SIZE.equals(col) ? f.length() : null);
      return result;
    } catch (FileNotFoundException ex) {
      return null;
    }
  }

  public Uri insert(Uri uri, ContentValues values) {
    throw new UnsupportedOperationException();
  }

  public int update(Uri uri, ContentValues values, String selection, String[] args) {
    throw new UnsupportedOperationException();
  }

  public int delete(Uri uri, String selection, String[] args) {
    throw new UnsupportedOperationException();
  }
}
