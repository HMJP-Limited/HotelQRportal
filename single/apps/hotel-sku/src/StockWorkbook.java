package com.hotelqr.sku;

import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.zip.*;

/**
 * Excel worksheet using inline text cells to preserve leading zeros and literal formula-like SKUs.
 */
final class StockWorkbook {
  private static final String S = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
  private static final String R =
      "http://schemas.openxmlformats.org/officeDocument/2006/relationships";

  private static void part(ZipOutputStream zip, String file, String text) throws IOException {
    zip.putNextEntry(new ZipEntry(file));
    zip.write(text.getBytes(StandardCharsets.UTF_8));
    zip.closeEntry();
  }

  private static String relation(String type, String path) {
    return "<Relationships"
        + " xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"><Relationship"
        + " Id=\"rId1\" Type=\""
        + R
        + "/"
        + type
        + "\" Target=\""
        + path
        + "\"/></Relationships>";
  }

  static byte[] write(List<List<String>> rows) throws IOException {
    ByteArrayOutputStream buf = new ByteArrayOutputStream();
    try (ZipOutputStream zip = new ZipOutputStream(buf)) {
      part(
          zip,
          "[Content_Types].xml",
          "<Types xmlns=\"http://schemas.openxmlformats.org/package/2006/content-types\"><Default"
              + " Extension=\"rels\""
              + " ContentType=\"application/vnd.openxmlformats-package.relationships+xml\"/><Override"
              + " PartName=\"/xl/workbook.xml\""
              + " ContentType=\"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml\"/><Override"
              + " PartName=\"/xl/worksheets/sheet1.xml\""
              + " ContentType=\"application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml\"/></Types>");
      part(zip, "_rels/.rels", relation("officeDocument", "xl/workbook.xml"));
      part(zip, "xl/_rels/workbook.xml.rels", relation("worksheet", "worksheets/sheet1.xml"));
      part(
          zip,
          "xl/workbook.xml",
          "<workbook xmlns=\""
              + S
              + "\" xmlns:r=\""
              + R
              + "\"><sheets><sheet name=\"Store\" sheetId=\"1\""
              + " r:id=\"rId1\"/></sheets></workbook>");
      zip.putNextEntry(new ZipEntry("xl/worksheets/sheet1.xml"));
      Writer w = new BufferedWriter(new OutputStreamWriter(zip, StandardCharsets.UTF_8));
      w.write(
          "<worksheet xmlns=\""
              + S
              + "\"><sheetViews><sheetView workbookViewId=\"0\"><pane ySplit=\"1\""
              + " topLeftCell=\"A2\" state=\"frozen\"/></sheetView></sheetViews><cols><col"
              + " min=\"1\" max=\"6\" width=\"26\" customWidth=\"1\"/></cols><sheetData>");
      for (List<String> row : rows) {
        w.write("<row>");
        for (String cell : row) {
          w.write("<c t=\"inlineStr\"><is><t xml:space=\"preserve\">");
          w.write(
              cell.replaceAll("[\\x00-\\x08\\x0B\\x0C\\x0E-\\x1F\\uFFFE\\uFFFF]", "")
                  .replace("&", "&amp;")
                  .replace("<", "&lt;")
                  .replace(">", "&gt;"));
          w.write("</t></is></c>");
        }
        w.write("</row>");
      }
      w.write("</sheetData><autoFilter ref=\"A1:F" + rows.size() + "\"/></worksheet>");
      w.flush();
      zip.closeEntry();
    }
    return buf.toByteArray();
  }
}
