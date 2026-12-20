'use strict';

// EDITOR'S REVIEW, the fixed layer. An AI may propose a change of spelling
// or punctuation to a chapter and nothing else, and `guard` is the code that
// holds it to that: no AI, no network, no trust in the file a proposal came
// from. The rest finds where a proposal stands in the chapter now, counts
// the writer's habits, and turns chapters, reads and rulings into one model
// for the review pages.
//
// Plain JavaScript that also runs in Node (the tests and the PC script).
// It reads no file and no clock: the caller hands it everything.
// docs/superpowers/specs/2026-12-20-review-design.md says why.
//
// A wrongly refused fix costs a writer one hand edit. A wrongly accepted one
// changes the book. So every doubt here refuses.

(function (root) {
  const B = typeof module === 'object' && module.exports ? require('./bible.js') : root.NeoBible;
  const VERSION = 1;
  const SKILLS = ['opening', 'ending', 'clarity', 'blocking', 'want', 'conflict', 'cost', 'stakes', 'voice', 'interior', 'dialogue', 'image', 'detail', 'setup', 'pacing'];
  const AREAS = ['opening', 'clarity', 'scene', 'character', 'prose'];
  const GRADES = ['A', 'A-', 'B+', 'B', 'B-', 'C+', 'C', 'C-', 'D+', 'D', 'D-', 'F'];

  const str = (s) => (s == null ? '' : String(s));
  const list = (x) => (Array.isArray(x) ? x.filter((y) => y != null) : []);
  const splitBar = (s) => str(s).split('|').map((x) => x.trim()).filter(Boolean);
  const pick = (o, k) => (o && Object.hasOwn(o, k) ? o[k] : undefined);
  const literal = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  /* ---------------- words ---------------- */

  const LETTER = '[\\p{L}\\p{M}\\p{N}]';
  const OTHER = '[^\\p{L}\\p{M}\\p{N}]';
  const WORD = new RegExp(`${LETTER}+(?:’${LETTER}+)*`, 'gu');
  const ONE_LETTER = new RegExp(LETTER, 'u');
  const letter = (c) => c !== undefined && ONE_LETTER.test(c);
  const digit = (c) => c !== undefined && /\p{N}/u.test(c);
  const onlyLetters = (s) => s.replace(new RegExp(OTHER, 'gu'), '');
  // a straight apostrophe between letters becomes ’, as NEO types it
  const curl = (s) => s.normalize('NFC').replace(/(?<=[\p{L}\p{M}])'(?=[\p{L}\p{M}])/gu, '’');
  // a word as the dictionary is asked for it
  const bare = (w) => w.replace(/’/g, "'");
  const wordsIn = (s) => curl(str(s)).match(WORD) || [];
  // the words that tell one sentence from another
  const tellingWords = (s) => {
    const all = new Set(wordsIn(s).map((w) => w.toLowerCase()));
    const long = [...all].filter((w) => w.length > 3);
    return long.length ? long : [...all];
  };
  // how much of a's words b holds, 0 to 1
  function share(a, b) {
    const mine = tellingWords(a);
    const theirs = new Set(wordsIn(b).map((w) => w.toLowerCase()));
    return mine.length ? mine.filter((w) => theirs.has(w)).length / mine.length : 0;
  }

  // edits between two words: put in, take out, change, swap two neighbours
  function distance(a, b) {
    const d = [Array.from({ length: b.length + 1 }, (_, j) => j)];
    for (let i = 1; i <= a.length; i++) {
      d[i] = [i];
      for (let j = 1; j <= b.length; j++) {
        d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      }
    }
    return d[a.length][b.length];
  }

  function span(before, after) {
    let at = 0;
    while (at < before.length && at < after.length && before[at] === after[at]) at++;
    let end = 0;
    while (end < before.length - at && end < after.length - at && before[before.length - 1 - end] === after[after.length - 1 - end]) end++;
    return { at, cut: before.length - at - end, put: after.slice(at, after.length - end) };
  }

  /* ---------------- the guard ---------------- */

  const sets = (s) => s.split('|').map((x) => new Set(x.trim().split(' ')));
  const together = (all, a, b) => all.some((s) => s.has(a) && s.has(b));

  // Words that sound alike, which a writer mixes up. The first line is what
  // design section 19 allows by name; the rest are two edits apart.
  const SOUND = sets("its it's|their there they're|your you're|whose who's|to too two|then than|of off|were where|lead led"
    + '|pear pair pare|peace piece|break brake|great grate|meat meet mete|waist waste|peak peek|vain vein vane|bear bare|hair hare|fair fare|stair stare|stairs stares'
    + '|tail tale|sail sale|pail pale|mail male|main mane|plain plane|wear ware|principal principle|sole soul|pore pour poor|bore boar|idle idol|hoard horde|stake steak'
    + '|bail bale|gait gate|maid made|loan lone|vile vial|bridal bridle|hail hale|pain pane|vale veil|moat mote|hear here');
  // Forms of one word: a change from one to another is grammar, not spelling
  const FORMS = sets('lie lay laid lain lies lays|sit sat set sits sets|run ran runs|was were|is are am|has have had|rise rose raise risen|begin began begun|drink drank drunk'
    + '|sing sang sung|swim swam swum|come came|who whom|a an|hide hid had|fall fell|grow grew|know knew known|blow blew|throw threw|draw drew|fly flew|win won|hold held'
    + '|stand stood|get got|give gave|shake shook|take took|wake woke|break broke|speak spoke|steal stole|freeze froze|choose chose|write wrote writ|ride rode|drive drove'
    + '|find found|bind bound|grind ground|wind wound|hang hung|stick stuck|strike struck|dig dug|spin spun|cling clung|fling flung|sling slung|sting stung|swing swung'
    + '|wring wrung|ring rang rung|spring sprang sprung|shrink shrank shrunk|sink sank sunk|stink stank stunk|slink slunk|meet met|feed fed|bleed bled|breed bred'
    + '|speed sped|read red|light lit|slide slid|bite bit|shoot shot|lose lost|send sent|spend spent|lend lent|bend bent|rend rent|build built|make made|say said|pay paid'
    + '|hear heard|tell told|sell sold|feel felt|keep kept|sleep slept|sweep swept|creep crept|weep wept|leave left|mean meant|deal dealt|dream dreamt|learn learnt|burn burnt'
    + '|spell spelt|spill spilt|see saw seen|go went gone|do did done does|eat ate|bear bore|wear wore|tear tore|swear swore|weave wove|forgive forgave|become became'
    + '|forget forgot|stride strode|strive strove|tread trod|spit spat|shine shone|bid bade|slay slew|man men|woman women|foot feet|tooth teeth|goose geese|mouse mice|life live'
    + '|can could|will would|shall should|may might|moral amoral|typical atypical');
  const ENDINGS = ["'s", 's', 'es', 'ed', 'd', 'ing', 'ly', 'er', 'r', 'est', 'n', 'en'];
  // One letter in these changes who acts, where, when, how many, or whether
  const SMALL = new Set(('i you he she it we they me him her us them my your his hers its our ours their theirs yours mine who whom whose this that these those'
    + ' no not now nor none never here there where when then one two three four five six seven eight nine ten'
    + ' is am are was were be been has have had do did can will would in on at as if or and but').split(' '));
  const COMPOUND = /^(?:(?:any|every|some) (?:body|day|how|one|thing|time|where)|(?:my|your|him|her|it|one) self|(?:our|your|them) selves)$/;
  // typed without their apostrophe, these are words the dictionary knows
  const CONTRACTION = /^(?:can't|won't|he's|she's)$/;

  function sameStem(a, b) {
    const stems = (w) => [w, ...ENDINGS.filter((e) => w.endsWith(e)).map((e) => w.slice(0, -e.length))].filter((x) => x.length > 1);
    const of = new Set(stems(a));
    return stems(b).some((x) => of.has(x));
  }

  // A misspelled word can be two edits from its own opposite: "didnt" to
  // "did", "unhelpfull" to "helpful"
  const HELPER = /^(?:do|does|did|done|is|are|was|were|has|have|had|can|will|would|could|should|must|need|might|shall)$/;
  const NOT_HELPER = /^(?:do|does|did|is|are|was|were|has|have|had|ca|wo|would|could|should|must|need|might|sha)n'?t$/;
  const NEVER = 'no not nor none never nobody nothing nowhere neither cannot without noone'.split(' ');
  const small = (w) => SMALL.has(w) || SMALL.has(w.split("'")[0]) || HELPER.test(w) || NOT_HELPER.test(w);
  const PREFIX = /^(?:un|in|im|ir|il|dis|non|mis)/;
  function flips(x, y) {
    if (NOT_HELPER.test(x) || (/'t$/.test(x) && !/n't$/.test(y))) return true;
    // "didn", "couldt", "idont": what is left of a "not"; "nhappy": of an "un-"
    const more = (c) => x.split(c).length > y.split(c).length;
    if (HELPER.test(y) && (more('n') || more('t'))) return true;
    if (/^[uinmd]/.test(x) && x.slice(1) === y) return true;
    if (/n't$/.test(y) && !/[nt]$/.test(x)) return true;
    const drops = (long, short) => {
      const m = PREFIX.exec(long);
      return !!m && !short.startsWith(m[0]) && distance(long.slice(m[0].length), short) < distance(long, short);
    };
    return drops(x, y) || drops(y, x);
  }
  // "nto" is as near to "not" as it is to "to"
  const losesNever = (x, y) => (NEVER.includes(y) ? x[0] !== y[0] : NEVER.some((w) => distance(x, w) <= distance(x, y)));

  // letters of one alphabet, with none that only look like others
  const SCRIPTS = [/\p{Script=Latin}/u, /\p{Script=Cyrillic}/u, /\p{Script=Greek}/u];
  const honest = (a, b) => a.normalize('NFKC') === a && !/\p{Default_Ignorable_Code_Point}/u.test(a)
    && (!/\p{M}/u.test(a) || /\p{M}/u.test(b)) && SCRIPTS.every((s) => s.test(a) === s.test(b));

  // What a fix may never add or take out: every mark but , . ? ! quotes and the
  // hyphen of a compound, and those marks where they make a dash or an ellipsis
  function styleMarks(gap, inside) {
    const hyphen = inside && /^(?:-| -|- )$/.test(gap);
    return (gap.match(/\.(?:\s?\.){2,}|-{2,}|[^,.?!’‘“” ]/gu) || []).filter((m) => !(hyphen && m === '-')).join('');
  }
  function marksChanged(x, y) {
    let row = new Array(y.length + 1).fill(0); // the longest run of marks both have
    for (const c of x) {
      const next = [0];
      for (let j = 1; j <= y.length; j++) next[j] = c === y[j - 1] ? row[j - 1] + 1 : Math.max(row[j], next[j - 1]);
      row = next;
    }
    return x.length + y.length - 2 * row[y.length];
  }
  // marks that stand where no sentence has them: "know,the", "know ,the", "know- the"
  function misplaced(gap, left, right) {
    if (right !== undefined && /[,.?!”]$/.test(gap)) return true;
    if (left !== undefined && (/^[“‘]/.test(gap) || /^(?:- | -)$/.test(gap))) return true;
    // a space at the fragment's own edge would be the second one there
    if ((left === undefined && gap[0] === ' ') || (right === undefined && gap.slice(-1) === ' ')) return true;
    return /\s[,.?!”]|[,.?!][“‘]|,,| {2}/.test(gap);
  }
  // The marks and spaces between the letters, place by place: a dash that
  // moves to another word leaves the same marks in the fragment. `sides(i)`
  // gives the letters on both sides of place i.
  function compareMarks(gb, ga, sides) {
    const only = (s, re) => s.replace(re, '');
    let marks = 0;
    let quotes = 0;
    let tone = false;
    for (let i = 0; i < gb.length; i++) {
      const [x, y] = [gb[i], ga[i]];
      if (x === y) continue;
      const [left, right] = sides(i);
      // "3.14", "1,000", "-5"
      const sign = x.slice(-1) !== y.slice(-1) && (/[-.,]$/.test(x) || /[-.,]$/.test(y));
      if (digit(right) && (digit(left) || sign)) return { why: 'a number' };
      const inside = left !== undefined && right !== undefined;
      if (styleMarks(x, inside) !== styleMarks(y, inside)) return { why: 'a mark of style: a dash, a semicolon, a colon, an ellipsis, a bracket or a straight quote' };
      if (misplaced(y, left, right) && !misplaced(x, left, right)) return { why: 'a mark in the wrong place' };
      marks += marksChanged(x, y);
      if (only(x, /[^?!]/g) !== only(y, /[^?!]/g)) tone = true;
      const [qx, qy] = [only(x, /[^“”‘’]/g), only(y, /[^“”‘’]/g)];
      const apostrophe = inside && /^[’ ]?$/.test(x) && /^[’ ]?$/.test(y);
      if (qx !== qy && !apostrophe) quotes += Math.abs(qx.length - qy.length) > 1 ? 2 : 1;
    }
    // two places: a mark that moved, or a pair that turns telling into speech
    if (quotes > 1) return { why: 'changes which words are spoken' };
    if (marks > 3) return { why: 'too many marks at once' };
    return { marks, tone };
  }

  const no = (why, byHand = false) => ({ ok: false, why, byHand });

  // `fix` may carry the text around it (`pre`, `post`), as anchor() gives it.
  // Then the guard sees whole words at the edges. Without it, a change that
  // could join an edge to the next word is refused. Take them from the
  // chapter as it is now, not from a proof file.
  function guard(fix, ctx) {
    let missing = false;
    const known = ctx.known && ((w) => {
      const r = ctx.known(bare(w));
      if (r === undefined) missing = true;
      return !!r;
    });
    const suggest = ctx.suggest && ((w) => {
      const r = ctx.suggest(bare(w));
      if (!Array.isArray(r)) missing = true;
      return list(r).slice(0, 6).map((s) => bare(str(s)));
    });
    const out = judge(fix || {}, { ...ctx, known, suggest });
    return missing ? no('the dictionary has not answered') : out;
  }

  function judge(fix, ctx) {
    if (typeof fix.before !== 'string' || typeof fix.after !== 'string' || !fix.before.trim() || !fix.after.trim()) return no('empty');
    const after = curl(fix.after);
    if (curl(fix.before) === after) return no('no change');
    if (ctx.box) return no('a game box or poetry');
    if (/[\n\v\f\r\x85\u2028\u2029]/.test(fix.before + fix.after)) return no('a line break');
    if (fix.before.length > 80 || after.length > 80) return no('too long', true);

    const around = typeof fix.pre === 'string' && typeof fix.post === 'string';
    const [head, tail] = around ? [/\S*$/.exec(fix.pre)[0], /^\S*/.exec(fix.post)[0]] : ['', ''];
    const b = curl(head + fix.before + tail);
    const a = curl(head + fix.after + tail);
    const wb = b.match(WORD) || [];
    const wa = a.match(WORD) || [];
    if (!wb.length || !wa.length) return no('no word', true);
    if (!around && [new RegExp(`^${OTHER}*`, 'u'), new RegExp(`${OTHER}*$`, 'u')].some((edge) => {
      const [x, y] = [edge.exec(b)[0], edge.exec(a)[0]];
      return x && x !== y && /^[’‘'-]*$/.test(y);
    })) return no('could join the next word', true);

    const yes = (kind, group) => ({ ok: true, kind, group, after });
    const isOwn = (w) => !!ctx.own && !!(ctx.own(w) || ctx.own(bare(w)));
    const real = (w) => ctx.known(w) || writersWord(w, isOwn);

    if (onlyLetters(b).toLowerCase() === onlyLetters(a).toLowerCase()) return sameLetters();
    if (wb.length === wa.length) return oneWord();
    if (doubled(b, a)) return yes('doubled', 'check');
    return no(wa.length > wb.length ? 'adds a word' : 'takes a word out', true);

    // the same letters in the same order: marks, spaces and capitals
    function sameLetters() {
      const size = (w) => [...onlyLetters(w)].length;
      const between = b.split(WORD);
      let joins = 0;
      let capitals = 0;
      let apostrophes = 0;
      for (let i = 0, j = 0; i < wb.length || j < wa.length;) {
        const from = [wb[i]];
        const to = [wa[j]];
        let gap = size(wb[i++]) - size(wa[j++]);
        while (gap) {
          if (gap < 0) { gap += size(wb[i]); from.push(wb[i++]); } else { gap -= size(wa[j]); to.push(wa[j++]); }
        }
        if (from.length > 1 && to.length > 1) return no('moves the edge of a word');
        const [x, y] = [onlyLetters(from.join('')), onlyLetters(to.join(''))];
        if (x !== y) {
          const [c] = x;
          const rest = x.slice(c.length);
          if (y !== c.toUpperCase() + rest && y !== c.toLowerCase() + rest) return no('a capital inside a word');
          if (isOwn(from[0])) return no('the writer’s own word');
          if (y === 'i') return no('“I” is a capital');
          // a name has no form with a small letter
          if (c !== c.toLowerCase() && to.length === 1 && ctx.known && !real(to[0])) return no('not in the dictionary');
          capitals++;
        }
        if (from.length > 1 || to.length > 1) {
          if (/^’/.test(between[i])) return no('dialect');
          const bad = split(from, to, wb[i] || (around && /^\s*(\S*)/.exec(fix.post.slice(tail.length))[1]));
          if (bad) return bad;
          joins++;
        } else if (from[0].toLowerCase() !== to[0].toLowerCase()) {
          const bad = apostrophe(from[0], to[0]);
          if (bad) return bad;
          apostrophes++;
        }
      }
      // nothin’ keeps its mark
      if (/in’(?!\p{L})/iu.test(b) && (b.match(/in’(?!\p{L})/giu).length !== (a.match(/in’(?!\p{L})/giu) || []).length)) return no('dialect');
      if (joins > 1 || (joins && capitals)) return no('too much at once', true);
      if (capitals > 2) return no('too many capitals at once', true);
      const gaps = (s) => s.split(new RegExp(LETTER, 'u'));
      const chars = [...onlyLetters(b)];
      const m = compareMarks(gaps(b), gaps(a), (i) => [chars[i - 1], chars[i]]);
      if (m.why) return no(m.why, true);
      if (m.tone) return yes('tone', 'call');
      if (joins) return yes('join', 'check');
      if (capitals) return yes('capital', 'check');
      const trailing = (s) => s.replace(new RegExp(`(?<=${LETTER})’(?!\\S)`, 'gu'), '');
      return yes(apostrophes || trailing(b) === trailing(a) ? 'apostrophe' : 'punct', 'check');
    }

    function split(from, to, next) {
      if (/\p{N}/u.test(from.join(''))) return no('a number', true);
      if (from.some(isOwn)) return no('the writer’s own word');
      if (!ctx.known) return null;
      if (!to.every(real)) return no('not in the dictionary');
      // "it s": the space stands where the apostrophe goes
      if (ctx.english && from.length === 2 && /^(?:s|t|d|m|ll|re|ve)$/.test(from[1]) && to.join(' ') === from.join('’')) return null;
      if (!from.every(ctx.known)) return null;
      // both ways of writing it are words: "not able" is not "notable"
      const apart = (from.length > 1 ? from : to).join(' ').toLowerCase();
      return ctx.english && COMPOUND.test(apart) && next !== 'of' ? null : no('another word', true);
    }

    function apostrophe(x, y) {
      if (isOwn(x)) return no('the writer’s own word');
      if (!ctx.known) return null;
      if (!real(y)) return no('not in the dictionary');
      if (!ctx.known(x)) return null;
      const [p, q] = [bare(x).toLowerCase(), bare(y).toLowerCase()];
      const owner = (w) => /^\p{L}{3,}'s$/u.test(w);
      const plural = (owner(p) && !q.includes("'")) || (owner(q) && !p.includes("'"));
      const fine = ctx.english && (together(SOUND, p, q) || CONTRACTION.test(q)
        || (plural && !small(p) && !small(q) && !FORMS.some((s) => s.has(p) || s.has(q))));
      return fine ? null : no('another word', true);
    }

    function oneWord() {
      const at = wb.map((w, i) => i).filter((i) => wb[i] !== wa[i]);
      if (at.length !== 1) return no('more than one word', true);
      const [i] = at;
      const gb = b.split(WORD);
      const ga = a.split(WORD);
      const [x, y] = [bare(wb[i]).toLowerCase(), bare(wa[i]).toLowerCase()];
      if (digit(x + y)) return no('a number', true);
      if (writersWord(wb[i], isOwn)) return no('the writer’s own word');
      if (!honest(wa[i], wb[i])) return no('a letter that only looks right');
      if (/(.)\1\1/u.test(x)) return no('a drawn-out word');
      // goin’, ’em: an apostrophe beside the word stands for the letters put in
      const [front, back] = [/['’]$/.test(gb[i]), /^['’]/.test(gb[i + 1])];
      if ((back && (y.startsWith(x) || /in$/.test(x))) || (front && (y.endsWith(x) || gb[i] !== ga[i]))) return no('dialect');
      if (together(FORMS, x, y) && !together(SOUND, x, y)) return no('another form of the word', true);
      if (x.includes("'") && small(x) && !together(SOUND, x, y)) return no('a small word that carries the meaning', true);
      if (!together(SOUND, x, y) && flips(x, y)) return no('changes yes to no', true);
      const m = compareMarks(gb, ga, (n) => [n ? wb[n - 1].slice(-1) : undefined, n < wb.length ? wb[n][0] : undefined]);
      if (!ctx.known) return m.why ? no(m.why, true) : yes('word', m.tone ? 'call' : 'check');

      if (!real(wa[i])) return no('not in the dictionary');
      const d = distance(x, y);
      const isWord = ctx.known(wb[i]);
      if (isWord && !ctx.english) return no('another word', true);
      if (isWord && m.marks) return no('two errors at once', true);
      if (isWord && !together(SOUND, x, y)) {
        if (small(x) || small(y) || x.length < 2 || y.length < 2) return no('a small word that carries the meaning', true);
        if (sameStem(x, y)) return no('another form of the word', true);
        if (d > 1 || x.includes("'") !== y.includes("'")) return no('another word', true); // over, o'er
      }
      if (!isWord && losesNever(x, y)) return no('changes yes to no', true);
      if (!isWord && d > (x.length >= 8 ? 3 : 2)) return no('too far from the word typed', true);
      // "anhappy" is nearer to "unhappy" than to "happy"
      const offers = !isWord && ctx.suggest ? ctx.suggest(wb[i]) : [];
      if (offers.some((s) => distance(x, s.toLowerCase()) < d)) return no('another word is nearer', true);
      if (m.why) return no(m.why, true);
      const kind = isWord ? 'soundalike' : 'misspelling';
      if (m.tone) return yes(kind, 'call');
      return yes(kind, !isWord && sure(wb[i], wa[i], m.marks, offers) ? 'sure' : 'check');
    }

    // One button takes the whole Sure group. So it holds only a small-letter
    // slip in the telling whose answer the dictionary gives too, and no
    // doubt about the ending ("jumpd": jumped or jumps?)
    function sure(was, now, marks, offers) {
      const [x, y] = [bare(was), bare(now)];
      if (marks || ctx.inSpeech || x !== x.toLowerCase() || y !== y.toLowerCase() || small(y) || x.includes("'") !== y.includes("'")) return false;
      if (!offers.includes(y)) return false;
      const sorted = (w) => [...w].sort().join('');
      return sorted(x) === sorted(y) || (x[0] === y[0] && x.slice(-1) === y.slice(-1));
    }
  }

  // the writer's word, or its possessive or plural, in any case
  function writersWord(w, isOwn) {
    const s = bare(w);
    return [s, s.replace(/'s?$/, ''), s.replace(/'?s$/, ''), s.replace(/es$/, '')].filter(Boolean)
      .some((x) => isOwn(x) || isOwn(x.toLowerCase()) || isOwn(x[0].toUpperCase() + x.slice(1).toLowerCase()));
  }

  // is `after` the text `before` with one of two equal words, side by side, gone?
  function doubled(before, after) {
    const ws = [...before.matchAll(WORD)].map((m) => ({ w: m[0], at: m.index, end: m.index + m[0].length }));
    return ws.slice(1).some((two, i) => {
      const one = ws[i];
      if (one.w.toLowerCase() !== two.w.toLowerCase() || digit(one.w) || !/^ +$/.test(before.slice(one.end, two.at))) return false;
      return after === before.slice(0, one.end) + before.slice(two.end) || after === before.slice(0, one.at) + before.slice(two.at);
    });
  }

  /* ---------------- places ---------------- */

  const REACH = 32;
  const anchor = (text, at, length) => ({ pre: text.slice(Math.max(0, at - REACH), at), post: text.slice(at + length, at + length + REACH) });

  // how alike two strings are, 0 to 1, by the letter pairs they share
  function alike(a, b) {
    const pairs = (s) => {
      const m = new Map();
      for (let i = 0; i + 1 < s.length; i++) m.set(s.slice(i, i + 2), (m.get(s.slice(i, i + 2)) || 0) + 1);
      return m;
    };
    const [p, q] = [pairs(a), pairs(b)];
    let hit = 0;
    let total = 0;
    for (const [g, n] of p) { total += n; hit += Math.min(n, q.get(g) || 0); }
    for (const n of q.values()) total += n;
    return total ? (2 * hit) / total : 1;
  }

  // Does this stretch start and end at the edge of a word? "don" is not a
  // word of "don’t", nor "3" of "3.14".
  function wholeWords(text, at, end) {
    const cuts = (i) => {
      const [l, r] = [text[i - 1], text[i]];
      if (letter(l) && letter(r)) return true;
      const inner = (c) => (/['’]/.test(c || '') ? letter : /[.,]/.test(c || '') ? digit : () => false);
      return (inner(r)(l) && inner(r)(text[i + 1])) || (inner(l)(r) && inner(l)(text[i - 2]));
    };
    return !cuts(at) && !cuts(end);
  }

  function locate(text, fix) {
    const [before, pre, post] = [str(fix.before), str(fix.pre), str(fix.post)];
    if (!before) return -1;
    const places = [];
    for (let i = text.indexOf(before); i >= 0; i = text.indexOf(before, i + 1)) {
      const end = i + before.length;
      if (wholeWords(text, i, end)) places.push({ i, s: (alike(text.slice(Math.max(0, i - pre.length), i), pre) + alike(text.slice(end, end + post.length), post)) / 2 });
    }
    places.sort((p, q) => q.s - p.s);
    if (!places.length || places[0].s < 0.6 || (places.length > 1 && places[0].s - places[1].s < 0.2)) return -1;
    return places[0].i;
  }

  function nowPara(paras, para) {
    let best = -1;
    let top = 0;
    list(paras).forEach((p, i) => {
      const text = typeof p === 'string' ? p : p.text;
      const s = share(para, text);
      const rank = s + share(text, para) / 100; // of two that hold as many words, the closer one
      if (s >= 1 / 3 && rank > top) { best = i; top = rank; }
    });
    return best;
  }

  // where an AI's quote stands: its quotation marks and spaces can differ from
  // the page's. `para` is the paragraph it was read in, for a quote that stands twice.
  function quoteAt(text, quote, para) {
    const q = B.norm(quote);
    if (!q) return -1;
    const re = new RegExp(literal(q).replace(/'/g, "['\u2018\u2019\u201a\u201b]").replace(/"/g, '["\u201c\u201d\u201e\u201f]').replace(/ /g, '\\s+'), 'giu');
    const places = [...text.matchAll(re)].filter((m) => wholeWords(text, m.index, m.index + m[0].length)).map((m) => m.index);
    const home = para ? text.indexOf(para) : -1;
    const there = home < 0 ? undefined : places.find((i) => i >= home && i < home + para.length);
    return there !== undefined ? there : places.length ? places[0] : -1;
  }

  /* ---------------- speech ---------------- */

  // Is this place inside words that someone says? When the marks don't tell, yes.
  function inSpeech(text, at) {
    if (/^\s*[-\u2013\u2014]/.test(text) || (text.match(/"/g) || []).length % 2) return true;
    let double = false;
    let single = false;
    for (let i = 0; i < at; i++) {
      const c = text[i];
      if (c === '"') double = !double;
      else if ('\u201c\u201e\u00ab'.includes(c)) double = true;
      else if ('\u201d\u00bb'.includes(c)) { double = false; single = false; } else if ("\u2018'".includes(c) && !letter(text[i - 1]) && letter(text[i + 1])) single = true;
      // ’ after a letter can be a possessive, so only one after a mark closes
      else if ("\u2019'".includes(c) && /[.,!?\u2026\u2014-]/.test(text[i - 1] || '')) single = false;
    }
    // a closing mark ahead with no opening one before it
    const next = /[\u201c\u201d\u201e\u00ab\u00bb]/.exec(text.slice(at));
    return double || single || (!!next && '\u201d\u00bb'.includes(next[0]));
  }

  /* ---------------- fixes with no AI ---------------- */

  const boxLine = (s) => /^\s*\[.*\]\s*$/.test(s);

  // Where a quotation mark of this paragraph lacks its pair, or -1. Speech
  // that runs on has no closing mark, and the next paragraph opens with one.
  function unpaired(text, next) {
    if (text.includes('„') || text.split('“').length === text.split('”').length) return -1;
    let open = -1;
    for (const m of text.matchAll(/[“”]/g)) {
      if (m[0] === '“') {
        if (open >= 0) return open;
        open = m.index;
      } else if (open < 0) return 0; // the opening mark is missing
      else open = -1;
    }
    return next && /^\s*["“]/.test(next.text) ? -1 : open;
  }

  // `p` counts paragraphs from 1, as the proofreader's prompt does; `at` is
  // the place in that paragraph
  function fixedFixes(paras) {
    const fixes = [];
    const byhand = [];
    list(paras).forEach((para, n) => {
      const text = para.text;
      if (para.box || boxLine(text)) return;
      const add = (m, after) => fixes.push({ p: n + 1, at: m.index, before: m[0], after });
      for (const m of text.matchAll(/(?<![\p{L}\p{M}\p{N}'’-])([\p{L}\p{M}]+) +\1(?![\p{L}\p{M}\p{N}-]|['’]\p{L})/giu)) if (!/^(?:had|that)$/i.test(m[1])) add(m, m[1]);
      for (const m of text.matchAll(/([\p{L}\p{M}\p{N}]+(?:['’][\p{L}\p{M}]+)*)”,/gu)) add(m, m[1] + ',”');
      // not the first dot of a spaced ellipsis
      for (const m of text.matchAll(/([\p{L}\p{M}\p{N}]+(?:['’][\p{L}\p{M}]+)*[”’!?]*) +([,.;:!?])(?=[\s”’]|$)(?! ?\.)/gu)) add(m, m[1] + m[2]);
      const at = unpaired(text, paras[n + 1]);
      if (at >= 0) {
        const rest = text.slice(at);
        const quote = rest.length > 60 ? rest.slice(0, 60).replace(/\s+\S*$/, '') : rest;
        byhand.push({ p: n + 1, at, quote, why: 'The quotation marks of this paragraph do not pair. That is right when the speech runs on into the next paragraph.' });
      }
    });
    return { fixes, byhand };
  }

  /* ---------------- habits ---------------- */

  const per1000 = (n, words) => (words ? Math.round((n / words) * 10000) / 10 : 0);

  // whole words that no hyphen joins to another: "felt-lined" is not "felt"
  function habitCounts(text, habits) {
    const lines = str(text).split('\n').filter((l) => !boxLine(l)).map(B.norm);
    const total = lines.reduce((n, l) => n + wordsIn(l).length, 0);
    const out = {};
    for (const h of list(habits)) {
      const words = list(h.words).map(B.norm).filter(Boolean).sort((a, b) => b.length - a.length);
      const re = words.length && new RegExp(`(?<!${LETTER}['-]?)(?:${words.map(literal).join('|')})(?!['-]?${LETTER})`, 'gu');
      const n = re ? (lines.join('\n').match(re) || []).length : 0;
      out[h.id] = { n, per1000: per1000(n, total) };
    }
    return out;
  }

  /* ---------------- keys ---------------- */

  const key = (mark, ...parts) => mark + B.hash(parts.join('|'));
  const ids = {
    note: (chapter, skill, quote) => key('n', chapter, skill, B.norm(quote)),
    pass: (chapter, title) => key('p', chapter, B.norm(title)),
    keeper: (chapter, quote) => key('k', chapter, B.norm(quote)),
    habit: (words) => key('h', ...list(words).map(B.norm).sort()),
    fix: (chapter, f) => key('x', chapter, str(f.before), str(f.after), str(f.pre), str(f.post))
  };
  // 'word' is the guard's answer without a dictionary: the script asks with it
  function keepKey(fix, kind) {
    if (kind === 'misspelling' || kind === 'word') {
      const [wb, wa] = [wordsIn(fix.before), wordsIn(fix.after)];
      const i = wb.findIndex((w, n) => w !== wa[n]);
      if (i >= 0) return 'w:' + bare(wb[i]).toLowerCase();
    }
    return fix.id || ids.fix(fix.chapter, fix);
  }

  /* ---------------- rulings and grades ---------------- */

  const time = (s) => Date.parse(s) || 0;
  // the newest row for each key; `reopen` clears it
  function ruled(marks) {
    const last = new Map();
    for (const m of list(marks)) if (m.key && (!last.has(m.key) || time(m.at) >= time(last.get(m.key).at))) last.set(m.key, m);
    for (const [k, m] of last) if (m.verdict === 'reopen') last.delete(k);
    return last;
  }

  // `rulings` are rows of marks-*.csv. A note's row names no skill, but its key
  // was made from one. A pass's row holds the quotes of its notes, | between them.
  function dropRuled(read, rulings) {
    const out = [...ruled(rulings).values()].filter((r) => r.verdict === 'not' && r.reason_kind !== 'later');
    const keys = new Set(out.map((r) => r.key));
    const points = out.filter((r) => r.kind === 'note' || r.kind === 'pass').flatMap((r) => {
      const skill = r.skill || SKILLS.find((s) => ids.note(read.chapter, s, r.quote) === r.key) || '';
      return (r.kind === 'pass' ? splitBar(r.quote) : [str(r.quote)]).map((quote) => ({ quote, skill }));
    });
    const again = (skill, n) => keys.has(n.id) || points.some((r) => (!r.skill || r.skill === skill) && share(n.quote, r.quote) >= 0.5);
    return {
      ...read,
      passes: list(read.passes).filter((p) => !keys.has(p.id)).map((p) => ({ ...p, notes: list(p.notes).filter((n) => !again(p.skill, n)) })).filter((p) => p.notes.length),
      habits: list(read.habits).filter((h) => !keys.has(h.id || ids.habit(h.words)))
    };
  }

  const gradeView = (grades) => list(grades && grades.areas).map((a) => {
    const runs = list(a.grades).map((g) => GRADES.indexOf(g)).filter((i) => i >= 0).sort((x, y) => x - y);
    return runs.length ? { area: a.area, mid: GRADES[runs[Math.floor(runs.length / 2)]], low: GRADES[runs[runs.length - 1]], high: GRADES[runs[0]] } : null;
  }).filter(Boolean);
  function gradeMoved(now, then) {
    const at = (g) => GRADES.indexOf(g);
    if (at(now.low) < at(then.high)) return 'up';
    return at(now.high) > at(then.low) ? 'down' : 'same';
  }

  /* ---------------- the model ---------------- */

  // a poetry line is as closed to a fix as a box line, which is all that plain() marks
  const readable = (html) => B.plain(str(html).replace(/(<p\b[^>]*\bclass\s*=\s*["'][^"']*)\bpoetry\b/gi, '$1litrpg'));
  const storyChapters = (input) => list(input.order).filter((id) => pick(input.chapters, id) !== undefined);

  // every proposed fix of a chapter with the place it stands now, or at: -1
  function placed(input, id, page) {
    const out = list((pick(input.proof, id) || {}).fixes).map((f) => ({ ...f, before: str(f.before), after: str(f.after), source: 'ai', at: locate(page.text, f) }));
    const { fixes, byhand } = fixedFixes(page.paras);
    for (const f of fixes) {
      if (!input.english && /\s[;:!?]$/.test(f.before)) continue; // French sets a space there
      const at = page.paras[f.p - 1].start + f.at;
      out.push({ before: f.before, after: f.after, why: '', source: 'fixed', at, ...anchor(page.text, at, f.before.length) });
    }
    return { fixes: out, byhand };
  }

  function wordsToCheck(input) {
    const out = new Set();
    for (const id of storyChapters(input)) {
      const page = readable(input.chapters[id]);
      for (const f of placed(input, id, page).fixes) {
        if (f.at < 0) continue;
        const { pre, post } = anchor(page.text, f.at, f.before.length);
        for (const s of [f.before, f.after]) for (const w of wordsIn(/\S*$/.exec(pre)[0] + s + /^\S*/.exec(post)[0])) out.add(bare(w));
      }
    }
    return [...out];
  }

  // a name of several words protects each of them but its small ones
  function ownWords(input, marks) {
    const all = new Set();
    for (const entry of list(input.own)) {
      const parts = wordsIn(entry);
      for (const w of parts) if (parts.length === 1 || !/^(?:the|an?|of|and|in|on)$/i.test(w)) all.add(bare(w));
    }
    for (const m of marks.values()) if (m.verdict === 'keep' && m.key.startsWith('w:')) all.add(m.key.slice(2));
    return (w) => all.has(bare(w)) || all.has(bare(w).toLowerCase());
  }

  // words in one text that the other lacks, both ways
  function wordsApart(a, b) {
    const count = new Map();
    for (const w of wordsIn(a)) count.set(w, (count.get(w) || 0) + 1);
    for (const w of wordsIn(b)) count.set(w, (count.get(w) || 0) - 1);
    return [...count.values()].reduce((n, x) => n + Math.abs(x), 0);
  }

  // The characters of a paragraph that a fix changes: the smallest change,
  // however many words the fix holds. A change of letters takes its whole word.
  function changed(text, at, before, after) {
    const cut = span(text, text.slice(0, at) + after + text.slice(at + before.length));
    let [from, to] = [cut.at, cut.at + cut.cut];
    if (letter(onlyLetters(text.slice(from, to) + cut.put)[0])) {
      while (from > 0 && /[\p{L}\p{M}\p{N}’']/u.test(text[from - 1])) from--;
      while (to < text.length && /[\p{L}\p{M}\p{N}’']/u.test(text[to])) to++;
    }
    return { from, to };
  }

  function build(input) {
    const marks = ruled(input.marks);
    const isOwn = ownWords(input, marks);
    const order = storyChapters(input);
    const pages = new Map(order.map((id) => [id, readable(input.chapters[id])]));
    const model = { chapters: {}, fixes: [], byHand: [], skipped: {}, proofState: {}, habits: [], keepers: {}, brief: str(input.brief) };

    // what is known of one script file: is it there, asked for, failed, and how old
    function fileState(file, id, kind) {
      const asked = list(input.asks).filter((a) => a.chapter === id && a.kind === kind).sort((a, b) => time(b.at) - time(a.at))[0];
      const askedAt = asked ? asked.at : null;
      const done = file ? time(file.at) : 0;
      const fail = pick((input.status || {}).chapters, id);
      const failedAt = fail && fail.state === 'failed' && (!fail.kind || fail.kind === kind) ? time(fail.at) || time(askedAt) : 0;
      let state = file ? 'read' : 'none';
      if (time(askedAt) > done) state = 'asked';
      if (failedAt && failedAt >= time(askedAt) && failedAt >= done) state = 'failed';
      const text = pages.get(id).text;
      let wordsChanged = 0;
      if (file && file.rev !== B.rev(input.chapters[id])) {
        // A file with the text it read gives the exact count. Without it only
        // the change in length is known, and null when not even that.
        if (typeof file.text === 'string') wordsChanged = wordsApart(file.text, text);
        else wordsChanged = file.words ? Math.abs(wordsIn(text).length - file.words) : null;
      }
      return { state, askedAt, readAt: file ? str(file.at) : null, wordsThen: file ? file.words || null : null, wordsChanged };
    }

    // keepers first: a pass can point to one in another chapter
    const keepers = new Map();
    for (const id of order) {
      for (const k of list((pick(input.read, id) || {}).keepers)) {
        const keeper = { id: k.id || ids.keeper(id, k.quote), chapter: id, quote: str(k.quote), skill: str(k.skill), why: str(k.why), at: quoteAt(pages.get(id).text, k.quote) };
        keepers.set(keeper.id, keeper);
        if (!Object.hasOwn(model.keepers, keeper.skill)) model.keepers[keeper.skill] = [];
        model.keepers[keeper.skill].push(keeper);
      }
    }

    const noteView = (id, skill, n, passRuled) => {
      const page = pages.get(id);
      const noteId = n.id || ids.note(id, skill, n.quote);
      const there = B.hasQuote(page.text, n.quote);
      const near = there ? -1 : nowPara(page.paras, n.para);
      return {
        id: noteId, quote: str(n.quote), note: str(n.note), para: str(n.para),
        at: there ? quoteAt(page.text, n.quote, str(n.para)) : -1,
        state: passRuled || marks.has(noteId) ? 'ruled' : there ? 'open' : 'rewritten',
        now: near < 0 ? null : page.paras[near].text
      };
    };
    const passView = (id, read, p) => {
      const passId = p.id || ids.pass(id, p.title);
      const mark = marks.get(passId);
      const state = !mark ? 'open' : mark.verdict === 'done' ? 'done' : mark.reason_kind === 'later' ? 'later' : 'ruled';
      const notes = list(p.notes).map((n) => noteView(id, p.skill, n, state === 'ruled'));
      const second = pick(read.second, passId);
      return {
        id: passId, title: str(p.title), skill: str(p.skill), level: str(p.level), why: str(p.why), rule: str(p.rule), try: str(p.try), demo: str(p.demo),
        model: keepers.get(p.model) || null,
        state,
        ready: notes.every((n) => n.state !== 'open'),
        second: second ? { verdict: str(second.verdict), why: str(second.why), at: str(second.at) } : null,
        notes
      };
    };
    const gradesOf = (id, read) => {
      const older = list(input.past).filter((r) => r.chapter === id && time(r.at) < time(read.at)).sort((a, b) => time(b.at) - time(a.at))[0];
      const then = gradeView(older && older.grades);
      return gradeView(read.grades).map((g) => {
        const raw = read.grades.areas.find((a) => a && a.area === g.area);
        const was = then.find((t) => t.area === g.area);
        return { ...g, quote: str(raw.quote), reason: str(raw.reason), moved: was ? gradeMoved(g, was) : null };
      });
    };

    for (const id of order) {
      const read = pick(input.read, id);
      const proof = pick(input.proof, id);
      const passes = list(read && read.passes).map((p) => passView(id, read, p));
      model.chapters[id] = {
        ...fileState(read, id, 'review'),
        letter: str(read && read.letter),
        unsure: list(read && read.unsure).map(str),
        passes: [...passes.filter((p) => p.state !== 'later'), ...passes.filter((p) => p.state === 'later')],
        keepers: [...keepers.values()].filter((k) => k.chapter === id),
        grades: read ? gradesOf(id, read) : [],
        mechanics: proof && proof.words ? { per1000: per1000(list(proof.fixes).length + list(proof.byhand).length, proof.words) } : null
      };
      const { state, askedAt, readAt, wordsChanged } = fileState(proof, id, 'proof');
      model.proofState[id] = { state, askedAt, readAt, wordsChanged };
      proofread(id, pages.get(id), proof);
    }

    function proofread(id, page, proof) {
      const taken = [];
      let gone = 0;
      const { fixes, byhand } = placed(input, id, page);
      const answers = { known: (w) => pick(input.known, w), suggest: (w) => pick(input.suggest, w), own: isOwn, english: !!input.english };
      for (const f of fixes) {
        if (f.at < 0) {
          // a fix that the writer took left its new words in this place
          if (!f.after || locate(page.text, { ...f, before: curl(f.after) }) < 0) gone++;
          continue;
        }
        const para = page.paras.find((p) => f.at >= p.start && f.at < p.start + p.text.length);
        const around = anchor(page.text, f.at, f.before.length);
        const start = f.at - para.start;
        const verdict = guard({ before: f.before, after: f.after, ...around }, {
          ...answers, box: para.box || boxLine(para.text), inSpeech: inSpeech(para.text, start + span(f.before, f.after).at)
        });
        const fixId = ids.fix(id, f);
        if (!verdict.ok) {
          if (verdict.byHand && !marks.has(fixId)) model.byHand.push({ id: fixId, chapter: id, at: f.at, quote: f.before, why: str(f.why) || verdict.why, source: 'guard' });
          continue;
        }
        // One change for each place: two answers for one slip must never both be
        // made. A fix the writer kept out still holds its place, so its twin
        // from the other source stays away too.
        const { from, to } = changed(para.text, start, f.before, verdict.after);
        if (taken.some((t) => t.para === para && (t.from === from || (from < t.to && t.from < to)))) continue;
        taken.push({ para, from, to });
        if (marks.has(fixId) || marks.has(keepKey({ ...f, id: fixId }, verdict.kind))) continue;
        model.fixes.push({ id: fixId, chapter: id, at: f.at, before: f.before, after: verdict.after, ...around, kind: verdict.kind, group: verdict.group, why: str(f.why), source: f.source });
      }
      const hand = (row, at, source) => {
        const rowId = ids.fix(id, { before: row.quote, after: '', pre: row.pre, post: row.post });
        if (!marks.has(rowId)) model.byHand.push({ id: rowId, chapter: id, at, quote: str(row.quote), why: str(row.why), source });
      };
      // a By hand row whose words are gone was done by hand: nothing was skipped
      for (const r of list(proof && proof.byhand)) if (B.hasQuote(page.text, r.quote)) hand(r, locate(page.text, { ...r, before: r.quote }), 'ai');
      for (const r of byhand) {
        const at = page.paras[r.p - 1].start + r.at;
        hand({ ...r, ...anchor(page.text, at, r.quote.length) }, at, 'fixed');
      }
      model.skipped[id] = gone;
    }

    const habits = new Map();
    const habit = (h, words, source) => {
      const habitId = str(h.id) || ids.habit(words);
      if (words.length && !habits.has(habitId) && !marks.has(habitId)) habits.set(habitId, { id: habitId, label: str(h.label), words, why: str(h.why), source, counts: {} });
    };
    for (const h of list(input.habits)) habit(h, splitBar(h.words), 'writer');
    for (const id of order) for (const h of list((pick(input.read, id) || {}).habits)) habit(h, list(h.words).map(str), 'ai');
    model.habits = [...habits.values()];
    for (const id of order) {
      const counts = habitCounts(pages.get(id).paras.filter((p) => !p.box).map((p) => p.text).join('\n'), model.habits);
      for (const h of model.habits) h.counts[id] = counts[h.id];
    }
    return model;
  }

  const api = {
    VERSION, SKILLS, AREAS, GRADES, guard, distance, span, anchor, locate, nowPara, fixedFixes, habitCounts, inSpeech,
    ids, keepKey, wordsToCheck, build, dropRuled, gradeView, gradeMoved
  };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.NeoReview = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
