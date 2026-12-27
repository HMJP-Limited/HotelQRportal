package com.hotelqr.sku;

import android.content.Context;
import android.hardware.Camera;
import android.view.*;
import android.widget.Toast;
import com.google.zxing.*;
import com.google.zxing.common.HybridBinarizer;
import com.google.zxing.oned.UPCEReader;
import java.util.*;

@SuppressWarnings("deprecation")
final class CameraScan extends SurfaceView
    implements SurfaceHolder.Callback, Camera.PreviewCallback {
  interface Target {
    void scanned(String value);
  }

  private Camera camera;
  private final Target target;
  private final MultiFormatReader reader = new MultiFormatReader();

  CameraScan(Context c, Target t) {
    super(c);
    target = t;
    reader.setHints(
        Collections.singletonMap(
            DecodeHintType.POSSIBLE_FORMATS,
            Arrays.asList(
                BarcodeFormat.EAN_13,
                BarcodeFormat.EAN_8,
                BarcodeFormat.UPC_A,
                BarcodeFormat.UPC_E,
                BarcodeFormat.CODE_128,
                BarcodeFormat.CODE_39,
                BarcodeFormat.ITF,
                BarcodeFormat.DATA_MATRIX,
                BarcodeFormat.QR_CODE)));
    getHolder().addCallback(this);
  }

  void resumePreview() {
    SurfaceHolder holder = getHolder();
    if (holder.getSurface().isValid()) surfaceCreated(holder);
  }

  public void surfaceCreated(SurfaceHolder h) {
    if (camera != null) return;
    try {
      camera = Camera.open();
      camera.setDisplayOrientation(90);
      Camera.Parameters p = camera.getParameters();
      if (p.getSupportedFocusModes().contains(Camera.Parameters.FOCUS_MODE_CONTINUOUS_PICTURE))
        p.setFocusMode(Camera.Parameters.FOCUS_MODE_CONTINUOUS_PICTURE);
      camera.setParameters(p);
      camera.setPreviewDisplay(h);
      camera.startPreview();
      again();
    } catch (Exception e) {
      stop();
      notice("Camera unavailable. Enter the digits below.");
    }
  }

  public void surfaceChanged(SurfaceHolder s, int f, int w, int h) {}

  public void surfaceDestroyed(SurfaceHolder h) {
    stop();
  }

  void notice(String m) {
    Toast.makeText(getContext(), m, Toast.LENGTH_SHORT).show();
  }

  void torch() {
    try {
      Camera.Parameters p = camera.getParameters();
      p.setFlashMode("torch".equals(p.getFlashMode()) ? "off" : "torch");
      camera.setParameters(p);
    } catch (Exception e) {
      notice("Torch unavailable");
    }
  }

  void again() {
    if (camera != null) camera.setOneShotPreviewCallback(this);
  }

  void stop() {
    if (camera != null) {
      camera.setPreviewCallback(null);
      camera.release();
      camera = null;
    }
  }

  static String decode(MultiFormatReader reader, byte[] y, int w, int h) throws NotFoundException {
    Result r =
        reader.decodeWithState(
            new BinaryBitmap(
                new HybridBinarizer(new PlanarYUVLuminanceSource(y, w, h, 0, 0, w, h, false))));
    String s = r.getText().trim();
    if (r.getBarcodeFormat() == BarcodeFormat.UPC_E) return UPCEReader.convertUPCEtoUPCA(s);
    if (r.getBarcodeFormat() == BarcodeFormat.QR_CODE
        && !s.matches("https://id\\.gs1\\.org/01/[0-9]{14}.*|HS-[A-Za-z0-9-]+|ST-[0-9]{1,19}"))
      throw NotFoundException.getNotFoundInstance();
    if (r.getBarcodeFormat() == BarcodeFormat.DATA_MATRIX && s.matches("01[0-9]{14}.*"))
      return s.substring(2, 16);
    return s;
  }

  public void onPreviewFrame(byte[] y, Camera c) {
    if (camera == null) return;
    String value = null;
    try {
      Camera.Size s = c.getParameters().getPreviewSize();
      try {
        value = decode(reader, y, s.width, s.height);
      } catch (NotFoundException miss) {
        byte[] rot = new byte[s.width * s.height];
        for (int i = 0; i < s.height; i++)
          for (int j = 0; j < s.width; j++)
            rot[j * s.height + s.height - i - 1] = y[i * s.width + j];
        value = decode(reader, rot, s.height, s.width);
      }
    } catch (Exception ignored) {
    } finally {
      reader.reset();
    }
    if (value != null) {
      stop();
      target.scanned(value);
    } else postDelayed(this::again, 110);
  }
}
