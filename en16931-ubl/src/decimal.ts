/** Exact decimal numbers. JavaScript's number cannot hold 0.1 exactly; invoices must add up to the cent. */
const RE = /^([+-]?)(\d*)(?:\.(\d*))?$/;
const pow = (n: number): bigint => 10n ** BigInt(n);
const abs = (x: bigint): bigint => (x < 0n ? -x : x);

export class Dec {
  readonly v: bigint;
  readonly s: number;
  constructor(v: bigint, s: number) { this.v = v; this.s = s; }

  static readonly ZERO = new Dec(0n, 0);
  /** Returns null if the text is not a plain decimal number. */
  static parse(text: string): Dec | null {
    const m = RE.exec(text.trim());
    if (!m || (!m[2] && !m[3]) || text.length > 60) return null;
    const v = BigInt((m[2] || '') + (m[3] || ''));
    return new Dec(m[1] === '-' ? -v : v, (m[3] || '').length);
  }
  static from(x: string | number | Dec, name = 'value'): Dec {
    if (x instanceof Dec) return x;
    if (typeof x === 'number' && !Number.isFinite(x)) throw new TypeError(`${name}: ${x} is not a number`);
    let t = String(x);
    if (typeof x === 'number' && /e/i.test(t)) t = Math.abs(x) < 1 ? x.toFixed(20) : BigInt(x).toString();
    const d = Dec.parse(t);
    if (!d) throw new TypeError(`${name}: "${t}" is not a decimal number (use a point, no spaces)`);
    return d;
  }
  private at(s: number): bigint { return this.v * pow(s - this.s); }
  add(o: Dec): Dec { const s = Math.max(this.s, o.s); return new Dec(this.at(s) + o.at(s), s); }
  neg(): Dec { return new Dec(-this.v, this.s); }
  sub(o: Dec): Dec { return this.add(o.neg()); }
  mul(o: Dec): Dec { return new Dec(this.v * o.v, this.s + o.s); }
  abs(): Dec { return this.v < 0n ? this.neg() : this; }
  /** Division with `digits` decimals, cut off. */
  div(o: Dec, digits = 20): Dec {
    if (o.v === 0n) throw new RangeError('Division by zero');
    return new Dec((this.v * pow(digits + o.s)) / (o.v * pow(this.s)), digits);
  }
  /** Commercial rounding: half goes away from zero, 0.125 -> 0.13 and -0.125 -> -0.13. */
  round(digits = 2): Dec {
    if (this.s <= digits) return this;
    const p = pow(this.s - digits), q = (abs(this.v) * 2n + p) / (2n * p);
    return new Dec(this.v < 0n ? -q : q, digits);
  }
  /** Rounding as in the official rules (XPath): half goes up, -0.125 -> -0.12. */
  roundUp(digits = 2): Dec {
    if (this.s <= digits) return this;
    const p = pow(this.s - digits), n = this.v * 2n + p, d = 2n * p;
    let q = n / d; if (n < 0n && n % d !== 0n) q -= 1n;
    return new Dec(q, digits);
  }
  cmp(o: Dec): number { const s = Math.max(this.s, o.s), a = this.at(s), b = o.at(s); return a < b ? -1 : a > b ? 1 : 0; }
  eq(o: Dec): boolean { return this.cmp(o) === 0; }
  isZero(): boolean { return this.v === 0n; }
  /** At least `min` decimals; superfluous zeros beyond that are removed. */
  toString(min = 0): string {
    let v = abs(this.v).toString().padStart(this.s + 1, '0'), f = this.s ? v.slice(-this.s) : '';
    if (this.s) v = v.slice(0, -this.s);
    while (f.length > min && f.endsWith('0')) f = f.slice(0, -1);
    f = f.padEnd(min, '0');
    return (this.v < 0n ? '-' : '') + v + (f ? '.' + f : '');
  }
}
export const sum = (list: Dec[]): Dec => list.reduce((a, b) => a.add(b), Dec.ZERO);
