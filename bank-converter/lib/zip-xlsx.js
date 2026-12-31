// Minimal XLSX writer (own code, no library): ZIP "stored" container and a few XML parts.
(function (BF) {
  'use strict';
  const crcT = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc = (b) => { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = crcT[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  function zip(files) {
    const parts = [], central = []; let off = 0; const enc = new TextEncoder();
    const head = (sig, n, crcv, len, nameLen, extra) => { const b = new Uint8Array(n), d = new DataView(b.buffer); d.setUint32(0, sig, true); let p = 4; if (extra) { d.setUint16(4, 20, true); p = 6; } d.setUint16(p, 20, true); d.setUint16(p + 2, 0x0800, true); d.setUint16(p + 4, 0, true); d.setUint16(p + 6, 0, true); d.setUint16(p + 8, 0x5a21, true); d.setUint32(p + 10, crcv, true); d.setUint32(p + 14, len, true); d.setUint32(p + 18, len, true); d.setUint16(p + 22, nameLen, true); return [b, d]; };
    for (const [name, content] of files) {
      const nb = enc.encode(name), data = content instanceof Uint8Array ? content : enc.encode(content), c = crc(data);
      const [lh] = head(0x04034b50, 30, c, data.length, nb.length, false); parts.push(lh, nb, data);
      const [ch, d] = head(0x02014b50, 46, c, data.length, nb.length, true); d.setUint32(42, off, true); central.push(ch, nb);
      off += 30 + nb.length + data.length;
    }
    const size = central.reduce((a, b) => a + b.length, 0), end = new Uint8Array(22), d = new DataView(end.buffer);
    d.setUint32(0, 0x06054b50, true); d.setUint16(8, files.length, true); d.setUint16(10, files.length, true); d.setUint32(12, size, true); d.setUint32(16, off, true);
    const all = [...parts, ...central, end], out = new Uint8Array(all.reduce((a, b) => a + b.length, 0)); let p = 0; for (const a of all) { out.set(a, p); p += a.length; } return out;
  }
  const esc = (t) => String(t).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const col = (i) => { let s = ''; for (i++; i; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + (i - 1) % 26) + s; return s; };
  const serial = (iso) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / 864e5 + 25569;
  // sheets: [{ name, widths, rows: [[cell]] }], cell = string | {n:"12.50"} | {d:"2025-01-31"} | {b:"bold text"}
  function xlsx(sheets) {
    const used = new Set(); const names = sheets.map((s, i) => { let n = (s.name || 'Sheet' + (i + 1)).replace(/[\\/?*[\]:]/g, ' ').slice(0, 28).trim() || 'Sheet', k = n, j = 2; while (used.has(k.toLowerCase())) k = n + ' ' + j++; used.add(k.toLowerCase()); return k; });
    const sheetXml = (s) => '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>'
      + (s.widths ? '<cols>' + s.widths.map((w, i) => '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + w + '" customWidth="1"/>').join('') + '</cols>' : '') + '<sheetData>'
      + s.rows.map((r, y) => '<row r="' + (y + 1) + '">' + r.map((c, x) => { const ref = col(x) + (y + 1); if (c === '' || c == null) return ''; if (c.n !== undefined) return '<c r="' + ref + '" s="1"><v>' + c.n + '</v></c>'; if (c.d !== undefined) return '<c r="' + ref + '" s="2"><v>' + serial(c.d) + '</v></c>'; const b = c.b !== undefined; return '<c r="' + ref + '" t="inlineStr"' + (b ? ' s="3"' : '') + '><is><t xml:space="preserve">' + esc((b ? c.b : c)).slice(0, 32000) + '</t></is></c>'; }).join('') + '</row>').join('') + '</sheetData></worksheet>';
    const types = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' + sheets.map((s, i) => '<Override PartName="/xl/worksheets/sheet' + (i + 1) + '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>').join('') + '</Types>';
    const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
    return zip([['[Content_Types].xml', types],
      ['_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="' + R + '/officeDocument" Target="xl/workbook.xml"/></Relationships>'],
      ['xl/workbook.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="' + R + '"><sheets>' + names.map((n, i) => '<sheet name="' + esc(n) + '" sheetId="' + (i + 1) + '" r:id="rId' + (i + 1) + '"/>').join('') + '</sheets></workbook>'],
      ['xl/_rels/workbook.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + sheets.map((s, i) => '<Relationship Id="rId' + (i + 1) + '" Type="' + R + '/worksheet" Target="worksheets/sheet' + (i + 1) + '.xml"/>').join('') + '<Relationship Id="rId' + (sheets.length + 1) + '" Type="' + R + '/styles" Target="styles.xml"/></Relationships>'],
      ['xl/styles.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="yyyy\\-mm\\-dd"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="4"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="4" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>'],
      ...sheets.map((s, i) => ['xl/worksheets/sheet' + (i + 1) + '.xml', sheetXml(s)])]);
  }
  BF.xlsx = xlsx; BF.zip = zip;
})(globalThis.BF = globalThis.BF || {});
