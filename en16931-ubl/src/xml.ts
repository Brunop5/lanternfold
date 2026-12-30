/** A small, strict XML reader. No DTD, no external entities, so no XXE and no entity bombs. */
export class XmlError extends Error {
  readonly offset: number;
  constructor(message: string, offset: number) { super(`${message} (at character ${offset})`); this.name = 'XmlError'; this.offset = offset; }
}
export interface El {
  /** local name */ name: string;
  /** namespace */ ns: string;
  attrs: Record<string, string>;
  children: El[];
  text: string;
  parent: El | null;
}
const NAME = /[A-Za-z_\u00C0-\uFFFD][\w.\-\u00B7-\uFFFD]*(?::[A-Za-z_\u00C0-\uFFFD][\w.\-\u00B7-\uFFFD]*)?/y;
const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
// eslint-disable-next-line no-control-regex
const BAD = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/;

export interface XmlLimits { /** characters */ maxLength?: number; maxDepth?: number }

export function decode(bytes: Uint8Array): string {
  const [a, b, c] = bytes;
  let label = 'utf-8';
  if (a === 0xff && b === 0xfe) label = 'utf-16le';
  else if (a === 0xfe && b === 0xff) label = 'utf-16be';
  else if (!(a === 0xef && b === 0xbb && c === 0xbf)) {
    const head = String.fromCharCode(...bytes.subarray(0, 200));
    label = /^<\?xml[^>]*encoding\s*=\s*["']([\w.\-]+)["']/.exec(head)?.[1] ?? 'utf-8';
  }
  let d: TextDecoder;
  try { d = new TextDecoder(label, { fatal: true }); } catch { throw new XmlError(`Unknown encoding ${label}`, 0); }
  try { return d.decode(bytes); } catch { throw new XmlError(`The file is not valid ${label}`, 0); }
}

export function parseXml(input: string | Uint8Array, limits: XmlLimits = {}): El {
  const { maxLength = 50_000_000, maxDepth = 100 } = limits;
  if (input.length > maxLength) throw new XmlError('The document is too large', 0);
  let t = typeof input === 'string' ? input : decode(input);
  if (t.charCodeAt(0) === 0xfeff) t = t.slice(1);
  const bad = BAD.exec(t); if (bad) throw new XmlError('Character not allowed in XML', bad.index);
  let i = 0, root: El | null = null, cur: El | null = null, depth = 0;
  const scopes: Record<string, string>[] = [{ xml: 'http://www.w3.org/XML/1998/namespace' }];
  const names: string[] = [];
  const fail = (m: string, at = i): never => { throw new XmlError(m, at); };
  const name = (): string => { NAME.lastIndex = i; const m = NAME.exec(t); if (!m) return fail('Name expected'); i += m[0].length; return m[0]; };
  const ws = (): boolean => { const s = i; while (i < t.length && ' \t\r\n'.includes(t[i]!)) i++; return i > s; };
  const unescape = (s: string, at: number): string => s.includes('&') ? s.replace(/&(?:#(\d{1,8})|#x([\da-fA-F]{1,7})|(\w+));|&/g, (m, d, h, n, off: number) => {
    if (d || h) {
      const c = d ? +d : parseInt(h, 16);
      if (c > 0x10ffff || (c < 32 && c !== 9 && c !== 10 && c !== 13) || (c >= 0xd800 && c < 0xe000) || c === 0xfffe || c === 0xffff) return fail(`Character reference ${m} not allowed`, at + off);
      return String.fromCodePoint(c);
    }
    return (n && Object.hasOwn(ENT, n)) ? ENT[n]! : fail(m === '&' ? 'A single & must be written &amp;' : `Unknown entity ${m}`, at + off);
  }) : s;
  while (i < t.length) {
    if (t[i] !== '<') {
      let e = t.indexOf('<', i); if (e < 0) e = t.length;
      const s = t.slice(i, e);
      if (cur) { if (s.includes(']]>')) fail(']]> is not allowed in text'); cur.text += unescape(s, i).replace(/\r\n?/g, '\n'); }
      else if (s.trim()) fail('Text outside the root element');
      i = e; continue;
    }
    if (t.startsWith('<!--', i)) { const e = t.indexOf('--', i + 4); if (e < 0 || t[e + 2] !== '>') fail('Comment not closed'); i = e + 3; continue; }
    if (t.startsWith('<![CDATA[', i)) { const e = t.indexOf(']]>', i); if (e < 0 || !cur) return fail('CDATA not allowed here'); cur.text += t.slice(i + 9, e); i = e + 3; continue; }
    if (t.startsWith('<!', i)) fail('DOCTYPE is not allowed in e-invoices');
    if (t.startsWith('<?', i)) {
      const e = t.indexOf('?>', i); if (e < 0) fail('Instruction not closed');
      if (/^<\?xml\s/i.test(t.slice(i, i + 6)) && i > 0) fail('The XML declaration must be at the start');
      i = e + 2; continue;
    }
    if (t[i + 1] === '/') {
      i += 2; const n = name(); ws(); if (t[i] !== '>') fail('> expected'); i++;
      if (!cur || names.pop() !== n) return fail(`</${n}> closes an element that is not open`);
      cur = cur.parent; scopes.pop(); depth--; continue;
    }
    const start = i; i++;
    if (!cur && root) fail('Only one root element is allowed');
    const q = name(), raw: [string, string][] = [];
    const scope = Object.create(scopes[scopes.length - 1]!) as Record<string, string>;
    for (;;) {
      const space = ws();
      if (t[i] === '>' || t.startsWith('/>', i)) break;
      if (i >= t.length) fail('Element not closed', start);
      if (!space) fail('Space expected');
      const an = name(); ws(); if (t[i] !== '=') fail('= expected'); i++; ws();
      const quote = t[i]; if (quote !== '"' && quote !== "'") fail('Quote expected');
      const e = t.indexOf(quote!, i + 1); if (e < 0) fail('Attribute not closed');
      const val = t.slice(i + 1, e); if (val.includes('<')) fail('< is not allowed in an attribute');
      const v = unescape(val.replace(/[\t\r\n]/g, ' '), i + 1); i = e + 1;
      if (raw.some(r => r[0] === an)) fail(`Attribute ${an} twice`);
      raw.push([an, v]);
      if (an === 'xmlns') scope[''] = v; else if (an.startsWith('xmlns:')) scope[an.slice(6)] = v;
    }
    const [p, l] = q.includes(':') ? q.split(':') as [string, string] : ['', q];
    const ns = scope[p]; if (ns === undefined && p) fail(`Prefix ${p} is not declared`, start);
    const el: El = { name: l, ns: ns ?? '', attrs: Object.create(null), children: [], text: '', parent: cur };
    for (const [an, v] of raw) if (!an.startsWith('xmlns')) { if (an.includes(':') && scope[an.split(':')[0]!] === undefined) fail(`Prefix of ${an} is not declared`, start); el.attrs[an] = v; }
    if (cur) cur.children.push(el); else root = el;
    if (t[i] === '/') i += 2;
    else { i++; cur = el; names.push(q); scopes.push(scope); if (++depth > maxDepth) fail('Elements are nested too deeply', start); }
  }
  if (cur) fail(`<${names[names.length - 1]}> is not closed`);
  return root ?? fail('No element found');
}

/** Elements reached by a path of local names, e.g. kids(party, 'PostalAddress/Country') */
export function kids(el: El | null | undefined, path: string): El[] {
  let list = el ? [el] : [];
  for (const n of path.split('/')) list = list.flatMap(e => e.children.filter(c => c.name === n));
  return list;
}
export const kid = (el: El | null | undefined, path: string): El | undefined => kids(el, path)[0];
/** Text with outer and repeated spaces removed; undefined if the element is missing */
export const txt = (el: El | null | undefined, path?: string): string | undefined => {
  const e = path ? kid(el, path) : el; return e ? e.text.trim().replace(/\s+/g, ' ') : undefined;
};
export function pathOf(el: El): string {
  if (!el.parent) return '/' + el.name;
  const same = el.parent.children.filter(c => c.name === el.name);
  return pathOf(el.parent) + '/' + el.name + (same.length > 1 ? `[${same.indexOf(el) + 1}]` : '');
}
export const escapeXml = (s: string): string => {
  const bad = BAD.exec(s); if (bad) throw new TypeError(`Control character U+${s.charCodeAt(bad.index).toString(16).padStart(4, '0')} cannot be written to XML`);
  return s.replace(/[&<>"\r]/g, c => c === '&' ? '&amp;' : c === '<' ? '&lt;' : c === '>' ? '&gt;' : c === '"' ? '&quot;' : '&#13;');
};
