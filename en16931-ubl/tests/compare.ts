// node tests/compare.ts XML_FOLDER oracle.tsv      compares our rule numbers with those of the official rules
import { readFileSync } from 'node:fs';
import { validate } from '../src/validate.ts';
const [dir, tsv] = process.argv.slice(2) as [string, string], show = +(process.argv[4] ?? 25);
// Not implemented on purpose: hints about elements outside EN 16931, and the national rules of other countries
const left = /^(UBL-CR-(?!666|673)|UBL-DT-(08|09|1\d|2\d)$|BR-DEC-1[35]$|(NO|DK|IT|SE|GR|IS|NL|DE)-R-)/;
let xsdSame = 0, xsdAll = 0, same = 0, unreadable = 0, unreadableSeen = 0, n = 0; const wrong = new Map<string, string[]>(), seen = new Map<string, number>();
for (const line of readFileSync(tsv, 'utf8').trim().split('\n')) {
  const [file, cen, pep, xsd] = line.split('\t') as [string, string, string, string], xml = readFileSync(`${dir}/${file}`);
  const all = validate(xml, { profile: 'peppol' }).issues, ours = new Set(all.map(i => i.rule)); n++;
  const bad = xsd === 'bad', own = all.some(i => (i.rule.startsWith('LIB-') || (i.rule === 'BR-CL-03' && i.message.includes('missing'))) && i.severity === 'error');
  if (!/^(cen|pep|sk)-/.test(file)) { if (bad === own) xsdSame++; else wrong.set(bad ? '- XSD' : '+ XSD', [...(wrong.get(bad ? '- XSD' : '+ XSD') ?? []), file]); xsdAll++; }
  if (cen === '!ERROR' || pep === '!ERROR') { unreadable++; if ([...ours].some(r => r.startsWith('LIB-'))) unreadableSeen++; else wrong.set('!unreadable', [...(wrong.get('!unreadable') ?? []), file]); continue; }
  const theirs = new Set(`${cen},${pep}`.split(',').filter(r => r && !left.test(r)));
  theirs.forEach(r => seen.set(r, (seen.get(r) ?? 0) + 1));
  const diff = [...[...theirs].filter(r => !ours.has(r)).map(r => '- ' + r), ...[...ours].filter(r => !theirs.has(r) && !r.startsWith('LIB-')).map(r => '+ ' + r)];
  if (!diff.length) same++; for (const d of diff) wrong.set(d, [...(wrong.get(d) ?? []), file]);
}
console.log(`${same} of ${n - unreadable} documents give exactly the same rule numbers; ${seen.size} different rules were triggered`);
console.log(`${unreadable} documents stop the official tool because of unreadable values; ${unreadableSeen} of them are reported by us`);
console.log(`Structure and values: ${xsdSame} of ${xsdAll} whole invoices (examples and damaged copies) are judged like by the UBL 2.1 schema`);
[...wrong].sort((a, b) => b[1].length - a[1].length).slice(0, show).forEach(([d, f]) => console.log(d, f.length, f.slice(0, 3).join(' ')));
