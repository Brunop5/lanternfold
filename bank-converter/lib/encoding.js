// Text decoding/encoding for bank files. Browsers cannot decode CP852, and cannot encode anything but UTF-8.
(function (BF) {
  'use strict';
  const HIGH = {
    cp852: "\u00c7\u00fc\u00e9\u00e2\u00e4\u016f\u0107\u00e7\u0142\u00eb\u0150\u0151\u00ee\u0179\u00c4\u0106\u00c9\u0139\u013a\u00f4\u00f6\u013d\u013e\u015a\u015b\u00d6\u00dc\u0164\u0165\u0141\u00d7\u010d\u00e1\u00ed\u00f3\u00fa\u0104\u0105\u017d\u017e\u0118\u0119\u00ac\u017a\u010c\u015f\u00ab\u00bb\u2591\u2592\u2593\u2502\u2524\u00c1\u00c2\u011a\u015e\u2563\u2551\u2557\u255d\u017b\u017c\u2510\u2514\u2534\u252c\u251c\u2500\u253c\u0102\u0103\u255a\u2554\u2569\u2566\u2560\u2550\u256c\u00a4\u0111\u0110\u010e\u00cb\u010f\u0147\u00cd\u00ce\u011b\u2518\u250c\u2588\u2584\u0162\u016e\u2580\u00d3\u00df\u00d4\u0143\u0144\u0148\u0160\u0161\u0154\u00da\u0155\u0170\u00fd\u00dd\u0163\u00b4\u00ad\u02dd\u02db\u02c7\u02d8\u00a7\u00f7\u00b8\u00b0\u00a8\u02d9\u0171\u0158\u0159\u25a0\u00a0",
    cp1250: "\u20ac\ufffd\u201a\ufffd\u201e\u2026\u2020\u2021\ufffd\u2030\u0160\u2039\u015a\u0164\u017d\u0179\ufffd\u2018\u2019\u201c\u201d\u2022\u2013\u2014\ufffd\u2122\u0161\u203a\u015b\u0165\u017e\u017a\u00a0\u02c7\u02d8\u0141\u00a4\u0104\u00a6\u00a7\u00a8\u00a9\u015e\u00ab\u00ac\u00ad\u00ae\u017b\u00b0\u00b1\u02db\u0142\u00b4\u00b5\u00b6\u00b7\u00b8\u0105\u015f\u00bb\u013d\u02dd\u013e\u017c\u0154\u00c1\u00c2\u0102\u00c4\u0139\u0106\u00c7\u010c\u00c9\u0118\u00cb\u011a\u00cd\u00ce\u010e\u0110\u0143\u0147\u00d3\u00d4\u0150\u00d6\u00d7\u0158\u016e\u00da\u0170\u00dc\u00dd\u0162\u00df\u0155\u00e1\u00e2\u0103\u00e4\u013a\u0107\u00e7\u010d\u00e9\u0119\u00eb\u011b\u00ed\u00ee\u010f\u0111\u0144\u0148\u00f3\u00f4\u0151\u00f6\u00f7\u0159\u016f\u00fa\u0171\u00fc\u00fd\u0163\u02d9",
    cp1252: "\u20ac\ufffd\u201a\u0192\u201e\u2026\u2020\u2021\u02c6\u2030\u0160\u2039\u0152\ufffd\u017d\ufffd\ufffd\u2018\u2019\u201c\u201d\u2022\u2013\u2014\u02dc\u2122\u0161\u203a\u0153\ufffd\u017e\u0178\u00a0\u00a1\u00a2\u00a3\u00a4\u00a5\u00a6\u00a7\u00a8\u00a9\u00aa\u00ab\u00ac\u00ad\u00ae\u00af\u00b0\u00b1\u00b2\u00b3\u00b4\u00b5\u00b6\u00b7\u00b8\u00b9\u00ba\u00bb\u00bc\u00bd\u00be\u00bf\u00c0\u00c1\u00c2\u00c3\u00c4\u00c5\u00c6\u00c7\u00c8\u00c9\u00ca\u00cb\u00cc\u00cd\u00ce\u00cf\u00d0\u00d1\u00d2\u00d3\u00d4\u00d5\u00d6\u00d7\u00d8\u00d9\u00da\u00db\u00dc\u00dd\u00de\u00df\u00e0\u00e1\u00e2\u00e3\u00e4\u00e5\u00e6\u00e7\u00e8\u00e9\u00ea\u00eb\u00ec\u00ed\u00ee\u00ef\u00f0\u00f1\u00f2\u00f3\u00f4\u00f5\u00f6\u00f7\u00f8\u00f9\u00fa\u00fb\u00fc\u00fd\u00fe\u00ff",
  };
  function decodeTable(bytes, table) {
    const out = []; const t = HIGH[table];
    for (let i = 0; i < bytes.length; i += 8192) {
      let s = '';
      for (let j = i; j < Math.min(i + 8192, bytes.length); j++) s += bytes[j] < 128 ? String.fromCharCode(bytes[j]) : t[bytes[j] - 128];
      out.push(s);
    }
    return out.join('');
  }
  const LETTERS = /[áäčďéěíĺľňóôöŕřšťúůüýžßąćęłńśźżőűâîăşţ]/gi;
  const ODD = /[\u0080-\u009f\ufffd¤¦§¨©«¬®°±´¶·¸»˛˙˝ˇ˘×÷€‚„…†‡‰‹›‘’“”•–—™░▒▓│┤╣║╗╝┐└┴┬├─┼╚╔╩╦╠═╬┘┌█▄▀■]/g;
  // Score how much a decoding looks like central/western European text: letters inside words good, symbols bad.
  function score(s) {
    const good = (s.match(LETTERS) || []).length;
    const bad = (s.match(ODD) || []).length;
    const wrongCase = (s.match(/[a-zß-ž][ÁČĎÉĚÍĹĽŇÓÔŔŘŠŤÚŮÝŽ][a-z]/g) || []).length;
    return good - 3 * bad - 2 * wrongCase;
  }
  function decode(bytes, forced) {
    const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    if (forced && forced !== 'auto') {
      if (HIGH[forced]) return { text: decodeTable(b, forced), encoding: forced };
      return { text: new TextDecoder(forced).decode(b), encoding: forced };
    }
    if (b[0] === 0xff && b[1] === 0xfe) return { text: new TextDecoder('utf-16le').decode(b), encoding: 'utf-16le' };
    if (b[0] === 0xfe && b[1] === 0xff) return { text: new TextDecoder('utf-16be').decode(b), encoding: 'utf-16be' };
    try { return { text: new TextDecoder('utf-8', { fatal: true }).decode(b), encoding: 'utf-8' }; } catch (e) { /* not UTF-8 */ }
    let best = null;
    for (const enc of ['cp1250', 'cp852', 'cp1252']) {
      const text = decodeTable(b, enc), sc = score(text);
      if (!best || sc > best.sc) best = { text, encoding: enc, sc };
    }
    return { text: best.text, encoding: best.encoding };
  }
  // XML: honour the declared encoding.
  function decodeXml(bytes) {
    const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    if ((b[0] === 0xff && b[1] === 0xfe) || (b[0] === 0xfe && b[1] === 0xff)) return decode(b);
    const head = String.fromCharCode.apply(null, b.subarray(0, 200));
    const m = /encoding\s*=\s*["']([A-Za-z0-9_.-]+)["']/.exec(head);
    let label = m ? m[1].toLowerCase() : 'utf-8';
    try { return { text: new TextDecoder(label).decode(b), encoding: label }; } catch (e) { return decode(b); }
  }
  function encode(text, table) {
    if (!table || table === 'utf-8') return { bytes: new TextEncoder().encode(text), lost: 0 };
    const map = new Map(); [...HIGH[table]].forEach((c, i) => { if (c !== '\ufffd') map.set(c, i + 128); });
    const out = []; let lost = 0;
    for (const ch of text) {
      const cp = ch.codePointAt(0);
      if (cp < 128) out.push(cp);
      else if (map.has(ch)) out.push(map.get(ch));
      else {
        const t = ch.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
        if (t && t.charCodeAt(0) < 128) out.push(t.charCodeAt(0)); else { out.push(63); }
        lost++;
      }
    }
    return { bytes: new Uint8Array(out), lost };
  }
  const SPECIAL = { 'ä': 'ae', 'ö': 'oe', 'ü': 'ue', 'Ä': 'Ae', 'Ö': 'Oe', 'Ü': 'Ue', 'ß': 'ss', 'ł': 'l', 'Ł': 'L', 'đ': 'd', 'Đ': 'D', 'ø': 'o', 'Ø': 'O', 'æ': 'ae', 'Æ': 'Ae', 'œ': 'oe', 'Œ': 'Oe',
    '–': '-', '—': '-', '‘': "'", '’': "'", '“': "'", '”': "'", '„': "'", '"': "'", '&': '+', '€': 'EUR', '\u00a0': ' ', '_': '-', '@': '(at)', '*': '.', ';': ',', '#': '.', '%': '.', '=': '-', '!': '.', '|': '/', '[': '(', ']': ')', '<': '(', '>': ')' };
  // SWIFT "x" character set: a-z A-Z 0-9 / - ? : ( ) . , ' + space. "?" is also the subfield marker, so it is replaced.
  function swift(text, keepUmlauts) {
    let out = '';
    for (const ch of String(text)) {
      if (keepUmlauts && /[äöüÄÖÜß]/.test(ch)) { out += ch; continue; }
      if (/[A-Za-z0-9/\-:().,'+ ]/.test(ch)) { out += ch; continue; }
      if (ch in SPECIAL) { out += SPECIAL[ch]; continue; }
      if (/\s/.test(ch)) { out += ' '; continue; }
      const t = ch.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      out += /^[A-Za-z0-9/\-:().,'+ ]+$/.test(t) ? t : '.';
    }
    return out;
  }
  BF.enc = { decode, decodeXml, encode, swift };
})(globalThis.BF = globalThis.BF || {});
