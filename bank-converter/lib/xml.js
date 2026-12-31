// Small non-validating XML reader. Refuses DTDs (so no entity expansion attacks). Namespace prefixes are dropped.
(function (BF) {
  'use strict';
  const ENT = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
  function unescape(s) {
    if (s.indexOf('&') < 0) return s;
    return s.replace(/&(#x[0-9a-fA-F]+|#\d+|\w+);/g, (m, e) => {
      if (e[0] === '#') { const c = e[1] === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return c <= 0x10ffff ? String.fromCodePoint(c) : m; }
      if (e in ENT) return ENT[e];
      throw new Error('Unknown XML entity &' + e + ';');
    });
  }
  class Node {
    constructor(name, attrs) { this.name = name; this.attrs = attrs; this.children = []; this.text = ''; }
    get(path) { let n = this; for (const p of path.split('/')) { n = n.children.find(c => c.name === p); if (!n) return null; } return n; }
    all(name) { return this.children.filter(c => c.name === name); }
    val(path) { const n = path ? this.get(path) : this; return n ? n.text.trim() : ''; }
    // Every descendant with this name, in document order.
    find(name, out) { out = out || []; for (const c of this.children) { if (c.name === name) out.push(c); c.find(name, out); } return out; }
  }
  const local = (n) => n.slice(n.indexOf(':') + 1);
  function parse(src) {
    const s = src.replace(/^\ufeff/, '');
    const root = new Node('#doc', {}); const stack = [root]; let i = 0, ns = '';
    while (i < s.length) {
      const lt = s.indexOf('<', i);
      const top = stack[stack.length - 1];
      if (lt < 0) { if (s.slice(i).trim()) throw new Error('XML: text after the end of the document'); break; }
      if (lt > i && stack.length > 1) top.text += unescape(s.slice(i, lt));
      else if (lt > i && s.slice(i, lt).trim()) throw new Error('XML: text outside the root element');
      if (s.startsWith('<!--', lt)) { const e = s.indexOf('-->', lt); if (e < 0) throw new Error('XML: comment not closed'); i = e + 3; continue; }
      if (s.startsWith('<![CDATA[', lt)) { const e = s.indexOf(']]>', lt); if (e < 0) throw new Error('XML: CDATA not closed'); top.text += s.slice(lt + 9, e); i = e + 3; continue; }
      if (s.startsWith('<?', lt)) { const e = s.indexOf('?>', lt); if (e < 0) throw new Error('XML: declaration not closed'); i = e + 2; continue; }
      if (s.startsWith('<!', lt)) throw new Error('XML: DTDs are not accepted');
      const tag = /<(\/?)([^\s/>]+)((?:\s+[^\s=>\/]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/y; tag.lastIndex = lt;
      const m = tag.exec(s);
      if (!m) throw new Error('XML: broken tag near "' + s.slice(lt, lt + 40).replace(/\s+/g, ' ') + '" (file cut off?)');
      i = tag.lastIndex;
      const name = local(m[2]);
      if (m[1]) { if (stack.length < 2 || top.name !== name) throw new Error('XML: </' + name + '> does not match <' + top.name + '>'); stack.pop(); continue; }
      const attrs = {}; const re = /([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g; let a;
      while ((a = re.exec(m[3]))) { attrs[a[1]] = unescape(a[2] !== undefined ? a[2] : a[3]); if (/^xmlns/.test(a[1]) && /iso:std:iso:20022/.test(attrs[a[1]])) ns = attrs[a[1]]; }
      const n = new Node(name, attrs); top.children.push(n);
      if (!m[4]) stack.push(n);
    }
    if (stack.length > 1) throw new Error('XML: <' + stack[stack.length - 1].name + '> is not closed (file cut off?)');
    if (!root.children.length) throw new Error('XML: empty document');
    return { root: root.children[0], ns };
  }
  const esc = (t) => String(t).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  BF.xml = { parse, esc };
})(globalThis.BF = globalThis.BF || {});
