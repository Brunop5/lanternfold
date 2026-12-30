/* docgen.js - small PDF and DOCX writer without dependencies (also used by cv-check; keep both copies identical).
 * Document: { title, lang, footer, rows:[ { style, cells:[ {text, lang} ], widths:[..], keep, box } ] }
 * text: string or [{t:'..', b:true}]. Styles: title, sub, h, p, small, li, space.
 * A row with one cell is a paragraph; more cells make table columns (reading order: left to right, row by row).
 * The PDF has real text (Identity-H + ToUnicode), a language, a title and a structure tree. */
(function (g) {
  'use strict';
  const FONTS = g.DOCGEN_FONTS || (typeof require !== 'undefined' ? require('./fonts.js') : null);
  const STY = {
    title: { size: 15, b: true, before: 0, after: 6, tag: 'H1', docx: 'Title' },
    sub: { size: 10, before: 0, after: 6, tag: 'P', docx: 'Subtitle' },
    h: { size: 11, b: true, before: 9, after: 3, tag: 'H2', docx: 'Heading1' },
    p: { size: 9.5, before: 0, after: 4, tag: 'P', docx: 'Normal' },
    small: { size: 8, before: 0, after: 3, tag: 'P', docx: 'Small' },
    li: { size: 9.5, before: 0, after: 2, tag: 'P', docx: 'ListBullet', indent: 12, bullet: '•' },
    space: { size: 9.5, before: 0, after: 0, tag: 'P', docx: 'Normal' },
  };
  const LH = 1.27, PW = 595.28, PH = 841.89, M = { l: 54, r: 54, t: 50, b: 54 };
  const enc = s => new TextEncoder().encode(s);
  const runs = t => (Array.isArray(t) ? t : [{ t: t == null ? '' : String(t) }])
    .map(r => ({ t: String(r.t == null ? '' : r.t).normalize('NFC').replace(/\r\n?/g, '\n').replace(/\t/g, ' ').replace(/[\u0000-\u0009\u000b-\u001f\u007f\u00ad\u200b-\u200f\u2028-\u202e\u2060\ufeff\ufffe\uffff]/g, '').replace(/[\ud800-\udbff](?![\udc00-\udfff])|(^|[^\ud800-\udbff])[\udc00-\udfff]/g, '$1').replace(/\u2011/g, '-').replace(/[\u2000-\u200a\u3000]/g, ' '), b: !!r.b }));
  const plain = t => runs(t).map(r => r.t).join('');

  function missing(doc) {
    const m = new Set(), look = t => { for (const c of plain(t)) if (c !== '\n' && !FONTS.regular.map[c.codePointAt(0)]) m.add(c); };
    doc.rows.forEach(r => r.cells.forEach(c => look(c.text))); look(doc.title); look(doc.footer);
    return [...m];
  }
  function glyph(cp, b) { const f = b ? FONTS.bold : FONTS.regular; return f.map[cp] || f.map[0x25a1]; }
  const cw = (ch, b, size) => glyph(ch.codePointAt(0), b)[1] * size / 1000;

  /* Breaks into lines; a line is a list of [char, bold]. */
  function wrap(text, st, width) {
    const lines = []; let line = [], w = 0, word = [], ww = 0;
    const flushWord = () => {
      if (!word.length) return;
      if (line.length && w + ww > width) { trim(); lines.push(line); line = []; w = 0; }
      if (ww > width) { for (const c of word) { const x = cw(c[0], c[1], st.size); if (w + x > width && line.length) { lines.push(line); line = []; w = 0; } line.push(c); w += x; } }
      else { line.push(...word); w += ww; }
      word = []; ww = 0;
    };
    const trim = () => { while (line.length && line[line.length - 1][0] === ' ') line.pop(); };
    for (const r of runs(text)) for (const ch of r.t) {
      const b = r.b || !!st.b;
      if (ch === '\n') { flushWord(); trim(); lines.push(line); line = []; w = 0; continue; }
      if (ch === ' ') { flushWord(); if (line.length) { line.push([' ', b]); w += cw(' ', b, st.size); } continue; }
      word.push([ch, b]); ww += cw(ch, b, st.size);
      if (ch === '-' || ch === '/' || ch === '–') flushWord();
    }
    flushWord(); trim(); lines.push(line);
    return lines;
  }
  const hex = (chars, b) => chars.map(c => glyph(c[0].codePointAt(0), b)[0].toString(16).padStart(4, '0')).join('');
  const n2 = x => (Math.round(x * 100) / 100).toString();
  function lineOps(line, x, y, size) {
    let s = `BT ${n2(x)} ${n2(y)} Td `, i = 0;
    while (i < line.length) { let j = i; while (j < line.length && line[j][1] === line[i][1]) j++; s += `/${line[i][1] ? 'F2' : 'F1'} ${size} Tf <${hex(line.slice(i, j), line[i][1])}> Tj `; i = j; }
    return s + 'ET\n';
  }

  async function deflate(bytes) {
    if (typeof CompressionStream === 'undefined') return null;
    const r = new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate')));
    return new Uint8Array(await r.arrayBuffer());
  }
  const pdfStr = s => { let h = 'FEFF'; for (let i = 0; i < s.length; i++) h += s.charCodeAt(i).toString(16).padStart(4, '0'); return `<${h}>`; };
  const b64 = s => { if (typeof atob !== 'undefined') { const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; } return new Uint8Array(Buffer.from(s, 'base64')); };

  async function pdf(doc) {
    const pages = [], elems = [];
    let page, y;
    const lang = doc.lang || 'en', scale = doc.scale || 1;
    const newPage = () => { page = { ops: '', n: 0 }; pages.push(page); y = PH - M.t; };
    newPage();
    const full = PW - M.l - M.r, bottom = M.b + 14;
    const H = doc.rows.map(r => {
      const base = STY[r.style] || STY.p, st = Object.assign({}, base, { size: base.size * scale }), gap = r.cells.length > 1 ? 14 : 0, tot = (r.widths || r.cells.map(() => 1)).reduce((a, b) => a + b, 0);
      const avail = full - gap * (r.cells.length - 1); let x = M.l;
      const cells = r.cells.map((c, i) => { const w = avail * (r.widths ? r.widths[i] : 1) / tot; const o = { x, w, lang: c.lang || lang, lines: wrap(c.text, st, w - (st.indent || 0) - (r.box ? 8 : 0)) }; x += w + gap; return o; });
      const n = Math.max(...cells.map(c => c.lines.length));
      return { r, st, cells, n, h: st.before + n * st.size * LH + st.after + (r.box ? 6 : 0) };
    });
    H.forEach((b, i) => {
      const { r, st, cells, n } = b, lh = st.size * LH;
      let need = Math.min(b.h, 3 * lh);
      if (r.style === 'h' || r.style === 'title') need = b.h + (H[i + 1] ? Math.min(H[i + 1].h, 40) : 0);
      if (r.keep) { need = 0; for (let k = i; k < H.length; k++) { need += H[k].h; if (!H[k].r.keep) break; } need = Math.min(need, PH - M.t - bottom); }
      if (y - need < bottom && page.n) newPage();
      if (y < PH - M.t) y -= st.before;
      let from = 0;
      while (from < n) {
        const fit = Math.max(1, Math.min(n - from, Math.floor((y - bottom) / lh)));
        if (r.box) { page.ops += '/Artifact BMC 0.6 G 0.5 w\n'; cells.forEach(c => { page.ops += `${n2(c.x)} ${n2(y - fit * lh - 5)} ${n2(c.w)} ${n2(fit * lh + 6)} re S\n`; }); page.ops += '0 G EMC\n'; }
        cells.forEach(c => {
          const part = c.lines.slice(from, from + fit); if (!part.some(l => l.length)) return;
          const id = page.n++; elems.push({ page: pages.length - 1, id, tag: st.tag, lang: c.lang });
          page.ops += `/${st.tag} <</MCID ${id}>> BDC\n`;
          const px = r.box ? 4 : 0;
          if (st.bullet && from === 0) page.ops += lineOps([[st.bullet, false], [' ', false]], c.x + 2, y - st.size, st.size);
          part.forEach((l, k) => { if (l.length) page.ops += lineOps(l, c.x + px + (st.indent || 0), y - st.size - k * lh, st.size); });
          page.ops += 'EMC\n';
        });
        y -= fit * lh; from += fit;
        if (from < n) newPage();
      }
      y -= st.after + (r.box ? 6 : 0);
    });
    pages.forEach((p, i) => {
      const ft = { size: 7 }, num = [...`${i + 1} / ${pages.length}`].map(c => [c, false]);
      p.ops += '/Artifact BMC 0.35 g\n';
      if (doc.footer) wrap(doc.footer, ft, full - 40).slice(0, 2).forEach((l, k) => { p.ops += lineOps(l, M.l, M.b - 12 - k * 9, 7); });
      if (pages.length > 1 || doc.footer) p.ops += lineOps(num, PW - M.r - 20, M.b - 12, 7);
      p.ops += '0 g EMC\n';
    });

    /* objects */
    const objs = [null], add = v => { objs.push(v); return objs.length - 1; }, stream = async (bytes, extra) => { const z = await deflate(bytes); return { dict: `<< ${extra || ''} ${z ? '/Filter /FlateDecode ' : ''}/Length ${(z || bytes).length} >>`, data: z || bytes }; };
    const cat = add(''), pgs = add(''), tree = add(''), ptree = add('');
    const fontObj = {};
    for (const k of ['regular', 'bold']) {
      const f = FONTS[k], raw = b64(f.b64);
      const ff = add(await stream(raw, `/Length1 ${raw.length}`));
      const fd = add(`<< /Type /FontDescriptor /FontName /${f.name} /Flags 32 /FontBBox [${f.bbox.join(' ')}] /ItalicAngle 0 /Ascent ${f.asc} /Descent ${f.desc} /CapHeight ${f.cap} /StemV ${k === 'bold' ? 140 : 80} /FontFile2 ${ff} 0 R >>`);
      const seen = new Map(); for (const cp in f.map) { const gid = f.map[cp][0]; if (!seen.has(gid) || +cp < seen.get(gid)[0]) seen.set(gid, [+cp, f.map[cp][1]]); }
      const gl = [...seen].sort((a, b) => a[0] - b[0]);
      const W = gl.map(([gid, v]) => `${gid} [${v[1]}]`).join(' ');
      const df = add(`<< /Type /Font /Subtype /CIDFontType2 /BaseFont /${f.name} /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor ${fd} 0 R /CIDToGIDMap /Identity /DW 500 /W [${W}] >>`);
      let cm = '/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n';
      for (let i = 0; i < gl.length; i += 100) { const c = gl.slice(i, i + 100); cm += `${c.length} beginbfchar\n` + c.map(([gid, v]) => `<${gid.toString(16).padStart(4, '0')}> <${v[0].toString(16).padStart(4, '0')}>`).join('\n') + '\nendbfchar\n'; }
      cm += 'endcmap\nCMapName currentdict /CMap defineresource pop\nend\nend';
      const tu = add(await stream(enc(cm)));
      fontObj[k] = add(`<< /Type /Font /Subtype /Type0 /BaseFont /${f.name} /Encoding /Identity-H /DescendantFonts [${df} 0 R] /ToUnicode ${tu} 0 R >>`);
    }
    const pageIds = [];
    for (let i = 0; i < pages.length; i++) {
      const c = add(await stream(enc(pages[i].ops)));
      pageIds.push(add(`<< /Type /Page /Parent ${pgs} 0 R /MediaBox [0 0 ${PW} ${PH}] /Resources << /Font << /F1 ${fontObj.regular} 0 R /F2 ${fontObj.bold} 0 R >> >> /Contents ${c} 0 R /StructParents ${i} /Tabs /S >>`));
    }
    const docEl = add(''), byPage = pages.map(() => []), kids = [];
    elems.forEach(e => { const id = add(`<< /Type /StructElem /S /${e.tag} /P ${docEl} 0 R /Pg ${pageIds[e.page]} 0 R /K ${e.id}${e.lang !== lang ? ` /Lang (${e.lang})` : ''} >>`); kids.push(id); byPage[e.page][e.id] = id; });
    objs[docEl] = `<< /Type /StructElem /S /Document /P ${tree} 0 R /K [${kids.map(k => k + ' 0 R').join(' ')}] >>`;
    objs[tree] = `<< /Type /StructTreeRoot /K ${docEl} 0 R /ParentTree ${ptree} 0 R /ParentTreeNextKey ${pages.length} >>`;
    objs[ptree] = `<< /Nums [${byPage.map((a, i) => `${i} [${a.map(k => k + ' 0 R').join(' ')}]`).join(' ')}] >>`;
    objs[pgs] = `<< /Type /Pages /Count ${pages.length} /Kids [${pageIds.map(k => k + ' 0 R').join(' ')}] >>`;
    objs[cat] = `<< /Type /Catalog /Pages ${pgs} 0 R /Lang (${lang}) /MarkInfo << /Marked true >> /StructTreeRoot ${tree} 0 R /ViewerPreferences << /DisplayDocTitle true >> >>`;
    const info = add(`<< /Title ${pdfStr(plain(doc.title || ''))} >>`);
    const parts = [], off = []; let pos = 0; const put = b => { const u = typeof b === 'string' ? enc(b) : b; parts.push(u); pos += u.length; };
    put('%PDF-1.7\n'); put(new Uint8Array([37, 226, 227, 207, 211, 10]));
    for (let i = 1; i < objs.length; i++) { off[i] = pos; const o = objs[i]; put(`${i} 0 obj\n`); if (typeof o === 'string') put(o); else { put(o.dict + '\nstream\n'); put(o.data); put('\nendstream'); } put('\nendobj\n'); }
    const xr = pos;
    put(`xref\n0 ${objs.length}\n0000000000 65535 f \n` + off.slice(1).map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('') + `trailer\n<< /Size ${objs.length} /Root ${cat} 0 R /Info ${info} 0 R >>\nstartxref\n${xr}\n%%EOF\n`);
    return { bytes: join(parts), pages: pages.length };
  }
  function join(parts) { const r = new Uint8Array(parts.reduce((a, b) => a + b.length, 0)); let p = 0; parts.forEach(b => { r.set(b, p); p += b.length; }); return r; }

  /* ---- ZIP (stored) and DOCX ---- */
  let T; function crc(u) { if (!T) { T = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; T[n] = c >>> 0; } } let c = 0xffffffff; for (let i = 0; i < u.length; i++) c = T[(c ^ u[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
  function zip(files) {
    const parts = [], cen = []; let pos = 0;
    const le = (...a) => { const o = []; a.forEach(([v, n]) => { for (let i = 0; i < n; i++) o.push((v >>> (8 * i)) & 255); }); return new Uint8Array(o); };
    files.forEach(([name, data]) => {
      const nm = enc(name), d = typeof data === 'string' ? enc(data) : data, c = crc(d), common = [[20, 2], [0x800, 2], [0, 2], [0, 2], [0x5c21, 2], [c, 4], [d.length, 4], [d.length, 4], [nm.length, 2], [0, 2]];
      const h = le([0x04034b50, 4], ...common); parts.push(h, nm, d);
      cen.push(le([0x02014b50, 4], [20, 2], ...common, [0, 2], [0, 2], [0, 2], [0, 4], [pos, 4]), nm); pos += h.length + nm.length + d.length;
    });
    const cs = cen.reduce((a, b) => a + b.length, 0);
    return join([...parts, ...cen, le([0x06054b50, 4], [0, 2], [0, 2], [files.length, 2], [files.length, 2], [cs, 4], [pos, 4], [0, 2])]);
  }
  const x = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const LOC = { sk: 'sk-SK', cs: 'cs-CZ', de: 'de-DE', en: 'en-GB' };
  function docx(doc) {
    const lang = doc.lang || 'en', W = 9638, sc = doc.scale || 1;
    const para = (c, r) => {
      const st = STY[r.style] || STY.p, L = LOC[c.lang || lang] || c.lang || lang;
      const body = runs(c.text).map(q => q.t.split('\n').map((s, i) => `<w:r><w:rPr>${q.b ? '<w:b/>' : ''}<w:lang w:val="${L}"/></w:rPr>${i ? '<w:br/>' : ''}<w:t xml:space="preserve">${x(s)}</w:t></w:r>`).join('')).join('');
      return `<w:p><w:pPr><w:pStyle w:val="${st.docx}"/>${r.keep || r.style === 'h' ? '<w:keepNext/>' : ''}</w:pPr>${body}</w:p>`;
    };
    let out = '', i = 0; const R = doc.rows, key = r => r.cells.length + '|' + (r.widths || '') + '|' + !!r.box;
    while (i < R.length) {
      const r = R[i];
      if (r.cells.length === 1 && !r.box) { out += para(r.cells[0], r); i++; continue; }
      const k = key(r), ws = r.widths || r.cells.map(() => 1), tot = ws.reduce((a, b) => a + b, 0), tw = ws.map(w => Math.round(W * w / tot));
      const bd = r.box ? 'single' : 'nil';
      out += `<w:tbl><w:tblPr><w:tblW w:w="${W}" w:type="dxa"/><w:tblBorders>${['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(b => `<w:${b} w:val="${bd}" w:sz="4" w:space="0" w:color="999999"/>`).join('')}</w:tblBorders><w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid>${tw.map(w => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>`;
      while (i < R.length && key(R[i]) === k) { out += `<w:tr><w:trPr><w:cantSplit/></w:trPr>${R[i].cells.map((c, j) => `<w:tc><w:tcPr><w:tcW w:w="${tw[j]}" w:type="dxa"/></w:tcPr>${para(c, R[i])}</w:tc>`).join('')}</w:tr>`; i++; }
      out += '</w:tbl>' + (i >= R.length || R[i].cells.length > 1 || R[i].box ? '<w:p><w:pPr><w:spacing w:after="0"/></w:pPr></w:p>' : '');
    }
    const ns = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"', hd = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
    const sty = (id, name, s, extra) => `<w:style w:type="paragraph" w:styleId="${id}"${id === 'Normal' ? ' w:default="1"' : ''}><w:name w:val="${name}"/>${id === 'Normal' ? '' : '<w:basedOn w:val="Normal"/>'}<w:qFormat/><w:pPr>${extra && extra.p1 || ''}<w:spacing w:before="${s.before * 20}" w:after="${s.after * 20}"/>${extra && extra.p2 || ''}</w:pPr><w:rPr>${s.b ? '<w:b/>' : ''}<w:sz w:val="${Math.round(s.size * sc * 2)}"/></w:rPr></w:style>`;
    const styles = `${hd}<w:styles ${ns}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial" w:eastAsia="Arial"/><w:lang w:val="${LOC[lang] || lang}"/></w:rPr></w:rPrDefault></w:docDefaults>` +
      sty('Normal', 'Normal', STY.p) + sty('Title', 'Title', STY.title, { p1: '<w:keepNext/>' }) + sty('Subtitle', 'Subtitle', STY.sub) + sty('Heading1', 'heading 1', STY.h, { p1: '<w:keepNext/>', p2: '<w:outlineLvl w:val="0"/>' }) + sty('Small', 'Small', STY.small) + sty('ListBullet', 'List Bullet', STY.li, { p1: '<w:numPr><w:numId w:val="1"/></w:numPr>', p2: '<w:ind w:left="284" w:hanging="227"/>' }) + '</w:styles>';
    const num = `${hd}<w:numbering ${ns}><w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="singleLevel"/><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="•"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="284" w:hanging="227"/></w:pPr></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>`;
    const foot = `${hd}<w:ftr ${ns}><w:p><w:pPr><w:pStyle w:val="Small"/></w:pPr><w:r><w:t xml:space="preserve">${x(plain(doc.footer || ''))}  </w:t></w:r><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r></w:p></w:ftr>`;
    const main = `${hd}<w:document ${ns}><w:body>${out}<w:sectPr>${doc.footer ? '<w:footerReference w:type="default" r:id="rId3"/>' : ''}<w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1000" w:right="1134" w:bottom="1080" w:left="1134" w:header="500" w:footer="500" w:gutter="0"/></w:sectPr></w:body></w:document>`;
    const R0 = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', CT = 'application/vnd.openxmlformats-officedocument.wordprocessingml.';
    return zip([
      ['[Content_Types].xml', `${hd}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="${CT}document.main+xml"/><Override PartName="/word/styles.xml" ContentType="${CT}styles+xml"/><Override PartName="/word/numbering.xml" ContentType="${CT}numbering+xml"/><Override PartName="/word/footer1.xml" ContentType="${CT}footer+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`],
      ['_rels/.rels', `${hd}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R0}/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`],
      ['word/document.xml', main], ['word/styles.xml', styles], ['word/numbering.xml', num], ['word/footer1.xml', foot],
      ['word/_rels/document.xml.rels', `${hd}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R0}/styles" Target="styles.xml"/><Relationship Id="rId2" Type="${R0}/numbering" Target="numbering.xml"/><Relationship Id="rId3" Type="${R0}/footer" Target="footer1.xml"/></Relationships>`],
      ['docProps/core.xml', `${hd}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${x(plain(doc.title || ''))}</dc:title><dc:language>${lang}</dc:language></cp:coreProperties>`],
    ]);
  }
  const api = { pdf, docx, missing, wrap, STY, plain };
  g.docgen = api; if (typeof module !== 'undefined') module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
