'use strict';

/* ================================================================== */
/*  A SCRIPT'S LINES                                                   */
/*  What each line of a screenplay is, told from its words. The one    */
/*  place that says so: the editor's colors, the check, the exports    */
/*  and any program that reads a script all ask here, and              */
/*  scripts/script-lines.examples.json holds the examples they share.  */
/*  Plain functions of text, no page and no NEO, so they also run on   */
/*  their own in Node.                                                 */
/*                                                                    */
/*  The standard screenplay, and two things it doesn't have: a line    */
/*  that starts with / is a shot, and a script for a game branches in  */
/*  Ren'Py's words, one to a line and with no indenting: label, jump,  */
/*  call, menu, "a choice", if, elif, else, end, return and $.         */
/* ================================================================== */

const SCRIPT_SHOT_MARK = '/';
const SCRIPT_PLAIN_MARK = '!'; // Fountain's own: this line is action, whatever it looks like
const SCRIPT_PAIR_MARK = '^'; // Fountain's own: after a name, this speech is said together with the one before it
const SCRIPT_WORDS = ['label', 'jump', 'call', 'menu', 'if', 'elif', 'else', 'end', 'return'];
const SCRIPT_SCREEN_WORDS = ['SUPER', 'TITLE CARD', 'CHYRON'];
const SCRIPT_CAMERA_WORDS = ['INSERT', 'CLOSE ON', 'CLOSE UP', 'CLOSE-UP', 'CLOSEUP', 'EXTREME CLOSE', 'MEDIUM CLOSE', 'ECU', 'ANGLE ON', 'NEW ANGLE', 'REVERSE ANGLE', 'POV',
  'WIDE SHOT', 'WIDE ON', 'WIDE ANGLE', 'MEDIUM SHOT', 'TWO SHOT', 'ESTABLISHING SHOT', 'TRACKING SHOT', 'AERIAL SHOT', 'OVER THE SHOULDER', 'BACK TO SCENE'];
const SCRIPT_SEQUENCE_WORDS = ['INTERCUT', 'MONTAGE', 'SERIES OF SHOTS', 'FLASHBACK', 'DREAM SEQUENCE', 'FREEZE FRAME', 'SPLIT SCREEN'];
const SCRIPT_TRANSITIONS = ['CUT TO:', 'DISSOLVE TO:', 'SMASH CUT TO:', 'MATCH CUT TO:', 'JUMP CUT TO:', 'HARD CUT TO:', 'TIME CUT:', 'FADE OUT.', 'FADE TO BLACK.', 'INTERCUT WITH:'];
const SCRIPT_HEAD_RE = /^(?:INT\.?\/EXT|INT\/EXT|I\/E|INT|EXT|EST)(?:\.|\s)/i;

const scriptAny = (words) => words.map((w) => w.replace(/\./g, '\\.')).join('|');
const SCRIPT_CAMERA_RE = new RegExp(`^(?:${scriptAny(SCRIPT_CAMERA_WORDS)})(?![\\p{L}\\p{N}])|^[^.!?]*['’]S POV(?![\\p{L}\\p{N}])`, 'u');
// headings in capitals and a corner of the same place ("ON THE STAIRS"):
// short, but nobody's name
const SCRIPT_NOBODY_RE = new RegExp(`^(?:(?:END )?(?:${scriptAny(SCRIPT_SEQUENCE_WORDS)})|${scriptAny(SCRIPT_SCREEN_WORDS)})(?![\\p{L}\\p{N}])|^(?:ON|IN|AT|BY|UNDER|BEHIND|BEYOND|INSIDE|OUTSIDE|ACROSS|ABOVE|BELOW) THE `, 'u');

// A line as it's compared: every kind of space is one space and none at the
// ends, and curly quotes, which an iPad types by itself, are straight ones
const scriptTidy = (t) => String(t === undefined || t === null ? '' : t).replace(/[\u200b\ufeff]/g, '').replace(/[\s\u00a0]+/g, ' ').trim();
const scriptStraight = (t) => t.replace(/[\u201c\u201d\u201e]/g, '"').replace(/[\u2018\u2019]/g, "'");
const SCRIPT_NAME = '[\\p{L}_][\\p{L}\\p{N}_]*';

// A condition: names, numbers and "words", joined by and, or, not, brackets
// and == != >= <= > <. null when it isn't one: "if he runs, she follows" is
// a sentence. Else the names it asks about: [{ name, call }]
function scriptCondition(text) {
  const src = scriptStraight(text);
  const tokens = [];
  const re = /\s*(?:(\d+(?:\.\d+)?)|([\p{L}_][\p{L}\p{N}_]*)|("[^"]*"|'[^']*')|(==|!=|>=|<=|[<>()]))/uy;
  let at = 0;
  while (at < src.trimEnd().length) {
    re.lastIndex = at;
    const m = re.exec(src);
    if (!m) return null;
    const word = m[2] && m[2].toLowerCase();
    tokens.push(m[2] && !['and', 'or', 'not'].includes(word) ? { name: m[2] } : m[1] || m[3] ? { value: true } : { op: word || m[4] });
    at = re.lastIndex;
  }
  const names = [];
  let k = 0;
  const op = (...ops) => tokens[k] && ops.includes(tokens[k].op) && !!++k;
  const one = () => {
    if (op('not')) return one();
    if (op('(')) return any() && op(')');
    const x = tokens[k];
    if (!x || x.op) return false;
    k++;
    if (x.name) {
      const call = op('(');
      if (call && !op(')')) return false;
      names.push({ name: x.name, call });
    }
    return true;
  };
  const compared = () => one() && (op('==', '!=', '>=', '<=', '>', '<') ? one() : true);
  const any = () => { do { if (!compared()) return false; } while (op('and', 'or')); return true; };
  return tokens.length && any() && k === tokens.length ? names : null;
}

const scriptIsShot = (t) => String(t || '').trimStart().startsWith(SCRIPT_SHOT_MARK);

// Two people at once: whether a name carries the mark, and the name without it
const scriptIsSecond = (t) => scriptTidy(t).endsWith(SCRIPT_PAIR_MARK);
const scriptNoPairMark = (t) => String(t || '').replace(/\s*\^\s*$/, '');
// The pairs in a script: [{ first, second, to }], the lines of the two names
// and where the second speech ends (the line after it). A pair is two
// speeches with nothing between them but a shot or an empty line, the second
// name with the mark; a line that starts a page of its own (newPage) keeps
// them apart. Two at the most: a third with the mark has nobody left
function scriptPairs(lines) {
  const kind = lines.map(({ type, text }) => (!scriptTidy(text) ? 'gap' : type === 'character' ? 'name' : type === 'dialogue' || type === 'paren' ? 'said' : type === 'shot' ? 'gap' : 'other'));
  const out = [];
  let before = -1; // the name of the speech right above, still free
  for (let i = 0; i < lines.length; i++) {
    if (kind[i] === 'other') before = -1;
    if (kind[i] !== 'name') continue;
    let to = i + 1;
    for (let k = to; k < lines.length && (kind[k] === 'said' || kind[k] === 'gap'); k++) if (kind[k] === 'said') to = k + 1;
    if (before >= 0 && scriptIsSecond(lines[i].text) && !lines.slice(before + 1, to).some((l) => l.newPage)) {
      out.push({ first: before, second: i, to });
      before = -1;
    } else before = i;
  }
  return out;
}

// Ren'Py's words, or null. Capitals don't matter in the word, and a colon
// at the end is as good as none
function scriptGameLine(text) {
  const s = scriptStraight(scriptTidy(text));
  if (s.startsWith('$')) return s.slice(1).trim() ? { kind: 'game', text: s.slice(1).trim() } : null;
  const first = (s.match(/^([a-z]+)(?![\p{L}\p{N}_'])/iu) || [])[1];
  const word = first && first.toLowerCase();
  if (!word || !SCRIPT_WORDS.includes(word)) return null;
  const rest = s.slice(first.length).replace(/\s*:$/, '').trim();
  if (word === 'else' || word === 'end' || word === 'return') return rest ? null : { kind: word };
  if (word === 'if' || word === 'elif') {
    const names = rest && scriptCondition(rest);
    return names ? { kind: word, when: rest, names } : null;
  }
  if (word === 'menu') {
    if (!rest) return { kind: 'menu' };
    // menu THE KITCHEN, 1915: a title and the time on the clock
    const m = rest.match(/^(\S.*?)\s*,\s*(\d{1,2}:?\d{2})$/);
    return m ? { kind: 'menu', title: m[1], time: m[2] } : null;
  }
  if (word === 'call') {
    const m = rest.match(new RegExp(`^(${SCRIPT_NAME})\\s*(\\(.*\\))?$`, 'u'));
    return m ? { kind: 'call', name: m[1], with: m[2] || '' } : null;
  }
  return new RegExp(`^${SCRIPT_NAME}$`, 'u').test(rest) ? { kind: word, name: rest } : null;
}

// "What the player picks" (kind, setting=2) if flag. Inside a menu only
function scriptChoice(text) {
  const s = scriptTidy(text);
  const plain = scriptStraight(s);
  if (plain[0] !== '"') return null;
  // the last quote that has nothing but the brackets and the if after it
  for (let q = plain.lastIndexOf('"'); q > 0; q = plain.lastIndexOf('"', q - 1)) {
    const m = plain.slice(q + 1).match(/^\s*(?:\(([^()]*(?:\([^()]*\)[^()]*)*)\))?\s*(?:if\s+(.+?))?\s*:?$/i);
    if (!m || (m[1] === undefined && m[2] === undefined && plain.slice(q + 1).replace(/[\s:]/g, ''))) continue;
    const names = m[2] ? scriptCondition(m[2]) : [];
    if (!names) continue;
    const parts = m[1] ? m[1].match(/(?:[^,"[(]|"[^"]*"|\[[^\]]*\]|\([^)]*\))+/g).map((x) => x.trim()).filter(Boolean) : [];
    const grey = parts.findIndex((x) => /^gr[ea]yed$/i.test(x));
    if (grey >= 0) parts.splice(grey, 1);
    const own = parts.length && !/=/.test(parts[0]) ? parts.shift() : '';
    return { kind: 'choice', text: s.slice(1, q).trim(), sort: own, settings: parts, greyed: grey >= 0, when: m[2] || '', names };
  }
  return null;
}

// What a line of action is, when it isn't action. inMenu: a menu is open
function scriptLine(text, inMenu = false) {
  const s = scriptTidy(text);
  if (!s) return { kind: 'empty' };
  if (s.startsWith(SCRIPT_PLAIN_MARK)) return { kind: 'direction', text: s.slice(1).trim(), plain: true };
  if (scriptIsShot(s)) return { kind: 'shot', text: s.slice(SCRIPT_SHOT_MARK.length).trim() };
  const game = scriptGameLine(s) || (inMenu && scriptChoice(s));
  if (game) return game;
  const screen = s.match(new RegExp(`^(${scriptAny(SCRIPT_SCREEN_WORDS)}):\\s*(.*)$`, 'i'));
  if (screen) return { kind: 'screen', where: screen[1].toUpperCase(), text: screen[2] };
  if (SCRIPT_HEAD_RE.test(s)) return { kind: 'heading', text: s };
  if (s === s.toUpperCase() && SCRIPT_CAMERA_RE.test(s)) return { kind: 'shot', text: s };
  return { kind: 'direction', text: s };
}

// The parts of a line to color, as [from, to, what] in the text as typed.
// what: word (one of the reserved words or marks), name (of a label), flag,
// value, said (what a player picks), game (left to the game)
function scriptTokens(text, is) {
  const raw = String(text || '');
  const out = [];
  const from = raw.length - raw.trimStart().length;
  const to = raw.trimEnd().length;
  const condition = (a, b) => {
    for (const m of raw.slice(a, b).matchAll(/"[^"]*"|\u201c[^\u201d]*\u201d|[\p{L}_][\p{L}\p{N}_]*(?:\(\))?|\d+(?:\.\d+)?/gu)) {
      const word = /^(and|or|not)$/i.test(m[0]) ? 'word' : /^[\p{L}_]/u.test(m[0]) ? 'flag' : 'value';
      out.push([a + m.index, a + m.index + m[0].length, word]);
    }
  };
  if (is.plain) out.push([from, from + 1, 'word']);
  else if (is.kind === 'speaker') { if (raw[to - 1] === SCRIPT_PAIR_MARK) out.push([to - 1, to, 'word']); }
  else if (is.kind === 'shot' && raw[from] === SCRIPT_SHOT_MARK) out.push([from, from + 1, 'word']);
  else if (is.kind === 'game') out.push([from, from + 1, 'word'], [from + 1, to, 'game']);
  else if (is.kind === 'screen') out.push([from, raw.indexOf(':') + 1, 'word']);
  else if (is.kind === 'choice') {
    const end = Math.max(raw.lastIndexOf('"'), raw.lastIndexOf('\u201d'));
    // the closing quote of the words, not one inside the brackets
    let close = end;
    while (close > from && scriptTidy(raw.slice(from + 1, close)) !== is.text) close = Math.max(raw.lastIndexOf('"', close - 1), raw.lastIndexOf('\u201d', close - 1));
    if (close <= from) close = end;
    out.push([from, close + 1, 'said']);
    const when = is.when ? raw.toLowerCase().lastIndexOf(' if ') : -1;
    const open = raw.indexOf('(', close);
    if (open > 0 && (when < 0 || open < when)) out.push([open, when < 0 ? to : when, 'flag']);
    if (when > 0) { out.push([when + 1, when + 3, 'word']); condition(when + 3, to); }
  } else if (SCRIPT_WORDS.includes(is.kind)) {
    const word = from + is.kind.length;
    out.push([from, word, 'word']);
    if (is.kind === 'if' || is.kind === 'elif') condition(word, to);
    else if (is.name || is.title) out.push([word + raw.slice(word).search(/\S/), raw[to - 1] === ':' ? to - 1 : to, 'name']);
  }
  return out;
}

// How many letters two names are apart, up to 3
function scriptApart(a, b) {
  if (Math.abs(a.length - b.length) > 2) return 3;
  let row = [...Array(b.length + 1).keys()];
  let before = row;
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) next[j] = Math.min(next[j], before[j - 2] + 1);
    }
    before = row; row = next;
  }
  return Math.min(3, row[b.length]);
}
// the one name in the pool that's most like this one, or ''
function scriptNearest(name, pool) {
  const n = name.toLowerCase();
  const near = pool.map((p) => [scriptApart(n, p.toLowerCase()), p]).filter((x) => x[0] > 0 && x[0] <= (n.length > 5 ? 2 : 1)).sort((a, b) => a[0] - b[0]);
  return near.length && (near.length === 1 || near[0][0] < near[1][0]) ? near[0][1] : '';
}

// The whole script, line by line, with what's open around each line.
// lines: [{ type, text }], type one of the screenplay elements. Gives, for
// each, what scriptLine does, or speaker, speech, aside, transition. Two
// speakers who talk at once each have over: the line of the other's name
function scriptRead(lines) {
  const open = [];
  let who = '';
  const read = lines.map(({ type, text }) => {
    const s = scriptTidy(text);
    let is;
    if (!s) is = { kind: 'empty' };
    else if (type === 'character') {
      who = scriptNoPairMark(s).replace(/(?:\s*\([^)]*\))*\s*$/, '').toUpperCase();
      is = { kind: 'speaker', name: who, voice: (s.match(/\([^)]*\)/g) || []).map((x) => x.slice(1, -1)) };
    } else if (type === 'dialogue') is = { kind: 'speech', who, text: s };
    else if (type === 'paren') is = { kind: 'aside', who, text: s };
    else if (type === 'heading' || type === 'transition') is = { kind: type, text: s };
    else if (type === 'shot') is = { kind: 'shot', text: scriptIsShot(s) ? s.slice(SCRIPT_SHOT_MARK.length).trim() : s };
    else is = scriptLine(s, open.some((x) => x === 'menu'));
    if (is.kind === 'label') open.length = 0;
    else if (is.kind === 'menu' || is.kind === 'if') open.push(is.kind);
    else if (is.kind === 'end') open.pop();
    is.depth = open.length;
    return is;
  });
  for (const { first, second } of scriptPairs(lines)) { read[first].over = second; read[second].over = first; }
  return read;
}

// What to look at in a script: [{ line, code, ...facts, fix }]. The words
// for each code are the editor's. A fix is only ever offered: { set: text }
// for the line itself, { type } for its element, { after: text } for a new
// line under it
function scriptCheck(lines) {
  const is = scriptRead(lines);
  const out = [];
  const say = (line, code, facts = {}, fix = null) => out.push({ line, code, ...facts, fix });
  const text = (i) => scriptTidy(lines[i].text);
  const each = (kind, f) => is.forEach((x, i) => { if (x.kind === kind) f(x, i); });

  // labels, and the ways to them
  const labels = new Map();
  each('label', (x, i) => {
    const key = x.name.toLowerCase();
    if (labels.has(key)) say(i, 'label-twice', { name: x.name });
    else labels.set(key, x.name);
  });
  if (labels.size) {
    each('jump', (x, i) => {
      if (labels.has(x.name.toLowerCase())) return;
      const near = scriptNearest(x.name, [...labels.values()]);
      say(i, 'no-label', { name: x.name, near }, near ? { set: 'jump ' + near } : null);
    });
  }

  // what's opened and closed
  const open = [];
  const shut = (upTo) => { while (open.length) { const o = open.pop(); say(o.line, 'not-closed', { word: o.kind }, { after: 'end', at: upTo }); } };
  const lastWords = (i) => { let k = i - 1; while (k > 0 && is[k].kind === 'empty') k--; return k; };
  is.forEach((x, i) => {
    const top = open[open.length - 1];
    if (x.kind === 'label') shut(lastWords(i));
    else if (x.kind === 'menu' || x.kind === 'if') open.push({ kind: x.kind, line: i, choices: 0 });
    else if (x.kind === 'end') { if (top) { if (top.kind === 'menu' && !top.choices) say(top.line, 'empty-menu'); open.pop(); } else say(i, 'nothing-open', { word: 'end' }); }
    else if (x.kind === 'elif' || x.kind === 'else') { if (!top || top.kind !== 'if') say(i, 'nothing-open', { word: x.kind }); }
    else if (x.kind === 'choice') {
      if (top && top.kind === 'if') say(i, 'choice-in-if', { word: 'if' });
      const menu = open.filter((o) => o.kind === 'menu').pop();
      if (menu) menu.choices++;
    }
  });
  shut(lastWords(is.length));

  // a side with nothing in it: a choice, an if, an else
  is.forEach((x, i) => {
    if (!['choice', 'if', 'elif', 'else'].includes(x.kind)) return;
    let k = i + 1;
    while (k < is.length && is[k].kind === 'empty') k++;
    const next = is[k] ? is[k].kind : 'end';
    if (['choice', 'elif', 'else', 'end', 'label'].includes(next)) say(i, x.kind === 'choice' ? 'empty-choice' : 'empty-side', { word: x.kind });
  });

  // what comes after a way out is never reached
  is.forEach((x, i) => {
    if (x.kind !== 'jump' && x.kind !== 'return') return;
    let k = i + 1;
    while (k < is.length && is[k].kind === 'empty') k++;
    if (k < is.length && !['choice', 'elif', 'else', 'end', 'label'].includes(is[k].kind)) say(k, 'never-reached', { word: x.kind });
  });

  // flags: asked about, and never set anywhere
  const set = new Map();
  each('game', (x) => {
    const m = x.text.match(new RegExp(`^(?:(?:default|define)\\s+)?(${SCRIPT_NAME})\\s*(?:\\(\\))?\\s*(?:[-+*/]?=(?!=)|$)`, 'u'));
    if (m) set.set(m[1].toLowerCase(), m[1]);
  });
  if (labels.size || set.size) {
    is.forEach((x, i) => {
      for (const { name, call } of x.names || []) {
        if (/^(true|false|none)$/i.test(name) || set.has(name.toLowerCase())) continue;
        const near = scriptNearest(name, [...set.values()]);
        const word = new RegExp(`(?<![\\p{L}\\p{N}_])${name}(?![\\p{L}\\p{N}_])`, 'u');
        say(i, 'no-flag', { name: call ? name + '()' : name, near }, near ? { set: text(i).replace(word, near) } : x.kind === 'if' && x.names.length === 1 && /^[a-z]+$/i.test(name) ? { set: SCRIPT_PLAIN_MARK + text(i) } : null);
      }
    });
  }

  // names and kinds used once, and almost like one used more often
  const often = (kind, of, code, change) => {
    const count = new Map();
    each(kind, (x, i) => { const n = of(x); if (n) count.set(n, [...(count.get(n) || []), i]); });
    for (const [name, at] of count) {
      if (at.length > 1) continue;
      const near = scriptNearest(name, [...count].filter(([, all]) => all.length > 1).map(([n]) => n));
      if (near) say(at[0], code, { name, near }, { set: change(text(at[0]), name, near) });
    }
  };
  const swap = (s, a, b) => { const k = s.toUpperCase().indexOf(a.toUpperCase()); return k < 0 ? s : s.slice(0, k) + b + s.slice(k + a.length); };
  often('speaker', (x) => x.name, 'speaker-like', swap);
  often('choice', (x) => x.sort.toLowerCase(), 'sort-like', (s, a, b) => { const k = s.lastIndexOf('('); return s.slice(0, k) + swap(s.slice(k), a, b); });

  is.forEach((x, i) => {
    // the mark for two at once, and nobody to talk at once with
    if (x.kind === 'speaker' && x.name && scriptIsSecond(lines[i].text) && !(x.over < i)) {
      let k = i - 1;
      while (k >= 0 && !['speaker', 'direction', 'heading', 'transition'].includes(is[k].kind)) k--;
      say(i, k >= 0 && is[k].kind === 'speaker' && is[k].over < k ? 'third-voice' : 'no-pair', { name: x.name }, { set: scriptNoPairMark(text(i)) });
    }
    // a name with nothing said under it
    if (x.kind === 'speaker') {
      let k = i + 1;
      while (k < is.length && ['empty', 'aside', 'shot'].includes(is[k].kind)) k++;
      if (!is[k] || is[k].kind !== 'speech') say(i, 'nobody-speaks', { name: x.name });
    }
    // one of the game's lines, but where it would be spoken
    if (x.kind === 'speech') { const g = scriptGameLine(x.text); if (g && !['end', 'else', 'return', 'game'].includes(g.kind) && (g.kind !== 'if' || g.names.some((n) => set.has(n.name.toLowerCase())))) say(i, 'spoken-word', { who: x.who, word: g.kind }, { type: 'action' }); }
    // almost one of the game's lines
    if (x.kind === 'direction' && !x.plain && lines[i].type === 'action') {
      const s = scriptStraight(x.text);
      const word = (s.match(/^([a-z]+)\b/i) || ['', ''])[1].toLowerCase();
      const rest = s.slice(word.length).replace(/\s*:$/, '').trim();
      if ((word === 'label' || word === 'jump') && /^[\p{L}\p{N}_ -]+$/u.test(rest) && rest.split(' ').length <= 4 && (/_|\d/.test(rest) || labels.has(rest.replace(/[ -]/g, '_').toLowerCase()))) {
        const name = rest.replace(/[ -]+/g, '_').replace(/^(\d)/, '_$1');
        say(i, 'name-shape', { word, name }, { set: `${word} ${name}` });
      } else if ((word === 'if' || word === 'elif') && [...set.keys()].some((n) => new RegExp(`(?<![\\p{L}\\p{N}_])${n}(?![\\p{L}\\p{N}_])`, 'iu').test(rest))) {
        const fixed = rest.replace(/([^=!<>])=([^=])/g, '$1==$2').replace(/&&?/g, 'and');
        say(i, 'not-a-condition', { word }, fixed !== rest && scriptCondition(fixed) ? { set: `${word} ${fixed}` } : null);
      } else if (s.startsWith('"') && scriptChoice(s) && scriptChoice(s).sort) say(i, 'no-menu');
    }
    if (x.kind === 'shot' && !x.text) say(i, 'empty-shot');
  });
  return out.sort((a, b) => a.line - b.line);
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { SCRIPT_WORDS, SCRIPT_SCREEN_WORDS, SCRIPT_CAMERA_WORDS, SCRIPT_SEQUENCE_WORDS, SCRIPT_TRANSITIONS, scriptTidy, scriptStraight, scriptCondition,
    scriptIsShot, scriptIsSecond, scriptNoPairMark, scriptPairs, scriptGameLine, scriptChoice, scriptLine, scriptNearest, scriptTokens, scriptRead, scriptCheck };
}
