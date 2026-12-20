'use strict';

// STORY BIBLE, the fixed layer: it finds the facts that a changed chapter
// contradicts, with no AI and no network. It turns chapters, the writer's
// tables and the facts a script found into one model: entities, facts,
// broken rules, coverage, and the small packet of facts an AI can judge.
//
// Plain JavaScript that also runs in Node (the tests and the PC script).
// It reads no file and no clock: the caller hands it everything.
// docs/superpowers/specs/2026-12-20-story-bible-design.md says why.
//
// Two mistakes cost the most here. A false "certain" loses the writer's
// trust, so every doubt makes a conflict "possible". A hidden conflict is
// worse than an extra one, so what can't be compared stays in the lists.

(function (root) {
  const VERSION = 1;
  const str = (s) => (s == null ? '' : String(s));
  const list = (x) => (Array.isArray(x) ? x : []);

  /* ---------------- text ---------------- */

  const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' };
  const decode = (s) => s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (all, hex, dec, name) => {
    if (name) return ENTITIES[name.toLowerCase()] || all;
    const code = hex ? parseInt(hex, 16) : Number(dec);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
  }).replace(/[\u200b\u2060\ufeff\u00ad]/g, '');

  const TAG = /<!--[\s\S]*?-->|<(\/?)([a-z][a-z0-9]*)((?:"[^"]*"|'[^']*'|[^'">])*)>/gi;
  const BLOCK = /^(?:p|div|h[1-6]|li|ul|ol|blockquote|section|article|table|tr|td|hr|pre)$/;
  // NEO's own marks in a chapter (UNCOUNTED in app/core.js): not the story's words
  const UNREAD = /(?:^|\s)(?:ghost|ph-mark|fn|darling-anchor)(?:\s|$)/;

  function plain(html) {
    html = str(html);
    const paras = [];
    let text = '';
    let cur = null;
    let skip = ''; // the tag of the element being left out
    let depth = 0;
    const put = (s) => {
      if (skip || !s || (!cur && !s.trim())) return;
      if (!cur) cur = { text: '', box: false };
      cur.text += decode(s);
    };
    const end = () => {
      if (cur && cur.text.trim()) {
        if (paras.length) text += '\n';
        paras.push({ text: cur.text, box: cur.box, start: text.length });
        text += cur.text;
      }
      cur = null;
    };
    let at = 0;
    for (const m of html.matchAll(TAG)) {
      put(html.slice(at, m.index));
      at = m.index + m[0].length;
      if (!m[2]) continue;
      const tag = m[2].toLowerCase();
      const opens = !m[1];
      if (skip) {
        // a new paragraph ends an unclosed one, as in a browser
        if (!(skip === 'p' && tag === 'p' && opens)) {
          if (tag === skip) depth += opens ? 1 : -1;
          if (!depth) skip = '';
          continue;
        }
        skip = '';
      }
      const cls = (/\bclass\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(m[3]) || []).slice(1).join('');
      if (BLOCK.test(tag)) end();
      if (opens && (tag === 'script' || tag === 'style' || UNREAD.test(cls))) { skip = tag; depth = 1; continue; }
      if (opens && tag === 'p') cur = { text: '', box: /(?:^|\s)litrpg(?:\s|$)/.test(cls) };
      if (tag === 'br') put('\n');
    }
    put(html.slice(at));
    end();
    return { text, paras };
  }

  const norm = (s) => str(s).replace(/[\u2018\u2019\u201a\u201b]/g, "'").replace(/[\u201c\u201d\u201e\u201f]/g, '"').replace(/\s+/g, ' ').trim().toLowerCase();

  // textHash in app/saving.js without the length
  function hash(s) {
    s = str(s);
    let h1 = 0xdeadbeef;
    let h2 = 0x41c6ce57;
    for (let i = 0; i < s.length; i++) {
      const ch = s.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
  }
  const rev = (html) => hash(norm(plain(html).text));

  // Where a quote stands in a normalized text, or -1. It must be whole
  // words: "Level 1" is not in "Level 12", nor "was twenty" in "was
  // twenty-six". Without this an edit that only adds letters goes unseen.
  function findQuote(text, quote) {
    if (!quote) return -1;
    for (let i = text.indexOf(quote); i >= 0; i = text.indexOf(quote, i + 1)) {
      const front = text.slice(Math.max(0, i - 2), i) + '|' + quote[0];
      const back = quote.slice(-1) + '|' + text.slice(i + quote.length, i + quote.length + 2);
      if (!/(?:[\p{L}\p{N}]-?\|[\p{L}\p{N}]|\d[.,]\|\d)$/u.test(front) && !/^(?:[\p{L}\p{N}]\|-?[\p{L}\p{N}]|\d\|[.,]\d)/u.test(back)) return i;
    }
    return -1;
  }
  const hasQuote = (text, quote) => findQuote(norm(text), norm(quote)) >= 0;

  /* ---------------- csv ---------------- */

  function parseCsv(text) {
    text = str(text).replace(/^\ufeff/, '');
    const rows = [];
    let row = [];
    let cell = '';
    let quoted = false;
    let wasQuoted = false;
    const endCell = () => { row.push(cell); cell = ''; };
    const endRow = () => {
      endCell();
      if (row.length > 1 || row[0] !== '' || wasQuoted) rows.push(row);
      row = [];
      wasQuoted = false;
    };
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (quoted) {
        if (c !== '"') cell += c;
        else if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
      } else if (c === '"' && cell === '') { quoted = true; wasQuoted = true; } else if (c === ',') endCell();
      else if (c === '\n' || c === '\r') {
        if (c === '\r' && text[i + 1] === '\n') i++;
        endRow();
      } else cell += c;
    }
    if (cell !== '' || row.length || wasQuoted) endRow();
    const head = (rows.shift() || []).map((h) => h.trim());
    return rows.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] === undefined ? '' : r[i]])));
  }
  function toCsv(rows, columns) {
    const cell = (v) => (/[",\r\n]|^\s|\s$/.test(v) || (v === '' && columns.length === 1) ? '"' + v.replace(/"/g, '""') + '"' : v);
    return [columns, ...rows.map((r) => columns.map((c) => r[c]))].map((r) => r.map((v) => cell(str(v))).join(',') + '\n').join('');
  }

  /* ---------------- keys and values ---------------- */

  const seed = (key, single, mode, type, synonyms = [], values = {}) => ({ key, single, mode, type, synonyms, values });
  const COLOURS = { gray: 'grey', blond: 'blonde' };
  const SEED_KEYS = [
    seed('eye_colour', true, 'fixed', 'word', ['eye_color', 'eyes'], COLOURS),
    seed('hair_colour', true, 'fixed', 'word', ['hair_color', 'hair'], COLOURS),
    seed('age', true, 'up', 'num'),
    seed('level', true, 'up', 'num', ['lvl']),
    seed('class', true, 'state', 'word'),
    seed('occupation', false, 'state', 'word', ['job', 'profession']),
    seed('alive', true, 'state', 'word', [], { dead: 'no', deceased: 'no', killed: 'no', false: 'no', living: 'yes', alive: 'yes', true: 'yes' }),
    // people move and things change hands with no sentence that says so
    seed('present', false, 'state', 'word', [], { true: 'yes' }),
    seed('location', false, 'state', 'entity'),
    seed('held_by', false, 'state', 'entity'),
    seed('holds', false, 'state', 'entity'),
    seed('owner', true, 'state', 'entity', ['owned_by']),
    seed('injury', false, 'state', 'text'),
    seed('handedness', true, 'fixed', 'word', ['dominant_hand']),
    seed('height', true, 'fixed', 'word'),
    seed('rank', true, 'state', 'word'),
    seed('made_by', true, 'fixed', 'entity', ['maker', 'forged_by', 'created_by']),
    seed('duration', true, 'fixed', 'duration'),
    seed('count', false, 'state', 'num'),
    seed('kin', false, 'fixed', 'entity'),
    seed('ability', false, 'state', 'text'),
    seed('species', true, 'fixed', 'word', ['race']),
    seed('sex', true, 'fixed', 'word', ['gender'], { man: 'male', boy: 'male', woman: 'female', girl: 'female' }),
    seed('born_in', true, 'fixed', 'entity', ['birthplace'])
  ];

  const snake = (s) => norm(s).replace(/[\s-]+/g, '_');
  const splitBar = (s) => str(s).split('|').map((x) => x.trim()).filter(Boolean);
  // a lookup that gives each key its definition; the writer's rows add to the built-in ones
  function keyTable(rows) {
    const defs = new Map(SEED_KEYS.map((d) => [d.key, d]));
    for (const r of rows || []) {
      const key = snake(r.key);
      if (!key) continue;
      const old = defs.get(key) || seed(key, false, 'state', 'text');
      const values = Object.fromEntries(splitBar(r.values).map((v) => v.split('=').map(norm)).filter((v) => v.length === 2 && v[0]));
      defs.set(key, {
        key,
        single: norm(r.single) ? /^(?:yes|true|1)$/.test(norm(r.single)) : old.single,
        mode: norm(r.mode) || old.mode,
        type: norm(r.type) || old.type,
        synonyms: [...old.synonyms, ...splitBar(r.synonyms).map(snake)],
        values: { ...old.values, ...values }
      });
    }
    const names = new Map();
    for (const d of defs.values()) for (const s of d.synonyms) if (!defs.has(s)) names.set(s, d.key);
    const seen = new Map();
    return (key) => {
      if (!seen.has(key)) {
        const [head, ...rest] = str(key).split(':');
        const base = names.get(snake(head)) || snake(head);
        const d = defs.get(base) || seed(base, false, 'state', 'text');
        seen.set(key, rest.length ? { ...d, key: base + ':' + snake(rest.join(':')) } : d);
      }
      return seen.get(key);
    };
  }
  const keyDef = (key, keysRows) => keyTable(keysRows)(key);
  const seedKeys = keyTable([]);
  const baseKey = (key) => key.split(':')[0];

  const SMALL = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ');
  const TENS = 'twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');
  const NUMBER = new Map([...SMALL.map((w, i) => [w, i]), ...TENS.map((w, i) => [w, 20 + 10 * i])]);
  const NUM_WORD = `(?:${[...NUMBER.keys()].sort((a, b) => b.length - a.length).join('|')}|hundred|thousand)`;
  const NUM_RUN = `${NUM_WORD}\\b(?:(?:[\\s-]+and)?[\\s-]+${NUM_WORD}\\b)*`;
  const ANY_NUM = `(?:\\d+(?:,\\d{3})*|${NUM_RUN})`;
  const NUM_RUNS = new RegExp(`\\b${NUM_RUN}`, 'g');
  // Number words to digits. What isn't one clear number stays as written:
  // "two three", and "a hundred", which a story says when it means "many".
  const digits = (s) => s.replace(/(\d),(?=\d{3}\b)/g, '$1').replace(NUM_RUNS, (run) => {
    let total = 0;
    let cur = null;
    for (const w of run.split(/[\s-]+/)) {
      if (w === 'and') continue;
      if (w === 'hundred' || w === 'thousand') {
        if (!cur) return run;
        if (w === 'hundred') cur *= 100;
        else { total += cur * 1000; cur = 0; }
        continue;
      }
      const n = NUMBER.get(w);
      const room = cur === null || cur % 100 === 0 ? 100 : cur % 10 === 0 && cur % 100 >= 20 ? 10 : 0;
      if (n >= room || (cur === 0 && !total)) return run;
      cur = (cur || 0) + n;
    }
    return String(total + (cur || 0));
  });

  const DAYS = { minute: 1 / 1440, hour: 1 / 24, day: 1, night: 1, week: 7, fortnight: 14, month: 30, year: 365 };
  const SPAN = /^(?:(\d+(?:\.\d+)?)|an?)[\s-]+(minute|hour|day|night|week|fortnight|month|year)s?$/;
  const trimMarks = (s) => norm(s).replace(/^["'([]+|["')\].,;:!?]+$/g, '');
  function span(value) {
    const m = SPAN.exec(digits(trimMarks(value)));
    return m && { days: Math.round((m[1] === undefined ? 1 : Number(m[1])) * DAYS[m[2]] * 10000) / 10000, unit: m[2] };
  }
  function normValue(value, def) {
    const d = def || seed('', false, 'state', 'text');
    let s = digits(trimMarks(value));
    if (d.type === 'num') {
      s = s.replace(/^(?:age|aged|level|lvl\.?)\s*:?\s*(?=\d)/, '');
      if (baseKey(d.key) === 'age') s = s.replace(/^(\d+)[\s-]+years?(?:[\s-]+old|\s+of\s+age)?$/, '$1');
    } else {
      const t = span(value);
      if (t) return { text: t.days + ' days', num: t.days };
    }
    s = s.replace(/^(?:an?|the)\s+(?=\S)/, '');
    const same = d.values || {};
    s = Object.hasOwn(same, s) ? same[s] : s.replace(/[\p{L}\p{N}]+/gu, (w) => (Object.hasOwn(same, w) ? same[w] : w));
    return { text: s, num: /^-?\d+(?:\.\d+)?$/.test(s) ? Number(s) : null };
  }

  const slug = (name) => norm(name).normalize('NFKD').replace(/[\p{M}']/gu, '').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '');

  /* ---------------- ids ---------------- */

  const fid = (chapter, subject, key, value) => 'f' + hash(chapter + '|' + norm(subject) + '|' + key + '|' + norm(value));
  const rid = (text) => 'r' + hash(norm(text));
  const conflictKey = (a, b) => hash([a, b].sort().join('|'));
  const fidOf = (chapter, f) => fid(chapter, f.subject, str(f.key), f.value);

  const STOP = new Set('the a an of to in at on for and or her his its their is was were be been by with from that this it she he they them as not no yes'.split(' '));
  const wordsOf = (s) => norm(s).split(/[^\p{L}\p{N}]+/u).filter((w) => w && !STOP.has(w));
  const stems = (s) => wordsOf(s.replace(/_/g, ' ')).map((w) => (w.length > 3 ? w.replace(/(?:ing|ed|es|s)$/, '') : w));
  const topicsOf = (x) => [...new Set((Array.isArray(x) ? x : splitBar(x)).map(norm).filter(Boolean))];

  /* ---------------- entities and names ---------------- */

  const KINDS = new Set(['character', 'place', 'skill', 'term']);
  const PRONOUN = /^(?:i|me|you|he|him|his|she|her|hers|it|its|we|us|they|them|their|who|someone|everyone|nobody|no one)$/;
  const noArticle = (n) => n.replace(/^(?:the|an?) /, '');

  // Every name and the one entity it means; null when it fits two. The
  // writer's rows decide first, then a found entity's own name, then the
  // other names that chapters use for it.
  function nameIndex(rows, founds) {
    const entities = [];
    const byId = new Map();
    const tiers = [new Map(), new Map(), new Map()];
    const scan = new Map(); // names to look for in the text -> a capital is needed
    const claim = (tier, name, id) => tier.set(name, tier.has(name) && tier.get(name) !== id ? null : id);
    const meaning = (name) => { const t = tiers.find((x) => x.has(name)); return t && t.get(name); };
    const watch = (raw, strict) => { const n = norm(raw); if (n.length > 1) scan.set(n, scan.has(n) ? scan.get(n) && strict : strict); };
    const cased = (raw) => raw !== raw.toLowerCase();

    for (const r of rows) {
      const name = str(r.name).trim() || str(r.id).trim();
      const id = str(r.id).trim() || slug(name);
      if (!id) continue;
      const aliases = splitBar(r.aliases);
      let e = byId.get(id);
      if (!e) {
        e = { id, kind: KINDS.has(norm(r.kind)) ? norm(r.kind) : 'term', name, aliases: [], note: str(r.note), source: 'writer', maybeSame: [] };
        entities.push(e);
        byId.set(id, e);
      }
      for (const a of name === e.name ? aliases : [name, ...aliases]) if (!e.aliases.includes(a)) e.aliases.push(a);
      for (const n of [name, ...aliases]) { claim(tiers[0], norm(n), id); watch(n, cased(n)); }
    }

    // the longest names first, so "Maren" meets "Maren Voss" and not the other way round
    const found = founds.flatMap((f) => list(f.entities)).filter((e) => e && norm(e.name) && !PRONOUN.test(norm(e.name)))
      .map((e) => ({ name: str(e.name).trim(), kind: KINDS.has(e.kind) ? e.kind : 'term', aliases: list(e.aliases).map((a) => str(a).trim()).filter((a) => a && !PRONOUN.test(norm(a))), words: wordsOf(e.name) }))
      .sort((a, b) => b.words.length - a.words.length);
    for (const f of found) {
      const n = norm(f.name);
      let id = meaning(n);
      if (id === null) continue;
      let maybeSame = [];
      if (id === undefined) {
        const full = new Set(f.aliases.map((a) => tiers[0].get(norm(a)) || tiers[1].get(norm(a))).filter((x) => x && byId.get(x).kind === f.kind));
        if (full.size === 1) id = [...full][0];
        else if (byId.has(slug(f.name))) id = slug(f.name);
        else {
          const fits = f.words.length ? entities.filter((e) => e.kind === f.kind && f.words.every((w) => wordsOf(e.name).includes(w))).map((e) => e.id) : [];
          if (fits.length === 1) id = fits[0];
          else maybeSame = fits;
        }
      }
      if (id === undefined) {
        id = slug(f.name) || 'e' + hash(n);
        const made = { id, kind: f.kind, name: f.name, aliases: [], note: '', source: 'found', maybeSame };
        entities.push(made);
        byId.set(id, made);
      }
      claim(tiers[1], n, id);
      // a lower-case single word ("die", "seal") is too common to look for
      const many = f.words.length > 1;
      if (cased(f.name) || many) watch(f.name, cased(f.name) && !(many && (f.kind === 'skill' || f.kind === 'term')));
      const e = byId.get(id);
      for (const a of f.aliases) {
        if (norm(a) === n) continue;
        claim(tiers[2], norm(a), id);
        if (cased(a)) watch(a, true);
        if (e.source === 'found' && norm(a) !== norm(e.name) && !e.aliases.some((x) => norm(x) === norm(a))) e.aliases.push(a);
      }
    }

    const names = Object.create(null);
    for (const t of [...tiers].reverse()) for (const [n, id] of t) names[n] = id;
    const resolve = (text) => {
      const n = trimMarks(text);
      for (const x of [n, noArticle(n), 'the ' + n]) if (names[x] !== undefined) return names[x];
      return null;
    };
    const sig = hash(JSON.stringify([...Object.entries(names), ...scan, ...entities.map((e) => [e.id, e.kind, e.name])]));
    return { entities, byId, names, resolve, scan, sig };
  }

  /* ---------------- one chapter's text ---------------- */

  const letter = (c) => c !== undefined && /[\p{L}\p{N}]/u.test(c);

  function sentenceAt(text, at) {
    let from = 0;
    let to = text.length;
    for (const m of text.matchAll(/[.!?\u2026]+["'\u201d\u2019)\]]*\s+/g)) {
      const end = m.index + m[0].length;
      if (end <= at) from = end;
      else { to = end; break; }
    }
    return { from, to: from + text.slice(from, to).trimEnd().length };
  }

  // is this place inside words that someone says?
  function inSpeech(text, at) {
    if (/^\s*[-\u2013\u2014]/.test(text) || /(?:^|\s)'\p{L}/u.test(text)) return true;
    let open = false;
    for (let i = 0; i < at; i++) {
      const c = text[i];
      if (c === '"') open = !open;
      else if ('\u201c\u201e\u00ab'.includes(c) || (c === '\u2018' && !letter(text[i - 1]))) open = true;
      else if ('\u201d\u00bb'.includes(c) || (c === '\u2019' && !letter(text[i + 1]))) open = false;
    }
    return open;
  }

  const MOD = '(?:(?:pale|dark|light|bright|deep|soft|clear|cold|warm|wide|long|short|curly|tired)\\s+)?';
  const EYE = '(grey|gray|blue|green|brown|hazel|amber|violet)';
  const HAIR = '(grey|gray|brown|black|blonde?|red|auburn|white|silver)';
  const STOPS = '(?=\\s*(?:$|[.,;!?\\u2014\\u2013]))';
  // "<lead> grey eyes" and "<lead> eyes were grey"; "red with weeping" is no colour
  const looks = (lead, also) => [
    ['eye_colour', `${MOD}${EYE}\\s+eyes\\b(?!-)`],
    ['hair_colour', `${MOD}${HAIR}\\s+hair\\b(?!-|\\s+(?:ribbon|pin|tie|band|clip|brush|net|dye))`],
    ...(also ? [['eye_colour', `eyes\\s+(?:were|are)\\s+${MOD}${EYE}${STOPS}`], ['hair_colour', `hair\\s+(?:was|is)\\s+${MOD}${HAIR}${STOPS}`]] : [])
  ].map(([key, s]) => ({ key, vtype: 'word', mode: 'fixed', re: new RegExp('^' + lead + s, 'i') }));
  const AFTER_NUM = '(?=\\s*(?:$|[.,;!?\\u2014\\u2013])|\\s+(?:and|but|when|now|that\\s+(?:spring|summer|autumn|fall|winter|year|month|day))\\b)';
  const numbers = (key, bare, s) => ({ key, vtype: 'num', mode: 'up', bare, re: new RegExp('^' + s, 'i') });
  const HAS = [
    ...looks('\\s+(?:had|has)\\s+', false),
    numbers('age', false, `(?:\\s+(?:was|is)|,)\\s+(${ANY_NUM})\\s+years?\\s+(?:old|of\\s+age)\\b`),
    numbers('age', true, `\\s+(?:was|is)\\s+(${ANY_NUM})${AFTER_NUM}`),
    numbers('level', false, `(?:\\s+(?:was|is|reached|had\\s+reached|hit)(?:\\s+(?:now|only|still))?|,)\\s+(?:level|lvl\\.?)\\s+(${ANY_NUM})${AFTER_NUM}`)
  ];
  const HER = looks('\\s+', true);
  const NAMES = looks("['\\u2019]s?\\s+", true);

  // a sentence that may not say what is so, or not say it of now
  const DOUBT = /\b(?:if|unless|would|could|might|may|should|wish\w*|imagin\w*|dream\w*|pretend\w*|as though|like|once|used to|no longer|not|never|until|when|before|thought|believed|said|told|claimed|swore|remember\w*|ago|had been|glamour\w*|illusion\w*|disguise\w*)\b|n['\u2019]t\b/i;
  const DOUBT_AFTER = /\b(?:once|claimed|lied|lie|pretend\w*|disguise\w*|glamour\w*|illusion\w*|used to|ago)\b/i;
  const PAST = /\b(?:years?|winters?|summers?|months?|days?)\s+(?:ago|earlier|before)\b|\bback then\b|\bas a (?:child|girl|boy)\b|\bwhen (?:she|he) was (?:a|young)\b/i;
  // another person the paragraph holds without a name
  const PERSON = /\b(?:him|them|they|her(?=\s*(?:$|[.,;!?]))|(?:wo)?m[ae]n|girls?|boys?|lady|ladies|lords?|kings?|queens?|prince(?:ss)?|captain|guards?|soldiers?|officers?|strangers?|sisters?|brothers?|mothers?|fathers?|daughters?|sons?|wife|husband|aunt|uncle|friends?|child(?:ren)?|maids?|servants?|master|mistress|doctor|healer|priest(?:ess)?|merchants?|sailors?|barmaid|innkeeper|clerk|widow|cousin|twins?|other|someone|crew)\b/;
  const CLAUSE = /(?:^|[.!?\u2026]["'\u201d\u2019)\]]*\s+|[,;:\u2014\u2013]\s*(?:(?:but|and|so|yet)\s+)?)["'\u201c\u2018]*$/;
  const UNIT = 'feet|foot|inches|yards?|paces|miles?|leagues?|acres|pounds|tons?|coins?|crowns?|shillings?|pence|dollars?|men|women|soldiers|guards|ships?|horses?|minutes?|hours?|days?|nights?|weeks?|fortnights?|months?|years?|winters?|summers?';
  const QUANTITY = new RegExp(`\\b(${ANY_NUM})[\\s-]+(${UNIT})\\b`, 'gi');
  const BARE_LEVEL = new RegExp(`^(?:level|lvl\\.?)\\s*[:=]?\\s*(${ANY_NUM})$`, 'i');
  const NAMED_LEVEL = new RegExp(`^(.+?)\\s*[:=]?\\s+(?:(?:is now|has reached|reached|hit|is)\\s+)?(?:level|lvl\\.?)\\s*[:=]?\\s*(${ANY_NUM})$`, 'i');

  // Facts a pattern can read with no AI. Each needs one clear subject: a
  // name in the right place, or a pronoun right after a sentence about the
  // one person its paragraph names.
  // shortcut: English only, until a book in another language uses the bible.
  function patternFacts(ch, index) {
    const out = [];
    const kindOf = (id) => id && index.byId.get(id).kind;
    const add = (id, key, value, vtype, mode, quote) => {
      if (!out.some((f) => f.id === id && f.key === key && f.value === value)) out.push({ id, subject: index.byId.get(id).name, key, value, vtype, mode, quote: quote.trim() });
    };
    const cite = (text, at, end) => { const s = sentenceAt(text, at); return s.to - s.from <= 240 && s.to >= end ? text.slice(s.from, s.to) : text.slice(at, end); };

    ch.paras.forEach((para, p) => {
      const text = para.text;
      const hits = ch.hits.filter((h) => h.para === p);
      if (para.box || !hits.length) return;
      const people = hits.filter((h) => h.id === null || kindOf(h.id) === 'character');
      const tryAt = (id, start, at, shapes) => {
        const s = shapes.find((x) => x.re.test(text.slice(at)));
        if (!s || inSpeech(text, start)) return;
        const m = s.re.exec(text.slice(at));
        const end = at + m[0].length;
        const sen = sentenceAt(text, start);
        if (DOUBT.test(text.slice(sen.from, start)) || DOUBT_AFTER.test(text.slice(start, Math.max(sen.to, end)))) return;
        const v = normValue(m[1], seedKeys(s.key));
        if (s.vtype === 'num' && (v.num === null || (s.bare && v.num < 10))) return; // "Maren was two, behind Pell"
        add(id, s.key, s.vtype === 'num' ? String(v.num) : v.text, s.vtype, s.mode, cite(text, start, end));
      };
      if (!PAST.test(text)) {
        for (const h of people) if (h.id !== null) tryAt(h.id, h.at, h.end, CLAUSE.test(text.slice(0, h.at)) ? [...NAMES, ...HAS] : NAMES);
        for (const m of text.matchAll(/\b(?:she|he|her|his)\b/gi)) {
          const said = text.slice(0, m.index);
          const named = new Set(people.filter((h) => h.at < m.index).map((h) => h.id));
          if (named.size !== 1 || named.has(null) || PERSON.test(said)) continue;
          if ((/^(?:she|her)$/i.test(m[0]) ? /\b(?:he|his)\b/i : /\b(?:she|hers?)\b/i).test(said)) continue;
          // the name must be the subject of the sentence just before
          const here = sentenceAt(text, m.index).from;
          const prior = here ? sentenceAt(text, here - 1).from : -1;
          if (!people.some((h) => h.at === prior && /^\s+(?!and\b|or\b)/.test(text.slice(h.end)))) continue;
          // a capital that is no known name can be a person the bible has not met
          const stranger = [...said.matchAll(/\p{Lu}[\p{L}'\u2019]*/gu)].some((w) => !hits.some((h) => w.index >= h.at && w.index < h.end)
            && !/^I(?:['\u2019]|$)/.test(w[0]) && !STOP.has(w[0].toLowerCase()) && !ch.lower.has(w[0].toLowerCase()));
          if (!stranger) tryAt([...named][0], m.index, m.index + m[0].length, /^(?:her|his)$/i.test(m[0]) ? HER : HAS);
        }
      }
      for (const m of text.matchAll(QUANTITY)) {
        const s = sentenceAt(text, m.index);
        const near = new Set(hits.filter((h) => h.at >= s.from && h.at < s.to).map((h) => h.id));
        if (near.size === 1 && !near.has(null) && !inSpeech(text, m.index)) add([...near][0], 'quantity', norm(m[0]), 'text', 'state', cite(text, m.index, m.index + m[0].length));
      }
    });

    // A box is a run of lines. A bare "Level: 12" belongs to the person the
    // line or the line above names; after a skill, an item or words it
    // can't place, to nobody.
    const exact = (s) => index.names[norm(s)];
    let owner = null;
    ch.paras.forEach((para, p) => {
      if (!para.box || (p && !ch.paras[p - 1].box)) owner = null;
      if (!para.box) return;
      const emit = (id, n, from) => {
        const v = normValue(n, seedKeys('level'));
        const quote = ch.text.slice(ch.paras[from].start, para.start + para.text.length);
        if (v.num !== null) add(id, 'level', String(v.num), 'num', 'up', quote.length <= 240 ? quote : para.text);
      };
      const inner = para.text.replace(/^[\s[\](){}<>*=~_|-]+|[\s[\](){}<>*=~_|.!-]+$/g, '');
      for (const s of inner.split(/\s*[|;\u2022\u00b7,\u2014\u2013]\s*|\.\s+|\s+-\s+|\]\s*\[/).filter(Boolean)) {
        const who = exact(s.replace(/^(?:name|character|player)(?:\s*[:=]\s*|\s{2,})/i, ''));
        const bare = BARE_LEVEL.exec(s);
        const full = NAMED_LEVEL.exec(s);
        if (who !== undefined) owner = kindOf(who) === 'character' ? { id: who, para: p } : null;
        else if (bare) {
          if (owner) emit(owner.id, bare[1], owner.para);
          owner = null;
        } else if (full && exact(full[1])) emit(exact(full[1]), full[2], p);
        else if (!/^(?:class|race|species|title|age|rank|health|hp|mana|mp|xp|status)(?:\s*[:=]|\s{2,})/i.test(s)) owner = null;
      }
    });
    return out;
  }

  // A chapter's words, kept by the caller's cache until its text changes,
  // and what the names decide in it, until a name changes too
  function readChapter(id, html, index, cache) {
    html = str(html);
    let ch = cache[id];
    if (!ch || ch.html !== html) {
      const { text, paras } = plain(html);
      const normText = norm(text);
      ch = { html, text, paras, norm: normText, rev: hash(normText), at: new Map(), lower: new Set(), caps: new Map(), sig: null };
      for (const m of text.matchAll(/\p{L}+/gu)) {
        const w = m[0].toLowerCase();
        if (m[0] === w) ch.lower.add(w);
        else if (w.length >= 5 && !ch.caps.has(w)) ch.caps.set(w, m.index);
      }
      cache[id] = ch;
    }
    if (ch.sig === index.sig) return ch;
    ch.sig = index.sig;
    ch.hits = [];
    ch.counts = {};
    ch.first = {};
    const names = [...index.scan.keys()].sort((a, b) => b.length - a.length);
    if (names.length) {
      const re = new RegExp(names.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s+').replace(/'/g, "['\\u2018\\u2019]")).join('|'), 'giu');
      ch.paras.forEach((para, p) => {
        re.lastIndex = 0;
        for (let m = re.exec(para.text); m; m = re.exec(para.text)) {
          const end = m.index + m[0].length;
          const n = norm(m[0]);
          if (letter(para.text[m.index - 1]) || letter(para.text[end]) || (index.scan.get(n) && m[0] === m[0].toLowerCase())) { re.lastIndex = m.index + 1; continue; }
          const who = index.names[n];
          ch.hits.push({ para: p, at: m.index, end, id: who || null });
          if (!who) continue;
          ch.counts[who] = (ch.counts[who] || 0) + 1;
          if (!ch.first[who]) { const s = sentenceAt(para.text, m.index); ch.first[who] = para.text.slice(s.from, s.to); }
        }
      });
    }
    ch.patterns = patternFacts(ch, index);
    return ch;
  }
  const placeOf = (ch, quote) => {
    if (!ch.at.has(quote)) ch.at.set(quote, findQuote(ch.norm, norm(quote)));
    return ch.at.get(quote);
  };

  /* ---------------- the model ---------------- */

  const oneOf = (v, all) => (all.includes(norm(v)) ? norm(v) : all[0]);
  const DEAD = /^(?:dead|deceased|killed|died|slain|executed|murdered|drowned)\b/;
  const pretty = (key) => key.replace(/_/g, ' ').replace(':', ', ');

  function build(input, cache = {}) {
    const order = list(input.order);
    const inBook = new Map(order.map((id, i) => [id, i]));
    const found = input.found || {};
    const checks = input.checks || {};
    const index = nameIndex(list(input.entities), order.map((id) => found[id]).filter(Boolean));
    const { resolve, byId } = index;
    const keys = keyTable(list(input.keys));
    for (const id of Object.keys(cache)) if (!inBook.has(id)) delete cache[id];
    const text = new Map(order.map((id) => [id, readChapter(id, (input.chapters || {})[id], index, cache)]));

    // story time: the writer's number for a chapter, or its place in the book from 1
    const times = new Map(list(input.times).filter((r) => str(r.time).trim() && Number.isFinite(Number(r.time))).map((r) => [str(r.chapter).trim(), Number(r.time)]));
    const place = (id) => (inBook.has(id) ? inBook.get(id) : -1);
    const timeOf = (id) => (times.has(id) ? times.get(id) : place(id) + 1);
    const chapterOrder = (a, b) => (!a || !b ? (a ? 1 : 0) - (b ? 1 : 0) : timeOf(a) - timeOf(b) || place(a) - place(b));
    // a flashback chapter: it comes after a chapter that is later in the story
    const isEarlier = (id) => order.slice(0, place(id)).some((c) => chapterOrder(id, c) < 0);

    /* facts */
    const about = new Map(); // fact -> what the rules need and a card does not
    const note = (f) => about.get(f);
    const usable = (r) => r && norm(r.subject) && str(r.key).trim();
    const makeFact = (chapter, r, source) => {
      const def = keys(r.key);
      const value = str(r.value).trim();
      const val = normValue(value, def);
      const quote = str(r.quote).trim();
      const ch = text.get(chapter);
      const pos = ch && quote ? placeOf(ch, quote) : -1;
      // a typed fact with no passage to show is the writer's plan
      const planned = source === 'writer' && (norm(r.canon) === 'planned' || !ch || !quote);
      const name = str(r.subject).trim();
      const subject = source === 'pattern' ? r.id : source === 'writer' && byId.has(name) ? name : resolve(name);
      const valueId = val.num === null ? resolve(value) : null;
      const typed = val.num !== null ? 'num' : valueId ? 'entity' : val.text.split(' ').length <= 3 ? 'word' : 'text';
      const f = {
        fid: fidOf(chapter, r), chapter, pos: planned ? -1 : pos, subject, subjectText: name, key: def.key, value, num: val.num,
        vtype: source === 'writer' ? typed : oneOf(r.vtype, ['text', 'num', 'entity', 'word']),
        mode: norm(r.mode) ? oneOf(r.mode, ['state', 'fixed', 'up', 'final']) : def.mode, how: oneOf(r.how, ['is', 'becomes']), by: str(r.by).trim() || 'narrator',
        truth: oneOf(r.truth, ['true', 'lie', 'figurative']), when: oneOf(r.when, ['now', 'before', 'after']), canon: planned ? 'planned' : 'established',
        quote, topics: topicsOf(r.topics), source, stale: !planned && pos < 0
      };
      about.set(f, { def, val, valueId, firm: !planned && norm(f.by) === 'narrator', ids: [f.fid], end: pos + norm(quote).length });
      return f;
    };
    const overlap = (f, g) => f.chapter === g.chapter && f.pos >= 0 && g.pos >= 0 && f.pos < note(g).end && g.pos < note(f).end;
    // a backstory, a claim or a lie with the same value is another statement: folded in, it would hide the one the rules need
    const statement = (f) => JSON.stringify([f.chapter, f.subject || '~' + norm(f.subjectText), f.key, note(f).val.text, f.when, f.truth, norm(f.by)]);

    let facts = [];
    const byChapter = new Map(order.map((id) => [id, []]));
    for (const r of list(input.facts).filter(usable)) {
      const chapter = str(r.chapter).trim();
      if (!chapter) facts.push(makeFact('', r, 'writer'));
      else if (inBook.has(chapter)) byChapter.get(chapter).push(makeFact(chapter, r, 'writer'));
    }
    const stands = new Map(); // a statement -> the one fact that shows it
    for (const id of order) {
      const all = byChapter.get(id);
      const file = found[id] || {};
      const ch = text.get(id);
      // a cut sentence that is back (an undo) is a fact again
      const back = list(file.removed).filter((r) => r && placeOf(ch, str(r.quote)) >= 0);
      for (const r of [...list(file.facts), ...back].filter(usable)) all.push(makeFact(id, r, 'ai'));
      const read = all.filter((f) => !f.stale && f.pos >= 0);
      for (const r of ch.patterns) {
        const f = makeFact(id, r, 'pattern');
        // where the AI read the same words, its reading stands: it knows who "she" is
        if (!read.some((g) => overlap(f, g) && (f.key === 'quantity' || baseKey(g.key) === baseKey(f.key)))) all.push(f);
      }
      // one fact for one statement: words that are still there first, then the writer's, then the AI's
      const rankOf = (f) => (f.stale ? 8 : 0) + (f.canon === 'planned' ? 4 : 0) + ['writer', 'ai', 'pattern'].indexOf(f.source);
      for (const f of [...all].sort((a, b) => rankOf(a) - rankOf(b))) {
        const first = stands.get(statement(f));
        if (first) note(first).ids.push(f.fid);
        else { stands.set(statement(f), f); facts.push(f); }
      }
    }
    const before = (f, g) => chapterOrder(f.chapter, g.chapter) || f.pos - g.pos || (f.num !== null && g.num !== null ? f.num - g.num : 0);
    facts = facts.map((f, i) => ({ f, i })).sort((x, y) => place(x.f.chapter) - place(y.f.chapter) || x.f.pos - y.f.pos || x.i - y.i).map((x) => x.f);
    const kept = new Map(); // every fid, also of a fact folded into another -> the fact that shows it
    for (const f of facts) for (const x of note(f).ids) if (!kept.has(x)) kept.set(x, f);

    // What a chapter no longer says: the script's list, and facts whose
    // words are gone now. Of a chapter that left the book, everything.
    const removed = new Map(); // 'x:<fid>' -> fact
    for (const id of Object.keys(found)) {
      const file = found[id] || {};
      for (const r of [...list(file.removed), ...(inBook.has(id) ? [] : list(file.facts))].filter(usable)) {
        const f = makeFact(id, r, 'ai');
        const now = kept.get(f.fid) || stands.get(statement(f));
        f.stale = true;
        if (!now || now.stale) removed.set('x:' + f.fid, now || f);
      }
    }
    for (const f of facts) if (f.stale) for (const x of note(f).ids) removed.set('x:' + x, f);

    /* world rules and decisions */
    const when = (at) => Date.parse(at) || 0;
    const said = new Map(); // a conflict key, or the id of a rule that is none -> the newest decision
    for (const d of list(input.decisions)) {
      const key = str(d.key).trim();
      const verdict = norm(d.verdict);
      if (!['intentional', 'not', 'reopen'].includes(verdict)) continue;
      if (!said.has(key) || when(d.at) >= when(said.get(key).at)) said.set(key, { verdict, reasonKind: str(d.reason_kind), reason: str(d.reason), at: str(d.at) });
    }
    const ruled = new Map();
    const addRule = (r, chapter, source) => {
      const id = rid(r.text);
      if (!norm(r.text) || ruled.has(id)) return;
      ruled.set(id, { rid: id, text: str(r.text).trim(), topics: topicsOf(r.topics), quote: str(r.quote), chapter, source, dismissed: source === 'ai' && said.has(id) && said.get(id).verdict === 'not' });
    };
    for (const r of list(input.rules)) addRule(r, '', 'writer');
    for (const id of order) for (const r of list((found[id] || {}).rules)) if (r && placeOf(text.get(id), str(r.quote)) >= 0) addRule(r, id, 'ai');
    const rules = [...ruled.values()];

    /* fixed rules */
    const conflicts = [];
    const nameOf = (f) => (f.subject ? byId.get(f.subject).name : f.subjectText);
    const factSide = (f, id = f.fid, type = 'fact') => ({ id, type, chapter: f.chapter, quote: f.quote, label: `${nameOf(f)}: ${pretty(f.key)} = ${f.value}` });
    const alsoIn = (chapters, a, b) => [...new Set(chapters)].filter((c) => c && c !== a.chapter && c !== b.chapter).sort((x, y) => place(x) - place(y));
    const raise = (rule, kind, pair, as, bs, why) => conflicts.push({
      key: conflictKey(pair.a.fid, pair.b.fid), level: pair.sure ? 'certain' : 'possible', kind, rule, a: factSide(pair.a), b: factSide(pair.b),
      why: [pair.a, pair.b].some((f) => f.canon === 'planned') ? `${nameOf(pair.a)}: ${pretty(pair.a.key)} differs from your plan.` : why,
      confidence: 1, source: 'rule', aiSawNone: false, decision: null, as, bs // also: is filled below, when every fact is in
    });

    // 'same', 'differ', 'maybe' (other words that can mean one thing) or 'unknown' (not comparable)
    const compare = (f, g) => {
      const { def, val: v } = note(f);
      const w = note(g).val;
      if (v.text === w.text) return 'same';
      const s = span(f.value);
      const t = span(g.value);
      // people round: "19 days" can be "three weeks"
      if (def.type !== 'num' && s && t) return s.days === t.days ? 'same' : s.unit !== t.unit && Math.abs(s.days - t.days) <= 0.1 * Math.max(s.days, t.days) ? 'maybe' : 'differ';
      if (v.num !== null && w.num !== null) return v.num === w.num ? 'same' : 'differ';
      const [m, n] = [v, w].map((x) => /^(\d+(?:\.\d+)?) (\D+?)s?$/.exec(x.text));
      if (m && n && m[2] === n[2]) return m[1] === n[1] ? 'same' : 'differ';
      if (/\d/.test(v.text + w.text) || f.vtype === 'num' || g.vtype === 'num') return 'unknown';
      if (def.type === 'entity' || f.vtype === 'entity' || g.vtype === 'entity') {
        const x = note(f).valueId;
        const y = note(g).valueId;
        if (x && x === y) return 'same';
        // "the old smith" can be a person we know, and one place can lie in another
        const apart = x && y && ![x, y].some((id) => byId.get(id).kind === 'place') && !byId.get(x).maybeSame.includes(y) && !byId.get(y).maybeSame.includes(x);
        return apart ? 'differ' : 'maybe';
      }
      const [few, many] = [v, w].map((x) => x.text.split(/[^\p{L}\p{N}]+/u).filter(Boolean)).sort((p, q) => p.length - q.length);
      if (!few.every((x) => many.includes(x))) return 'differ';
      // "grey" and "pale grey" agree; "noble" and "not noble" may not
      return many.some((x) => /^(?:not|no|never|non|without)$/.test(x) && !few.includes(x)) ? 'maybe' : 'same';
    };
    // the first pair that breaks the rule for certain, or else the first that may
    const pick = (as, bs, judge) => {
      let first = null;
      for (const a of as) {
        for (const b of bs) {
          const level = overlap(a, b) ? null : judge(a, b); // two values in one sentence are the writer's own
          if (!level) continue;
          const pair = { ...(before(a, b) <= 0 ? { a, b } : { a: b, b: a }), sure: level === 'certain' };
          if (pair.sure) return pair;
          if (!first) first = pair;
        }
      }
      return first;
    };
    // the facts that agree with one fact, and the rest by value
    const cluster = (from, all) => {
      const same = [];
      const others = [];
      for (const f of all) {
        const c = compare(from, f);
        if (c === 'same') same.push(f);
        if (c !== 'differ' && c !== 'maybe') continue;
        const group = others.find((g) => compare(g[0], f) === 'same');
        if (group) group.push(f); else others.push([f]);
      }
      return { same, others };
    };
    const anchor = (fs) => fs.find((f) => note(f).firm) || fs[0];
    const bothFirm = (a, b) => note(a).firm && note(b).firm;
    const isFinal = (f) => f.mode === 'final' || note(f).def.mode === 'final' || (f.key === 'alive' && note(f).val.text === 'no');

    const live = facts.filter((f) => f.subject && !f.stale && f.truth === 'true' && f.when !== 'after').sort(before);
    const groups = new Map();
    for (const f of live) {
      if (!note(f).def.single || f.vtype === 'text') continue;
      const k = f.subject + '|' + f.key;
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(f);
    }
    for (const group of groups.values()) {
      const { def } = note(group[0]);
      const what = `${nameOf(group[0])}: ${pretty(def.key)}`;
      const open = new Map(); // pairs of values already raised -> the facts that repeat them
      const pairOf = (f, g) => [note(f).val.text, note(g).val.text].sort().join('|') + (bothFirm(f, g) ? '' : '|said');

      // R1: a value that never changes has two values. The mode is the
      // fact's: dyed hair is a state. Where the key says that such values
      // do change (an age read as "fixed"), it is not certain.
      const isFixed = (f) => f.mode === 'fixed' || (f.mode === 'final' && def.mode === 'fixed');
      const fixed = group.filter(isFixed);
      const { same: agreed, others: values } = fixed.length ? cluster(anchor(fixed), fixed) : { others: [] };
      for (const other of values) {
        const pair = pick(agreed, other, (a, b) => {
          const c = compare(a, b);
          if (c !== 'differ') return c === 'maybe' ? 'possible' : null;
          const told = def.type === 'word' && (before(a, b) <= 0 ? b : a).how === 'becomes'; // the text tells the change
          return bothFirm(a, b) && def.mode === 'fixed' && !told ? 'certain' : 'possible';
        });
        if (!pair) continue;
        raise('R1', 'value', pair, agreed, other, `${what} does not change, but it has two values: ${pair.a.value} and ${pair.b.value}.`);
        open.set(pairOf(pair.a, pair.b), other);
      }

      const now = group.filter((f) => f.when === 'now' && f.chapter);
      const told = now.filter((f) => f.canon === 'established');

      // a plan for a chapter that the chapter doesn't keep
      for (const plan of now.filter((f) => f.canon === 'planned' && !isFinal(f) && !isFixed(f))) {
        const there = told.filter((f) => f.chapter === plan.chapter);
        if (there.some((f) => compare(plan, f) === 'same')) continue;
        const pair = pick([plan], there, (a, b) => (compare(a, b) === 'unknown' ? null : 'possible'));
        if (pair) raise(def.mode === 'up' ? 'R2' : 'R4', def.mode === 'up' ? 'number' : 'state', pair, [plan], there, '');
      }

      // R2: a number that only rises went down. After one drop, numbers that
      // climb again below the old height are the same contradiction.
      if (def.mode === 'up') {
        const sureOf = (a, b) => bothFirm(a, b) && a.mode === 'up' && b.mode === 'up';
        let drop = null;
        for (const f of told) {
          const higher = told.filter((h) => f.num !== null && h.num !== null && h.num > f.num && before(h, f) < 0 && !overlap(h, f) && !(isFixed(h) && isFixed(f))).sort((a, b) => b.num - a.num);
          if (!higher.length) continue;
          const high = higher.find((h) => sureOf(h, f)) || anchor(higher);
          const sure = sureOf(high, f);
          if (drop && drop.high === high.num && f.num >= drop.low && (drop.sure || !sure)) { drop.low = f.num; drop.bs.push(f); continue; }
          drop = { high: high.num, low: f.num, sure, bs: [f] };
          raise('R2', 'number', { a: high, b: f, sure }, told.filter((h) => h.num === high.num), drop.bs, `${what} only rises, but it goes from ${high.value} down to ${f.value}.`);
        }
        continue;
      }

      // R3: something that can't be undone was undone
      const finals = now.filter((f) => isFinal(f) && !isFixed(f));
      const end = finals.length ? anchor(finals) : null;
      if (end) {
        const { same, others } = cluster(end, now.filter((f) => finals.includes(f) || before(end, f) < 0));
        const ends = same.filter((f) => finals.includes(f));
        for (const other of others) {
          const pair = pick(ends, other, (a, b) => {
            if (before(a, b) >= 0) return null;
            return compare(a, b) === 'differ' && bothFirm(a, b) && a.mode === 'final' ? 'certain' : 'possible';
          });
          if (pair) raise('R3', 'death', pair, ends, other, `${what} = ${pair.a.value} is final, but a later passage says ${pair.b.value}.`);
        }
      }

      // R4: a state differs from the latest earlier value, and nothing tells the change
      const path = told.filter((f) => !finals.includes(f) && !(end && before(end, f) < 0));
      const turns = group.filter((f) => f.how === 'becomes' && f.canon === 'established');
      path.forEach((f, i) => {
        if (f.how === 'becomes') { open.clear(); return; }
        const prior = path.slice(0, i).filter((g) => before(g, f) < 0 && !overlap(g, f));
        const broken = (g) => g && !(isFixed(g) && isFixed(f)) && ['differ', 'maybe'].includes(compare(g, f))
          && !turns.some((t) => before(g, t) < 0 && before(t, f) <= 0 && compare(t, f) === 'same');
        // a claim in between that agrees doesn't hide what the narrator said before it
        const last = [prior[prior.length - 1], note(f).firm && prior.filter((g) => note(g).firm).pop()].find(broken);
        if (!last) return;
        const k = pairOf(last, f);
        if (open.has(k)) { open.get(k).push(f); return; }
        open.set(k, [f]);
        raise('R4', 'state', { a: last, b: f, sure: false }, [last], open.get(k), `${what} goes from ${last.value} to ${f.value}, and no sentence tells the change.`);
      });
    }

    // R5: the dead act. A chapter's "present" quote can stand anywhere in
    // it, so after a death on the page only a later chapter counts. A death
    // told as backstory holds in every chapter that is no flashback, unless
    // the page shows the death too: then the backstory only recalls it.
    const isDeath = (f) => isFinal(f) && (f.key === 'alive' ? note(f).val.text === 'no'
      : DEAD.test(note(f).val.text) || (/^(?:dead|death|died)(?:_|$)|_of_death$/.test(f.key) && !/^(?:no|false)$/.test(note(f).val.text)));
    for (const e of index.entities) {
      const own = live.filter((f) => f.subject === e.id && f.chapter);
      const deaths = own.filter(isDeath);
      const shown = deaths.filter((f) => f.when === 'now');
      const past = deaths.filter((f) => f.when === 'before' && note(f).firm);
      const death = anchor(shown) || past[0];
      if (!death) continue;
      const after = own.filter((f) => f.key === 'present' && note(f).val.text === 'yes' && f.when === 'now'
        && (shown.length ? chapterOrder(death.chapter, f.chapter) < 0 : !isEarlier(f.chapter)));
      if (after.length) raise('R5', 'death', { a: death, b: after[0], sure: false }, shown.length ? shown : past, after, `${e.name} is dead, but acts in a later scene.`);
    }

    // R6: a word one letter away from a name. Its side ids hold no chapter,
    // so a decision stays when chapters move.
    const oneApart = (a, b) => {
      const [s, l] = a.length <= b.length ? [a, b] : [b, a];
      if (l.length - s.length > 1) return false;
      let i = 0;
      while (i < s.length && s[i] === l[i]) i++;
      return s.slice(s.length === l.length ? i + 1 : i) === l.slice(i + 1);
    };
    const everyday = (w) => order.some((id) => text.get(id).lower.has(w)); // "Stone" at the start of a sentence
    const known = new Map(); // each word of a name -> its entity
    for (const n of [...index.scan.keys(), ...Object.keys(index.names)]) for (const w of n.split(/[^\p{L}]+/u)) if (w && !known.get(w)) known.set(w, index.names[n]);
    const nameWords = [...known].filter(([w, id]) => id && w.length >= 4 && !everyday(w));
    // the AI lists a misspelt name as one more entity, so only the writer's own names are safe from this rule
    const typed = new Set(index.entities.filter((e) => e.source === 'writer').flatMap((e) => [e.name, ...e.aliases]).flatMap((n) => norm(n).split(/[^\p{L}]+/u)));
    const inChapters = (w) => order.filter((id) => text.get(id).caps.has(w)).length;
    const apart = (n, seen) => seen.every((s) => !text.get(s.chapter).caps.has(n)); // both names in one chapter: two people, not a slip
    const odd = new Map();
    for (const id of order) for (const [w, at] of text.get(id).caps) if (!typed.has(w)) odd.set(w, [...(odd.get(w) || []), { chapter: id, at }]);
    for (const [w, seen] of odd) {
      const near = nameWords.find(([n]) => n !== w && oneApart(n, w) && w !== n + 's' && n !== w + 's'
        && (!known.has(w) || known.get(w) === known.get(n) || (apart(n, seen) && (typed.has(n) || (seen.length === 1 && inChapters(n) >= 3)))));
      const home = near && !everyday(w) && order.find((id) => text.get(id).first[near[1]]);
      if (!home) continue;
      const [{ chapter, at }] = seen;
      const ch = text.get(chapter);
      const s = sentenceAt(ch.text, at);
      const shown = ch.text.slice(at, at + w.length);
      const { name } = byId.get(near[1]);
      const a = { id: 'n:' + near[1], type: 'mention', chapter: home, quote: text.get(home).first[near[1]], label: name };
      const b = { id: 'n:~' + w, type: 'mention', chapter, quote: ch.text.slice(s.from, s.to), label: shown };
      conflicts.push({ key: conflictKey(a.id, b.id), level: 'possible', kind: 'who', rule: 'R6', a, b, why: `${shown} is one letter away from ${name}.`, confidence: 1, source: 'rule', aiSawNone: false, decision: null, as: [], bs: seen });
    }

    /* what the AI judged */
    const mentions = Object.fromEntries(order.map((id) => [id, text.get(id).counts]));
    const parseMention = (id) => { const m = /^m:(.*):([^:]+)$/.exec(id); return m && { chapter: m[1], entity: m[2] }; };
    const sideOf = (id) => {
      if (removed.has(id)) return factSide(removed.get(id), id, 'removed');
      const f = kept.get(id);
      if (f) return f.stale ? null : factSide(f); // words that are gone contradict nothing; the fact is in recheck
      const r = ruled.get(id);
      if (r) return r.dismissed ? null : { id, type: 'rule', chapter: r.chapter, quote: r.quote, label: r.text };
      const m = parseMention(id);
      if (!m || !(mentions[m.chapter] || {})[m.entity]) return null;
      return { id, type: 'mention', chapter: m.chapter, quote: text.get(m.chapter).first[m.entity], label: byId.get(m.entity).name };
    };
    const otherKeys = new Map(); // conflict -> keys of the findings that say the same
    const holds = (c, x, y) => (c.as.includes(x) && c.bs.includes(y)) || (c.as.includes(y) && c.bs.includes(x));
    const against = new Map(); // a side id -> the ids the AI set against it
    for (const n of Object.values(checks).flatMap((file) => list(file && file.findings)).filter(Boolean)) {
      const [ia, ib] = [str(n.a), str(n.b)];
      for (const [x, y] of [[ia, ib], [ib, ia]]) against.set(x, [...(against.get(x) || []), y]);
      const a = sideOf(ia);
      const b = sideOf(ib);
      if (!a || !b || a.id === b.id) continue;
      const confidence = Number.isFinite(Number(n.confidence)) ? Math.max(0, Math.min(1, Number(n.confidence))) : 0.5;
      const said2 = { level: confidence < 0.5 ? 'weak' : 'possible', kind: str(n.kind) || 'other', why: str(n.why), confidence };
      const key = conflictKey(a.id, b.id);
      let c = conflicts.find((x) => x.key === key || (x.source === 'rule' && holds(x, kept.get(ia), kept.get(ib))));
      if (!c) conflicts.push(c = { key, rule: null, a, b, ...said2, source: 'ai', aiSawNone: false, decision: null, as: [], bs: [] });
      else if (c.source === 'ai' && confidence > c.confidence) Object.assign(c, said2);
      c.reported = true;
      otherKeys.set(c, [...(otherKeys.get(c) || []), key, conflictKey(ia, ib)]);
    }
    // A check joins several packets, and only its own side is in each of them:
    // two facts of other chapters may never have stood side by side.
    const compared = Object.entries(checks).filter(([, c]) => c).map(([chapter, c]) => ({ chapter, ids: new Set(list(c.seen).map((id) => (kept.has(id) ? kept.get(id).fid : id))) }));
    const ownOf = (side, chapter) => (chapter === '_writer' ? (kept.get(side.id) || ruled.get(side.id) || {}).source === 'writer' : side.chapter === chapter);
    for (const c of conflicts) {
      if (!c.reported && compared.some((s) => s.ids.has(c.a.id) && s.ids.has(c.b.id) && (ownOf(c.a, s.chapter) || ownOf(c.b, s.chapter)))) {
        c.aiSawNone = true;
        if (c.level === 'certain') c.level = 'possible';
      }
      // a fact folded into another keeps the decisions made under its own id
      const ids = (id) => (kept.has(id) ? note(kept.get(id)).ids : [id]);
      const all = new Set([c.key, ...(otherKeys.get(c) || []), ...ids(c.a.id).flatMap((x) => ids(c.b.id).map((y) => conflictKey(x, y)))]);
      const last = [...all].map((k) => said.get(k)).filter(Boolean).sort((x, y) => when(y.at) - when(x.at))[0];
      c.decision = last && last.verdict !== 'reopen' ? last : null;
      c.also = alsoIn([...c.as, ...c.bs].map((f) => f.chapter), c.a, c.b);
      for (const k of ['as', 'bs', 'reported']) delete c[k];
    }
    const LEVELS = ['certain', 'possible', 'weak'];
    conflicts.sort((x, y) => LEVELS.indexOf(x.level) - LEVELS.indexOf(y.level) || place(x.a.chapter) - place(y.a.chapter) || place(x.b.chapter) - place(y.b.chapter));

    /* coverage */
    const chapterOfId = (id) => (kept.get(id) || removed.get(id) || ruled.get(id) || parseMention(id) || { chapter: '' }).chapter;
    const orderHash = (ids) => {
      const set = new Set(ids.map(chapterOfId));
      return hash(order.filter((id) => set.has(id)).sort(chapterOrder).join('|'));
    };
    const judged = (id) => { const c = checks[id]; return !!c && !!found[id] && c.rev === found[id].rev && c.order === orderHash(list(c.seen)); };
    const done = (c) => (Number(c.dropped) > 0 ? 'partial' : 'checked');
    const coverage = {};
    for (const id of order) {
      const failed = (((input.status || {}).chapters || {})[id] || {}).state === 'failed';
      const read = !!found[id] && found[id].rev === text.get(id).rev;
      coverage[id] = read && judged(id) ? done(checks[id]) : failed ? 'failed' : read ? 'read' : 'unread';
    }
    const typedFacts = facts.filter((f) => f.source === 'writer').map((f) => [f.fid, f.mode, f.how, f.by, f.truth, f.when, f.canon].join('|')).sort();
    const typedRules = rules.filter((r) => r.source === 'writer').map((r) => r.rid).sort();
    const writerRev = hash([...typedFacts, ...typedRules].join('\n'));
    if (typedFacts.length || typedRules.length) coverage._writer = checks._writer && checks._writer.rev === writerRev ? done(checks._writer) : 'read';

    const model = {
      entities: index.entities, names: index.names, facts, rules, mentions, coverage, recheck: [],
      unnamed: facts.filter((f) => !f.subject), conflicts, writerRev, orderHash,
      links: (s) => [...str(s).matchAll(/\[\[([^[\]|\n]+)(?:\|([^[\]\n]+))?\]\]/g)].map((m) => ({ target: m[1].trim(), shown: (m[2] || m[1]).trim(), entityId: resolve(m[1]) }))
    };
    const ctx = { order, text, facts, rules, kept, removed, note, before, chapterOrder, byId, mentions, orderHash, nameOf, index: null };
    Object.defineProperty(model, '_ctx', { value: ctx }); // for packet(); not part of the data

    // Facts to look at again: their words are gone, and no check has judged that yet
    const cut = new Set([...removed.values()].filter((f) => inBook.has(f.chapter) && (facts.includes(f) || !judged(f.chapter))));
    model.recheck = [...cut].sort((f, g) => place(f.chapter) - place(g.chapter)).map((fact) => {
      const partners = note(fact).ids.flatMap((id) => [...(against.get(id) || []), ...(against.get('x:' + id) || [])]).map((id) => kept.get(id)).filter((f) => f && !f.stale);
      const near = [...partners, ...closest(ctx, fact).map((r) => r.fact)].filter((f) => f.chapter !== fact.chapter);
      return { fact, related: [...new Set(near)].slice(0, 6) };
    });
    return model;
  }

  /* ---------------- what to compare a fact with ---------------- */

  const subjectKey = (f) => f.subject || '~' + noArticle(norm(f.subjectText));
  const bagOf = (f) => new Set(stems(`${f.subjectText} ${f.key} ${f.value}`));
  const byScore = (x, y) => y.score - x.score || (x.fact.source === 'pattern') - (y.fact.source === 'pattern') || x.i - y.i;

  // the facts in lists by word, entity and topic, so one lookup never walks the book
  function factIndex(ctx) {
    if (ctx.index) return ctx.index;
    const facts = ctx.facts.filter((f) => !f.stale);
    const lists = new Map();
    const put = (k, i) => { if (!lists.has(k)) lists.set(k, []); lists.get(k).push(i); };
    const sizes = facts.map((f, i) => {
      const bag = bagOf(f);
      for (const w of bag) put('w:' + w, i);
      for (const t of f.topics) put('t:' + t, i);
      put('s:' + subjectKey(f), i);
      if (ctx.note(f).valueId) put('v:' + ctx.note(f).valueId, i);
      return bag.size;
    });
    ctx.index = { facts, sizes, get: (k) => lists.get(k) || [] };
    return ctx.index;
  }

  // every fact that touches this fact or world rule, the closest first (design section 8.1)
  function closest(ctx, source) {
    const ix = factIndex(ctx);
    const isRule = source.rid !== undefined;
    const bag = isRule ? new Set(stems(source.text)) : bagOf(source);
    const hits = new Map();
    const hit = (i) => { if (!hits.has(i)) hits.set(i, { words: 0, topics: 0, subject: false, value: false }); return hits.get(i); };
    for (const w of bag) for (const i of ix.get('w:' + w)) hit(i).words++;
    for (const t of source.topics) for (const i of ix.get('t:' + t)) hit(i).topics++;
    if (!isRule) {
      for (const i of ix.get('s:' + subjectKey(source))) hit(i).subject = true;
      for (const i of [...ix.get('v:' + subjectKey(source)), ...ix.get('s:' + ctx.note(source).valueId)]) hit(i).value = true;
    }
    // a death and a later scene with the dead are about one thing, under two keys
    const haunts = (death, f) => death.key === 'alive' && death.mode === 'final' && f.key === 'present' && ctx.chapterOrder(death.chapter, f.chapter) < 0;
    const out = [];
    for (const [i, h] of hits) {
      const fact = ix.facts[i];
      let score = 3 * h.words / (bag.size + ix.sizes[i] - h.words || 1) + 0.5 * h.topics;
      if (isRule) score += h.topics || h.words >= 2 ? 2 : 0;
      else score += (h.subject ? 3 : 0) + (h.value ? 2 : 0) + ((fact.key === source.key && (h.subject || h.words >= 2)) || (h.subject && (haunts(source, fact) || haunts(fact, source))) ? 2 : 0);
      if (score >= 2 && fact !== source) out.push({ fact, score, i });
    }
    return out.sort(byScore);
  }

  /* ---------------- the packet ---------------- */

  const flat = (s) => str(s).replace(/\s+/g, ' ').trim();

  // changed: null for a chapter; { facts, rules } for the writer's own rows
  function makePacket(model, chapterId, changed, opts = {}) {
    const { cap = 40, perFact = 6, maxOwn = 150, maxRules = 12, maxMentions = 10, skip = 0 } = opts;
    const ctx = model._ctx;
    const own = changed ? [...new Set(list(changed.facts).map((id) => ctx.kept.get(id)).filter((f) => f && !f.stale))]
      : ctx.facts.filter((f) => f.chapter === chapterId && !f.stale);
    const removed = changed ? [] : [...new Set([...ctx.removed.values()].filter((f) => f.chapter === chapterId))];
    const rulesNow = ctx.rules.filter((r) => !r.dismissed);
    // a law this chapter states can be broken in a chapter that didn't change
    const ownRules = rulesNow.filter((r) => (changed ? list(changed.rules).includes(r.rid) : r.chapter === chapterId));

    const mine = new Set(own);
    const best = new Map(); // a related fact -> its best score and the fact of ours that gave it
    for (const from of [...own, ...removed, ...ownRules]) {
      const limit = from.rid === undefined ? perFact : changed ? Infinity : 2 * perFact;
      // a fact that says the same can't contradict ours, and forty chapters
      // of them would push out the one that does; a cut fact can be missed by one
      const agrees = mine.has(from) ? (f) => f.key === from.key && subjectKey(f) === subjectKey(from) && ctx.note(f).val.text === ctx.note(from).val.text : () => false;
      const top = closest(ctx, from).filter((r) => (changed ? !mine.has(r.fact) : r.fact.chapter !== chapterId) && !agrees(r.fact)).slice(0, limit);
      for (const r of top) if (!best.has(r.fact) || best.get(r.fact).score < r.score) best.set(r.fact, { ...r, from });
    }
    const ranked = [...best.values()].sort(byScore);
    const slice = ranked.slice(skip, skip + cap);

    // A long chapter's own facts go out in parts, one per packet. The ones
    // that this packet's related facts touch always come with them.
    const room = own.length > maxOwn ? Math.max(1, maxOwn - cap) : maxOwn;
    const part = cap > 0 ? Math.floor(skip / cap) : 0;
    const shown = new Set([...own.slice(part * room, (part + 1) * room), ...slice.map((r) => r.from)]);
    const ownShown = own.filter((f) => shown.has(f));
    const ownLeft = Math.max(0, own.length - (part + 1) * room);

    const topics = new Set([...own, ...removed].flatMap((f) => f.topics));
    const words = new Set([...own, ...removed].flatMap((f) => [...bagOf(f)]));
    const weight = (r) => (ownRules.includes(r) ? 1000 : 0) + r.topics.filter((t) => topics.has(t)).length + [...new Set(stems(r.text))].filter((w) => words.has(w)).length;
    const rules = rulesNow.length <= maxRules ? [...ownRules, ...rulesNow.filter((r) => !ownRules.includes(r))]
      : rulesNow.map((r) => ({ r, w: weight(r) })).filter((x) => x.w).sort((x, y) => y.w - x.w).slice(0, maxRules).map((x) => x.r);

    // where a later chapter names someone whose end is told
    const ended = new Map();
    for (const f of ctx.facts) {
      if (f.mode !== 'final' || !f.subject || f.stale || f.truth !== 'true' || f.when !== 'now' || !f.chapter) continue;
      if (!ended.has(f.subject) || ctx.before(f, ended.get(f.subject)) < 0) ended.set(f.subject, f);
    }
    const mentions = [...ended].flatMap(([entity, f]) => ctx.order
      .filter((c) => ctx.mentions[c][entity] && ctx.chapterOrder(f.chapter, c) < 0 && (c === chapterId || mine.has(f)))
      .map((c) => ({ id: `m:${c}:${entity}`, chapter: c, entity, quote: ctx.text.get(c).first[entity], after: f.fid })))
      .sort((x, y) => (y.chapter === chapterId) - (x.chapter === chapterId)).slice(0, maxMentions);

    const related = slice.map((r) => r.fact);
    const ids = [...ownShown.map((f) => f.fid), ...removed.map((f) => 'x:' + f.fid), ...related.map((f) => f.fid), ...rules.map((r) => r.rid), ...mentions.map((m) => m.id)];
    const line = (f, id) => `${id} [${f.chapter || 'plan'}] ${flat(ctx.nameOf(f))} | ${f.key} = ${flat(f.value)} | mode ${f.mode}, ${f.how}, by ${f.canon === 'planned' ? "the writer's plan" : flat(f.by)}, truth ${f.truth}, when ${f.when} | "${flat(f.quote)}"`;
    const text = [
      ['CHANGED CHAPTER ' + chapterId, ...ownShown.map((f) => line(f, f.fid))],
      ['REMOVED FROM THIS CHAPTER (in the old version, gone now)', ...removed.map((f) => line(f, 'x:' + f.fid))],
      ['RELATED FACTS FROM OTHER CHAPTERS', ...related.map((f) => line(f, f.fid))],
      ['MENTIONS', ...mentions.map((m) => `${m.id} [${m.chapter}] ${ctx.byId.get(m.entity).name} is named after ${m.after}: "${flat(m.quote)}"`)],
      ['WORLD RULES', ...rules.map((r) => `${r.rid} [${r.chapter || 'writer'}] RULE ${flat(r.text)}${r.quote ? ` | "${flat(r.quote)}"` : ''}`)]
    ].map((lines) => lines.join('\n')).join('\n\n');
    return { own: ownShown, removed, related, rules, mentions, dropped: Math.max(0, ranked.length - skip - cap) + ownLeft, ids, hash: hash([...ids].sort().join('|')), order: ctx.orderHash(ids), text };
  }
  const packet = (model, chapterId, opts) => makePacket(model, chapterId, null, opts);
  const writerPacket = (model, changed, opts) => makePacket(model, '_writer', changed || {}, opts);

  /* ---------------- the script's found files ---------------- */

  function joinEntities(all) {
    const out = new Map();
    for (const e of all) {
      const n = norm(e && e.name);
      if (!n) continue;
      if (!out.has(n)) out.set(n, { ...e, aliases: [] });
      const { aliases } = out.get(n);
      for (const a of list(e.aliases)) if (!aliases.some((x) => norm(x) === norm(a))) aliases.push(a);
    }
    return [...out.values()];
  }

  function mergeFound(chapter, passes) {
    const outs = list(passes).filter(Boolean);
    const join = (field, idOf) => {
      const out = new Map();
      outs.forEach((o, p) => {
        for (const x of list(o[field])) {
          const id = idOf(x);
          if (!out.has(id)) out.set(id, { item: { ...x }, seen: new Set() });
          const { item, seen } = out.get(id);
          item.topics = topicsOf([...list(item.topics), ...list(x.topics)]);
          seen.add(p);
        }
      });
      return [...out.values()];
    };
    return {
      entities: joinEntities(outs.flatMap((o) => list(o.entities))),
      facts: join('facts', (f) => fidOf(chapter, f)).map((x) => ({ ...x.item, passes: x.seen.size })),
      rules: join('rules', (r) => norm(r.quote) || rid(r.text)).map((x) => x.item)
    };
  }

  // Two reads of one text don't give the same facts. A fact the new read
  // misses stays while its words are in the chapter; it is "removed" only
  // when they are gone and nothing says it again. A removed fact then stays
  // until the caller names it in oldFound.judged (a check file has seen it)
  // and not in oldFound.keepRemoved (an open orphan conflict points to it).
  // So a caller that leaves a list out keeps too much and loses no cut.
  function reread(chapterId, html, oldFound, newFound) {
    const old = oldFound || {};
    const text = norm(plain(html).text);
    const spot = (x) => { const q = norm(x.quote); const at = findQuote(text, q); return { at, end: at + q.length }; };
    const touch = (p, q) => p.at >= 0 && q.at >= 0 && p.at < q.end && q.at < p.end;
    const about = (f) => norm(f.subject) + '|' + seedKeys(f.key).key;
    const states = (f, g) => about(f) === about(g) && normValue(f.value, seedKeys(f.key)).text === normValue(g.value, seedKeys(g.key)).text;
    const meets = (o, n) => about(o.f) === about(n.f) && touch(o.at, n.at);
    const agrees = (o, n) => states(o.f, n.f) || (meets(o, n) && (o.f.vtype === 'text' || n.f.vtype === 'text'));

    const fresh = list(newFound.facts).map((f) => ({ f, at: spot(f) }));
    const was = [...list(old.facts).map((f) => ({ f, at: spot(f) })), ...list(old.removed).map((f) => ({ f, at: spot(f), gone: true }))];
    const stays = was.filter((o) => o.at.at >= 0);
    // a sentence can hold two values ("from 12 to 13"): a new fact that an old one states replaces no other
    const told = new Set(fresh.filter((n) => stays.some((o) => agrees(o, n))));
    const facts = new Map();
    for (const o of stays) {
      const replaced = seedKeys(o.f.key).single && !fresh.some((n) => agrees(o, n)) && fresh.some((n) => !told.has(n) && meets(o, n));
      if (!replaced) facts.set(fidOf(chapterId, o.f), o.f);
    }
    for (const n of fresh) if (!told.has(n)) facts.set(fidOf(chapterId, n.f), n.f);

    const pending = new Set(list(old.keepRemoved));
    const judged = new Set(list(old.judged));
    const removed = new Map();
    for (const o of was) {
      const id = fidOf(chapterId, o.f);
      if (o.at.at >= 0 || [...facts.values()].some((f) => states(o.f, f)) || (o.gone && judged.has(id) && !pending.has(id))) continue;
      removed.set(id, o.f);
    }

    // World rules the same way: a law told in new words keeps its old ones,
    // so its id and its decisions hold. And the names that kept facts use.
    const oldRules = list(old.rules).filter((r) => spot(r).at >= 0);
    const newRules = list(newFound.rules).filter((r) => !oldRules.some((o) => touch(spot(o), spot(r))));
    const used = new Set([...facts.values(), ...removed.values()].flatMap((f) => [norm(f.subject), norm(f.value)]));
    const oldNames = list(old.entities).filter((e) => [e.name, ...list(e.aliases)].some((n) => used.has(norm(n))));
    return { ...newFound, entities: joinEntities([...list(newFound.entities), ...oldNames]), facts: [...facts.values()], rules: [...oldRules, ...newRules], removed: [...removed.values()] };
  }

  const api = {
    VERSION, SEED_KEYS, plain, norm, hash, rev, hasQuote, parseCsv, toCsv, slug, normValue, keyDef, fid, rid, conflictKey,
    build, packet, reread, writerPacket, mergeFound
  };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.NeoBible = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
