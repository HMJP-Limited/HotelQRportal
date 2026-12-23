import { reportPrintDates } from './print-dates.js';
import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { PDFDocument, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import { readFile } from 'node:fs/promises';
import { zipSync, strToU8 } from 'fflate';
import type { ReportSnapshot, ReportColumn, ReportFormat } from '@hotelqr/contracts';
export const reportMime: Record<ReportFormat, string> = {
  pdf: 'application/pdf',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  csv: 'text/csv;charset=utf-8',
  json: 'application/json',
  zip: 'application/zip',
};
function printable(value: unknown) {
  return Array.from(String(value ?? ''))
    .filter((c) => c.charCodeAt(0) >= 32 || ['\t', '\r', '\n'].includes(c))
    .join('');
}
function csvCell(value: unknown) {
  let text = printable(value);
  if (/^[\s]*[=+\-@＝＋－＠]/u.test(text) || /^[\t\r\n]/.test(text)) text = "'" + text;
  return '"' + text.replaceAll('"', '""') + '"';
}
function xml(value: unknown) {
  return printable(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}
function reportDates(snapshot: ReportSnapshot) {
  const { from, to, timeZone } = snapshot.period;
  return reportPrintDates({ day: from, through: to, zone: timeZone });
}
export function reportCsv(snapshot: ReportSnapshot) {
  const rows: Array<unknown[]> = [['Dataset', 'Record', 'Field', 'Value', 'Type']];
  const metadata: Array<[string, string | number]> = [
    ['Report', snapshot.title],
    ['Property', snapshot.property.name],
    ...reportDates(snapshot),
    ['From', snapshot.period.from],
    ['To', snapshot.period.to],
    ['Timezone', snapshot.period.timeZone],
    ['Cutoff', snapshot.generatedAt],
    ['Version', snapshot.revision],
    ['Quality', snapshot.quality],
    ['Warnings', snapshot.warnings.join('; ')],
  ];
  for (const [field, value] of metadata) rows.push(['Metadata', 0, field, value, 'text']);
  for (const [index, item] of snapshot.summary.entries())
    rows.push([
      'Summary',
      index + 1,
      item.label + (item.currency ? ' ' + item.currency : ''),
      item.value,
      item.currency ? 'integer minor units' : 'text',
    ]);
  for (const table of snapshot.tables)
    for (const [index, row] of table.rows.entries())
      for (const col of table.columns)
        rows.push([
          table.title,
          index + 1,
          col.label,
          row[col.key] ?? '',
          col.type === 'minor' ? 'integer minor units' : col.type,
        ]);
  for (const def of snapshot.definitions) rows.push(['Definitions', '', def, '', '']);
  return Buffer.from('\ufeff' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n'));
}
function columnName(index: number) {
  let value = '';
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26))
    value = String.fromCharCode(65 + ((n - 1) % 26)) + value;
  return value;
}
function sheetXml(rows: unknown[][]) {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" state="frozen"/></sheetView></sheetViews><cols><col min="1" max="30" width="25" customWidth="1"/></cols><sheetData>${rows
    .map(
      (row, i) =>
        `<row r="${i + 1}">${row
          .map((v, j) => {
            const address = columnName(j) + (i + 1);
            if (typeof v === 'number' && Number.isFinite(v))
              return `<c r="${address}" s="${i === 0 ? 1 : 0}"><v>${v}</v></c>`;
            return `<c r="${address}" t="inlineStr" s="${i === 0 ? 1 : 0}"><is><t xml:space="preserve">${xml(v)}</t></is></c>`;
          })
          .join('')}</row>`,
    )
    .join('')}</sheetData></worksheet>`;
}
export function reportXlsx(snapshot: ReportSnapshot) {
  const sheets: Array<{ name: string; rows: unknown[][] }> = [
    {
      name: 'Summary',
      rows: [
        ['Field', 'Value', 'Currency'],
        ['Report', snapshot.title, ''],
        ['Property', snapshot.property.name, ''],
        ...reportDates(snapshot),
        ['From', snapshot.period.from, ''],
        ['Through', snapshot.period.to, ''],
        ['Timezone', snapshot.period.timeZone, ''],
        ['Generated', snapshot.generatedAt, ''],
        ['Version', snapshot.revision, ''],
        ['Quality', snapshot.quality, ''],
        ...snapshot.summary.map((s) => [s.label, s.value, s.currency ?? '']),
        ...snapshot.warnings.map((w) => ['Quality warning', w, '']),
      ],
    },
  ];
  const toCell = (v: unknown, c: ReportColumn) => {
    if (
      c.type === 'minor' &&
      typeof v === 'string' &&
      /^-?\d+$/.test(v) &&
      BigInt(v) <= 999999999999999n &&
      BigInt(v) >= -999999999999999n
    )
      return Number(v);
    return v;
  };
  for (const [i, table] of snapshot.tables.entries())
    sheets.push({
      name: `${i + 1} ${table.title}`.slice(0, 31).replace(/[[\]:*?/\\]/g, ''),
      rows: [
        table.columns.map((c) => c.label + (c.type === 'minor' ? ' (minor units)' : '')),
        ...table.rows.map((row) => table.columns.map((c) => toCell(row[c.key], c))),
      ],
    });
  sheets.push({
    name: 'Definitions',
    rows: [
      ['Definition'],
      ...snapshot.definitions.map((d) => [d]),
      ...snapshot.tables.filter((t) => t.note).map((t) => [`${t.title}: ${t.note}`]),
    ],
  });
  const files: Record<string, Uint8Array> = {
    '[Content_Types].xml': strToU8(
      `<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`,
    ),
    '_rels/.rels': strToU8(
      '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    ),
    'xl/workbook.xml': strToU8(
      `<?xml version="1.0"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets.map((s, i) => `<sheet name="${xml(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`,
    ),
    'xl/_rels/workbook.xml.rels': strToU8(
      `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    ),
    'xl/styles.xml': strToU8(
      '<?xml version="1.0"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF174C3B"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>',
    ),
  };
  sheets.forEach(
    (sheet, i) => (files[`xl/worksheets/sheet${i + 1}.xml`] = strToU8(sheetXml(sheet.rows))),
  );
  return Buffer.from(zipSync(files, { level: 6 }));
}
function display(value: unknown, column?: ReportColumn) {
  if (value === null || value === undefined) return 'Not recorded';
  if (column?.type === 'minor') return String(value);
  return printable(value);
}
@Injectable()
export class ReportRenderer {
  async pdf(snapshot: ReportSnapshot, logo?: Buffer) {
    const document = await PDFDocument.create();
    document.registerFontkit(fontkit);
    const font = await document.embedFont(
      await readFile(new URL('../../assets/reports/inter-400.ttf', import.meta.url)),
      { subset: true },
    );
    const bold = await document.embedFont(
      await readFile(new URL('../../assets/reports/inter-500.ttf', import.meta.url)),
      { subset: true },
    );
    document.setTitle(snapshot.title);
    document.setAuthor(snapshot.property.name);
    document.setSubject(
      `${snapshot.period.from} to ${snapshot.period.to}; ${snapshot.quality}; revision ${snapshot.revision}`,
    );
    let page: PDFPage,
      y = 0;
    const W = 842,
      H = 595,
      left = 32,
      right = 810,
      width = 778;
    const safeText = (value: string) =>
      Array.from(printable(value))
        .map((c) => {
          try {
            font.encodeText(c);
            return c;
          } catch {
            return '?';
          }
        })
        .join('');
    const wrap = (value: string, size: number, maxWidth: number, maxLines = 100) => {
      const lines: string[] = [];
      let line = '';
      for (const word of safeText(value).split(/\s+/)) {
        if (!word) continue;
        let rest = word;
        while (font.widthOfTextAtSize(rest, size) > maxWidth) {
          let cut = 1;
          while (
            cut < rest.length &&
            font.widthOfTextAtSize(rest.slice(0, cut + 1), size) <= maxWidth
          )
            cut++;
          if (line) {
            lines.push(line);
            line = '';
          }
          lines.push(rest.slice(0, cut));
          rest = rest.slice(cut);
        }
        if (font.widthOfTextAtSize((line ? line + ' ' : '') + rest, size) > maxWidth) {
          lines.push(line);
          line = rest;
        } else line += (line ? ' ' : '') + rest;
        if (lines.length >= maxLines) {
          const clipped = lines.slice(0, maxLines);
          clipped[maxLines - 1] = clipped[maxLines - 1].slice(0, -3) + '...';
          return clipped;
        }
      }
      if (line) lines.push(line);
      return lines.slice(0, maxLines);
    };
    const dates = reportDates(snapshot);
    function next() {
      page = document.addPage([W, H]);
      y = H - 44;
      page.drawText(safeText(snapshot.property.name), {
        x: left,
        y,
        font: bold,
        size: 11,
        color: rgb(0.09, 0.28, 0.21),
      });
      for (const [label, value] of dates) {
        y -= 13;
        page.drawText(`${label}: ${value}`, {
          x: left,
          y,
          font,
          size: 8,
          color: rgb(0.3, 0.38, 0.34),
        });
      }
      y -= 20;
    }
    function text(value: string, size = 9, weight: PDFFont = font) {
      for (const line of wrap(value, size, width)) {
        if (y < 48) next();
        page.drawText(line, { x: left, y, font: weight, size, color: rgb(0.12, 0.2, 0.16) });
        y -= size + 5;
      }
    }
    next();
    if (logo) {
      try {
        const img = await document.embedPng(logo);
        const scale = Math.min(120 / img.width, 40 / img.height);
        page!.drawImage(img, {
          x: W - 164,
          y: H - 82,
          width: img.width * scale,
          height: img.height * scale,
        });
      } catch {
        /* A failed logo never prevents a financial export. */
      }
    }
    text(snapshot.title, 18, bold);
    text('Long cells may be abbreviated with ... in PDF. XLSX and CSV retain complete values.', 7);
    text(
      `${snapshot.quality.toUpperCase()} · Version ${snapshot.revision} · Generated ${snapshot.generatedAt}`,
      9,
    );
    text(`Outlets: ${snapshot.scope.outletNames.join(', ') || 'No outlets'}`);
    y -= 6;
    for (const warning of snapshot.warnings) text('Quality: ' + warning, 8);
    for (const item of snapshot.summary)
      text(`${item.label}: ${item.value}${item.currency ? ' ' + item.currency : ''}`, 10, bold);
    for (const table of snapshot.tables) {
      if (y < 120) next();
      y -= 12;
      text(table.title, 12, bold);
      if (table.note) text(table.note, 8);
      const colWidth = width / table.columns.length;
      const head = () => {
        if (y < 100) next();
        const lines = table.columns.map((c) =>
          wrap(c.label + (c.type === 'minor' ? ' (minor units)' : ''), 7.5, colWidth - 10, 5),
        );
        const height = Math.max(...lines.map((a) => a.length)) * 11 + 12;
        page!.drawRectangle({
          x: left,
          y: y - height + 6,
          width,
          height,
          color: rgb(0.91, 0.95, 0.92),
        });
        lines.forEach((a, i) =>
          a.forEach((line, j) =>
            page!.drawText(line, {
              x: left + i * colWidth + 5,
              y: y - j * 11 - 3,
              font: bold,
              size: 7.5,
              color: rgb(0.1, 0.25, 0.18),
            }),
          ),
        );
        y -= height;
      };
      head();
      if (!table.rows.length) text('No activity recorded for this dataset.');
      for (const row of table.rows) {
        const lines = table.columns.map((c) =>
          wrap(display(row[c.key], c), 7.5, colWidth - 10, 12),
        );
        const height = Math.max(...lines.map((a) => a.length), 1) * 11 + 10;
        if (y - height < 44) {
          next();
          text(table.title + ' (continued)', 11, bold);
          head();
        }
        lines.forEach((a, i) =>
          a.forEach((line, j) =>
            page!.drawText(line, {
              x: left + i * colWidth + 5,
              y: y - j * 11,
              font,
              size: 7.5,
              color: rgb(0.12, 0.2, 0.16),
            }),
          ),
        );
        y -= height;
        page!.drawLine({
          start: { x: left, y: y + 4 },
          end: { x: right, y: y + 4 },
          thickness: 0.4,
          color: rgb(0.84, 0.9, 0.86),
        });
        if (document.getPageCount() > 1200) throw Error('Report exceeds the PDF page limit');
      }
    }
    next();
    text('Definitions and provenance', 14, bold);
    for (const definition of snapshot.definitions) text(definition, 9);
    const pages = document.getPages();
    pages.forEach((p, i) =>
      p.drawText(`${snapshot.property.name} · ${snapshot.quality} · ${i + 1} / ${pages.length}`, {
        x: left,
        y: 20,
        font,
        size: 7,
        color: rgb(0.3, 0.38, 0.34),
      }),
    );
    return Buffer.from(await document.save());
  }
  async render(snapshot: ReportSnapshot, formats: ReportFormat[], logo?: Buffer) {
    const files = new Map<ReportFormat, Buffer>();
    if (formats.includes('pdf') || formats.includes('zip'))
      files.set('pdf', await this.pdf(snapshot, logo));
    if (formats.includes('xlsx') || formats.includes('zip'))
      files.set('xlsx', reportXlsx(snapshot));
    if (formats.includes('csv') || formats.includes('zip')) files.set('csv', reportCsv(snapshot));
    if (formats.includes('json') || formats.includes('zip'))
      files.set('json', Buffer.from(JSON.stringify(snapshot)));
    if (formats.includes('zip')) {
      const entries: Record<string, Uint8Array> = {};
      for (const [format, body] of files) entries[`report.${format}`] = body;
      entries['manifest.json'] = strToU8(
        JSON.stringify(
          {
            schemaVersion: 'report-pack-v1',
            title: snapshot.title,
            period: snapshot.period,
            revision: snapshot.revision,
            quality: snapshot.quality,
            files: [...files].map(([format, body]) => ({
              name: `report.${format}`,
              sha256: createHash('sha256').update(body).digest('hex'),
              sizeBytes: body.length,
            })),
          },
          null,
          2,
        ),
      );
      files.set('zip', Buffer.from(zipSync(entries, { level: 6 })));
    }
    return new Map([...files].filter(([format]) => formats.includes(format)));
  }
}
