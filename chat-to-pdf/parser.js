/* Reads WhatsApp "export chat" text files. No dependencies. Works in browsers and in Node. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ChatParser = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var MARKS = /[\u200b\u200e\u200f\u061c\u202a-\u202e\u2066-\u2069\ufeff]/g;
  var DIGIT_ZEROS = [0x0660, 0x06f0, 0x0966, 0x09e6, 0xff10];

  function asciiDigits(s) {
    return s.replace(/[\u0660-\u0669\u06f0-\u06f9\u0966-\u096f\u09e6-\u09ef\uff10-\uff19]/g, function (c) {
      var n = c.charCodeAt(0);
      for (var i = 0; i < DIGIT_ZEROS.length; i++) if (n >= DIGIT_ZEROS[i] && n < DIGIT_ZEROS[i] + 10) return String(n - DIGIT_ZEROS[i]);
      return c;
    });
  }
  // Same length is not needed: we return the rest of the line from the ORIGINAL text.
  function headView(line) {
    return asciiDigits(line).replace(/[\u00a0\u202f\u2009]/g, ' ').replace(/\u060c/g, ',');
  }

  var M = '[\\u200b\\u200e\\u200f\\u061c\\u202a-\\u202e\\u2066-\\u2069\\ufeff]*';
  var DATE = '(\\d{1,4})' + M + '\\s?([./-])' + M + '\\s?(\\d{1,2})' + M + '\\s?[./-]' + M + '\\s?(\\d{1,4})' + M + '\\.?';
  var TIME = '(\\d{1,2})(?:[:.]|\\s?h\\s?)(\\d{2})(?:[:.](\\d{2}))?';
  var BRACKET = new RegExp('^' + M + '\\[' + M + DATE + M + '([^\\d\\]\\n]{0,16}?)' + TIME + '([^\\d\\]\\n]{0,16})\\]' + M + ' ?');
  var DASH = new RegExp('^' + M + DATE + M + '([^\\d\\n]{0,16}?)' + TIME + '([^\\d\\n]{0,16}?)' + M + ' [-\u2013] ');

  // Time first: Vietnamese Android exports, and text copied out of WhatsApp Web: [14:05, 25/12/2025] Name: text
  var FLIP = TIME + '([^\\d\\]\\n]{0,16}?),? ?' + DATE;
  var BRACKET_T = new RegExp('^' + M + '\\[' + M + FLIP + M + '\\]' + M + ' ?');
  var DASH_T = new RegExp('^' + M + FLIP + M + ' [-\u2013] ');
  function flipped(m) { return m && [m[0], m[5], m[6], m[7], m[8], '', m[1], m[2], m[3], m[4]]; }

  // Day-half words. Compared after removing dots and spaces, in lower case.
  var AM = ['am', 'a', 'vorm', 'dop', 'dopoludnia', 'de', '\u03c0\u03bc', '\u00f6\u00f6', 'sa', 'pg', 'fm', 'ap', 'vm', '\u0635', '\u0642\u0638', '\u0642\u0628\u0644\u0627\u0644\u0638\u0647\u0631', 'pd', '\u4e0a\u5348', '\u5348\u524d', '\uc624\uc804', '\u51cc\u6668', '\u65e9\u4e0a', '\u6e05\u6668', '\u092a\u0942\u0930\u094d\u0935\u093e\u0939\u094d\u0928', '\u0434\u043f', 'priešpiet'];
  var PM = ['pm', 'p', 'nachm', 'odp', 'popoludn\u00ed', 'du', '\u03bc\u03bc', '\u00f6s', 'ch', 'ptg', 'em', 'ip', 'nm', '\u0645', '\u0628\u0638', '\u0628\u0639\u062f\u0627\u0644\u0638\u0647\u0631', 'md', '\u4e0b\u5348', '\u5348\u5f8c', '\uc624\ud6c4', '\u665a\u4e0a', '\u4e2d\u5348', '\u0905\u092a\u0930\u093e\u0939\u094d\u0928', '\u043f\u043f', 'popiet'];
  var NEUTRAL = ['', 'at', 'um', 'alas', 'alle', '\u00e0', 'o', 'klo', 'kl', 'uhr', 'h', 'om', '\u00e0s', '\u0432', 'v', '\u00fcber', 'saat', 'sa\u0104t', '\u0433', '\u0447', '\u0433\u0432'];
  function half(pre, suf) {
    var words = [pre, suf].map(function (x) { return (x || '').replace(MARKS, '').replace(/[.,\s]/g, '').toLowerCase(); });
    for (var i = 1; i >= 0; i--) {
      if (AM.indexOf(words[i]) >= 0) return { h: 'am' };
      if (PM.indexOf(words[i]) >= 0) return { h: 'pm' };
    }
    for (i = 0; i < 2; i++) if (NEUTRAL.indexOf(words[i]) < 0) return { h: null, unknown: words[i] };
    return { h: null };
  }

  function matchHeader(line, style) {
    var v = headView(line), m, st = null;
    if (style !== 'dash' && (m = BRACKET.exec(v) || flipped(BRACKET_T.exec(v)))) st = 'bracket';
    else if (style !== 'bracket' && (m = DASH.exec(v) || flipped(DASH_T.exec(v)))) st = 'dash';
    if (!st) return null;
    // Day-first forms with a one or two digit "year" are not dates at all.
    if (m[1].length === 3 || m[4].length === 3 || (m[1].length < 3 && m[4].length === 1)) return null;
    if (m[1].length === 4 && m[4].length > 2) return null;
    var hh = +m[6], mm = +m[7], ss = m[8] === undefined ? null : +m[8];
    if (hh > 24 || mm > 59 || (ss !== null && ss > 59)) return null;
    // headView keeps string length, so the same offset works on the original line.
    var raw = line.slice(0, m[0].length);
    return {
      style: st, a: +m[1], b: +m[3], c: +m[4], aLen: m[1].length, cLen: m[4].length, sep: m[2],
      hh: hh, mm: mm, ss: ss, half: half(m[5], m[9]),
      stamp: raw.replace(MARKS, '').replace(/^\[|\]\s*$|\s[-\u2013]\s*$/g, '').trim(),
      rest: line.slice(m[0].length)
    };
  }

  function toDate(h, order) {
    var y, m, d, note = null;
    if (order === 'YMD') { y = h.a; m = h.b; d = h.c; }
    else if (order === 'MDY') { m = h.a; d = h.b; y = h.c; }
    else { d = h.a; m = h.b; y = h.c; }
    var yl = order === 'YMD' ? h.aLen : h.cLen;
    if (yl <= 2) y += 2000;
    else if (y > 2400 && y < 2700) { y -= 543; note = 'buddhist'; }
    else if (y > 1300 && y < 1500) note = 'othercalendar';
    if (m < 1 || m > 12 || d < 1 || d > new Date(Date.UTC(y, m, 0)).getUTCDate()) return null;
    var H = h.hh;
    if (h.half.h === 'pm' && H < 12) H += 12;
    if (h.half.h === 'am' && H === 12) H = 0;
    if (H === 24) H = 0;
    return { t: Date.UTC(y, m - 1, d, H, h.mm, h.ss || 0), note: note };
  }

  /* Works out the order of day and month and says how sure that is.
     certainty: 'certain'   - every other order gives impossible dates
                'likely'    - indirect evidence (chronology, dots, future dates)
                'ambiguous' - the file fits more than one order: the user must choose
                'conflict'  - no order fits every line */
  function detectOrder(heads, now) {
    if (!heads.length) return { order: 'DMY', certainty: 'ambiguous', reason: 'No dates found.', options: ['DMY', 'MDY'] };
    if (heads.every(function (h) { return h.aLen === 4; }))
      return { order: 'YMD', certainty: 'certain', reason: 'The year comes first in every timestamp.', options: ['YMD'] };
    var limit = (now || Date.now()) + 36 * 3600e3;
    var stats = {};
    ['DMY', 'MDY', 'YMD'].forEach(function (o) {
      var s = { order: o, invalid: 0, back: 0, future: 0 }, prev = null;
      heads.forEach(function (h) {
        if (o !== 'YMD' && h.aLen === 4) { s.invalid++; return; }
        if (o === 'YMD' && h.cLen === 4) { s.invalid++; return; }
        var d = toDate(h, o);
        if (!d) { s.invalid++; return; }
        if (d.t > limit) s.future++;
        if (prev !== null && d.t < prev - 2 * 3600e3) s.back++;
        prev = d.t;
      });
      stats[o] = s;
    });
    var valid = ['DMY', 'MDY'].filter(function (o) { return !stats[o].invalid; });
    // Two-digit year first is rare, so it only counts when the usual orders fail or land in the future.
    var usualFail = !valid.length || valid.every(function (o) { return stats[o].future > 0; });
    if (usualFail && !stats.YMD.invalid && !stats.YMD.future)
      return { order: 'YMD', certainty: valid.length ? 'likely' : 'certain', reason: valid.length ? 'Reading the year last would give dates in the future.' : 'Only year-month-day gives real dates on every line.', options: ['YMD'].concat(valid), stats: stats };
    if (valid.length === 1) {
      return { order: valid[0], certainty: 'certain', reason: 'At least one date has a number above 12 that can only be the day.', options: valid, stats: stats };
    }
    if (!valid.length) {
      var best = stats.DMY.invalid <= stats.MDY.invalid ? 'DMY' : 'MDY';
      return { order: best, certainty: 'conflict', reason: 'No single order gives real dates on every line. ' + stats[best].invalid + ' line(s) do not fit.', options: ['DMY', 'MDY'], stats: stats };
    }
    var d = stats.DMY, m = stats.MDY;
    if ((d.future > 0) !== (m.future > 0)) {
      var o1 = d.future ? 'MDY' : 'DMY';
      return { order: o1, certainty: 'likely', reason: 'The other order would give dates in the future.', options: valid, stats: stats };
    }
    if ((d.back === 0) !== (m.back === 0)) {
      var o2 = d.back === 0 ? 'DMY' : 'MDY', other = d.back === 0 ? m : d;
      return { order: o2, certainty: 'likely', reason: 'In this order the messages run forward in time; in the other order they jump back ' + other.back + ' time(s).', options: valid, stats: stats };
    }
    var same = heads.every(function (h) { return h.a === h.b; });
    if (same) return { order: 'DMY', certainty: 'certain', reason: 'Day and month are the same number on every line, so the order makes no difference.', options: valid, stats: stats };
    if (heads[0].sep === '.')
      return { order: 'DMY', certainty: 'likely', reason: 'Dates written with dots normally put the day first, but no date in this file proves it.', options: valid, stats: stats };
    return { order: heads[0].half.h ? 'MDY' : 'DMY', certainty: 'ambiguous', reason: 'Every date in this file can be read as day-month or as month-day.', options: valid, stats: stats };
  }

  var FILE = '([^\\\\/:*?"<>|\\n]{1,180}\\.[A-Za-z0-9]{2,5})';
  var ATT_ANGLE = new RegExp('^<[^<>:\\n]{2,40}: ?' + FILE + '>');
  var ATT_PAREN = new RegExp('^' + FILE + ' \\(([^()\\n]{3,40})\\)');
  var ATT_WORDS = /attach|angeh|adjunt|prilo\u017e|p\u0159ilo\u017e|joint|allegat|anexad|bijgevoegd|za\u0142\u0105cz|csatol|\u0432\u043b\u043e\u0436|\u043f\u0440\u0438\u043a\u0440\u0435\u043f|\u062a\u0645 \u0625\u0631\u0641\u0627\u0642|\u0645\u0631\u0641\u0642|bifog|vedh\u00e6ft|vedlagt|liite|eklen|ata\u0219at|\u05de\u05e6\u05d5\u05e8\u05e3|\u9644\u4ef6|\u6dfb\u4ed8|\ucca8\ubd80|priloga|prilog/i;
  var WA_NAME = /^(IMG|VID|AUD|PTT|STK|DOC)-\d{8}-WA\d+|^\d{5,8}-(PHOTO|VIDEO|AUDIO|STICKER|GIF)|^\d{8}-(PHOTO|VIDEO|AUDIO|STICKER|GIF)/i;
  var OMITTED = /omitted|weggelassen|ausgeschlossen|omitid|vynechan|bez m\u00e9di|omis|omess|weggelaten|pomini\u0119t|kihagyva|\u0431\u0435\u0437 \u043c\u0435\u0434\u0438\u0430|\u043f\u0440\u043e\u043f\u0443\u0449|\u062a\u0645 \u0627\u0633\u062a\u0628\u0639\u0627\u062f|\u05d4\u05d5\u05e9\u05de\u05d8|utel|udelad|\u7701\u7565/i;

  function attachment(text, media) {
    var t = text.replace(/^[\u200e\u200f\u202a-\u202e]+/, ''), m;
    if ((m = ATT_ANGLE.exec(t))) return { name: m[1].replace(MARKS, ''), rest: t.slice(m[0].length) };
    if ((m = ATT_PAREN.exec(t))) {
      var n = m[1].replace(MARKS, '');
      if ((media && media[n]) || WA_NAME.test(n) || ATT_WORDS.test(m[2])) return { name: n, rest: t.slice(m[0].length) };
    }
    return null;
  }

  function openQuote(s) {
    var n = function (re) { return (s.match(re) || []).length; };
    return n(/"/g) % 2 === 1 || n(/[\u201c\u201d\u201e]/g) % 2 === 1 || n(/\u00ab/g) !== n(/\u00bb/g);
  }

  function parse(text, opt) {
    opt = opt || {};
    var media = opt.media || null;
    text = text.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n');
    var lines = text.split('\n');
    if (lines.length && lines[lines.length - 1] === '') lines.pop();
    var warnings = [], heads = [], msgs = [], cur = null, style = null, preamble = 0, otherStyle = 0;
    for (var i = 0; i < lines.length; i++) {
      var h = matchHeader(lines[i], style);
      if (h) {
        if (!style) style = h.style;
        heads.push(h);
        cur = { n: msgs.length + 1, line: i + 1, h: h, body: h.rest };
        msgs.push(cur);
      } else if (cur) {
        if (style && matchHeader(lines[i], null)) otherStyle++;
        cur.body += '\n' + lines[i];
      } else if (lines[i].trim()) preamble++;
    }
    if (!msgs.length) return { messages: [], participants: [], order: detectOrder([], 0), warnings: ['No WhatsApp message headers were found in this file.'], style: null, lineCount: lines.length };

    var det = detectOrder(heads, opt.now);
    var order = opt.order || det.order;

    // First pass over "Name: text".
    var count = Object.create(null), allMarked = Object.create(null);
    msgs.forEach(function (m) {
      var body = m.body, k = body.indexOf(': '), nl = body.indexOf('\n');
      var first = nl < 0 ? body : body.slice(0, nl);
      if (k < 0 && /:$/.test(first)) k = first.length - 1;
      if (k > 0 && (nl < 0 || k < nl) && k <= 120) {
        m.cand = body.slice(0, k).replace(MARKS, '').trim();
        m.after = body.slice(k + 1).replace(/^ /, '');
        count[m.cand] = (count[m.cand] || 0) + 1;
        var marked = /^\u200e/.test(m.after) && !attachment(m.after, media) && !OMITTED.test(m.after);
        if (!(m.cand in allMarked)) allMarked[m.cand] = true;
        if (!marked) allMarked[m.cand] = false;
      }
    });
    var firstCand = msgs[0].cand;
    var unknownHalf = Object.create(null), badDates = 0, buddhist = 0, otherCal = 0, back = 0, prev = null, backAt = [];
    var out = msgs.map(function (m) {
      var r = { n: m.n, line: m.line, stamp: m.h.stamp, hasSeconds: m.h.ss !== null, type: 'message', sender: null, text: '', attachment: null };
      var d = toDate(m.h, order);
      if (!d) { badDates++; r.t = null; }
      else { r.t = d.t; if (d.note === 'buddhist') buddhist++; if (d.note === 'othercalendar') otherCal++; }
      if (m.h.half.unknown) unknownHalf[m.h.half.unknown] = 1;
      if (r.t !== null) {
        if (prev !== null && r.t < prev - 60e3) { back++; if (backAt.length < 10) backAt.push(m.n); }
        prev = r.t;
      }
      var isSystem = !m.cand;
      if (m.cand) {
        // Subject changes such as: Anna changed the subject from "Trip: May" to ...
        // There the colon stands inside a quotation, so a quote is still open. Peter "Pete" Novak: hi is a person.
        if (count[m.cand] < 3 && openQuote(m.cand)) isSystem = true;
        // iPhone puts the group name in front of system notes and starts them with an invisible mark.
        if (m.cand === firstCand && allMarked[m.cand]) isSystem = true;
      }
      if (isSystem) { r.type = 'system'; r.text = m.body; } // with the name in front: it may be a person whose only messages were deleted
      else {
        r.sender = m.cand;
        var a = attachment(m.after, media);
        if (a) { r.attachment = a.name; r.text = a.rest.replace(/^\s*\n?/, ''); }
        else {
          r.text = m.after;
          var bare = m.after.replace(MARKS, '').trim();
          if ((/^<[^<>\n]{4,60}>$/.test(bare) && (OMITTED.test(bare) || /^<Med/i.test(bare))) || (/^\u200e/.test(m.after) && bare.length < 60 && OMITTED.test(bare))) r.omitted = true;
        }
      }
      r.text = r.text.replace(/\s+$/, '');
      return r;
    });

    var people = Object.create(null), list = [];
    out.forEach(function (r) {
      if (!r.sender) return;
      var p = people[r.sender];
      if (!p) { p = people[r.sender] = { name: r.sender, count: 0, media: 0, first: r.t, last: r.t }; list.push(p); }
      p.count++; if (r.attachment || r.omitted) p.media++;
      if (r.t !== null) { if (p.first === null || r.t < p.first) p.first = r.t; if (p.last === null || r.t > p.last) p.last = r.t; }
    });
    list.sort(function (a, b) { return b.count - a.count; });

    if (preamble) warnings.push(preamble + ' line(s) before the first message were not recognised and are left out.');
    if (badDates) warnings.push(badDates + ' message(s) have a date that does not exist in the chosen order. They keep their original timestamp.');
    if (back) warnings.push(back + ' message(s) are earlier than the one before (first at message ' + backAt.slice(0, 5).join(', ') + '). Clock changes, delayed delivery or a pasted chat can cause this. The original order is kept.');
    if (otherStyle) warnings.push(otherStyle + ' line(s) look like headers from another export and were kept as message text.');
    if (buddhist) warnings.push('Buddhist calendar years were converted (minus 543).');
    if (otherCal) warnings.push('The years look like a non-Gregorian calendar (1300 to 1500). They were NOT converted: use the original timestamps.');
    var uh = Object.keys(unknownHalf);
    if (uh.length) warnings.push('Unknown text next to the time: "' + uh.slice(0, 3).join('", "') + '". Hours may be off by 12 if it means morning or afternoon. Check a few messages.');
    return { messages: out, participants: list, order: det, usedOrder: order, warnings: warnings, style: style, lineCount: lines.length };
  }

  function p2(n) { return (n < 10 ? '0' : '') + n; }
  function fmtDate(t) { var d = new Date(t); return d.getUTCFullYear() + '-' + p2(d.getUTCMonth() + 1) + '-' + p2(d.getUTCDate()); }
  function fmtTime(t, sec) { var d = new Date(t); return p2(d.getUTCHours()) + ':' + p2(d.getUTCMinutes()) + (sec ? ':' + p2(d.getUTCSeconds()) : ''); }

  /* from/to are 'YYYY-MM-DD' or empty. Message numbers never change. */
  function filter(messages, f) {
    var from = f.from ? Date.parse(f.from + 'T00:00:00Z') : -Infinity;
    var to = f.to ? Date.parse(f.to + 'T00:00:00Z') + 864e5 : Infinity;
    var hide = f.hideSenders || {};
    var lim = isFinite(from) || isFinite(to);
    return messages.filter(function (m) {
      if (m.t === null) { if (lim) return false; } else if (m.t < from || m.t >= to) return false;
      if (m.type === 'system') return f.system !== false;
      return !Object.prototype.hasOwnProperty.call(hide, m.sender);
    });
  }
  return { parse: parse, detectOrder: detectOrder, matchHeader: matchHeader, filter: filter, fmtDate: fmtDate, fmtTime: fmtTime, MARKS: MARKS };
});
