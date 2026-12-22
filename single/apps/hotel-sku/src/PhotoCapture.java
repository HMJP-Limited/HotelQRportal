package com.hotelqr.sku;

import static com.hotelqr.sku.Main.*;

import android.app.Activity;
import android.content.*;
import android.graphics.*;
import android.net.Uri;
import android.os.Build;
import android.provider.MediaStore;
import android.util.Base64;
import android.view.View;
import android.widget.*;
import java.io.*;
import java.nio.ByteBuffer;
import java.util.UUID;
import org.json.JSONObject;

final class PhotoCapture {
  static final int CAMERA = 62, GALLERY = 63, PERMISSION = 64;
  static final int GRANT =
      Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION;
  private final Main app;
  private ProductEditor editor;
  private java.util.function.Consumer<String> readText;

  boolean attachment;

  void evidence(boolean camera, java.util.function.Consumer<String> accept) {
    if (pending != 0 || app.loading) return;
    attachment = true;
    invoice(camera, accept);
  }

  void invoice(boolean camera, java.util.function.Consumer<String> accept) {
    if (pending != 0 || app.loading) return;
    readText = accept;
    choose(null, null, camera);
  }

  private String replace;
  private Uri output;
  private File file;
  private Runnable onReturn;
  private boolean locked;
  private int pending;

  PhotoCapture(Main app) {
    this.app = app;
  }

  void cleanOld() {
    File[] files = app.getCacheDir().listFiles();
    if (files != null)
      for (File f : files)
        if (f.getName().startsWith("capture-")
            && f.lastModified() < System.currentTimeMillis() - 3600000) f.delete();
  }

  void clear() {
    if (output != null) app.revokeUriPermission(output, GRANT);
    if (file != null) file.delete();
    file = null;
    output = null;
    editor = null;
    readText = null;
    attachment = false;
    replace = null;
    pending = 0;
    onReturn = null;
    locked = false;
  }

  void choose(ProductEditor target, String old, boolean camera) {
    app.closeSheet();
    if (pending != 0 || app.loading) return;
    editor = target;
    replace = old;
    if (camera && app.checkSelfPermission(android.Manifest.permission.CAMERA) != 0) {
      pending = PERMISSION;
      app.requestPermissions(new String[] {android.Manifest.permission.CAMERA}, PERMISSION);
    } else launch(camera);
  }

  void permission(boolean allowed) {
    if (pending != PERMISSION) return;
    if (allowed) launch(true);
    else {
      clear();
      app.toast("Allow camera access in Settings or choose a gallery photo.");
    }
  }

  void launch(boolean camera) {
    try {
      pending = camera ? CAMERA : GALLERY;
      if (camera) {
        file = new File(app.getCacheDir(), "capture-" + UUID.randomUUID() + ".jpg");
        if (!file.createNewFile()) throw new IOException();
        output = Uri.parse("content://" + CaptureProvider.AUTHORITY + "/" + file.getName());
        Intent intent =
            new Intent(MediaStore.ACTION_IMAGE_CAPTURE)
                .putExtra(MediaStore.EXTRA_OUTPUT, output)
                .addFlags(GRANT);
        intent.setClipData(ClipData.newRawUri("Product photo", output));
        app.startActivityForResult(intent, CAMERA);
      } else {
        if (Build.VERSION.SDK_INT >= 33)
          try {
            app.startActivityForResult(
                new Intent(MediaStore.ACTION_PICK_IMAGES).setType("image/*"), GALLERY);
            return;
          } catch (ActivityNotFoundException ignored) {
          }
        app.startActivityForResult(
            new Intent(Intent.ACTION_OPEN_DOCUMENT)
                .addCategory(Intent.CATEGORY_OPENABLE)
                .setType("image/*"),
            GALLERY);
      }
    } catch (IOException | RuntimeException ex) {
      clear();
      app.toast(
          camera
              ? "Cannot open the camera. Choose a photo from the gallery."
              : "No photo picker available.");
    }
  }

  // Keep the editor private while an external activity owns the screen.
  boolean protect() {
    if (pending == 0 && !locked) return false;
    locked = true;
    app.root.setVisibility(View.INVISIBLE);
    return true;
  }

  void resume() {
    if (locked) {
      app.api.biometrics.authenticate(
          app,
          null,
          token -> {
            if (!locked || app.stopped) return;
            locked = false;
            app.root.setVisibility(View.VISIBLE);
            process();
          },
          error -> {
            if (locked) app.lock();
          });
    } else process();
  }

  void result(int code, int status, Intent data) {
    if (code != pending || (editor == null && readText == null)) return;
    pending = 0;
    Uri uri = code == CAMERA ? output : data == null ? null : data.getData();
    onReturn =
        () -> {
          if (status != Activity.RESULT_OK) {
            clear();
            return;
          }
          if (uri == null || !"content".equals(uri.getScheme())) {
            clear();
            app.toast("Choose a valid photo.");
            return;
          }
          prepare(uri);
        };
    if (!app.stopped && !locked) process();
  }

  void process() {
    Runnable action = onReturn;
    onReturn = null;
    if (action != null) action.run();
  }

  void prepare(Uri uri) {
    final boolean jpeg = attachment;
    ProductEditor target = editor;
    java.util.function.Consumer<String> reader = readText;
    String url = replace;
    File original = file;
    file = null;
    editor = null;
    readText = null;
    attachment = false;
    replace = null;
    if (output != null) app.revokeUriPermission(output, GRANT);
    output = null;
    app.job(
        () -> {
          try (InputStream stream =
              original == null
                  ? app.getContentResolver().openInputStream(uri)
                  : new FileInputStream(original)) {
            if (stream == null) throw new IOException();
            String compressed = encode(stream);
            if (reader != null) {
              byte[] bytes = Base64.decode(compressed, Base64.NO_WRAP);
              Bitmap bitmap = BitmapFactory.decodeByteArray(bytes, 0, bytes.length);
              if (bitmap == null) throw new IOException();
              try {
                if (jpeg) {
                  for (int q : new int[] {82, 68, 48, 30}) {
                    ByteArrayOutputStream out = new ByteArrayOutputStream();
                    if (bitmap.compress(Bitmap.CompressFormat.JPEG, q, out) && out.size() < 260000)
                      return obj("text", Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP));
                  }
                  throw new IOException();
                }
                return PackReader.read(app, bitmap);
              } finally {
                bitmap.recycle();
              }
            }
            return obj("data", compressed);
          } catch (Exception | OutOfMemoryError ex) {
            throw new Exception("Cannot read this photo. Choose a smaller, still image.");
          } finally {
            if (original != null) original.delete();
          }
        },
        result -> {
          if (reader != null) reader.accept(val(result, "text"));
          else preview(target, url, val(result, "data"));
        },
        null);
  }

  static String encode(InputStream stream) throws IOException {
    ByteArrayOutputStream bytes = new ByteArrayOutputStream();
    byte[] chunk = new byte[16384];
    int count;
    while ((count = stream.read(chunk)) != -1) {
      if (bytes.size() + count > 32 * 1024 * 1024) throw new IOException();
      bytes.write(chunk, 0, count);
    }
    // ImageDecoder applies camera orientation before scaling. Re-encoding drops EXIF and location.
    Bitmap bitmap =
        ImageDecoder.decodeBitmap(
            ImageDecoder.createSource(ByteBuffer.wrap(bytes.toByteArray())),
            (decoder, info, source) -> {
              int w = info.getSize().getWidth(), h = info.getSize().getHeight();
              if (info.isAnimated() || w <= 0 || h <= 0 || (long) w * h > 220000000L)
                throw new IllegalArgumentException();
              double scale = Math.min(1.0, 1200.0 / Math.max(w, h));
              decoder.setAllocator(ImageDecoder.ALLOCATOR_SOFTWARE);
              decoder.setTargetSize(
                  Math.max(1, (int) Math.round(w * scale)),
                  Math.max(1, (int) Math.round(h * scale)));
            });
    return compress(bitmap);
  }

  static String compress(Bitmap bitmap) throws IOException {
    try {
      // Leave room for the server's independent quality-88 encode and slow mobile links.
      for (int longest : new int[] {1200, 960, 768, 600}) {
        int size = Math.max(bitmap.getWidth(), bitmap.getHeight());
        if (size > longest) {
          Bitmap resized =
              Bitmap.createScaledBitmap(
                  bitmap,
                  Math.max(1, bitmap.getWidth() * longest / size),
                  Math.max(1, bitmap.getHeight() * longest / size),
                  true);
          bitmap.recycle();
          bitmap = resized;
        }
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        if (bitmap.compress(Bitmap.CompressFormat.WEBP_LOSSY, 86, out)
            && out.size() > 0
            && out.size() <= 400000)
          return Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP);
      }
      throw new IOException();
    } finally {
      bitmap.recycle();
    }
  }

  void preview(ProductEditor target, String url, String data) {
    app.page("Review photo", target::photos);
    app.section(name(target.item));
    app.note(
        url != null
            ? "Replace the selected photo"
            : rows(target.item, "photos").isEmpty()
                ? "This will be the cover photo."
                : "Add to the gallery and keep the current cover.");
    byte[] bytes = Base64.decode(data, Base64.NO_WRAP);
    ImageView image = app.place(app.card(app.WHITE), new ImageView(app), app.dp(290));
    image.setScaleType(ImageView.ScaleType.FIT_CENTER);
    image.setContentDescription("Selected product photo");
    Bitmap bitmap = BitmapFactory.decodeByteArray(bytes, 0, bytes.length);
    image.setImageBitmap(bitmap);
    app.note(PhotoTools.quality(bitmap));
    if (bitmap != null)
      app.secondary("Read package text · offline", () -> PackReader.open(target, bitmap));
    app.secondary("Crop, rotate or retouch", () -> PhotoTools.edit(target, url, data, data));
    if (app.model.has("studio"))
      app.secondary("Remove background & frame", () -> PhotoStudio.setup(target, url, data));
    EditText credit = target.form.field("Source URL · optional", "https://", "", 1, 2000);
    app.primary(
        "Save photo",
        () -> {
          JSONObject payload = target.request("photo");
          Pricing.put(payload, "data", data);
          if (!Pricing.value(credit).isEmpty())
            Pricing.put(payload, "sourceUrl", Pricing.value(credit));
          if (url != null) Pricing.put(payload, "replaceUrl", url);
          target.save(payload, "Photo saved");
        });
    if (new Drafts(app).allowed())
      app.secondary(
          "Keep offline for review",
          () -> {
            JSONObject payload = target.request("photo");
            Pricing.put(payload, "data", data);
            if (url != null) Pricing.put(payload, "replaceUrl", url);
            if (!Pricing.value(credit).isEmpty())
              Pricing.put(payload, "sourceUrl", Pricing.value(credit));
            new Drafts(app).offer(payload);
          });
    app.secondary("Discard photo", target::photos);
  }
}
