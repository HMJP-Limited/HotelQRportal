import { zipSync, strToU8 } from 'fflate';
export function sheetDownload(
  title: string,
  rows: Record<string, string>[],
  format: 'csv' | 'xlsx',
) {
  const cols = Object.keys(rows[0]!);
  const values = [cols, ...rows.map((x) => cols.map((k) => String(x[k] ?? '')))];
  const xml = (s: string) =>
    s.replace(/[&<>]/g, (v) => (v === '&' ? '&amp;' : v === '<' ? '&lt;' : '&gt;'));
  const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const ns = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const link = (to: string, kind: string) =>
    strToU8(
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="' +
        rel +
        '/' +
        kind +
        '" Target="' +
        to +
        '"/></Relationships>',
    );
  const data =
    format === 'csv'
      ? strToU8(
          values
            .map((row) =>
              row
                .map(
                  (v) => '"' + (/^[\s]*[=+@-]/.test(v) ? "'" : '') + v.replaceAll('"', '""') + '"',
                )
                .join(','),
            )
            .join('\r\n'),
        )
      : zipSync({
          '[Content_Types].xml': strToU8(
            '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>',
          ),
          '_rels/.rels': link('xl/workbook.xml', 'officeDocument'),
          'xl/workbook.xml': strToU8(
            '<workbook xmlns="' +
              ns +
              '" xmlns:r="' +
              rel +
              '"><sheets><sheet name="Register" sheetId="1" r:id="rId1"/></sheets></workbook>',
          ),
          'xl/_rels/workbook.xml.rels': link('worksheets/sheet1.xml', 'worksheet'),
          'xl/worksheets/sheet1.xml': strToU8(
            '<worksheet xmlns="' +
              ns +
              '"><sheetData>' +
              values
                .map(
                  (r, i) =>
                    '<row r="' +
                    (i + 1) +
                    '">' +
                    r
                      .map(
                        (v, j) =>
                          '<c r="' +
                          String.fromCharCode(65 + j) +
                          (i + 1) +
                          '" t="inlineStr"><is><t>' +
                          xml(v) +
                          '</t></is></c>',
                      )
                      .join('') +
                    '</row>',
                )
                .join('') +
              '</sheetData></worksheet>',
          ),
        });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([new Uint8Array(data)]));
  a.download = 'LadyLynx-' + title.replace(/[^a-z0-9]+/gi, '-') + '.' + format;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
