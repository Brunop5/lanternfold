/* Ingredient parsing, scaling, merging, pantry, import and sharing. No DOM. Tested with Node.
 * Inside: mass in g, volume in ml, counts per unit word. Rounding happens only when a number is shown. */
(function (g) {
  'use strict';
  const EPS = 1e-6, strip = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const FR = { '½': 1 / 2, '⅓': 1 / 3, '⅔': 2 / 3, '¼': 1 / 4, '¾': 3 / 4, '⅕': 1 / 5, '⅖': 2 / 5, '⅗': 3 / 5, '⅘': 4 / 5, '⅙': 1 / 6, '⅚': 5 / 6, '⅛': 1 / 8, '⅜': 3 / 8, '⅝': 5 / 8, '⅞': 7 / 8 };
  /* unit words -> [canonical, kind, factor]; "us" / "uk" values depend on the recipe's cup setting */
  const U = {}; const def = (words, id, kind, f) => words.split('|').forEach(w => { U[w] = { id, kind, f }; });
  def('g|gr|gm|gms|gram|grams|gramme|grammes', 'g', 'm', 1); def('kg|kgs|kilo|kilos|kilogram|kilograms', 'kg', 'm', 1000); def('dag|dkg|deka', 'dag', 'm', 10); def('mg', 'mg', 'm', 0.001);
  def('oz|ounce|ounces', 'oz', 'm', 28.349523125); def('lb|lbs|pound|pounds', 'lb', 'm', 453.59237); def('stick|sticks', 'stick', 'm', 113.4);
  def('ml|mls|milliliter|milliliters|millilitre|millilitres', 'ml', 'v', 1); def('cl', 'cl', 'v', 10); def('dl', 'dl', 'v', 100); def('l|lt|ltr|liter|liters|litre|litres', 'l', 'v', 1000);
  def('tsp|tsps|teaspoon|teaspoons', 'tsp', 'v', 5); def('tbsp|tbsps|tbs|tbl|tablespoon|tablespoons', 'tbsp', 'v', 15); def('cup|cups', 'cup', 'v', { metric: 250, us: 236.5882365 });
  def('fl oz|floz|fluid ounce|fluid ounces', 'fl oz', 'v', { metric: 28.4130625, us: 29.5735296 }); def('pint|pints|pt', 'pint', 'v', { metric: 568.26125, us: 473.176473 }); def('quart|quarts|qt', 'quart', 'v', { metric: 1136.5225, us: 946.352946 });
  const CNT = { clove: 'cloves', tin: 'tins|can|cans', jar: 'jars', packet: 'packets|pack|packs|package|packages|pkg|sachet|sachets', bag: 'bags', bottle: 'bottles', bunch: 'bunches', handful: 'handfuls', pinch: 'pinches', dash: 'dashes', slice: 'slices', sprig: 'sprigs', stalk: 'stalks', head: 'heads', piece: 'pieces|pcs|pc', leaf: 'leaves', fillet: 'fillets', cube: 'cubes', loaf: 'loaves', knob: 'knobs', ear: 'ears', sheet: 'sheets', drop: 'drops', block: 'blocks', rasher: 'rashers', box: 'boxes', carton: 'cartons', tub: 'tubs' };
  for (const k in CNT) def(k + '|' + CNT[k], k, 'c', 1);
  const PLUR = {}; for (const k in CNT) PLUR[k] = CNT[k].split('|')[0]; PLUR.piece = 'pieces';
  const PACK = new Set(['tin', 'jar', 'packet', 'bag', 'bottle', 'block', 'box', 'carton', 'tub', 'loaf']);
  const uw = Object.keys(U).sort((a, b) => b.length - a.length).map(w => w.replace(/ /g, '\\.? ?')).join('|');
  const NUM = '(?:\\d+ \\d+\\/\\d+|\\d+\\/\\d+|\\d+(?:[.,]\\d+)?)', QTY = `${NUM}(?: ?(?:-|–|to) ?${NUM})?`;
  const num1 = s => { let m; s = s.trim(); if ((m = /^(\d+) (\d+)\/(\d+)$/.exec(s))) return +m[3] ? +m[1] + m[2] / m[3] : NaN; if ((m = /^(\d+)\/(\d+)$/.exec(s))) return +m[2] ? m[1] / m[2] : NaN; if (/^[1-9]\d{0,2},\d{3}$/.test(s)) return +s.replace(',', ''); return +s.replace(',', '.'); };
  const qty = s => { const p = s.split(/ ?(?:–|to|(?<=[\d ])-(?=[\d ])) ?/); const a = num1(p[0]), b = p[1] ? num1(p[1]) : null; return b !== null && b > a ? [a, b] : [a, a]; };
  const unitOf = w => { if (w === 'T') return U.tbsp; if (w === 't') return U.tsp; return U[w.toLowerCase().replace(/\./g, '').replace(/ +/g, ' ')] || U[w.toLowerCase().replace(/[. ]/g, '')] || null; };

  /* words that say how to prepare or choose an ingredient, not what to buy */
  const PREP = new RegExp('^(?:(?:very |freshly |finely |roughly |coarsely |thinly |thickly |lightly |well |loosely |firmly |heaped |heaping |level |rounded |scant |generous |about |approx\\.? |around )*(?:chopped|diced|sliced|minced|crushed|peeled|grated|shredded|beaten|melted|softened|packed|sifted|cubed|halved|quartered|trimmed|rinsed|drained|washed|torn|zested|cooked|uncooked|toasted|heaped|level|large|medium|medium-sized|small|big|extra-large|ripe|room-temperature|cold|warm|hot|boiling|lukewarm|chilled|optional)(?:,? |$))+', 'i');
  const KEEPWITHPACK = /^(chopped|diced|sliced|crushed|peeled|minced)/i;
  const SAMEAS = { 'green onion': 'spring onion', scallion: 'spring onion', 'salad onion': 'spring onion', cilantro: 'fresh coriander', 'coriander leaf': 'fresh coriander', eggplant: 'aubergine', zucchini: 'courgette', 'garbanzo bean': 'chickpea', garbanzo: 'chickpea', 'chick pea': 'chickpea', 'all purpose flour': 'plain flour', 'all-purpose flour': 'plain flour', 'powdered sugar': 'icing sugar', "confectioners' sugar": 'icing sugar', "confectioner's sugar": 'icing sugar', 'superfine sugar': 'caster sugar', yoghurt: 'yogurt', 'greek yoghurt': 'greek yogurt', 'plain yoghurt': 'plain yogurt', 'natural yoghurt': 'natural yogurt', 'natural yogurt': 'plain yogurt', 'beef mince': 'minced beef', 'ground beef': 'minced beef', 'ground black pepper': 'black pepper', chili: 'chilli', chile: 'chilli', 'chili powder': 'chilli powder', 'chili flake': 'chilli flake', 'red chili': 'red chilli', 'bicarbonate of soda': 'baking soda', 'soy sauces': 'soy sauce', arugula: 'rocket', 'rolled oat': 'oat', 'porridge oat': 'oat', 'corn starch': 'cornstarch', 'red bell pepper': 'red pepper', 'green bell pepper': 'green pepper', 'yellow bell pepper': 'yellow pepper', beet: 'beetroot', rutabaga: 'swede' };
  const IRR = { leaves: 'leaf', loaves: 'loaf', halves: 'half', knives: 'knife', chillies: 'chilli', chilies: 'chilli', chiles: 'chilli', chillis: 'chilli', chilis: 'chilli', chili: 'chili', oats: 'oat', molasses: 'molasses', couscous: 'couscous' };
  const sing = w => { if (IRR[w]) return IRR[w]; if (w.length < 4 || /(ss|us|is)$/.test(w) || !/s$/.test(w)) return w; if (/ies$/.test(w)) return w.length > 5 && !/(cook|brown|smooth|pie)/.test(w) ? w.slice(0, -3) + 'y' : w.slice(0, -1); if (/(oes|shes|ches|xes|sses|zzes)$/.test(w)) return w.slice(0, -2); return w.slice(0, -1); };
  function keyOf(name, aliases) {
    let k = strip(name).replace(/[’`]/g, "'").replace(/[^a-z0-9'&%+\u0400-\u04ff -]/g, ' ').replace(/\s+/g, ' ').trim(); const w = k.split(' '); k = w.map((x, i) => (i === w.length - 1 || /^(leaves|eggs|tomatoes|potatoes|onions)$/.test(x) ? sing(x) : x)).join(' ');
    k = SAMEAS[k] || k; for (let i = 0; aliases && aliases[k] && aliases[k] !== k && i < 10; i++) k = aliases[k]; return k;
  }

  /* One line -> { raw, name, note, amounts:[{kind,id,v,f,pack}], use } ; amounts empty = "some" */
  function parseLine(raw, cup) {
    cup = cup === 'us' ? 'us' : 'metric'; const orig = String(raw || '').replace(/\s+/g, ' ').trim();
    let s = orig.replace(/^[\s•●▪◦‣*·☐□✓–—-]+(?=\S)/, '').replace(/⁄/g, '/').replace(/(\d)\s*([½⅓⅔¼¾⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞])/g, '$1 $2').replace(/[½⅓⅔¼¾⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞]/g, c => ({ '½': '1/2', '⅓': '1/3', '⅔': '2/3', '¼': '1/4', '¾': '3/4', '⅕': '1/5', '⅖': '2/5', '⅗': '3/5', '⅘': '4/5', '⅙': '1/6', '⅚': '5/6', '⅛': '1/8', '⅜': '3/8', '⅝': '5/8', '⅞': '7/8' }[c])).replace(/[×✕]/g, 'x');
    s = s.replace(/^(about|approx\.?|approximately|around|ca\.?|roughly|up to|at least) (?=\d)/i, '').replace(/^(?:an?|one) (?=(?:good |large |small |generous |big )?(?:handful|pinch|bunch|dash|knob|tin|can|jar|slice|sprig|clove|cup|packet|pack|head|few|splash|drizzle|piece|stick|bag|loaf|dozen|half)\b)/i, '1 ').replace(/^half (?:an? )?(?=\S)/i, '1/2 ').replace(/^1 (?:good |large |small |generous |big )(?=(?:handful|pinch|bunch|knob|tin|can|jar|head|slice|clove)\b)/i, '1 ');
    /* "one 28-ounce can", "handful of basil", "2 heaped tsp cumin", "500g/1lb 2oz beef" (the first amount counts) */
    s = s.replace(/^(?:one|an?) (?=\d)/i, '1 ').replace(/^(?=(?:(?:good|large|small|generous|big) )?(?:handful|pinch|bunch|dash|knob|sprig|splash|drizzle)s? (?:of )?\p{L})(?:(?:good|large|small|generous|big) )?/iu, '1 ');
    s = s.replace(new RegExp(`^(${QTY}) (?:very )?(?:heaped|heaping|level|rounded|scant|generous|packed)[ -](?=(?:${uw}|T|t)\\b)`, 'i'), '$1 ');
    s = s.replace(/^(\d+(?:[.,]\d+)? ?(?:kg|g|ml|cl|l|oz|lb)) ?\/ ?(?:\d+ )?\d+(?:[.,\/]\d+)? ?(?:kg|g|ml|cl|l|fl\.? ?oz|oz|lbs?|cups?|pints?|in)\b\.?(?: ?\d+(?:[.,\/]\d+)? ?(?:fl\.? ?oz|oz)\b\.?)? /i, '$1 ');
    s = s.replace(/^(two|three|four|five|six|eight|ten|twelve) (?=\S)/i, (m, w) => ({ two: 2, three: 3, four: 4, five: 5, six: 6, eight: 8, ten: 10, twelve: 12 }[w.toLowerCase()]) + ' ').replace(/^(?:(\d+|a|1\/2) )?dozen /i, (m, n) => (n === '1/2' ? 6 : 12 * (+n || 1)) + ' ');
    const out = { raw: orig, name: '', note: '', amounts: [], use: '' }, notes = [];
    let m;
    if ((m = /^(?:the )?(?:(?:finely |freshly )?(?:grated |squeezed )?)(juice|zest|rind)(?: and (juice|zest|rind))? (?:of|from) (.+)$/i.exec(s))) { out.use = m[2] ? 'both' : m[1].toLowerCase() === 'juice' ? 'juice' : 'zest'; notes.push(m[1].toLowerCase() + (m[2] ? ' and ' + m[2].toLowerCase() : '')); s = m[3].replace(/^(an?|one) /i, '1 ').replace(/^half (an? )?/i, '1/2 '); }
    if ((m = new RegExp(`^(?:(\\d+) )?(\\d+(?:[.,]\\d+)?(?: ?[-–] ?\\d+)?)[ -]?(inch|inches|in|cm|")[ -](piece|pieces|knob|chunk|stick|length)s?(?: of)? (.+)$`, 'i').exec(s))) { out.amounts.push({ kind: 'c', id: 'piece', v: +m[1] || 1 }); notes.push(`${m[2]} ${m[3]}`); s = m[5]; }
    else {
      const add = (q, u, pack) => { const [lo, hi] = qty(q); if (!isFinite(hi)) return false; const f = u ? (typeof u.f === 'object' ? u.f[cup] : u.f) : 1; const a = { kind: u ? u.kind : 'c', id: u ? u.id : '', v: hi * f }; if (lo !== hi) a.lo = lo * f; if (pack) a.pack = pack; out.amounts.push(a); return true; };
      const packOf = (q, w) => { const u = unitOf(w), [, v] = qty(q); return { kind: u.kind, v: v * (typeof u.f === 'object' ? u.f[cup] : u.f) }; };
      const PK = '(tins?|cans?|jars?|packets?|packs?|packages?|pkg|sachets?|bags?|bottles?|blocks?|box(?:es)?|cartons?|tubs?|loaf|loaves|fillets?|pieces?)', MU = '(kg|g|ml|cl|l|oz|ounces?|lb|pounds?|fl oz|grams?)';
      if ((m = new RegExp(`^(${NUM}) ?x ?(${NUM}) ?${MU}\\b\\.?[ -]?(?:${PK}\\b)?(?: of)? ?(.*)$`, 'i').exec(s))) { if (m[4]) { add(m[1], unitOf(m[4]), packOf(m[2], m[3])); } else { const p = packOf(m[2], m[3]); out.amounts.push({ kind: p.kind, id: p.kind === 'm' ? 'g' : 'ml', v: p.v * num1(m[1]) }); } s = m[5]; }
      else if ((m = new RegExp(`^(${NUM}) (?:\\(?(?:about )?(${NUM})[ -]?${MU}\\.?(?: ?/ ?[^)]*)?\\)?)[ -]?${PK}\\b(?: of)? ?(.*)$`, 'i').exec(s)) || (m = new RegExp(`^(${NUM}) ${PK} \\((?:about )?(${NUM})[ -]?${MU}\\.?(?: ?/ ?[^)]*)?(?: each)?\\)(?: of)? ?(.*)$`, 'i').exec(s))) { const first = !unitOf(m[2]) ; const [q, w, pk] = first ? [m[2], m[3], m[4]] : [m[3], m[4], m[2]]; add(m[1], unitOf(pk), packOf(q, w)); s = m[5]; }
      else if ((m = new RegExp(`^(${NUM})[ -]?${MU}[ -]${PK}\\b(?: of)? ?(.+)$`, 'i').exec(s))) { add('1', unitOf(m[3]), packOf(m[1], m[2])); s = m[4]; }
      else if ((m = new RegExp(`^(${QTY})(?: ?(${uw})\\b\\.?| ([Tt])(?= ))?(?: of (?:the )?| |$|(?=,|\\())(.*)$`, 'i').exec(s)) || (m = new RegExp(`^(${QTY})()()(?=\\p{L})(.*)$`, 'iu').exec(s))) {
        let u = m[2] ? unitOf(m[2]) : m[3] ? unitOf(m[3]) : null, rest = m[4];
        if (m[2] === 'T' || m[2] === 't') u = unitOf(m[2]);
        if (u && u.kind === 'c' && !rest.trim()) { rest = m[2]; u = null; }
        if (add(m[1], u)) {
          s = rest; let k;
          while (u && (k = new RegExp(`^(?:(?:\\+|plus|and|&) )?(${QTY}) ?(${uw})\\b\\.?(?: of)? (.+)$`, 'i').exec(s)) && unitOf(k[2]) && unitOf(k[2]).kind === u.kind && u.kind !== 'c') { add(k[1], unitOf(k[2])); s = k[3]; }
        }
      } else if ((m = new RegExp(`^(\\D+?)[ :–-]+(${QTY}) ?(${uw})?\\.?$`, 'i').exec(s)) && !/\b(no|type|grade|size|step)$/i.test(m[1])) { add(m[2], m[3] ? unitOf(m[3]) : null); s = m[1]; }
    }
    if (out.amounts.length > 1 && out.amounts.every(a => a.kind === out.amounts[0].kind)) out.amounts = [{ kind: out.amounts[0].kind, id: out.amounts[0].id, v: out.amounts.reduce((a, b) => a + b.v, 0) }];
    /* rest: name, note */
    s = s.replace(/\(([^()]*)\)/g, (x, n) => { notes.push(n.trim()); return ' '; }).replace(/\s+/g, ' ').trim();
    const c = s.search(/, | – | — | - |;/); if (c > 0) { notes.push(s.slice(c).replace(/^[\s,;–—-]+/, '')); s = s.slice(0, c); }
    s = s.replace(/^of /i, '').replace(/[\s,.;:]+$/, ''); if ((m = /\s+(to taste|as needed|for (?:serving|garnish|frying|greasing|dusting|the .*|sprinkling)|to serve|to garnish|if needed|\(?optional\)?)$/i.exec(s))) { notes.push(m[1]); s = s.slice(0, m.index); }
    const pk = out.amounts[0] && PACK.has(out.amounts[0].id); let p; if ((p = PREP.exec(s)) && p[0].length < s.length && !(pk && KEEPWITHPACK.test(p[0])) && !/^(hot sauce|cold cuts|hot dog|small pasta|medium curry|warm water)/i.test(s)) { notes.unshift(p[0].replace(/[, ]+$/, '')); s = s.slice(p[0].length); }
    if ((m = /^(.*garlic) cloves?$/i.exec(s)) && out.amounts[0] && out.amounts[0].id === '') { out.amounts[0].id = 'clove'; s = m[1]; }
    if ((m = /^celery (?:stalk|stick|rib)s?$/i.exec(s)) && out.amounts[0] && out.amounts[0].id === '') { out.amounts[0].id = 'stalk'; s = 'celery'; }
    if (out.amounts[0] && out.amounts[0].id === 'stick' && !/butter|margarine/i.test(s)) out.amounts = [{ kind: 'c', id: 'stalk', v: out.amounts[0].v / U.stick.f }];
    if ((m = /^(lemon|lime|orange)s? (juice|zest)$/i.exec(s)) && out.amounts[0] && out.amounts[0].id === '' && out.amounts[0].kind === 'c') { out.use = m[2].toLowerCase(); notes.push(m[2]); s = m[1]; }
    if (!out.use && out.amounts[0] && out.amounts[0].kind === 'c' && out.amounts[0].id === '' && /^(lemon|lime|orange)s?$/i.test(s)) { const n = notes.join(' ').toLowerCase(), j = /juice/.test(n), z = /zest|rind/.test(n); if (j || z) out.use = j && z ? 'both' : j ? 'juice' : 'zest'; }
    out.name = s.trim() || orig; if (!s.trim()) out.amounts = []; out.note = notes.filter(Boolean).join(', ');
    return out;
  }
  function parseList(text, cup) {
    return String(text || '').split(/\r?\n/).map(l => l.trim()).filter(l => /[\p{L}]/u.test(l) && !/^[^\d]{1,60}:$/.test(l) && !/^#+ /.test(l) && !/^(ingredients|for the [\w ]+)$/i.test(l)).flatMap(l => { const m = /^(?:(?:sea |kosher )?salt) (?:and|&) (?:(?:freshly )?(?:ground )?(?:black )?)pepper\b(.*)$/i.exec(l); return m ? [parseLine('salt' + m[1], cup), parseLine('black pepper' + m[1], cup)] : [parseLine(l, cup)]; });
  }

  /* ---------- merging ---------- */
  /* g per ml, rounded kitchen values; only used when one item appears both by weight and by volume. Results are marked as approximate. */
  const DENS = { water: 1, milk: 1.03, 'plain flour': 0.53, flour: 0.53, 'whole wheat flour': 0.55, 'wholemeal flour': 0.55, 'self raising flour': 0.53, sugar: 0.85, 'caster sugar': 0.85, 'granulated sugar': 0.85, 'white sugar': 0.85, 'brown sugar': 0.85, 'icing sugar': 0.5, butter: 0.95, 'unsalted butter': 0.95, honey: 1.42, 'maple syrup': 1.32, oil: 0.92, 'olive oil': 0.92, 'sunflower oil': 0.92, 'vegetable oil': 0.92, 'rapeseed oil': 0.92, rice: 0.85, 'basmati rice': 0.85, 'long grain rice': 0.85, oat: 0.4, yogurt: 1.03, 'plain yogurt': 1.03, 'greek yogurt': 1.05, cream: 1, 'double cream': 1, 'heavy cream': 1, 'sour cream': 1.02, 'cocoa powder': 0.45, salt: 1.2, 'tomato paste': 1.1, 'peanut butter': 1.05, 'red lentil': 0.85, lentil: 0.85, 'vegetable stock': 1, 'chicken stock': 1, 'coconut milk': 1 };
  const cid = a => (a.kind === 'c' ? 'c:' + a.id + (a.pack ? `:${a.pack.kind}${Math.round(a.pack.v)}` : '') : a.kind);
  function emptyItem(key, name) { return { key, name, names: {}, m: 0, v: 0, spoon: true, c: {}, some: false, from: [] }; }
  function put(it, a, f) {
    if (a.kind === 'm') it.m += a.v * f; else if (a.kind === 'v') { it.v += a.v * f; if (!['tsp', 'tbsp'].includes(a.id)) it.spoon = false; } else { const k = cid(a); (it.c[k] = it.c[k] || { id: a.id, pack: a.pack, n: 0 }).n += a.v * f; }
  }
  /* uses: [{ ingredients:[parsed], factor, title }] -> items sorted by name */
  function merge(uses, opt) {
    opt = opt || {}; const M = new Map();
    uses.forEach(u => {
      const citrus = {};
      u.ingredients.forEach(i => {
        const k = keyOf(i.name, opt.aliases); if (!k || /^(tap |cold |warm |hot |boiling |lukewarm )?water$/.test(k)) return;
        let it = M.get(k); if (!it) M.set(k, (it = emptyItem(k, i.name))); it.names[i.name] = (it.names[i.name] || 0) + 1;
        it.from.push({ title: u.title || '', raw: i.raw, factor: u.factor });
        if (!i.amounts.length) { it.some = true; return; }
        /* juice of 1 lemon + zest of 1 lemon in the same recipe = one lemon */
        if (i.use) { const n = i.amounts[0].v * u.factor, c = (citrus[k] = citrus[k] || { juice: 0, zest: 0, done: 0 }); if (i.use !== 'zest') c.juice += n; if (i.use !== 'juice') c.zest += n; const need = Math.max(c.juice, c.zest); put(it, i.amounts[0], (need - c.done) / i.amounts[0].v); c.done = need; return; }
        i.amounts.forEach(a => put(it, a, u.factor));
      });
    });
    const out = [...M.values()];
    out.forEach(it => { const n = Object.entries(it.names).sort((a, b) => b[1] - a[1] || a[0].length - b[0].length || a[0].localeCompare(b[0]))[0][0]; it.name = n.charAt(0).toUpperCase() + n.slice(1); unify(it); });
    return out.sort((a, b) => a.name.localeCompare(b.name));
  }
  function unify(it) { const d = DENS[it.key]; if (d && it.m > EPS && it.v > EPS) { it.m += it.v * d; it.v = 0; it.approx = true; } return it; }
  const hasAmount = it => it.m > EPS || it.v > EPS || Object.values(it.c).some(c => c.n > EPS);

  /* pantry: [{text}] parsed like ingredients; without an amount = always at home */
  function subtract(items, pantry, opt) {
    opt = opt || {}; const P = new Map(); pantry.forEach(p => { const i = typeof p === 'string' ? parseLine(p, opt.cup) : p, k = keyOf(i.name, opt.aliases); let h = P.get(k); if (!h) P.set(k, (h = Object.assign(emptyItem(k, i.name), { always: false }))); if (!i.amounts.length) h.always = true; else i.amounts.forEach(a => put(h, a, 1)); });
    const buy = [], home = [];
    items.forEach(src => {
      const h = P.get(src.key); if (!h) { buy.push(src); return; }
      const it = Object.assign({}, src, { c: {} }); for (const k in src.c) it.c[k] = Object.assign({}, src.c[k]);
      if (h.always) { home.push(it); return; }
      const d = DENS[it.key]; let hm = h.m, hv = h.v, used = false;
      const take = (need, have) => { const t = Math.min(need, have); if (t > EPS) used = true; return t; };
      let t = take(it.m, hm); it.m -= t; hm -= t; t = take(it.v, hv); it.v -= t; hv -= t;
      if (d) { t = take(it.m, hv * d); it.m -= t; if (t > EPS) it.approx = true; t = take(it.v * d, hm); it.v -= t / d; if (t > EPS) it.approx = true; }
      for (const k in it.c) if (h.c[k]) { t = take(it.c[k].n, h.c[k].n); it.c[k].n -= t; }
      const rest = hasAmount(it); if (!rest && hasAmount(src)) { home.push(src); return; } if (!hasAmount(src)) { home.push(src); return; }
      it.home = amount(h, opt); it.homeUsed = used; it.some = false; buy.push(it);
    });
    return { buy, home };
  }

  /* ---------- showing numbers ---------- */
  const trim = (n, d) => String(+n.toFixed(d));
  function frac(n) { /* friendly fraction for kitchen use; error under 4 % or 0.03 */
    const w = Math.floor(n + EPS), r = n - w; if (r < 0.03) return w ? String(w) : trim(n, 2); if (r > 0.97) return String(w + 1); let b = null; for (const [s, v] of [['¼', 1 / 4], ['⅓', 1 / 3], ['½', 1 / 2], ['⅔', 2 / 3], ['¾', 3 / 4], ['⅛', 1 / 8]]) { const e = Math.abs(r - v); if (!b || e < b[1]) b = [s, e]; } return b[1] < Math.max(0.03, 0.04 * n) && b[1] < 0.09 ? (w ? w + ' ' : '') + b[0] : trim(n, n < 10 ? 1 : 0); }
  const gRound = (n, up) => { const st = n < 10 ? 0.5 : n < 50 ? 1 : n < 1000 ? 5 : 10; return (up ? Math.ceil(n / st - 1e-4) : Math.round(n / st)) * st; };
  function mass(n, us, up) { if (us) { const oz = n / 28.349523125; if (oz < 16 - 1e-6) return trim(up ? Math.ceil(oz * 4 - 1e-3) / 4 : oz, oz < 10 ? 2 : 1) + ' oz'; const lb = n / 453.59237; return trim(up ? Math.ceil(lb * 20 - 1e-3) / 20 : lb, 2) + ' lb'; } const r = gRound(n, up); return r >= 1000 ? trim(r / 1000, 2) + ' kg' : trim(r, 1) + ' g'; }
  function spoons(n) { const t = n / 5; if (t < 3 - EPS) return frac(t) + ' tsp'; const T = Math.floor(n / 15 + 1e-4), r = (n - T * 15) / 5; return r < 0.12 ? T + ' tbsp' : r > 2.88 ? T + 1 + ' tbsp' : Math.abs(r - 1.5) < 0.01 ? T + ' ½ tbsp' : `${T} tbsp + ${frac(r)} tsp`; }
  function vol(n, us, up, spoon) { if (spoon && n <= 60 + EPS) return spoons(n); if (us) { if (n < 59) return spoons(n); const c = n / 236.5882365; return c >= 16 ? trim(up ? Math.ceil(c / 4 * 4 - 1e-3) / 4 : c / 4, 2) + ' quarts' : frac(up ? Math.ceil(c * 4 - 1e-3) / 4 : c) + (c > 1 + EPS ? ' cups' : ' cup'); } const r = gRound(n, up); return r >= 1000 ? trim(r / 1000, 2) + ' l' : trim(r, 1) + ' ml'; }
  function count(c, us, up) { const n = up ? Math.ceil(c.n - 1e-4) : c.n, s = up ? String(n) : frac(n), many = n > 1 + EPS; if (c.pack) return `${s} × ${c.pack.kind === 'm' ? mass(c.pack.v, us) : vol(c.pack.v, us)} ${many ? PLUR[c.id] || c.id : c.id || 'pack'}`; return c.id ? `${s} ${many ? PLUR[c.id] || c.id : c.id}` : s; }
  /* amount as text; up = round up (shopping), otherwise nearest (cooking) */
  function amount(it, opt) { opt = opt || {}; const us = opt.units === 'us', up = !!opt.up, p = []; Object.values(it.c).filter(c => c.n > EPS).sort((a, b) => (a.id > b.id ? 1 : -1)).forEach(c => p.push(count(c, us, up))); if (it.m > EPS) p.push(mass(it.m, us, up)); if (it.v > EPS) p.push(vol(it.v, us, up, it.spoon)); return (it.approx && p.length ? '≈ ' : '') + p.join(' + ') + (it.some && p.length ? ' + a little' : ''); }
  function scaled(i, factor, opt) { if (!i.amounts.length) return i.raw; const f = a => { if (a.kind === 'm') return mass(a.v * factor, opt.units === 'us'); if (a.kind === 'c') return count({ id: a.id, pack: a.pack, n: a.v * factor }, opt.units === 'us'); const v = a.v * factor; return vol(v, opt.units === 'us', false, a.id === 'tsp' || a.id === 'tbsp'); }; const t = i.amounts.map(a => (a.lo ? f(Object.assign({}, a, { v: a.lo })).replace(/ \D+$/, '') + '–' : '') + f(a)).join(' + '); return `${t} ${i.name}${i.note ? `, ${i.note}` : ''}`; }

  /* ---------- aisles ---------- */
  const AISLES = ['Fruit and vegetables', 'Bread', 'Meat and fish', 'Dairy and eggs', 'Frozen', 'Tins, pasta and rice', 'Baking', 'Oils, sauces and spices', 'Drinks', 'Other'];
  const AW = [[4, 'frozen|ice cream'], [5, 'tinned|canned|passata|tomato paste|tomato puree|chopped tomato|coconut milk|stock|broth|pasta|spaghetti|penne|macaroni|noodle|lasagne|rice|couscous|bulgur|quinoa|lentil|chickpea|kidney bean|white bean|black bean|butter bean|cannellini|dried bean|split pea|oat|cereal|muesli|olives?$|sweetcorn|pearl barley|polenta'], [6, 'flour|sugar|baking|yeast|cocoa|chocolate|vanilla|cornstarch|raisin|almond|walnut|hazelnut|cashew|pecan|peanut$|nuts?$|seed|dried apricot|desiccated|breadcrumb|jam|honey|syrup|gelatin'], [7, 'oil|vinegar|soy sauce|sauce|mustard|ketchup|mayonnaise|salt|black pepper|white pepper|paprika|cumin|curry|turmeric|cinnamon|nutmeg|oregano|dried|ground|bay leaf|chilli powder|chilli flake|spice|peanut butter|tahini|stock cube|caraway|marjoram|garam'], [2, 'chicken|beef|pork|lamb|turkey|duck|mince|steak|bacon|ham|sausage|salami|chorizo|fish|salmon|tuna|cod|trout|prawn|shrimp|anchov|sardine|mackerel'], [3, 'milk|butter|cheese|cheddar|parmesan|mozzarella|feta|ricotta|cream|yogurt|quark|curd|egg|creme fraiche|halloumi|tofu'], [1, 'bread|baguette|bun|roll|tortilla|pitta|pita|toast|croissant|naan|wrap'], [8, 'juice|wine|beer|coffee|tea$|sparkling water|lemonade|cider'], [0, 'potato|tomato|onion|garlic|carrot|celery|pepper|courgette|aubergine|cucumber|lettuce|salad|spinach|kale|cabbage|broccoli|cauliflower|leek|mushroom|pea$|bean|corn|pumpkin|squash|beetroot|radish|ginger|chilli|lemon|lime|orange|apple|pear|banana|berr|grape|plum|peach|mango|avocado|melon|herb|parsley|basil|coriander|dill|mint|chive|thyme|rosemary|sage|asparagus|fennel|turnip|parsnip|swede|rocket|fruit|vegetable']].map(([i, r]) => [i, new RegExp(r.split('|').map(x => (/\$$/.test(x) ? `\\b${x}` : `\\b${x}`)).join('|'))]);
  const aisleOf = (key, own) => { if (own && own[key] != null) return own[key]; if (/^(eggplant|eggshell)/.test(key)) return 0; if (/^tomato$|^(spring|red) onion|butternut|sweet potato|green bean|sugar snap|coconut$|(red|green|yellow) pepper/.test(key)) return 0; if (/^tuna$|^sardine$/.test(key)) return 5; if (/^(caraway|cumin|coriander|fennel|mustard|celery|nigella) seed$/.test(key)) return 7; for (const [i, r] of AW) if (r.test(key)) return i; return 9; };

  /* ---------- recipe import ---------- */
  const txt = s => String(s == null ? '' : s).replace(/<br\s*\/?>|<\/(p|li|div|h\d|tr)>/gi, '\n').replace(/<[^>]*>/g, '').replace(/&nbsp;|&#160;/g, ' ').replace(/&#(\d+);/g, (m, d) => (d < 0x110000 ? String.fromCodePoint(+d) : '')).replace(/&#x([\da-f]{1,6});/gi, (m, d) => (parseInt(d, 16) < 0x110000 ? String.fromCodePoint(parseInt(d, 16)) : '')).replace(/&frac12;/g, '½').replace(/&frac14;/g, '¼').replace(/&frac34;/g, '¾').replace(/&deg;/g, '°').replace(/&quot;/g, '"').replace(/&(?:apos|rsquo|lsquo);/g, "'").replace(/&[rl]dquo;/g, '"').replace(/&ndash;/g, '–').replace(/&mdash;/g, '—').replace(/&times;/g, '×').replace(/&eacute;/g, 'é').replace(/&egrave;/g, 'è').replace(/&ntilde;/g, 'ñ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/[ \t]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  function importText(input) {
    const s = String(input || ''); let r = null;
    for (const m of s.matchAll(/<script[^>]*type\s*=\s*["']?application\/ld\+json["']?[^>]*>([^]*?)<\/script>/gi)) { try { const f = o => { if (!o || typeof o !== 'object') return null; if (Array.isArray(o)) { for (const x of o) { const y = f(x); if (y) return y; } return null; } if ([].concat(o['@type'] || []).includes('Recipe')) return o; return f(o['@graph']) || f(o.mainEntity); }; r = r || f(JSON.parse(m[1].trim().replace(/^<!--|-->$/g, ''))); } catch (e) { /* other script */ } }
    if (!r && /^\s*[[{]/.test(s) && /"Recipe"/.test(s)) return importText(`<script type="application/ld+json">${s}</script>`);
    if (r) { const st = o => (typeof o === 'string' ? txt(o).split(/\n+/) : Array.isArray(o) ? o.flatMap(st) : o && o.itemListElement ? st(o.itemListElement) : o && (o.text || o.name) ? [txt(o.text || o.name)] : []); const y = [].concat(r.recipeYield || []).map(String).map(x => /\d+/.exec(x)).find(Boolean); return { title: txt(r.name).slice(0, 120), servings: y ? clampS(+y[0]) : 4, ingredients: [].concat(r.recipeIngredient || r.ingredients || []).map(txt).filter(Boolean).join('\n'), steps: st(r.recipeInstructions).filter(Boolean).join('\n'), source: 'structured' }; }
    const plain = /<(li|p|div|h\d|body|ul)\b/i.test(s) ? txt(s.replace(/<(script|style|nav|footer)\b[^]*?<\/\1>/gi, '')) : txt(s.replace(/</g, '&lt;')); const L = plain.split('\n').map(x => x.trim()).filter(Boolean);
    const IH = /^(ingredients?|you will need|what you need|shopping list|ingrediencie|suroviny)\b.{0,25}$/i, SH = /^(method|directions?|instructions?|preparation|steps?|how to make( it)?|how to cook|procedure|postup|príprava)\b.{0,20}$/i, END = /^(nutrition|notes?|tips?|comments?|reviews?|related|you (may|might) also like|share|print|rate this|did you make|equipment|video|more recipes|jump to|leave a)\b/i, SV = /\b(?:serves|servings?|makes|yields?|portions?|porcie|porcií)\b:? ?(?:about )?(\d+)|(\d+) (?:servings|portions|people|porcie|porcií)\b/i;
    const i0 = L.findIndex(l => IH.test(l)), s0 = L.findIndex((l, k) => k > i0 && SH.test(l)), sv = L.map(l => SV.exec(l)).find(Boolean); let ing, steps, title;
    if (i0 >= 0) { let e = s0 >= 0 ? s0 : L.length; const x = L.findIndex((l, k) => k > i0 && k < e && END.test(l)); if (x >= 0) e = x; ing = L.slice(i0 + 1, e); title = L.slice(0, i0).find(l => l.length < 90 && !SV.test(l) && !/^(home|recipes?|menu|search|log ?in|skip to|jump to|print|share|by )\b/i.test(l)) || ''; if (s0 >= 0) { let z = L.findIndex((l, k) => k > s0 && END.test(l)); steps = L.slice(s0 + 1, z < 0 ? L.length : z); } else steps = []; }
    else { const isI = l => l.length < 90 && !/[.!]$/.test(l) && (/^[\d½⅓⅔¼¾⅛•*-]/.test(l) || parseLine(l).amounts.length > 0) && !/^\d+[.)] /.test(l) && !SV.test(l); const k = L.findIndex(isI); title = k > 0 ? L[0] : ''; let e = k; while (e >= 0 && e < L.length && (isI(L[e]) || (L[e].length < 40 && !/[.!:]$/.test(L[e]) && !SV.test(L[e])))) e++; ing = k < 0 ? [] : L.slice(k, e); steps = k < 0 ? L.slice(title ? 1 : 0) : L.slice(e); steps = steps.filter(l => !SH.test(l) && !(sv && SV.test(l) && l.length < 30)); }
    ing = ing.filter(l => !SV.test(l) || /^\d.*\b(g|ml|cup|tbsp|tsp)/.test(l)).filter(l => !/^(units|scale|metric|us|1x|2x|3x|cups?|deselect all|select all|add to|copy)\b.{0,14}$/i.test(l));
    return { title: title.slice(0, 120), servings: sv ? clampS(+(sv[1] || sv[2])) : 4, ingredients: ing.join('\n'), steps: steps.map(l => l.replace(/^(?:step )?\d+[.):]? +(?=\p{L})/iu, '')).join('\n'), source: 'text' };
  }
  const clampS = n => Math.min(100, Math.max(1, Math.round(n) || 1));

  /* ---------- sharing ---------- */
  const str = (v, n) => String(v == null ? '' : v).slice(0, n);
  function cleanRecipe(r) { if (!r || typeof r !== 'object' || !str(r.title, 1).trim()) return null; return { id: str(r.id, 40).replace(/[^\w-]/g, '') || uid(), title: str(r.title, 120), servings: clampS(+r.servings), cup: r.cup === 'us' ? 'us' : 'metric', ingredients: str(r.ingredients, 8000), steps: str(r.steps, 20000) }; }
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  function readShare(o) { if (!o || o.app !== 'meal-planner' || !Array.isArray(o.recipes)) throw Error('This is not a file from this app.'); const recipes = o.recipes.slice(0, 1000).map(cleanRecipe).filter(Boolean), ids = new Set(recipes.map(r => r.id)), plan = {}; if (o.plan && typeof o.plan === 'object') for (const d of Object.keys(o.plan).slice(0, 1000)) if (/^\d{4}-\d\d-\d\d$/.test(d) && Array.isArray(o.plan[d])) plan[d] = o.plan[d].slice(0, 20).filter(x => x && ids.has(x.r)).map(x => ({ r: x.r, s: clampS(+x.s), m: Math.min(3, Math.max(0, x.m | 0)) })); return { recipes, plan, pantry: Array.isArray(o.pantry) ? o.pantry.slice(0, 500).map(x => str(x, 120)).filter(Boolean) : null }; }
  const pipe = async (u, S, limit) => { const rd = new Blob([u]).stream().pipeThrough(S).getReader(), a = []; let n = 0; for (;;) { const { done, value } = await rd.read(); if (done) break; n += value.length; if (limit && n > limit) throw Error('The link is too large.'); a.push(value); } const r = new Uint8Array(n); let p = 0; a.forEach(x => { r.set(x, p); p += x.length; }); return r; };
  async function toLink(o) { const u = await pipe(new TextEncoder().encode(JSON.stringify(o)), new CompressionStream('deflate-raw')); let s = ''; u.forEach(b => { s += String.fromCharCode(b); }); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
  async function fromLink(s) { const b = atob(s.replace(/-/g, '+').replace(/_/g, '/')); return JSON.parse(new TextDecoder().decode(await pipe(Uint8Array.from(b, c => c.charCodeAt(0)), new DecompressionStream('deflate-raw'), 5e6))); }

  const api = { parseLine, parseList, keyOf, merge, subtract, amount, scaled, aisleOf, AISLES, importText, readShare, cleanRecipe, toLink, fromLink, uid, clampS, hasAmount };
  g.core = api; if (typeof module !== 'undefined') module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
