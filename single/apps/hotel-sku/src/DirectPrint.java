package com.hotelqr.sku;

import android.app.PendingIntent;
import android.bluetooth.*;
import android.content.*;
import android.hardware.usb.*;
import android.widget.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.*;

final class DirectPrint {
  static final List<String> protocols = Arrays.asList("ESC/POS", "ZPL", "TSPL", "CPCL");

  static byte[] encode(int mode, byte[] raster, int width, int height) throws IOException {
    if (mode == 0) return raster;
    int stride = width / 8, len = stride * height;
    if (width % 8 != 0 || raster.length != 10 + len)
      throw new IOException("Unsupported label dimensions");
    ByteArrayOutputStream out = new ByteArrayOutputStream();
    if (mode == 1) {
      out.write(
          ("^XA^PW" + width + "^LL" + height + "^FO0,0^GFA," + len + "," + len + "," + stride + ",")
              .getBytes(StandardCharsets.US_ASCII));
      String digits = "0123456789ABCDEF";
      for (int i = 8; i < 8 + len; i++) {
        out.write(digits.charAt((raster[i] & 255) >> 4));
        out.write(digits.charAt(raster[i] & 15));
      }
      out.write("^FS^XZ\r\n".getBytes(StandardCharsets.US_ASCII));
    } else if (mode == 2) {
      out.write(
          ("SIZE "
                  + width / 8
                  + " mm,"
                  + height / 8
                  + " mm\r\nCLS\r\nBITMAP 0,0,"
                  + stride
                  + ","
                  + height
                  + ",0,")
              .getBytes(StandardCharsets.US_ASCII));
      for (int i = 8; i < 8 + len; i++) out.write(~raster[i]);
      out.write("\r\nPRINT 1\r\n".getBytes(StandardCharsets.US_ASCII));
    } else if (mode == 3) {
      out.write(
          ("! 0 200 200 " + height + " 1\r\nCG " + stride + " " + height + " 0 0 ")
              .getBytes(StandardCharsets.US_ASCII));
      out.write(raster, 8, len);
      out.write("\r\nFORM\r\nPRINT\r\n".getBytes(StandardCharsets.US_ASCII));
    } else throw new IOException("Unknown printer language");
    return out.toByteArray();
  }

  static UsbInterface printer(UsbDevice device) {
    for (int i = 0; i < device.getInterfaceCount(); i++) {
      UsbInterface port = device.getInterface(i);
      if (port.getInterfaceClass() == UsbConstants.USB_CLASS_PRINTER) return port;
    }
    return null;
  }

  static void discover(Main a, Spinner transport, EditText address) {
    boolean bt =
        android.os.Build.VERSION.SDK_INT < 31
            || a.checkSelfPermission("android.permission.BLUETOOTH_CONNECT") == 0;
    LinearLayout sheet =
        a.sheet(
            "Select printer",
            "USB printer-class devices and paired Bluetooth devices. For Wi-Fi use a private LAN"
                + " address.");
    if (!bt)
      a.button(
          sheet,
          "Allow paired devices",
          Main.MINT,
          () -> {
            a.closeSheet();
            a.requestPermissions(new String[] {"android.permission.BLUETOOTH_CONNECT"}, 809);
          });
    int found = 0;
    BluetoothManager manager = a.getSystemService(BluetoothManager.class);
    if (bt && manager != null && manager.getAdapter() != null) {
      try {
        for (BluetoothDevice d : manager.getAdapter().getBondedDevices()) {
          found++;
          a.button(
              sheet,
              "Bluetooth · " + d.getName() + " · " + d.getAddress(),
              Main.MINT,
              () -> {
                transport.setSelection(1);
                address.setText(d.getAddress());
                a.closeSheet();
              });
        }
      } catch (SecurityException denied) {
        a.toast("Check Bluetooth permission");
      }
    }
    UsbManager m = a.getSystemService(UsbManager.class);
    if (m != null)
      for (UsbDevice d : m.getDeviceList().values())
        if (printer(d) != null) {
          found++;
          a.button(
              sheet,
              "USB · " + d.getProductName() + " · " + d.getDeviceName(),
              Main.MINT,
              () -> {
                transport.setSelection(2);
                address.setText(d.getDeviceName());
                a.closeSheet();
                if (!m.hasPermission(d)) {
                  Intent permission =
                      new Intent("com.hotelqr.sku.USB").setPackage(a.getPackageName());
                  m.requestPermission(
                      d,
                      PendingIntent.getBroadcast(a, 0, permission, PendingIntent.FLAG_IMMUTABLE));
                }
              });
        }
    if (found == 0)
      a.text(
          sheet, "No devices found. Check pairing, the USB cable and power.", 14, Main.INK, false);
  }

  static void usb(Main a, String target, byte[] bytes, int copies) throws Exception {
    UsbManager m = a.getSystemService(UsbManager.class);
    UsbDevice d = m == null ? null : m.getDeviceList().get(target);
    if (d == null || printer(d) == null || !m.hasPermission(d))
      throw new IOException("Select the USB printer and grant access first");
    UsbInterface port = printer(d);
    UsbEndpoint ep = null;
    for (int i = 0; i < port.getEndpointCount(); i++) {
      UsbEndpoint candidate = port.getEndpoint(i);
      if (candidate.getDirection() == UsbConstants.USB_DIR_OUT
          && candidate.getType() == UsbConstants.USB_ENDPOINT_XFER_BULK) {
        ep = candidate;
        break;
      }
    }
    if (ep == null) throw new IOException("No printer output endpoint");
    UsbDeviceConnection c = m.openDevice(d);
    if (c == null) throw new IOException("Printer unavailable");
    try {
      if (!c.claimInterface(port, false)) throw new IOException("USB printer busy");
      try {
        for (int i = 0; i < copies; i++)
          for (int offset = 0; offset < bytes.length; ) {
            int n = c.bulkTransfer(ep, bytes, offset, Math.min(16384, bytes.length - offset), 8000);
            if (n <= 0) throw new IOException("Check printer output before retrying");
            offset += n;
          }
      } finally {
        c.releaseInterface(port);
      }
    } finally {
      c.close();
    }
  }
}
