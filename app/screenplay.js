'use strict';

/* ================================================================== */
/*  SCREENPLAYS                                                        */
/*  A script is a book whose book.json says "format": "screenplay".    */
/*  It lives on the shelves like any book (right-click a shelf's + for */
/*  New Script) and is set as it prints: Courier Prime on letter       */
/*  paper. The whole script is one chapter, one typing area, so a      */
/*  selection and the arrow keys run straight through the scenes; the  */
/*  scenes are found by their headings. Each line is a paragraph of    */
/*  one of seven elements, its class sp-<element> (action has none).   */
/*  Nobody has to pick an element: INT. or EXT. makes a scene heading, */
/*  a short line in capitals followed by Enter makes a character, and  */
/*  Enter on an empty line changes what that line is (the rules of     */
/*  Fountain, the plain-text screenplay format). Page breaks, page     */
/*  numbers, (CONT'D) and the gray suggestions are drawn from data-*   */
/*  marks that captureBody strips: nothing on screen is saved.         */
/* ================================================================== */

// ---- screenplay rules: plain functions of the lines, no page (see scripts/screenplay.test.js) ----
const SP_TYPES = ['heading', 'action', 'character', 'paren', 'dialogue', 'transition', 'shot'];
// blank lines above each element (two above a scene heading, so each scene
// stands apart; it costs a few pages, as it does in Final Draft)
const SP_BEFORE = { heading: 2, action: 1, character: 1, paren: 0, dialogue: 0, transition: 1, shot: 2 };
// Enter at the end of a line with words: what the next line is
const SP_AFTER = { heading: 'action', action: 'action', character: 'dialogue', paren: 'dialogue', dialogue: 'action', transition: 'heading', shot: 'action' };
// Enter on an empty line: what that line becomes. Enter twice after a
// speech brings in the next speaker
const SP_EMPTY = { action: 'character', character: 'action', dialogue: 'action', paren: 'dialogue', heading: 'action', transition: 'action', shot: 'action' };
// Tab steps through these (in a speech, Tab trades dialogue and parenthetical)
const SP_CYCLE = ['action', 'character', 'transition', 'heading', 'shot'];
const SP_LINES_PER_PAGE = 54;
const SP_HEAD_RE = SCRIPT_HEAD_RE;
const SP_HEAD_PARSE = /^(INT\.?\/EXT\.?|INT\/EXT\.?|I\/E\.?|INT\.?|EXT\.?|EST\.?)\s+(.*)$/i;
const SP_TIMES = ['DAY', 'NIGHT', 'CONTINUOUS', 'LATER', 'MORNING', 'EVENING', 'DAWN', 'DUSK', 'MOMENTS LATER', 'SAME', 'SAME TIME'];
const SP_TRANSITIONS = SCRIPT_TRANSITIONS;
const SP_EXTENSIONS = ['V.O.)', 'O.S.)', 'O.C.)', "CONT'D)", 'PRE-LAP)', 'FILTERED)', 'SUBTITLED)'];
// What a line is, told from its words, is app/script-lines.js's to say: a
// shot starts with a mark, which is part of its text, so it lives on in a
// copy, a paste and the exports; a game's script branches in Ren'Py's words
const SP_SHOT_MARK = SCRIPT_SHOT_MARK;
const spIsShot = scriptIsShot;
const spIsBranch = (t) => !!(scriptGameLine(t) || scriptChoice(t));

// a shot's words without the mark
const spShotText = (t) => (spIsShot(t) ? String(t).trimStart().slice(SP_SHOT_MARK.length).trim() : String(t || ''));
// a speaker's name without (V.O.) and the like
function spBareName(t) {
  // (or two of them: "SERGEANT (V.O.) (PRE-LAP)")
  return String(t || '').replace(/\s*\^\s*$/, '').replace(/(?:\s*\([^)]*\))*\s*(?:\([^)]*\)?)?\s*$/, '').trim().toUpperCase();
}
// Fountain's transition: capitals ending in TO:, or a fade out (the usual
// ones also as typed, "Cut to:", since NEO capitalizes a line's first word)
function spLooksLikeTransition(t) {
  const s = String(t || '').trim();
  if (SP_TRANSITIONS.includes(s.toUpperCase())) return true;
  return !!s && s === s.toUpperCase() && /\p{Lu}/u.test(s) && (/TO:$/.test(s) || s === 'FADE OUT.' || s === 'FADE TO BLACK.');
}
// Fountain's character: a short line all in capitals (an extension in
// parentheses may follow), not a sentence
function spLooksLikeCharacter(t) {
  const s = String(t || '').trim();
  if (!s || s.length > 38 || s !== s.toUpperCase() || !/\p{Lu}/u.test(s)) return false;
  if (SCRIPT_CAMERA_RE.test(s) || SCRIPT_NOBODY_RE.test(s)) return false;
  const name = s.replace(/\s*\^\s*$/, '').replace(/(?:\s*\([^)]*\))+\s*$/, '').trim();
  if (!name || !/\p{Lu}/u.test(name)) return false;
  if (/[.!?,;:—–-]$/.test(name) && !/^(MR|MRS|MS|DR|ST|JR|SR)\.$/.test(name.split(/\s+/).pop())) return false;
  return name.split(/\s+/).length <= 4;
}
function spParseHeading(t) {
  const m = String(t || '').match(SP_HEAD_PARSE);
  if (!m) return null;
  const rest = m[2];
  const d = rest.search(/\s+[-–—]\s*/);
  if (d < 0) return { prefix: m[1], loc: rest, time: null };
  return { prefix: m[1], loc: rest.slice(0, d).trim(), time: rest.slice(d).replace(/^\s+[-–—]\s*/, '') };
}
// the rest of the first word in the pool that starts with what's typed
function spComplete(partial, pool) {
  if (!partial) return '';
  const p = partial.toUpperCase();
  // a name or place already used just as typed is what's meant (KIM, not KIMBERLY)
  if (pool.includes(p)) return '';
  for (const w of pool) if (w.startsWith(p) && w.length > p.length) return w.slice(p.length);
  return '';
}
// who speaks most, then most lately
function spNames(lines, skip) {
  const seen = new Map();
  lines.forEach((l, i) => {
    if (l.type !== 'character' || i === skip) return;
    const n = spBareName(l.text);
    if (!n) return;
    const e = seen.get(n) || { name: n, count: 0, last: 0 };
    e.count++; e.last = i;
    seen.set(n, e);
  });
  return [...seen.values()].sort((a, b) => b.count - a.count || b.last - a.last).map((e) => e.name);
}
function spLocations(lines, skip) {
  const out = [];
  for (let i = lines.length - 1; i >= 0; i--) {
    if (lines[i].type !== 'heading' || i === skip) continue;
    const h = spParseHeading(lines[i].text);
    const loc = h && h.loc.trim().toUpperCase();
    if (loc && !out.includes(loc)) out.push(loc);
  }
  return out;
}
function spTimesUsed(lines, skip) {
  const out = [];
  lines.forEach((l, i) => {
    if (l.type !== 'heading' || i === skip) return;
    const h = spParseHeading(l.text);
    const time = h && h.time && h.time.trim().toUpperCase();
    if (time && !out.includes(time)) out.push(time);
  });
  return out;
}
// the one being answered: the speaker before the last one, in this scene
function spPartner(lines, i) {
  const order = [];
  for (let j = i - 1; j >= 0; j--) {
    const l = lines[j];
    if (l.type === 'heading') break;
    if (l.type !== 'character') continue;
    const n = spBareName(l.text);
    if (n && !order.includes(n)) order.push(n);
    if (order.length === 2) break;
  }
  return order.length === 2 ? order[1] : '';
}
// The gray suggestion for line i, the caret at its end: only names and
// places this script already has (and the usual times and transitions)
function spGhost(lines, i) {
  const l = lines[i];
  const text = l.text;
  if (l.type === 'character') {
    const open = text.lastIndexOf('(');
    if (open >= 0 && text.indexOf(')', open) < 0) return spComplete(text.slice(open + 1), SP_EXTENSIONS);
    if (!text.trim()) return spPartner(lines, i);
    return spComplete(text.trimStart(), spNames(lines, i));
  }
  if (l.type === 'heading') {
    const h = spParseHeading(text);
    if (!h) return '';
    if (h.time === null) return /\s$/.test(text) ? '' : spComplete(h.loc, spLocations(lines, i));
    return spComplete(h.time, [...spTimesUsed(lines, i), ...SP_TIMES]);
  }
  if (l.type === 'transition') {
    const used = lines.filter((x, j) => x.type === 'transition' && j !== i && x.text.trim()).map((x) => x.text.trim().toUpperCase());
    return spComplete(text.trimStart(), [...used, ...SP_TRANSITIONS]);
  }
  return '';
}
// (CONT'D): the same voice again, after action, in the same scene
function spContd(lines, i) {
  const me = spBareName(lines[i].text);
  if (!me || /\(/.test(lines[i].text)) return false;
  let between = false;
  for (let j = i - 1; j >= 0; j--) {
    const l = lines[j];
    if (l.type === 'heading' || l.type === 'transition') return false;
    if (l.type === 'character') return between && spBareName(l.text) === me;
    if ((l.type === 'action' || l.type === 'shot') && l.text.trim()) between = true;
  }
  return false;
}
// The pages, as they print: 54 lines, a speech kept with its speaker, a
// scene heading never alone at the foot of a page. items: [{ type, lines }]
// (lines = how many lines the element takes). For each item: the page it's
// on, the blank lines above it, and, where a page starts, how many lines
// were left blank at the foot of the page before (fill).
function spPaginate(items, perPage = SP_LINES_PER_PAGE) {
  const n = items.length;
  const blocks = [];
  for (let i = 0; i < n;) {
    let j = i + 1;
    // (a line the writer starts a page with begins a block of its own)
    if (items[i].side) { while (j < n && items[j].side === 'a') j++; while (j < n && items[j].side === 'b') j++; }
    else if (items[i].type === 'character') while (j < n && (items[j].type === 'dialogue' || items[j].type === 'paren') && !items[j].newPage) j++;
    blocks.push([i, j]);
    i = j;
  }
  const at = items.map(() => ({ page: 1, before: 0, brk: false, fill: 0 }));
  let page = 1;
  let used = 0;
  const above = (x, top) => (top || x === 0 ? 0 : items[x].marked ? 1 : SP_BEFORE[items[x].type] || 0);
  const tall = (from, to, top) => {
    let h = 0;
    for (let x = from; x < to; x++) h += items[x].lines + above(x, top && x === from);
    return h;
  };
  // two people at once (side: 'a', then 'b') stand side by side: as high as
  // the longer of the two. The first line of the second, or 0
  const second = (b) => { for (let x = b[0]; x < b[1]; x++) if (items[x].side === 'b') return x; return 0; };
  const height = (b, top) => {
    const m = second(b);
    return m ? above(b[0], top) + Math.max(tall(b[0], m, true), tall(m, b[1], true)) : tall(b[0], b[1], top);
  };
  blocks.forEach((b, bi) => {
    let need = height(b, used === 0);
    const next = blocks[bi + 1];
    if (items[b[0]].type === 'heading' && next) need += height(next, false);
    // Page Break Here: a new page, however much room is left
    if (used > 0 && (items[b[0]].newPage || used + need > perPage)) {
      at[b[0]].brk = true;
      at[b[0]].fill = Math.max(0, perPage - used);
      page++;
      used = 0;
    }
    // (what the block takes, for a scene's length, is on its first line)
    at[b[0]].takes = height(b, used === 0);
    const m = second(b);
    let head = null; // where the pair starts
    let foot = null; // where its first speech ends
    for (let x = b[0]; x < b[1]; x++) {
      if (x === m && m) { foot = [page, used]; [page, used] = head; }
      at[x].before = above(x, x === m && m ? true : used === 0 && x === b[0]);
      if (x === b[0]) head = [page, used + at[x].before];
      at[x].page = page;
      at[x].top = used + at[x].before; // the line it starts on
      used += at[x].before + items[x].lines;
      // longer than a page: it runs on over the next one
      while (used > perPage) { used -= perPage; page++; }
    }
    if (foot && (foot[0] > page || (foot[0] === page && foot[1] > used))) [page, used] = foot;
  });
  return { at, pages: page, used };
}
// a length in eighths of a page, the way a production counts it
function spEighths(lines, perPage = SP_LINES_PER_PAGE) {
  return Math.max(1, Math.round(lines / perPage * 8));
}
// Fountain text from the script's lines ([{type, text}], text already in
// Fountain's emphasis). A line that Fountain would read as something else
// is forced: ! for action, . for a heading, > for a transition, @ for a name.
function spToFountain(lines, title = {}) {
  const out = [];
  // a styled title in Fountain's own marks: **bold**, *italic*, _underline_
  const st = title.titleStyle || {};
  let tt = String(title.title || '').trim();
  if (tt && (st.b || st.i || st.u)) {
    tt = tt.replace(/([\\*_])/g, '\\$1');
    if (st.b && st.i) tt = '***' + tt + '***'; else if (st.b) tt = '**' + tt + '**'; else if (st.i) tt = '*' + tt + '*';
    if (st.u) tt = '_' + tt + '_';
  }
  const keys = [['Title', tt], ['Credit', title.credit], ['Author', title.author], ['Draft date', title.draft], ['Contact', title.contact]];
  for (const [k, v] of keys) {
    const s = String(v || '').trim();
    if (!s) continue;
    const rows = s.split(/\n/).map((r) => r.trim()).filter(Boolean);
    if (rows.length === 1) out.push(`${k}: ${rows[0]}`);
    else out.push(`${k}:`, ...rows.map((r) => '    ' + r));
  }
  if (out.length) out.push('');
  let inSpeech = false;
  const gap = () => { if (out.length && out[out.length - 1] !== '') out.push(''); };
  let newPage = false;
  // a shot between two lines of one speech is a cut inside it, and stays there
  const speechGoesOn = (i) => {
    for (let j = i + 1; j < lines.length; j++) {
      const t = String(lines[j].text || '').trim();
      if (t && !(lines[j].type === 'shot' && spIsShot(t))) return lines[j].type === 'dialogue' || lines[j].type === 'paren';
    }
    return false;
  };
  for (const [i, l] of lines.entries()) {
    const text = String(l.text || '').trim();
    newPage = newPage || !!l.newPage;
    if (!text) { inSpeech = false; continue; }
    const caps = text.toUpperCase();
    // Fountain's page break: === on a line of its own
    if (newPage && out.some((x) => x !== '' && !/^[A-Za-z ]+:/.test(x))) { inSpeech = false; gap(); out.push('==='); }
    newPage = false;
    if ((l.type === 'dialogue' || l.type === 'paren') && inSpeech) {
      out.push(l.type === 'paren' && !/^\(/.test(text) ? `(${text})` : text);
      continue;
    }
    if (l.type === 'shot' && spIsShot(text)) {
      // as typed, the mark and one space in front (never "/*", which would
      // open a Fountain comment)
      if (!(inSpeech && speechGoesOn(i))) { inSpeech = false; gap(); }
      out.push((SP_SHOT_MARK + ' ' + spShotText(text)).trim());
      continue;
    }
    inSpeech = false;
    gap();
    if (l.type === 'heading') out.push(SP_HEAD_RE.test(caps) ? caps : '.' + caps);
    else if (l.type === 'character') {
      // a name Fountain wouldn't take for one on sight ("MAN IN THE BLUE
      // HAT", "GUARD!") is forced, so the speech comes back as a speech.
      // The mark for two at once is Fountain's: last on the line
      const name = scriptNoPairMark(caps);
      out.push((/\p{Ll}/u.test(name) ? '@' + scriptNoPairMark(text) : spLooksLikeCharacter(name) ? name : '@' + name) + (scriptIsSecond(caps) ? ' ' + SCRIPT_PAIR_MARK : ''));
      inSpeech = true;
    } else if (l.type === 'transition') out.push(/TO:$/.test(caps) ? caps : '>' + caps);
    else if (l.type === 'shot') out.push(scriptLine(caps).kind === 'shot' ? caps : '!' + caps);
    else {
      // action (or a speech with no speaker): forced when it would read as
      // a heading, a name, a transition or a Fountain mark
      // (a line the writer marked as action with a ! keeps the one it has)
      const misread = text[0] === SCRIPT_PLAIN_MARK ? scriptLine(text.slice(1)).kind === 'direction' && !(text.slice(1) === caps.slice(1) && /\p{Lu}/u.test(text)) : !['direction', 'heading', 'shot'].includes(scriptLine(text, true).kind) ? false : SP_HEAD_RE.test(text) || (text === caps && /\p{Lu}/u.test(text)) || /^[.!@~>#=[]/.test(text) || spIsShot(text);
      out.push(misread ? '!' + text : text);
    }
  }
  while (out.length && out[out.length - 1] === '') out.pop();
  return out.join('\n') + '\n';
}
// Fountain (or a plain-text script) into lines: [{type, text}], the text
// keeping Fountain's *emphasis* for the caller to set. The title page is
// left out; notes, boneyard, sections, synopses and page breaks too.
// A speaker's (CONT'D) is NEO's to draw: one typed in, or carried in from
// Final Draft or a PDF, comes off the name
const spDropContd = (t) => String(t || '').replace(/\s*\(\s*cont(?:['’]?d|inued)\s*\)\s*$/i, '').trim();
// a speaker's name as it comes in: the ^ for two at once stays, after it
const spNameIn = (t) => spDropContd(scriptNoPairMark(t)) + (scriptIsSecond(t) ? ' ' + SCRIPT_PAIR_MARK : '');
// lines a PDF's text carries that aren't the script: page numbers, (MORE),
// CONTINUED
const SP_PDF_NOISE = /^(?:\d{1,3}[A-Z]?\.|\(MORE\)|\(?CONTINUED\)?:?|CONTINUED:)$/i;
function spFromFountain(src) {
  let text = String(src || '').replace(/\r\n?/g, '\n').replace(/\t/g, '    ');
  text = text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\[\[[\s\S]*?\]\]/g, '');
  let rows = text.split('\n');
  if (SP_TITLE_KEY.test(rows[0] || '')) {
    let k = 0;
    while (k < rows.length && rows[k].trim() !== '') k++;
    rows = rows.slice(k);
  }
  // (a label, a jump and the like stand alone, with or without empty lines)
  const blank = (k) => k < 0 || k >= rows.length || rows[k].trim() === '' || (!/^["“]/.test(rows[k].trim()) && spIsBranch(rows[k]));
  const out = [];
  let inSpeech = false;
  // a block's lines run on into one paragraph: Fountain keeps a writer's
  // line breaks, and a script copied from a PDF is broken at every line
  let joinable = false;
  let breakNext = false;
  const push = (type, t, join = false) => {
    const last = out[out.length - 1];
    if (join && joinable && last && last.type === type && !breakNext) last.text += ' ' + t;
    else out.push(breakNext && out.length ? { type, text: t, newPage: true } : { type, text: t });
    joinable = join;
    breakNext = false;
  };
  for (let k = 0; k < rows.length; k++) {
    const s = rows[k].trim();
    if (!s) { inSpeech = false; joinable = false; continue; }
    if (/^={3,}$/.test(s)) { breakNext = true; inSpeech = false; continue; }
    // inside a speech, a line is what's said ("#2 pencil", "42."): only a
    // PDF's (MORE) and CONTINUED are left out there
    if (inSpeech ? /^(?:\(MORE\)|\(?CONTINUED\)?:?)$/i.test(s)
      : /^={3,}$/.test(s) || /^#/.test(s) || /^=[^=]/.test(s) || s === '=' || SP_PDF_NOISE.test(s)) continue;
    if (spIsShot(s) || (!inSpeech && scriptLine(s).kind === 'shot')) { push('shot', s); continue; }
    if (inSpeech) {
      if (/^\(.*\)$/.test(s)) push('paren', s);
      else push('dialogue', s.replace(/^~\s*/, ''), true);
      continue;
    }
    if (spIsBranch(s)) { push('action', s); continue; }
    if (s.startsWith('!')) { const plain = s.slice(1).trim(); push('action', scriptLine(plain, true).kind === 'direction' ? plain : s, true); continue; }
    if (/^\.[^.\s]/.test(s)) { push('heading', s.slice(1).trim().replace(/\s*#[^#\s]+#$/, '')); continue; }
    if (s.startsWith('>') && s.endsWith('<')) { push('action', s.slice(1, -1).trim()); continue; }
    if (s.startsWith('>')) { push('transition', s.slice(1).trim()); continue; }
    if (s.startsWith('~')) { push('action', s.slice(1).trim()); continue; }
    if (s.startsWith('@')) { push('character', spNameIn(s.slice(1).trim())); inSpeech = true; continue; }
    if (SP_HEAD_RE.test(s) && blank(k - 1)) { push('heading', s.replace(/\s*#[^#\s]+#$/, '')); continue; }
    if (spLooksLikeTransition(s) && blank(k - 1) && blank(k + 1)) { push('transition', s); continue; }
    if (blank(k - 1) && !blank(k + 1) && spLooksLikeCharacter(s.replace(/\s*\^$/, ''))) {
      push('character', spNameIn(s));
      inSpeech = true;
      continue;
    }
    push('action', s, true);
  }
  return out;
}
// Fountain's title page: Title, Credit, Author, Draft date, Contact (a value
// on its own line or on indented lines below its key). Markup comes off.
const SP_TITLE_KEY = /^(title|credit|author|authors|source|draft date|date|contact|copyright|notes|revision)\s*:/i;
function spFountainTitle(src) {
  const rows = String(src || '').replace(/\r\n?/g, '\n').replace(/\t/g, '    ').split('\n');
  const out = {};
  if (!SP_TITLE_KEY.test(rows[0] || '')) return out;
  const vals = {};
  let key = null;
  for (const row of rows) {
    if (!row.trim()) break;
    const m = !/^\s/.test(row) && row.match(/^([^:]+):\s*(.*)$/);
    if (m) { key = m[1].trim().toLowerCase(); vals[key] = m[2].trim() ? [m[2].trim()] : []; } else if (key) vals[key].push(row.trim());
  }
  const plain = (a) => (a || []).map((r) => spRunsFromFountain(r.replace(/^>\s*|\s*<$/g, '')).map((x) => x.text).join('').trim()).filter(Boolean);
  if (vals.title) {
    out.title = plain(vals.title).join(' ');
    const runs = vals.title.flatMap((r) => spRunsFromFountain(r.replace(/^>\s*|\s*<$/g, ''))).filter((x) => x.text.trim());
    const all = (k) => runs.length && runs.every((x) => x[k]);
    const st = {};
    for (const k of ['b', 'i', 'u']) if (all(k)) st[k] = true;
    if (Object.keys(st).length) out.titleStyle = st;
  }
  if (vals.credit) out.credit = plain(vals.credit).join(' ');
  if (vals.author || vals.authors) out.author = plain(vals.author || vals.authors).join(' & ');
  if (vals['draft date'] || vals.date) out.draft = plain(vals['draft date'] || vals.date).join('\n');
  if (vals.contact) out.contact = plain(vals.contact).join('\n');
  return out;
}
// Fountain's emphasis as runs: *italic*, **bold**, ***both***, _underline_,
// with a backslash keeping a mark as itself
function spRunsFromFountain(t) {
  const runs = [];
  const st = { b: false, i: false, u: false };
  // dock_1_0 in a label or a jump is a name, not an underlined 1
  const names = spIsBranch(t);
  let buf = '';
  const flush = () => { if (buf) runs.push({ text: buf, b: st.b, i: st.i, u: st.u, s: false }); buf = ''; };
  // a mark only counts where a closing one follows on the line
  const closes = (from, mark) => t.indexOf(mark, from) > -1;
  for (let k = 0; k < t.length; k++) {
    const c = t[k];
    if (c === '\\' && k + 1 < t.length) { buf += t[++k]; continue; }
    if (c === '*') {
      let n = 1;
      while (t[k + n] === '*' && n < 3) n++;
      const on = n === 3 ? st.b && st.i : n === 2 ? st.b : st.i;
      if (on || closes(k + n, '*'.repeat(n))) {
        flush();
        if (n === 3) { st.b = !on; st.i = !on; } else if (n === 2) st.b = !st.b; else st.i = !st.i;
        k += n - 1;
        continue;
      }
    }
    if (names && c === '_' && /\w/.test(t[k - 1] || '') && /\w/.test(t[k + 1] || '')) { buf += c; continue; }
    if (c === '_' && (st.u || closes(k + 1, '_'))) { flush(); st.u = !st.u; continue; }
    buf += c;
  }
  flush();
  return runs;
}
// Final Draft's .fdx is XML: a <Paragraph Type="…"> per line, its words in
// <Text Style="Bold+Italic"> runs. Read without a parser, so the same code
// runs in the tests. Dual dialogue, two speeches in a <DualDialogue> of their own,
// comes in as two speeches in a row, the second with the ^ after its name.
const SP_FDX_TYPES = {
  'scene heading': 'heading', action: 'action', character: 'character', parenthetical: 'paren',
  dialogue: 'dialogue', transition: 'transition', shot: 'shot', lyrics: 'dialogue', general: 'action'
};
const spXmlText = (s) => String(s).replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
const spXmlAttr = (tag, name) => { const m = tag.match(new RegExp('\\b' + name + '="([^"]*)"')); return m ? spXmlText(m[1]) : ''; };
function spFdxParas(xml) {
  // Final Draft keeps a scene's summary and story beats inside its heading,
  // as Paragraphs of their own: they come out first, or the heading's own
  // text would be cut off at the first inner </Paragraph>
  xml = xml.replace(/<SceneProperties\b[\s\S]*?<\/SceneProperties>/g, '').replace(/<ScriptNote\b[\s\S]*?<\/ScriptNote>/g, '');
  xml = xml.replace(/<Paragraph\b([^>]*)>\s*<DualDialogue\b[^>]*>([\s\S]*?)<\/DualDialogue>\s*<\/Paragraph>/g, (_, own, two) => {
    let names = 0;
    let lines = 0;
    // (a page the pair starts is started by its first line)
    const page = /\bStartsNewPage="Yes"/i.test(own) ? ' StartsNewPage="Yes"' : '';
    return two.replace(/<Paragraph\b/g, (tag, at) => {
      const name = /^<Paragraph\b[^>]*\bType="Character"/i.test(two.slice(at)) && ++names === 2;
      return tag + (lines++ ? '' : page) + (name ? ' AtOnce="Yes"' : '');
    });
  });
  const out = [];
  for (const m of xml.matchAll(/<Paragraph\b([^>]*)>([\s\S]*?)<\/Paragraph>/g)) {
    const runs = [];
    for (const r of m[2].matchAll(/<Text\b([^>]*?)(?:\/>|>([\s\S]*?)<\/Text>)/g)) {
      const text = spXmlText(r[2] || '').replace(/\s*\n\s*/g, ' ');
      if (!text) continue;
      const style = spXmlAttr(r[1], 'Style').toLowerCase().split('+');
      runs.push({ text, b: style.includes('bold'), i: style.includes('italic'), u: style.includes('underline'), s: style.includes('strikeout') });
    }
    out.push({ type: spXmlAttr(m[1], 'Type'), align: spXmlAttr(m[1], 'Alignment').toLowerCase(), atOnce: /\bAtOnce=/.test(m[1]), runs, newPage: /^yes$/i.test(spXmlAttr(m[1], 'StartsNewPage')) });
  }
  return out;
}
function spFromFdx(xml) {
  xml = String(xml || '');
  const body = (xml.match(/<Content>([\s\S]*?)<\/Content>/) || [])[1] || '';
  const lines = [];
  let newPage = false;
  for (const p of spFdxParas(body)) {
    const text = p.runs.map((r) => r.text).join('').trim();
    newPage = newPage || p.newPage;
    if (!text) continue;
    const type = SP_FDX_TYPES[p.type.toLowerCase()] || 'action';
    let runs = p.runs;
    if (type === 'character') runs = [{ text: spDropContd(text) + (p.atOnce ? ' ' + SCRIPT_PAIR_MARK : ''), b: false, i: false, u: false, s: false }];
    if (type === 'paren' && !text.startsWith('(')) runs = [{ text: '(' + text + ')', b: false, i: false, u: false, s: false }];
    lines.push(newPage && lines.length ? { type, runs, newPage } : { type, runs });
    newPage = false;
  }
  // the title page: the centered lines are the title, the credit and the
  // writer; lines set left, below them, the contact; set right, the draft
  const title = {};
  const page = (xml.match(/<TitlePage>[\s\S]*?<Content>([\s\S]*?)<\/Content>/) || [])[1] || '';
  const tp = spFdxParas(page).map((p) => ({ align: p.align, runs: p.runs, text: p.runs.map((r) => r.text).join('').trim() })).filter((p) => p.text);
  const centered = tp.filter((p) => p.align === 'center').map((p) => p.text);
  if (centered.length) {
    title.title = centered[0];
    const runs = tp.find((p) => p.align === 'center').runs.filter((r) => r.text.trim());
    const st = {};
    for (const k of ['b', 'i', 'u']) if (runs.length && runs.every((r) => r[k])) st[k] = true;
    if (Object.keys(st).length) title.titleStyle = st;
    const c = centered.findIndex((x, k) => k > 0 && /^(?:written by|screenplay by|teleplay by|story by|by)$/i.test(x));
    if (c > 0) { title.credit = centered[c]; if (centered[c + 1]) title.author = centered[c + 1]; } else if (centered[1]) title.author = centered[1];
  }
  const left = tp.filter((p) => p.align !== 'center' && p.align !== 'right').map((p) => p.text);
  const right = tp.filter((p) => p.align === 'right').map((p) => p.text);
  if (left.length) title.contact = left.join('\n');
  if (right.length) title.draft = right.join('\n');
  return { lines, title };
}
// a shot's runs without the mark that opens them
function spDropShotMark(runs) {
  const all = runs.map((r) => r.text).join('');
  let cut = all.length - all.trimStart().slice(SP_SHOT_MARK.length).trimStart().length;
  return runs.map((r) => {
    const n = Math.min(cut, r.text.length);
    cut -= n;
    return { ...r, text: r.text.slice(n) };
  }).filter((r) => r.text);
}
// a name's runs without the ^ that says two people talk at once
function spDropPairMark(runs) {
  let cut = runs.map((r) => r.text).join('').length - scriptNoPairMark(runs.map((r) => r.text).join('')).length;
  return [...runs].reverse().map((r) => {
    const n = Math.min(cut, r.text.length);
    cut -= n;
    return { ...r, text: r.text.slice(0, r.text.length - n) };
  }).reverse().filter((r) => r.text);
}
// …and back out: lines [{type, runs}] (runs as paraRuns gives them)
function spToFdx(lines, title = {}) {
  const NAMES = { heading: 'Scene Heading', action: 'Action', character: 'Character', paren: 'Parenthetical', dialogue: 'Dialogue', transition: 'Transition', shot: 'Shot' };
  const CAPS = ['heading', 'character', 'transition', 'shot'];
  const SHUT = '      </DualDialogue>\n    </Paragraph>\n';
  const esc = (s) => String(s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const textEl = (r, caps) => {
    const style = [r.b && 'Bold', r.i && 'Italic', r.u && 'Underline', r.s && 'Strikeout'].filter(Boolean).join('+');
    return `      <Text${style ? ` Style="${style}"` : ''}>${esc(caps ? r.text.toUpperCase() : r.text)}</Text>\n`;
  };
  let out = '<?xml version="1.0" encoding="UTF-8" standalone="no" ?>\n<FinalDraft DocumentType="Script" Template="No" Version="1">\n\n  <Content>\n';
  let newPage = false;
  // two people at once go in a <DualDialogue> of their own, in a paragraph
  const pairs = scriptPairs(lines.map((l) => ({ type: l.type, newPage: l.newPage, text: (l.runs || []).map((r) => r.text).join('') })));
  for (const [i, l] of lines.entries()) {
    if (pairs.some((x) => x.to === i)) out += SHUT;
    newPage = newPage || !!l.newPage;
    let runs = (l.runs || []).filter((r) => r.text);
    if (!runs.length) continue;
    if (l.type === 'character') runs = spDropPairMark(runs);
    if (pairs.some((x) => x.first === i)) {
      out += `    <Paragraph${newPage ? ' StartsNewPage="Yes"' : ''}>\n      <DualDialogue>\n`;
      newPage = false;
    }
    if (l.type === 'heading' && title.underlineHeadings) runs = runs.map((r) => ({ ...r, b: true, u: true }));
    // a marked shot goes out without its mark, in the writer's capitals
    const marked = l.type === 'shot' && spIsShot(runs.map((r) => r.text).join(''));
    if (marked) runs = spDropShotMark(runs);
    if (!runs.length) continue;
    out += `    <Paragraph Type="${NAMES[l.type] || 'Action'}"${newPage ? ' StartsNewPage="Yes"' : ''}>\n${runs.map((r) => textEl(r, CAPS.includes(l.type) && !marked)).join('')}    </Paragraph>\n`;
    newPage = false;
  }
  if (pairs.some((x) => x.to === lines.length)) out += SHUT;
  out += '  </Content>\n';
  const para = (text, align, st) => {
    const style = st ? [st.b && 'Bold', st.i && 'Italic', st.u && 'Underline'].filter(Boolean).join('+') : '';
    return `    <Paragraph Alignment="${align}">\n      <Text${style ? ` Style="${style}"` : ''}>${esc(text)}</Text>\n    </Paragraph>\n`;
  };
  const gap = (n) => '    <Paragraph Alignment="Center">\n      <Text></Text>\n    </Paragraph>\n'.repeat(n);
  const tp = [];
  if (title.title) tp.push(gap(18), para(String(title.title).toUpperCase(), 'Center', title.titleStyle));
  if (title.credit) tp.push(gap(1), para(title.credit, 'Center'));
  if (title.author) tp.push(gap(1), para(title.author, 'Center'));
  const rows = (s) => String(s || '').split('\n').map((x) => x.trim()).filter(Boolean);
  if (rows(title.draft).length || rows(title.contact).length) tp.push(gap(16));
  for (const r of rows(title.draft)) tp.push(para(r, 'Right'));
  for (const r of rows(title.contact)) tp.push(para(r, 'Left'));
  if (tp.length) out += '  <TitlePage>\n    <Content>\n' + tp.join('').replace(/^ {4}/gm, '      ') + '    </Content>\n  </TitlePage>\n';
  return out + '</FinalDraft>\n';
}
// The corner number of a script page, the first page included. The title
// page is a sheet of its own and is not numbered here.
function spPageLabel(page) {
  return page + '.';
}
// A line carries that number when a page starts on it. The first line
// starts page 1, which is numbered like every page after it.
function spPageMark(index, brk) {
  return !!(brk || index === 0);
}
// ---- end of screenplay rules ----

const isScript = (meta = book) => !!meta && meta.format === 'screenplay';
const SP_CLASSES = SP_TYPES.filter((x) => x !== 'action').map((x) => 'sp-' + x);
const SP_NAMES = {
  heading: tk('Scene Heading'), action: tk('Action'), character: tk('Character'), paren: tk('Parenthetical'),
  dialogue: tk('Dialogue'), transition: tk('Transition'), shot: tk('Shot')
};
const spKey = (n) => K('⌘' + n, 'Ctrl+' + n);
// the screen's own marks on a script's lines, never saved
const SP_SCREEN_ATTRS = ['data-pg', 'data-fill', 'data-contd', 'data-ghost', 'data-ghost-empty', 'data-scene-note', 'data-line', 'data-check', 'data-side', 'data-up', 'data-room'];
// characters NEO guessed from a line in capitals, and headings it made of
// INT./EXT.: either goes back to action when the guess turns out wrong
const spGuessed = new WeakSet();
const spDismissed = new WeakMap(); // a line → its text when Esc sent its suggestion away

function spType(p) {
  if (!p || !p.classList) return 'action';
  for (const x of SP_TYPES) if (x !== 'action' && p.classList.contains('sp-' + x)) return x;
  return 'action';
}
function spSetClass(p, type) {
  p.classList.remove(...SP_CLASSES, 'sp-marked', 'poetry', 'flush', 'litrpg', 'scene-break', 'ghost');
  if (type !== 'action') p.classList.add('sp-' + type);
  if (type === 'shot' && spIsShot(p.textContent)) p.classList.add('sp-marked');
  if (!p.className) p.removeAttribute('class');
  spGuessed.delete(p);
}
// the class attribute of a line that comes in by paste or import
const spClassAttr = (type, text) => (type === 'action' ? '' : ` class="sp-${type}${type === 'shot' && spIsShot(String(text).replace(/<[^>]*>/g, '')) ? ' sp-marked' : ''}"`);
function spCleanMarks(p) {
  for (const a of SP_SCREEN_ATTRS) if (p.hasAttribute(a)) p.removeAttribute(a);
  // (a new line split from one that starts a page doesn't start one too)
  if (p.hasAttribute('data-newpage')) p.removeAttribute('data-newpage');
}
const SP_PAIR_MOST = 240; // lines in one speech of a pair
// a page break's fill, as a custom property the stylesheet can read
(() => {
  const st = document.createElement('style');
  let css = '';
  for (let n = 0; n <= SP_LINES_PER_PAGE; n++) css += `.sp-geom>p[data-fill="${n}"]{--fill:${n}}`;
  // two people at once: how far the second speech moves up, and the room
  // under it when the first one is longer
  for (let n = 0; n <= SP_PAIR_MOST; n++) css += `.script-body>p[data-up="${n}"]{--up:${n}}.script-body>p[data-room="${n}"]{--room:${n}}`;
  st.textContent = css;
  document.head.appendChild(st);
})();

// the bodies and the lines of the open script, top to bottom
function spBodies() { return $$('#chapters .chapter-body.script-body'); }
function spParas() {
  const out = [];
  for (const b of spBodies()) for (const p of b.children) if (p.tagName === 'P') out.push(p);
  return out;
}
const spLinesOf = (ps) => ps.map((p) => ({ type: spType(p), text: p.textContent, newPage: p.hasAttribute('data-newpage') }));
// the line the caret is in (or was, before a click in the pane took focus)
let spLastPara = null;
function spCaretPara() {
  const sel = window.getSelection();
  if (sel && sel.rangeCount) {
    let el = sel.anchorNode;
    if (el && el.nodeType === Node.TEXT_NODE) el = el.parentElement;
    const p = el && el.closest ? el.closest('p') : null;
    if (p && p.parentElement && p.parentElement.classList.contains('script-body')) return p;
  }
  return spLastPara && spLastPara.isConnected ? spLastPara : null;
}
const spBodyOf = (p) => p && p.closest('.chapter-body');
const spChapterOf = (p) => { const s = p && p.closest('.chapter'); return s ? s.dataset.id : null; };
function spCaretAtEnd(p) {
  const sel = window.getSelection();
  if (!sel.rangeCount || !sel.isCollapsed || !p.contains(sel.anchorNode) && sel.anchorNode !== p) return false;
  const r = document.createRange();
  r.selectNodeContents(p);
  try { r.setStart(sel.anchorNode, sel.anchorOffset); } catch { return false; }
  return r.toString().length === 0;
}
function spCaretAtStart(p) {
  const sel = window.getSelection();
  if (!sel.rangeCount || !sel.isCollapsed) return false;
  const r = document.createRange();
  r.selectNodeContents(p);
  try { r.setEnd(sel.anchorNode, sel.anchorOffset); } catch { return false; }
  return r.toString().length === 0;
}
function spCaretToEnd(p) {
  const w = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
  let last = null;
  for (let n = w.nextNode(); n; n = w.nextNode()) last = n;
  if (last) placeCaret(last, last.length); else placeCaret(p, 0);
}
// typed in, so ⌘Z takes it back like any typing
function spInsert(text) { document.execCommand('insertText', false, text); }
function spReplaceAll(p, text) {
  selectChars(p, 0, p.textContent.length);
  if (text) spInsert(text); else document.execCommand('delete');
  if (!p.textContent && !p.querySelector('br')) p.appendChild(document.createElement('br'));
}

// One element for a line: from the pane, the Format menu, ⌘1–7 or Tab.
// A parenthetical gets its parentheses, and loses them when it stops being one.
function spSetType(p, type) {
  const was = spType(p);
  if (!p || was === type) return;
  const text = p.textContent;
  if (was === 'paren' && /^\s*\(/.test(text)) {
    const inner = text.trim().replace(/^\(/, '').replace(/\)$/, '');
    spReplaceAll(p, inner);
  }
  // a shot gets its mark, and loses it when it stops being one
  if (type === 'shot' && !spIsShot(p.textContent)) {
    selectChars(p, 0, 0);
    spInsert(SP_SHOT_MARK + ' ');
  } else if (was === 'shot' && spIsShot(text)) {
    selectChars(p, 0, text.length - spShotText(text).length);
    document.execCommand('delete');
    if (!p.textContent && !p.querySelector('br')) p.appendChild(document.createElement('br'));
  }
  spSetClass(p, type);
  if (type === 'paren') {
    const inner = p.textContent.trim().replace(/^\(/, '').replace(/\)$/, '');
    spReplaceAll(p, '(' + inner + ')');
    const pos = p.textContent.length - 1;
    selectChars(p, pos, pos);
  } else {
    spCaretToEnd(p);
  }
}
function spAfterChange(p) {
  const body = spBodyOf(p);
  if (!body) return;
  spLastPara = p;
  syncChapter(body, spChapterOf(p));
  // (beside two people at once, the columns are set again before it shows)
  spSchedule([p, p.previousElementSibling, p.nextElementSibling].some((x) => x && x.hasAttribute('data-side')) ? 0 : undefined);
  spRefreshGhost();
  spShowElement();
}
// ⌘1–7, a click in the pane, the Format menu
function spSetElement(type) {
  const p = spCaretPara();
  if (!p || !SP_TYPES.includes(type)) return;
  const body = spBodyOf(p);
  if (document.activeElement !== body) {
    body.focus({ preventScroll: true });
    spCaretToEnd(p);
  }
  if (spType(p) !== type) spSetType(p, type);
  spAfterChange(p);
}

// The keys of a script. True when the key was handled here.
function scriptKey(e, body) {
  const cmd = IS_POCKET ? (e.metaKey !== e.ctrlKey) : (IS_MAC ? e.metaKey : e.ctrlKey);
  if (cmd && !e.shiftKey && !e.altKey && /^Digit[1-7]$/.test(e.code || '')) {
    e.preventDefault();
    spSetElement(SP_TYPES[Number(e.code.slice(5)) - 1]);
    return true;
  }
  if (cmd && !e.shiftKey && !e.altKey && e.code === 'Digit8') {
    e.preventDefault();
    spTogglePair();
    return true;
  }
  if (e.metaKey || e.ctrlKey || e.altKey) return false;
  const sel = window.getSelection();
  if (!sel.rangeCount) return false;
  if (e.key === 'Enter') {
    e.preventDefault();
    if (!sel.isCollapsed) document.execCommand('delete');
    const p = caretBlock(body);
    if (p) spEnter(p, body);
    return true;
  }
  if (!sel.isCollapsed) return false;
  const p = caretBlock(body);
  if (!p) return false;
  const ghost = p.getAttribute('data-ghost') || '';
  if (e.key === 'Escape' && ghost) {
    // not this one: gone until the line changes
    e.preventDefault();
    e.stopPropagation();
    spDismissed.set(p, p.textContent);
    spRefreshGhost();
    return true;
  }
  if (e.key === 'Tab') {
    e.preventDefault();
    spTab(p, e.shiftKey, ghost && !e.shiftKey && spCaretAtEnd(p) ? ghost : '');
    return true;
  }
  if (e.key === 'ArrowRight' && !e.shiftKey && ghost && spCaretAtEnd(p)) {
    e.preventDefault();
    spInsert(ghost);
    spAfterChange(p);
    return true;
  }
  if (e.key === 'Backspace' && spCaretAtStart(p)) {
    // at the top of a line that starts a page, Backspace takes the page
    // break away first, like the empty lines it stands for
    if (p.hasAttribute('data-newpage')) {
      e.preventDefault();
      p.removeAttribute('data-newpage');
      spAfterChange(p);
      return true;
    }
    const prev = p.previousElementSibling;
    // an empty speech under a name NEO guessed: it was action after all
    if (!p.textContent.trim() && spType(p) === 'dialogue' && prev && spType(prev) === 'character' && spGuessed.has(prev)) {
      e.preventDefault();
      spSetClass(prev, 'action');
      p.remove();
      spCaretToEnd(prev);
      spAfterChange(prev);
      return true;
    }
  }
  return false;
}

function spEnter(p, body) {
  let type = spType(p);
  // Enter takes the gray suggestion, as in Final Draft: on an empty name
  // line the one being answered, on a half-typed one the rest of the name
  // (or place, time, transition). A name already used as typed gets no
  // suggestion (spComplete), and Esc sends one away.
  if (p.getAttribute('data-ghost') && spCaretAtEnd(p)) spInsert(p.getAttribute('data-ghost'));
  const text = p.textContent;
  enterRun = 0;
  // (an empty parenthetical is its parentheses)
  // (and a shot with nothing after its mark)
  if (!(type === 'paren' ? text.replace(/[()]/g, '') : type === 'shot' ? spShotText(text) : text).trim()) {
    // Enter on an empty line changes what it is
    if (text) spReplaceAll(p, '');
    spSetClass(p, SP_EMPTY[type]);
    placeCaret(p, 0);
    spAfterChange(p);
    return;
  }
  // in a parenthetical, the caret before its closing ) is at its end
  if (type === 'paren') {
    const sel = window.getSelection();
    const r = document.createRange();
    r.selectNodeContents(p);
    try { r.setStart(sel.anchorNode, sel.anchorOffset); } catch { /* where it is */ }
    if (r.toString().trim() === ')') spCaretToEnd(p);
  }
  // and in a name, before the ^ that says two people talk at once
  if (type === 'character' && scriptIsSecond(text) && !spCaretAtEnd(p)) {
    const sel = window.getSelection();
    const r = document.createRange();
    r.selectNodeContents(p);
    try { r.setStart(sel.anchorNode, sel.anchorOffset); } catch { /* where it is */ }
    if (r.toString().trim() === SCRIPT_PAIR_MARK) spCaretToEnd(p);
  }
  if (spCaretAtStart(p)) {
    // at the start of a line with words: an empty line opens above it, a
    // line of the speech inside a speech, action anywhere else
    document.execCommand('insertParagraph');
    const above = p.previousElementSibling;
    if (above && above.tagName === 'P') { spSetClass(above, type === 'dialogue' || type === 'paren' ? 'dialogue' : 'action'); spCleanMarks(above); }
    spAfterChange(p);
    return;
  }
  if (!spCaretAtEnd(p)) {
    // mid-line: the rest becomes the next line
    document.execCommand('insertParagraph');
    const next = caretBlock(body);
    if (next && next !== p) {
      spCleanMarks(next);
      spSetClass(next, type === 'dialogue' || type === 'action' ? type : SP_AFTER[type]);
      spSetClass(p, type); // the engine may have moved the class along
      spAfterChange(next);
    }
    return;
  }
  // at the end: settle what this line is, then the next one
  if (type === 'action') {
    const bare = text.trim();
    if (spLooksLikeTransition(text)) { spSetClass(p, 'transition'); type = 'transition'; }
    else if (bare === bare.toUpperCase() && SCRIPT_CAMERA_RE.test(bare)) { spSetType(p, 'shot'); type = 'shot'; }
    else if (spLooksLikeCharacter(text)) { spSetClass(p, 'character'); spGuessed.add(p); type = 'character'; }
  }
  // menu, end and the like on a line that was waiting for a name
  else if (type === 'character' && scriptGameLine(text)) { spSetClass(p, 'action'); type = 'action'; }
  if (type === 'paren' && !/\)\s*$/.test(text)) spInsert(')');
  const guessed = spGuessed.has(p);
  document.execCommand('insertParagraph');
  const next = caretBlock(body);
  if (next && next !== p) {
    spCleanMarks(next);
    // after a cut inside a speech, the speech goes on
    const below = next.nextElementSibling;
    const goesOn = type === 'shot' && spInSpeech(p) && below && ['dialogue', 'paren'].includes(spType(below));
    spSetClass(next, goesOn ? 'dialogue' : SP_AFTER[type]);
    if (guessed) spGuessed.add(p);
    placeCaret(next, 0);
    spAfterChange(next);
  }
}

// whether a shot stands inside a speech: what's above it, other shots aside,
// is a speaker or something said
function spInSpeech(p) {
  let q = p.previousElementSibling;
  while (q && spType(q) === 'shot') q = q.previousElementSibling;
  return !!q && ['character', 'dialogue', 'paren'].includes(spType(q));
}

function spTab(p, back, ghost) {
  if (ghost) { spInsert(ghost); spAfterChange(p); return; }
  const type = spType(p);
  const text = p.textContent;
  // INT, EXT and the like, then Tab: a scene heading, with its period
  const prefix = /^(INT|EXT|EST|I\/E|INT\.?\/EXT)\.?$/i.test(text.trim());
  if ((type === 'heading' || (type === 'action' && prefix)) && !back) {
    const t = text.replace(/\s+$/, '');
    const h = spParseHeading(text);
    if (prefix) {
      spReplaceAll(p, t.replace(/\.$/, '') + '. ');
      spSetClass(p, 'heading');
      spGuessed.add(p);
      spCaretToEnd(p);
      spAfterChange(p);
      return;
    }
    if (h && h.loc && h.time === null) {
      spReplaceAll(p, t + ' - ');
      spAfterChange(p);
      return;
    }
  }
  let to;
  if (type === 'dialogue' || type === 'paren') to = type === 'dialogue' ? 'paren' : 'dialogue';
  else {
    const k = SP_CYCLE.indexOf(type);
    to = SP_CYCLE[(k + (back ? -1 : 1) + SP_CYCLE.length) % SP_CYCLE.length];
  }
  spSetType(p, to);
  spAfterChange(p);
}

// As the writer types: INT. or EXT. makes a heading, an opening "(" in a
// speech makes a parenthetical
function scriptInput(body) {
  let p = caretBlock(body);
  // the browser can leave the page with no lines at all (⌘A then Delete or
  // ⌘X, or one more Backspace on the one empty line left deletes that element
  // itself): anything typed after lands on the page as bare text, which no
  // line key can act on, and Return does nothing. Re-cover the page — wrap
  // what is there into one fresh line, the way a new script starts, and put
  // the caret back at its end
  // (bare text can come with a stray <br> or a bold run beside it: those
  // move into the line too)
  if (!p && !body.querySelector('p')) {
    const fresh = document.createElement('p');
    if (body.textContent) { while (body.firstChild) fresh.appendChild(body.firstChild); } else { body.innerHTML = ''; fresh.innerHTML = '<br>'; }
    body.appendChild(fresh);
    const sel = window.getSelection();
    if (document.activeElement === body) {
      const r = document.createRange();
      r.selectNodeContents(fresh);
      r.collapse(false);
      sel.removeAllRanges();
      sel.addRange(r);
    }
    p = fresh;
  }
  // the whole script cleared (⌘A, then Delete or ⌘X): the one line left
  // starts over as action, the way a new script does, not as whatever the
  // last line deleted was. Left as dialogue, "int." stayed dialogue and
  // Return kept to the speech's rules (#359)
  if (p && body.children.length === 1) {
    const type = spType(p);
    const text = p.textContent.trim();
    if ((type === 'dialogue' || type === 'paren') || (type !== 'action' && type !== 'heading' && (!text || SP_HEAD_RE.test(text)))) spSetClass(p, 'action');
  }
  // the mark typed before words that are already said (a speech split with
  // Enter): a shot opens above them, and the words stay as they are
  if (p && ['dialogue', 'paren'].includes(spType(p)) && spIsShot(p.textContent) && spShotText(p.textContent)) {
    const sel = window.getSelection();
    const r = document.createRange();
    r.selectNodeContents(p);
    try { r.setEnd(sel.anchorNode, sel.anchorOffset); } catch { /* not in the line */ }
    if (sel.isCollapsed && r.toString().trim() === SP_SHOT_MARK) {
      const said = spType(p);
      document.execCommand('insertParagraph');
      const below = caretBlock(body);
      const above = below && below.previousElementSibling;
      if (above && spIsShot(above.textContent) && !spShotText(above.textContent)) {
        spCleanMarks(below);
        spSetClass(below, said);
        spSetClass(above, 'shot');
        spCaretToEnd(above);
        syncChapter(body, spChapterOf(above));
        p = above;
      }
    }
  }
  if (p) {
    const type = spType(p);
    const text = p.textContent;
    const marked = p.classList.contains('sp-marked');
    // the mark at the start of a line makes a shot, and taking it away
    // makes the line action again
    if (spIsShot(text) && !marked && type !== 'heading' && type !== 'transition') spSetClass(p, 'shot');
    else if (marked && !spIsShot(text)) spSetClass(p, 'action');
    else if (type === 'action' && SP_HEAD_RE.test(text)) { spSetClass(p, 'heading'); spGuessed.add(p); }
    else if (type === 'heading' && spGuessed.has(p) && !SP_HEAD_RE.test(text)) spSetClass(p, 'action');
    else if (type === 'dialogue' && text.startsWith('(')) spSetClass(p, 'paren');
    // "(" opening the line after a speech: a parenthetical inside it, and
    // Enter after it goes back to the speech
    else if (type === 'action' && text.startsWith('(') && p.previousElementSibling &&
      ['dialogue', 'paren'].includes(spType(p.previousElementSibling))) spSetClass(p, 'paren');
    spLastPara = p;
    spPlacePairAt(p);
  }
  spSchedule();
  spRefreshGhost();
  spShowElement();
}

// ---- two people at once ----
// Two speeches side by side, the way a script prints them. What says so is
// the ^ after the second name, in the text itself, so it's there in a copy,
// a paste, ⌘Z and the file; where the lines stand is the screen's own and
// never saved. The lines stay one under the other in the page, and the
// second speech is moved up beside the first.
function spMarkPairs(ps, lines) {
  const pairs = scriptPairs(lines);
  const side = new Map();
  for (const x of pairs) for (let i = x.first; i < x.to; i++) side.set(ps[i], i < x.second ? 'a' : 'b');
  for (const p of ps) {
    const want = side.get(p) || null;
    if (p.getAttribute('data-side') !== want) { if (want) p.setAttribute('data-side', want); else p.removeAttribute('data-side'); }
    if (want !== 'b') { p.removeAttribute('data-up'); p.removeAttribute('data-room'); }
  }
  return pairs;
}
// how high each speech stands, read from the page, and the second one put
// beside the first (a page that isn't showing keeps its places)
function spPlacePairs(ps, pairs) {
  const tall = pairs.map((x) => {
    const lh = parseFloat(getComputedStyle(ps[x.first]).lineHeight) || 0;
    const from = (a, b) => ps[b].getBoundingClientRect().bottom - ps[a].getBoundingClientRect().top;
    const room = parseFloat(getComputedStyle(ps[x.to - 1]).paddingBottom) || 0;
    const zoom = ps[x.first].offsetHeight ? ps[x.first].getBoundingClientRect().height / ps[x.first].offsetHeight : 1;
    return lh > 0 && ps[x.first].offsetHeight ? [from(x.first, x.second - 1) / zoom / lh, (from(x.second, x.to - 1) / zoom - room) / lh].map((n) => Math.min(SP_PAIR_MOST, Math.max(1, Math.round(n)))) : null;
  });
  pairs.forEach((x, k) => {
    if (!tall[k]) return;
    const [a, b] = tall[k];
    for (let i = x.second; i < x.to; i++) {
      for (const [name, want] of [['data-up', i === x.second ? String(a) : null], ['data-room', i === x.to - 1 && a > b ? String(a - b) : null]]) {
        if (ps[i].getAttribute(name) !== want) { if (want) ps[i].setAttribute(name, want); else ps[i].removeAttribute(name); }
      }
    }
  });
}
// the pair a line is in, set again as it's typed
function spPlacePairAt(p) {
  if (!p.hasAttribute('data-side')) return;
  const ps = [p];
  const starts = (q) => q.getAttribute('data-side') === 'a' && spType(q) === 'character';
  while (!starts(ps[0]) && ps[0].previousElementSibling && ps[0].previousElementSibling.hasAttribute('data-side')) ps.unshift(ps[0].previousElementSibling);
  for (let n = p.nextElementSibling; n && n.hasAttribute('data-side') && !starts(n); n = n.nextElementSibling) ps.push(n);
  const second = ps.findIndex((q) => q.getAttribute('data-side') === 'b');
  if (second > 0) spPlacePairs(ps, [{ first: 0, second, to: ps.length }]);
}
// What the button would do for the line the caret is in: { name, first, on },
// the second speaker's line, the first's, and whether they talk at once now.
// null when no two speeches stand together here. Only the speeches around
// the line are looked at, so it's quick in a long script
function spPairHere(p = spCaretPara()) {
  if (!p) return null;
  const talk = (q) => q && q.tagName === 'P' && (spType(q) !== 'action' && spType(q) !== 'heading' && spType(q) !== 'transition' || !q.textContent.trim());
  if (!talk(p)) return null;
  const ps = [p];
  while (talk(ps[0].previousElementSibling)) ps.unshift(ps[0].previousElementSibling);
  while (talk(ps[ps.length - 1].nextElementSibling)) ps.push(ps[ps.length - 1].nextElementSibling);
  const at = ps.indexOf(p);
  const lines = spLinesOf(ps);
  const is = scriptPairs(lines).find((x) => at >= x.first && at < x.to);
  if (is) return { first: ps[is.first], name: ps[is.second], on: true };
  // this speech and the one before it, or the first one and the next
  const names = lines.flatMap((l, i) => (l.type === 'character' ? [i] : []));
  for (const k of [names.filter((i) => i <= at).pop(), names.find((i) => i > at)]) {
    if (k === undefined || scriptIsSecond(lines[k].text)) continue;
    const would = scriptPairs(lines.map((l, i) => (i === k ? { ...l, text: l.text + SCRIPT_PAIR_MARK } : l))).find((x) => x.second === k && at >= x.first && at < x.to);
    if (would) return { first: ps[would.first], name: ps[k], on: false };
  }
  return null;
}
// ⌘8, the button beside the speech, the pane, the Format menu: the ^ goes in
// after the second name, or comes off. Typed in, so ⌘Z takes it back
function spTogglePair() {
  const p = spCaretPara();
  const at = spPairHere(p);
  if (!at) { toast(t('Two people talk at once when one speech comes right after another. Put the cursor in the second one.'), 5000); return; }
  const body = spBodyOf(p);
  const sel = window.getSelection();
  let off = p.textContent.length;
  if (document.activeElement === body && sel.rangeCount && p.contains(sel.anchorNode)) {
    const r = document.createRange();
    r.selectNodeContents(p);
    r.setEnd(sel.anchorNode, sel.anchorOffset);
    off = r.toString().length;
  } else body.focus({ preventScroll: true });
  const text = at.name.textContent;
  if (at.on) {
    selectChars(at.name, scriptNoPairMark(text).length, text.length);
    document.execCommand('delete');
    if (!at.name.textContent && !at.name.querySelector('br')) at.name.appendChild(document.createElement('br'));
  } else {
    selectChars(at.name, text.length, text.length);
    spInsert((/\S$/.test(text) ? ' ' : '') + SCRIPT_PAIR_MARK);
  }
  off = Math.min(off, p.textContent.length);
  selectChars(p, off, off);
  spAfterChange(p);
  spRepaginate();
}
// The button itself, over the paper and no part of it: at the second name
// while the caret is in one of two speeches that stand together, or above
// them when they already talk at once
let spPairOn = false; // for the Format menu's tick
function spPairButton() {
  const at = book && isScript() && currentTab === 'manuscript' && !$('#editor-view').hidden ? spPairHere() : null;
  let b = $('#sp-pair');
  if (spPairOn !== !!(at && at.on)) { spPairOn = !!(at && at.on); spReportState(); }
  for (const el of $$('#nav-list .sp-pair-el')) el.classList.toggle('current', spPairOn);
  if (!at) { if (b) b.remove(); return; }
  if (!b) {
    b = document.createElement('button');
    b.id = 'sp-pair';
    // the caret stays where it is, and the keyboard up
    b.addEventListener('mousedown', (e) => e.preventDefault());
    b.onclick = () => spTogglePair();
  }
  setText(b, at.on ? t('Take turns') : t('At once'));
  b.setAttribute('aria-pressed', String(at.on));
  b.title = at.on ? t('They talk at the same time. One after the other instead') : t('Both talk at the same time');
  const zoom = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--ui-zoom')) || 1;
  const paper = $('#paper').getBoundingClientRect();
  const row = (at.on ? at.first : at.name).getBoundingClientRect();
  b.classList.toggle('above', at.on);
  b.style.top = (row.top - paper.top) / zoom + 'px';
  b.style.left = (spBodyOf(at.name).getBoundingClientRect().right - paper.left) / zoom + 'px';
  if (!b.isConnected) $('#paper').appendChild(b);
}

// ---- a scene's card note, in gray on its empty first line ----
// The way a book's section notes stand on the page until written over: a
// scene with nothing written under its heading yet shows its note there,
// gone at the first letter typed. A screen mark (data-scene-note), never
// saved, and nothing Enter takes. (#339)
function spSceneNoteGhosts(ps, lines) {
  const notes = book.sceneNotes || {};
  const want = new Map();
  for (let i = 0; i < ps.length; i++) {
    if (lines[i].type !== 'heading') continue;
    const note = ps[i].dataset.sceneId && notes[ps[i].dataset.sceneId];
    if (!note) continue;
    let j = i + 1;
    let blank = null;
    let written = false;
    for (; j < ps.length && lines[j].type !== 'heading'; j++) {
      if (ps[j].textContent.trim()) { written = true; break; }
      if (!blank) blank = ps[j];
    }
    if (!written && blank) want.set(blank, note);
  }
  for (const p of ps) {
    const note = want.get(p) || null;
    if (p.getAttribute('data-scene-note') !== note) { if (note) p.setAttribute('data-scene-note', note); else p.removeAttribute('data-scene-note'); }
  }
}

// ---- a script's colors and its check ----
// Each line's words are colored by what they are, and what doesn't work is
// marked: an underline, and a button in the margin that says what it is and
// offers a fix where there's a safe one. Nothing here changes a line by
// itself. What a line is, and what's wrong, is app/script-lines.js's to say
let spFound = []; // what the check found, as shown: [{ p, line, code, ..., fix }]
const SP_QUIET = ['empty-choice', 'empty-side']; // not written yet, more than wrong
function spCheckText(f) {
  const near = f.near ? ' ' + t('Did you mean {name}?', { name: f.near }) : '';
  switch (f.code) {
    case 'label-twice': return t('There’s already a label {name}.', { name: f.name });
    case 'no-label': return t('There’s no label {name} in this script.', { name: f.name }) + near;
    case 'not-closed': return t('This {word} has no end.', { word: f.word });
    case 'nothing-open': return t('Nothing is open for this {word}.', { word: f.word });
    case 'empty-menu': return t('This menu has no choices.');
    case 'choice-in-if': return t('This choice is inside an if. Put the if behind the choice instead.');
    case 'empty-choice': return t('Nothing happens under this choice yet.');
    case 'empty-side': return t('Nothing happens here yet.');
    case 'never-reached': return t('The story never gets here, because of the {word} above.', { word: f.word });
    case 'no-flag': return t('{name} is never set.', { name: f.name }) + near;
    case 'speaker-like': case 'sort-like': return t('{name} is only here once.', { name: f.name }) + near;
    case 'no-pair': return t('{name} has nobody to talk at once with. The other speech has to stand right above this one.', { name: f.name });
    case 'third-voice': return t('Only two people can talk at once.');
    case 'nobody-speaks': return t('{name} says nothing.', { name: f.name });
    case 'spoken-word': return t('{name} would say this out loud.', { name: f.who });
    case 'name-shape': return t('A label is one word, like {name}.', { name: f.name });
    case 'not-a-condition': return t('This reads as a stage direction, because the condition isn’t complete.');
    case 'no-menu': return t('This looks like a choice, but no menu is open.');
    case 'empty-shot': return t('This shot is empty.');
    default: return '';
  }
}
function spFixText(f) {
  if (f.fix.after) return t('Add the end');
  if (f.fix.type) return t('Take it out of the speech');
  if (f.code === 'no-pair' || f.code === 'third-voice') return t('Take turns');
  if (f.fix.set[0] === SCRIPT_PLAIN_MARK) return t('Keep it as a stage direction');
  return t('Change it to {text}', { text: f.fix.set });
}
function spMarkLines(ps, lines) {
  const is = scriptRead(lines);
  const at = document.activeElement && document.activeElement.closest('.script-body') ? spCaretPara() : null;
  // (not the line being typed: it isn't finished)
  const found = scriptCheck(lines).filter((f) => ps[f.line] !== at).map((f) => ({ ...f, p: ps[f.line] }));
  const loud = new Set(found.filter((f) => !SP_QUIET.includes(f.code)).map((f) => f.p));
  const colors = new Map();
  ps.forEach((p, i) => {
    const kind = lines[i].type === 'action' && !['empty', 'direction', 'heading', 'shot'].includes(is[i].kind) ? is[i].kind : null;
    if (p.getAttribute('data-line') !== kind) { if (kind) p.setAttribute('data-line', kind); else p.removeAttribute('data-line'); }
    p.toggleAttribute('data-check', loud.has(p));
    for (const [from, to, what] of scriptTokens(p.textContent, is[i])) {
      const a = pointAt(p, from);
      const b = pointAt(p, to);
      const r = document.createRange();
      r.setStart(a.node, a.offset);
      r.setEnd(b.node, b.offset);
      if (colors.has(what)) colors.get(what).push(r); else colors.set(what, [r]);
    }
  });
  if (window.CSS && CSS.highlights && window.Highlight) {
    for (const what of ['word', 'name', 'said', 'flag', 'value', 'game']) {
      if (colors.has(what)) CSS.highlights.set('neo-script-' + what, new Highlight(...colors.get(what)));
      else CSS.highlights.delete('neo-script-' + what);
    }
  }
  const same = found.map((f) => f.code + ' ' + spCheckText(f)).join('\n') === spFound.map((f) => f.code + ' ' + spCheckText(f)).join('\n');
  spFound = found;
  spCheckButtons();
  if (!same) scheduleNavRefresh();
}
function spClearLines() {
  spFound = [];
  spPairOn = false;
  for (const id of ['#sp-checks', '#sp-pair']) if ($(id)) $(id).remove();
  if (window.CSS && CSS.highlights) for (const what of ['word', 'name', 'said', 'flag', 'value', 'game']) CSS.highlights.delete('neo-script-' + what);
}
// the buttons in the margin, over the paper and no part of it
function spCheckButtons() {
  let layer = $('#sp-checks');
  if (!spFound.length || currentTab !== 'manuscript') { if (layer) layer.remove(); return; }
  if (!layer) {
    layer = document.createElement('div');
    layer.id = 'sp-checks';
    $('#paper').appendChild(layer);
  }
  layer.textContent = '';
  const zoom = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--ui-zoom')) || 1;
  const top = $('#paper').getBoundingClientRect().top;
  let last = -Infinity;
  for (const p of [...new Set(spFound.map((f) => f.p))].sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top)) {
    const mine = spFound.filter((f) => f.p === p);
    const quiet = mine.every((f) => SP_QUIET.includes(f.code));
    const b = document.createElement('button');
    b.className = 'sp-check' + (quiet ? ' quiet' : '');
    b.textContent = quiet ? '…' : '!';
    b.title = mine.map(spCheckText).join(' ');
    b.setAttribute('aria-label', b.title);
    // (two people at once can both have one on the same row)
    last = Math.max((p.getBoundingClientRect().top - top) / zoom, p.hasAttribute('data-side') ? last + 28 : -Infinity);
    b.style.top = last + 'px';
    b.addEventListener('mousedown', (e) => e.preventDefault());
    b.onclick = (e) => spShowCheck(p, e.clientX, e.clientY, b);
    layer.appendChild(b);
  }
}
async function spShowCheck(p, x, y, from) {
  const mine = spFound.filter((f) => f.p === p);
  if (!mine.length) return;
  const fixes = mine.filter((f) => f.fix);
  const items = [...fixes.map((f) => ({ label: spFixText(f), value: f })), { label: t('How this works'), value: 'help' }, { label: t('Leave it'), value: null }];
  const f = await popMenu(x, y, items, { title: mine.map(spCheckText).join(' '), from });
  if (f === 'help') showScriptHelp(scriptHelpFor(mine[0].code));
  else if (f && p.isConnected) spTakeFix(f);
}
function spTakeFix(f) {
  const ps = spParas();
  const lines = spLinesOf(ps);
  const i = ps.indexOf(f.p);
  // still so? The script may have moved on under the open menu
  const now = i < 0 ? null : scriptCheck(lines).find((g) => g.line === i && g.code === f.code && g.fix);
  if (!now) return;
  let p = f.p;
  spBodyOf(p).focus({ preventScroll: true });
  if (now.fix.after) {
    p = ps[now.fix.at];
    spCaretToEnd(p);
    document.execCommand('insertParagraph');
    const next = caretBlock(spBodyOf(p));
    spCleanMarks(next);
    spSetClass(next, 'action');
    p = next;
    spInsert(now.fix.after);
  } else if (now.fix.type) spSetType(p, now.fix.type);
  else {
    // only the letters that change, so the rest keeps its italics
    const old = p.textContent;
    const set = now.fix.set;
    let a = 0;
    while (a < Math.min(old.length, set.length) && old[a] === set[a]) a++;
    let b = 0;
    while (b < Math.min(old.length, set.length) - a && old[old.length - 1 - b] === set[set.length - 1 - b]) b++;
    selectChars(p, a, old.length - b);
    if (set.length - b > a) spInsert(set.slice(a, set.length - b)); else document.execCommand('delete');
    spCaretToEnd(p);
  }
  spAfterChange(p);
  // the line is finished: look at it again without waiting for the caret to leave
  document.activeElement.blur();
  spRepaginate();
}
function spGoTo(p) {
  switchTab('manuscript');
  if (!p.isConnected) return;
  spBodyOf(p).focus({ preventScroll: true });
  spCaretToEnd(p);
  spLastPara = p;
  const sc = $('#paper-scroll');
  sc.scrollTop += p.getBoundingClientRect().top - sc.getBoundingClientRect().top - sc.clientHeight / 4;
  updateCounters();
  if (IS_POCKET && $('#nav-pane').dataset.pinned !== '1') $('#nav-pane').classList.remove('open');
}

// ---- the gray suggestion at the caret ----
function spRefreshGhost() {
  // a scene note on the line being typed on goes the moment it has words
  const at = spCaretPara();
  if (at && at.hasAttribute('data-scene-note') && at.textContent.trim()) at.removeAttribute('data-scene-note');
  const p = spCaretPara();
  let ghost = '';
  if (p && document.activeElement === spBodyOf(p) && ['character', 'heading', 'transition'].includes(spType(p)) && spCaretAtEnd(p) && spDismissed.get(p) !== p.textContent) {
    const ps = spParas();
    ghost = spGhost(spLinesOf(ps), ps.indexOf(p));
  }
  for (const q of $$('#chapters p[data-ghost]')) {
    if (q !== p || !ghost) { q.removeAttribute('data-ghost'); q.removeAttribute('data-ghost-empty'); }
  }
  if (p && ghost) {
    if (p.getAttribute('data-ghost') !== ghost) p.setAttribute('data-ghost', ghost);
    p.toggleAttribute('data-ghost-empty', !p.textContent);
  }
}

// ---- pages ----
let spLayout = { ps: [], at: [], pages: 1, used: 0, scenes: [] };
let spTimer = null;
const SP_NARROW = window.matchMedia ? window.matchMedia('(max-width: 599px)') : { matches: false };
function spSchedule(ms = 140) {
  clearTimeout(spTimer);
  spTimer = setTimeout(spRepaginate, ms);
}
// How many lines each element takes on the printed page. Read from the
// page itself when it is showing at its true shape; otherwise laid out in
// a measuring room off screen (on a phone, from another tab, for the PDF).
function spMeasure(ps, live) {
  if (live && ps.length) {
    const lh = parseFloat(getComputedStyle(ps[0]).lineHeight) || 0;
    const first = ps[0].getBoundingClientRect().height;
    // (less the room kept under the shorter of two people at once)
    if (lh > 0 && first > 0) return ps.map((p) => Math.max(1, Math.round(p.getBoundingClientRect().height / lh) - (Number(p.getAttribute('data-room')) || 0)));
  }
  let room = $('#sp-measure');
  if (!room) {
    room = document.createElement('div');
    room.id = 'sp-measure';
    room.className = 'sp-measure';
    room.setAttribute('aria-hidden', 'true');
    room.innerHTML = '<div class="sp-geom"></div>';
    document.body.appendChild(room);
  }
  const inner = room.firstElementChild;
  inner.innerHTML = '';
  const frag = document.createDocumentFragment();
  for (const p of ps) {
    const c = p.cloneNode(true);
    for (const a of ['data-pg', 'data-fill', 'data-ghost', 'data-ghost-empty', 'data-up', 'data-room']) c.removeAttribute(a);
    frag.appendChild(c);
  }
  inner.appendChild(frag);
  const out = [...inner.children].map((c) => Math.max(1, Math.round(c.getBoundingClientRect().height / 20)));
  inner.innerHTML = '';
  return out;
}
function spRepaginate() {
  clearTimeout(spTimer);
  if (!book || !isScript() || !$('#paper').classList.contains('script')) return;
  const ps = spParas();
  const lines = spLinesOf(ps);
  // (CONT'D) first: it makes a name's line longer
  ps.forEach((p, i) => {
    const c = spContdOn() && lines[i].type === 'character' && spContd(lines, i);
    if (p.hasAttribute('data-contd') !== c) p.toggleAttribute('data-contd', c);
  });
  const pairs = spMarkPairs(ps, lines);
  const narrow = $('#paper').classList.contains('narrow');
  const live = !narrow && currentTab === 'manuscript' && !$('#paper').hidden;
  const counts = spMeasure(ps, live);
  const pg = spPaginate(ps.map((p, i) => ({ type: lines[i].type, marked: p.classList.contains('sp-marked'), side: p.getAttribute('data-side'), lines: counts[i], newPage: p.hasAttribute('data-newpage') })));
  ps.forEach((p, i) => {
    const a = pg.at[i];
    const page = spPageMark(i, a.brk) ? String(a.page) : null;
    if (p.getAttribute('data-pg') !== page) { if (page) p.setAttribute('data-pg', page); else p.removeAttribute('data-pg'); }
    const fill = a.brk ? String(Math.min(SP_LINES_PER_PAGE, a.fill)) : null;
    if (p.getAttribute('data-fill') !== fill) { if (fill) p.setAttribute('data-fill', fill); else p.removeAttribute('data-fill'); }
  });
  spSceneNoteGhosts(ps, lines);
  spPlacePairs(ps, pairs);
  spMarkLines(ps, lines);
  spPairButton();
  const chapters = $('#chapters');
  chapters.style.setProperty('--sp-last', String(Math.max(0, SP_LINES_PER_PAGE - pg.used)));
  if (narrow) chapters.style.setProperty('--sp-fullw', chapters.clientWidth + 'px');
  // the scenes: where each starts and how long it runs
  const scenes = [];
  ps.forEach((p, i) => {
    if (lines[i].type === 'heading') scenes.push({ p, i, slug: lines[i].text.trim(), lines: 0 });
    if (scenes.length) scenes[scenes.length - 1].lines += pg.at[i].takes || 0;
  });
  const before = spLayout.scenes.map((s) => s.slug + s.lines).join('|');
  spLayout = { ps, at: pg.at, pages: pg.pages, used: pg.used, scenes, counts };
  if (scenes.map((s) => s.slug + s.lines).join('|') !== before) scheduleNavRefresh();
  updateCounters();
}
// The script's length as a production reads it: pages in eighths, and a
// page a minute
function spLengthText() {
  const eighths = Math.max(1, Math.round(((spLayout.pages - 1) * SP_LINES_PER_PAGE + spLayout.used) / SP_LINES_PER_PAGE * 8));
  return { eighths, text: spEighthsText(eighths), minutes: Math.max(1, Math.round(eighths / 8)) };
}
function spEighthsText(e) {
  const whole = Math.floor(e / 8);
  const rem = e % 8;
  if (!whole) return rem + '/8';
  return rem ? `${fmtNum(whole)} ${rem}/8` : fmtNum(whole);
}
function spCurrentPage() {
  const p = spCaretPara();
  const i = p ? spLayout.ps.indexOf(p) : -1;
  if (i >= 0 && spLayout.at[i]) return spLayout.at[i].page;
  // no caret: the page at the top of the window
  const top = $('#paper-scroll').getBoundingClientRect().top + 40;
  let page = 1;
  spLayout.ps.forEach((q, k) => { if (q.isConnected && q.getBoundingClientRect().top < top && spLayout.at[k]) page = spLayout.at[k].page; });
  return page;
}
function spCurrentScene() {
  const p = spCaretPara();
  const i = p ? spLayout.ps.indexOf(p) : -1;
  let n = 0;
  spLayout.scenes.forEach((s, k) => { if (s.i <= i) n = k + 1; });
  return n;
}
let spPosScene = false; // the page counter, clicked, counts scenes instead
function spCounters() {
  const len = spLengthText();
  const wc = $('#word-counter');
  if (wordMode === 'book') setText(wc, t('{pages} pages · ~{n} min', { pages: len.text, n: len.minutes }));
  else setText(wc, t('{n} words', { n: bookWordCount() }));
  const pos = $('#pos-counter');
  setText(pos, spPosScene
    ? t('scene {n} of {total}', { n: spCurrentScene(), total: spLayout.scenes.length })
    : t('page {p} of {total}', { p: spCurrentPage(), total: spLayout.pages }));
}

// ---- the pane: the elements on top, the scenes beneath ----
let spShownElement = null;
function spShowElement() {
  const p = spCaretPara();
  const type = p ? spType(p) : null;
  spPairButton();
  if (type === spShownElement) return;
  spShownElement = type;
  for (const el of $$('#nav-list .sp-el[data-el]')) el.classList.toggle('current', el.dataset.el === type);
  spReportState();
}
// the scene the caret is in, lit in the pane
function spHighlightScene() {
  const n = spCurrentScene();
  $$('#nav-list .sp-scene').forEach((el, k) => el.classList.toggle('current', k + 1 === n));
}
function spReportState() {
  if (!window.neo.scriptState) return;
  const on = !!book && isScript() && !$('#editor-view').hidden;
  window.neo.scriptState({ book: !!book && !$('#editor-view').hidden, on, element: on ? spShownElement || 'action' : null, underline: on && spUnderlineOn(), contd: on && spContdOn(), pair: on && spPairOn });
}
// the Format menu's two script-style items, and Page Break Here
function spToggleStyle(key) {
  if (!book || !isScript()) return;
  if (key === 'underline') book.underlineHeadings = !spUnderlineOn();
  else book.contd = spContdOn() ? false : undefined;
  if (book.underlineHeadings === false) delete book.underlineHeadings;
  if (book.contd === undefined) delete book.contd;
  saveMeta();
  spApplyStyle();
  spRepaginate();
  spReportState();
}
// the line a right-click landed on, for Page Break Here
let spContextLine = null;
document.addEventListener('contextmenu', (e) => {
  spContextLine = null;
  if (!book || !isScript() || !window.neo.scriptContext) return;
  const body = e.target.closest && e.target.closest('.chapter-body.script-body');
  if (!body) { window.neo.scriptContext(null); return; }
  const at = document.caretRangeFromPoint ? document.caretRangeFromPoint(e.clientX, e.clientY) : null;
  let el = at ? at.startContainer : e.target;
  if (el && el.nodeType === Node.TEXT_NODE) el = el.parentElement;
  const p = el && el.closest ? el.closest('p') : null;
  // (the first line of a script already starts its first page)
  spContextLine = p && body.contains(p) && spParas()[0] !== p ? p : null;
  window.neo.scriptContext(spContextLine ? { pageBreak: spContextLine.hasAttribute('data-newpage') } : null);
}, true);
function spTogglePageBreak() {
  const p = spContextLine;
  spContextLine = null;
  if (!p || !p.isConnected || !book || !isScript()) return;
  snapshotStructure('page break');
  p.toggleAttribute('data-newpage');
  spAfterChange(p);
  breakRun++;
}
function renderScriptNav() {
  const list = $('#nav-list');
  list.innerHTML = '';
  setText($('#nav-head span'), t('Elements'));
  SP_TYPES.forEach((type, k) => {
    const item = document.createElement('div');
    item.className = 'nav-item sp-el';
    item.dataset.el = type;
    item.innerHTML = '<div class="n-row"><span class="n-label"></span><span class="n-words"></span></div>';
    item.querySelector('.n-label').textContent = t(SP_NAMES[type]);
    item.querySelector('.n-words').textContent = spKey(k + 1);
    // the caret stays in the script while the pane is used
    item.addEventListener('mousedown', (e) => e.preventDefault());
    item.onclick = () => spSetElement(type);
    pressable(item, t(SP_NAMES[type]));
    list.appendChild(item);
  });
  const two = document.createElement('div');
  two.className = 'nav-item sp-el sp-pair-el';
  two.innerHTML = '<div class="n-row"><span class="n-label"></span><span class="n-words"></span></div>';
  two.querySelector('.n-label').textContent = t('Two at once');
  two.querySelector('.n-words').textContent = spKey(SP_TYPES.length + 1);
  two.addEventListener('mousedown', (e) => e.preventDefault());
  two.onclick = () => spTogglePair();
  pressable(two, t('Two at once'));
  list.appendChild(two);
  const help = document.createElement('div');
  help.className = 'nav-item sp-help';
  help.innerHTML = '<div class="n-row"><span class="n-label"></span></div>';
  help.querySelector('.n-label').textContent = t('How to type a script');
  help.onclick = () => showScriptHelp();
  pressable(help, t('How to type a script'));
  list.appendChild(help);
  spShownElement = null;
  spShowElement();
  // what the check found: the lines that don't work, then the sides of an if
  // with nothing in them yet
  const listed = (title, found, words) => {
    if (!found.length) return;
    const top = document.createElement('div');
    top.className = 'sp-scenes-head';
    top.textContent = title + ' (' + fmtNum(found.length) + ')';
    list.appendChild(top);
    for (const f of found.slice(0, 30)) {
      const item = document.createElement('div');
      item.className = 'nav-item sp-found' + (SP_QUIET.includes(f.code) ? ' quiet' : '');
      item.innerHTML = '<div class="n-row"><span class="n-label"></span></div>';
      item.querySelector('.n-label').textContent = words(f);
      item.onclick = () => spGoTo(f.p);
      pressable(item, words(f));
      list.appendChild(item);
    }
  };
  const here = spFound.filter((f) => f.p.isConnected);
  listed(t('To check'), here.filter((f) => !SP_QUIET.includes(f.code)), spCheckText);
  listed(t('Not written yet'), here.filter((f) => f.code === 'empty-side'), (f) => {
    // (an else says little by itself: the if it belongs to, too)
    const ps = spParas();
    let k = ps.indexOf(f.p);
    const own = f.p.textContent.trim();
    if (f.word !== 'else') return own;
    const is = scriptRead(spLinesOf(ps));
    for (let deep = 0; --k >= 0;) {
      if (is[k].kind === 'end') deep++;
      else if (is[k].kind === 'menu') deep--;
      else if (is[k].kind === 'if' && !deep--) return ps[k].textContent.trim() + ' › ' + own;
    }
    return own;
  });
  const head = document.createElement('div');
  head.className = 'sp-scenes-head';
  head.textContent = t('Scenes');
  list.appendChild(head);
  const caret = spCaretPara();
  const at = caret ? spLayout.ps.indexOf(caret) : -1;
  spLayout.scenes.forEach((s, k) => {
    const item = document.createElement('div');
    item.className = 'nav-item sp-scene';
    const next = spLayout.scenes[k + 1];
    if (at >= s.i && (!next || at < next.i)) item.classList.add('current');
    item.innerHTML = '<div class="n-row"><span class="n-num"></span><span class="n-label"></span><span class="n-words"></span></div>';
    item.querySelector('.n-num').textContent = String(k + 1);
    item.querySelector('.n-label').textContent = s.slug || '…';
    item.querySelector('.n-words').textContent = spEighthsText(spEighths(s.lines));
    const row = item.querySelector('.n-row');
    row.draggable = true;
    row.addEventListener('dragstart', (e) => {
      e.dataTransfer.setData('application/x-neo-scene', String(k));
      item.classList.add('dragging');
      $('#nav-pane').classList.add('open');
    });
    row.addEventListener('dragend', () => {
      item.classList.remove('dragging');
      const ind = list.querySelector('.nav-drop-ind');
      if (ind) ind.remove();
    });
    item.onclick = () => spGoTo(s.p);
    pressable(row, [String(k + 1), s.slug].join(' '));
    list.appendChild(item);
  });
}
// a scene dragged in the pane: it moves, heading and all, to the gold line
(() => {
  const list = $('#nav-list');
  if (!list) return;
  list.addEventListener('dragover', (e) => {
    if (!e.dataTransfer.types.includes('application/x-neo-scene')) return;
    e.preventDefault();
    const ind = navDropInd();
    let placed = false;
    for (const it of list.querySelectorAll('.sp-scene:not(.dragging)')) {
      const r = it.getBoundingClientRect();
      if (e.clientY < r.top + r.height / 2) { list.insertBefore(ind, it); placed = true; break; }
    }
    if (!placed) list.appendChild(ind);
  });
  list.addEventListener('drop', (e) => {
    const from = e.dataTransfer.getData('application/x-neo-scene');
    if (from === '') return;
    e.preventDefault();
    const ind = list.querySelector('.nav-drop-ind');
    let to = spLayout.scenes.length;
    if (ind) {
      to = 0;
      for (const c of list.children) {
        if (c === ind) break;
        if (c.classList.contains('sp-scene')) to++;
      }
      ind.remove();
    }
    spMoveScene(Number(from), to);
  });
})();
// scene k, heading and all, to just before scene `to` (or the end)
function spMoveScene(k, to) {
  const scenes = spLayout.scenes;
  const s = scenes[k];
  if (!s || to === k || to === k + 1 || !s.p.isConnected) return;
  const body = spBodyOf(s.p);
  const nodes = [s.p];
  for (let n = s.p.nextElementSibling; n && !(n.tagName === 'P' && spType(n) === 'heading'); n = n.nextElementSibling) nodes.push(n);
  snapshotStructure('scene moved');
  const target = scenes[to] && scenes[to].p.isConnected ? scenes[to].p : null;
  const dest = target ? spBodyOf(target) : spBodies()[spBodies().length - 1];
  for (const n of nodes) {
    if (target) target.before(n); else dest.appendChild(n);
  }
  if (!body.querySelector('p')) body.innerHTML = '<p><br></p>';
  for (const b of new Set([body, dest])) syncChapter(b, b.closest('.chapter').dataset.id);
  breakRun++;
  spRepaginate();
  renderNav();
}

// A scene card's Delete: the scene's lines leave the script for Darlings
// (saved there first), its note goes with it, and ⌘Z puts it all back
async function deleteSceneToDarlings(cell, quiet = false) {
  const sc = sceneOfCell(cell);
  if (!sc || !sc.s.p.isConnected) return;
  const nodes = sceneNodes(sc.s);
  const body = spBodyOf(sc.s.p);
  const chId = body.closest('.chapter').dataset.id;
  if (!quiet) snapshotStructure('scene delete');
  const holder = document.createElement('div');
  for (const n of nodes) holder.appendChild(n.cloneNode(true));
  const text = nodes.map((n) => n.textContent).join('\n').trim();
  if (text) {
    darlings.unshift({
      id: 'd-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
      html: captureBody(holder),
      text: text.slice(0, 2000),
      chapterId: chId,
      chapterLabel: sc.s.p.textContent.trim() || t('Scene'),
      date: new Date().toISOString()
    });
    try {
      await writeSidecar(book.id, 'darlings', darlings);
    } catch {
      darlings.shift();
      toast(t('NEO couldn’t save to Darlings, so the scene stays where it was'));
      return;
    }
    renderDarlings();
  }
  for (const n of nodes) n.remove();
  if (!body.querySelector('p')) body.innerHTML = '<p><br></p>';
  if (cell.dataset.sid && book.sceneNotes) delete book.sceneNotes[cell.dataset.sid];
  syncChapter(body, chId);
  clearTimeout(saveTimers[chId]);
  persistChapter(chId).then(() => saveMeta())
    .catch((err) => window.neo.logError('scene delete: ' + (err && err.message || err)));
  breakRun++;
  spRepaginate();
  renderNav();
  renderBoard();
  updateCounters();
  if (text && !quiet) toast(t('Scene removed — its lines are in Darlings, or {key} to undo', { key: KZ }));
}

// ---- the title page: title, "Written by", the writer, and at the foot
// the contact (one for the whole library) and the draft ----
function spTitlePage(on) {
  const page = $('#title-page');
  for (const id of ['tp-credit', 'tp-contact', 'tp-draft']) {
    const old = document.getElementById(id);
    if (old) old.remove();
  }
  if (!on) return;
  const field = (id, ph, value, after, save) => {
    const el = document.createElement('div');
    el.id = id;
    el.contentEditable = 'true';
    el.spellcheck = false;
    el.setAttribute('role', 'textbox');
    el.setAttribute('aria-label', ph);
    el.dataset.ph = ph;
    el.textContent = value || '';
    if (after) after.after(el); else page.appendChild(el);
    el.addEventListener('input', () => save(el.innerText.replace(/\n+$/, '')));
    return el;
  };
  const credit = field('tp-credit', t('Written by'), book.credit === undefined ? t('Written by') : book.credit, $('#tp-subtitle'), (v) => { book.credit = v.trim(); scheduleMetaSave(); });
  credit.addEventListener('keydown', titleEnter);
  const contact = field('tp-contact', t('Contact'), library.scriptContact || '', null, (v) => {
    library.scriptContact = v;
    clearTimeout(spTitlePage.t);
    spTitlePage.t = setTimeout(() => writeLibrary(library), 800);
  });
  contact.setAttribute('aria-multiline', 'true');
  // Enter starts a new line of the block (a line break, not a paragraph)
  const lineBreak = (e) => { if (e.key === 'Enter') { e.preventDefault(); document.execCommand('insertLineBreak'); } };
  contact.addEventListener('keydown', lineBreak);
  const draft = field('tp-draft', t('Draft and date'), book.draft || '', null, (v) => { book.draft = v; scheduleMetaSave(); });
  draft.setAttribute('aria-multiline', 'true');
  draft.addEventListener('keydown', lineBreak);
}

// The look of the editor for a script, or back to a book's
function spEditorMode() {
  const on = isScript();
  const narrow = on && SP_NARROW.matches;
  $('#paper').classList.toggle('script', on);
  $('#paper').classList.toggle('narrow', narrow);
  $('#editor-view').classList.toggle('script-mode', on);
  $('#nav-pane').classList.toggle('script', on);
  // novel and script each keep their own page zoom: entering one applies its own
  applyPageZoom();
  const tabM = $('.tab[data-tab="manuscript"]');
  if (tabM) setText(tabM, on ? t('Script') : t('Manuscript'));
  const tabO = $('.tab[data-tab="outline"]');
  if (tabO) tabO.hidden = false; // a script's outline is its scenes, as cards
  const add = $('#nav-add');
  if (add) add.hidden = on;
  if (!on) setText($('#nav-head span'), t('Chapters'));
  spTitlePage(on);
  spApplyStyle();
  showOtherTab();
  // the pane stays open beside a script, unless the writer unpinned it there
  if (!NO_HOVER) {
    let kept = {};
    try { kept = JSON.parse(localStorage.getItem('neo-pinned-panes') || '{}'); } catch { /* nothing kept */ }
    pinPane('nav', on ? kept.scriptNav !== false : !!kept.nav, on ? 'scriptNav' : 'nav');
  }
}
if (SP_NARROW.addEventListener) {
  SP_NARROW.addEventListener('change', () => { if (book && isScript() && !$('#editor-view').hidden) { const c = captureCaret(); spEditorMode(); renderChapters(); restoreCaret(c); } });
}
window.addEventListener('resize', () => { if (book && isScript() && $('#paper').classList.contains('narrow')) spSchedule(200); });

// Pasting into a script: lines copied from a script keep their elements,
// and a script pasted as plain text (Fountain, or copied from a PDF) is
// read line by line the way Fountain reads it
function spPaste(e, body, chId) {
  const html = e.clipboardData.getData('text/html');
  const text = e.clipboardData.getData('text/plain');
  let lines = null;
  if (html && /class="[^"]*\bsp-|script-body/.test(html)) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    lines = [...doc.body.querySelectorAll('p')].map((p) => ({ type: spType(p), html: paraRuns(p.innerHTML, false).filter((r) => r.text).map((r) => runHtml(r)).join('') }));
  } else if (text && /\n/.test(text.trim())) {
    lines = spFromFountain(text).map((l) => ({ type: l.type, newPage: l.newPage, html: spRunsFromFountain(l.text).map((x) => runHtml(x)).join('') }));
  }
  if (!lines || !lines.length) return false;
  e.preventDefault();
  if (lines.length > 60) { spPasteMany(lines, body, chId); return true; }
  const marker = 'sp' + Date.now().toString(36);
  const out = lines.map((l, i) => `<p${spClassAttr(l.type, l.html)}${i === lines.length - 1 ? ` data-sp-paste="${marker}"` : ''}>${l.html || '<br>'}</p>`).join('');
  document.execCommand('insertHTML', false, out);
  stripJunkSpans(body);
  const last = body.querySelector(`p[data-sp-paste="${marker}"]`);
  if (last) last.removeAttribute('data-sp-paste');
  for (const p of body.querySelectorAll('p[data-sp-paste]')) p.removeAttribute('data-sp-paste');
  for (const p of body.querySelectorAll('p')) {
    for (const a of ['style']) if (p.getAttribute(a) && !/text-align/.test(p.getAttribute(a))) p.removeAttribute(a);
  }
  syncChapter(body, chId);
  spSchedule();
  return true;
}

// Lines joined by a delete: the engine keeps the upper line and pours the
// lower one into it. When the upper line goes entirely (a shot selected and
// deleted, an empty line Backspaced away from below), what's left is the
// lower line, so it stays what it was: a scene heading stays a heading, and
// its card keeps its note. NEO makes that cut itself; ⌘Z puts it back.
document.addEventListener('beforeinput', (e) => {
  const body = e.target && e.target.closest ? e.target.closest('.script-body') : null;
  if (!body || e.defaultPrevented || !/^delete(Content|Word|SoftLine|HardLine|ByCut)/.test(e.inputType || '')) return;
  const sel = window.getSelection();
  if (!sel.rangeCount) return;
  const r = sel.getRangeAt(0);
  const lineOf = (n) => {
    const el = n && n.nodeType === Node.TEXT_NODE ? n.parentElement : n;
    const p = el && el.closest ? el.closest('p') : null;
    return p && p.parentElement === body ? p : null;
  };
  let upper = null;
  let lower = null;
  if (!r.collapsed) {
    upper = lineOf(r.startContainer);
    lower = lineOf(r.endContainer);
    if (!upper || !lower || upper === lower) return;
    // the upper line keeps words: the join is the engine's, as usual
    const before = document.createRange();
    before.selectNodeContents(upper);
    before.setEnd(r.startContainer, r.startOffset);
    if (before.toString().length) return;
  } else if (/Backward$/.test(e.inputType)) {
    lower = lineOf(r.startContainer);
    upper = lower && lower.previousElementSibling;
    if (!upper || upper.tagName !== 'P' || upper.textContent.length || !spCaretAtStart(lower)) return;
  } else if (/Forward$/.test(e.inputType)) {
    upper = lineOf(r.startContainer);
    lower = upper && upper.nextElementSibling;
    if (!lower || lower.tagName !== 'P' || upper.textContent.length) return;
  } else return;
  e.preventDefault();
  const chId = spChapterOf(lower);
  snapshotStructure('lines removed');
  if (!r.collapsed) {
    const cut = document.createRange();
    cut.setStart(lower, 0);
    cut.setEnd(r.endContainer, r.endOffset);
    cut.deleteContents();
  }
  const upperType = spType(upper);
  for (let n = upper; n && n !== lower;) { const next = n.nextElementSibling; n.remove(); n = next; }
  if (!lower.textContent && !lower.querySelector('br')) lower.appendChild(document.createElement('br'));
  // nothing of the lower line left: the line is the one the selection began
  // on, and a script cleared whole (⌘A, Delete) starts over as action, as a
  // new one does. Kept as the last line's dialogue, Return only changed the
  // element and "int." never became a heading (#359)
  if (!lower.textContent.trim()) spSetClass(lower, body.children.length === 1 ? 'action' : upperType);
  placeCaret(lower, 0);
  syncChapter(body, chId);
  breakRun++;
  spAfterChange(lower);
}, true);

// A whole script pasted in: the engine's own paste takes seconds per few
// hundred lines (and minutes for a feature), so the lines go straight onto
// the page, and ⌘Z takes the paste back as one move
function spPasteMany(lines, body, chId) {
  snapshotStructure('paste');
  const sel = window.getSelection();
  if (!sel.isCollapsed) document.execCommand('delete');
  let p = caretBlock(body);
  let atEnd = false;
  if (!p) {
    // a caret on the page itself, between its lines: the line beside it
    const kids = [...body.children].filter((c) => c.tagName === 'P');
    p = sel.anchorNode === body ? kids[Math.min(sel.anchorOffset, kids.length - 1)] : kids[kids.length - 1];
    atEnd = true;
    if (!p) { p = document.createElement('p'); p.innerHTML = '<br>'; body.appendChild(p); }
  }
  // the words after the caret wait below what's pasted, as a line of their own
  const tail = document.createRange();
  try {
    if (atEnd) throw new Error('at the line\'s end');
    tail.setStart(sel.anchorNode, sel.anchorOffset);
  } catch { tail.setStart(p, p.childNodes.length); }
  tail.setEnd(p, p.childNodes.length);
  const after = tail.extractContents();
  const frag = document.createDocumentFragment();
  let last = null;
  for (const l of lines) {
    const q = document.createElement('p');
    q.innerHTML = l.html || '<br>';
    spSetClass(q, l.type);
    if (l.newPage) q.setAttribute('data-newpage', '');
    frag.appendChild(q);
    last = q;
  }
  if (after.textContent) {
    const q = p.cloneNode(false);
    spCleanMarks(q);
    q.appendChild(after);
    frag.appendChild(q);
  }
  p.after(frag);
  if (!p.textContent.trim() && !p.querySelector('.ph-mark')) p.remove();
  spCaretToEnd(last);
  syncChapter(body, chId);
  resetNativeUndo();
  breakRun++;
  spSchedule();
  revealCaret();
}

// A .fountain or .fdx file, dropped on a shelf or picked with Import: a new
// script on that shelf, title page and all
async function importScript(r, shelf) {
  const parsed = r.script === 'fdx'
    ? spFromFdx(r.source)
    : { lines: spFromFountain(r.source).map((l) => ({ type: l.type, newPage: l.newPage, runs: spRunsFromFountain(l.text) })), title: spFountainTitle(r.source) };
  if (!parsed.lines.length) return false;
  const tp = parsed.title || {};
  const title = tp.title || r.name;
  const meta = await window.neo.createBook({ author: tp.author || displayAuthor(), title });
  const chId = 'ch-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6);
  const html = parsed.lines.map((l) => `<p${spClassAttr(l.type, l.runs.map((x) => x.text).join(''))}${l.newPage ? ' data-newpage=""' : ''}>${l.runs.map((x) => runHtml(x)).join('') || '<br>'}</p>`).join('');
  await window.neo.writeChapter(meta.id, chId, html);
  meta.title = title;
  meta.format = 'screenplay';
  meta.chapterOrder = [chId];
  meta.credit = tp.credit || t('Written by');
  if (tp.titleStyle) meta.titleStyle = tp.titleStyle;
  if (tp.draft) meta.draft = tp.draft;
  meta.tabNames = { notes: (library.tabDefaults && library.tabDefaults.notes) || 'Notes', outline: 'Outline' };
  meta.wordCount = parsed.lines.reduce((n, l) => n + countWords(l.runs.map((x) => x.text).join('')), 0);
  // the contact block is the writer's, for every script: one carried in
  // fills it only when it's still empty
  if (tp.contact && !library.scriptContact) library.scriptContact = tp.contact;
  await writeBookMeta(meta.id, meta);
  await placeTitle(shelf, meta.id);
  return true;
}

// ---- out of NEO: the PDF, as the industry prints a script, and Fountain ----
// The script's lines for the exports: each with its element, its runs of
// bold/italic/underline, and (CONT'D) where the screen shows it
function spExportLines() {
  const lines = [];
  for (const chId of book.chapterOrder) {
    const holder = cleanChapterEl(chId);
    for (const p of holder.querySelectorAll('p')) {
      const runs = paraRuns(p.innerHTML, false).filter((r) => r.text && r.mark === undefined);
      const text = runs.map((r) => r.text).join('').replace(/\s+$/, '');
      lines.push({ type: spType(p), runs, text, newPage: p.hasAttribute('data-newpage') });
    }
  }
  const plain = lines.map((l) => ({ type: l.type, text: l.text }));
  lines.forEach((l, i) => { l.contd = spContdOn() && l.type === 'character' && spContd(plain, i); });
  return lines;
}
// The script's own style (Format menu, while a script is open): scene
// headings underlined as well as bold, which some studios ask for, and
// whether a returning speaker gets (CONT'D). Kept in the script's book.json.
const spContdOn = () => !book || book.contd !== false;
const spUnderlineOn = () => !!(book && book.underlineHeadings);
function spApplyStyle() {
  $('#paper').classList.toggle('sp-uline', isScript() && spUnderlineOn());
}
const SP_CAPS = ['heading', 'character', 'transition', 'shot'];
function spRunsHtml(l) {
  const caps = SP_CAPS.includes(l.type) && !(l.type === 'shot' && spIsShot(l.text));
  const runs = l.type === 'character' ? spDropPairMark(l.runs) : l.runs;
  return runs.map((r) => runHtml({ ...r, text: caps ? r.text.toUpperCase() : r.text })).join('') + (l.contd ? " (CONT'D)" : '');
}
async function spPdfHtml() {
  // (an empty line that starts a page passes its page on to the next one)
  const all = spExportLines();
  all.forEach((l, i) => { if (l.newPage && !l.text.trim() && all[i + 1]) all[i + 1].newPage = true; });
  const lines = all.filter((l, i) => l.text.trim() || (i > 0 && i < all.length - 1));
  // lay the lines out off screen, as they print, to count them
  const holder = document.createElement('div');
  const ps = lines.map((l) => {
    const p = document.createElement('p');
    if (l.type !== 'action') p.className = 'sp-' + l.type;
    if (l.type === 'shot' && spIsShot(l.text)) p.classList.add('sp-marked');
    p.innerHTML = spRunsHtml(l) || '<br>';
    holder.appendChild(p);
    return p;
  });
  await document.fonts.load('1em "Courier Prime"').catch(() => {});
  const pairs = scriptPairs(lines);
  for (const x of pairs) for (let i = x.first; i < x.to; i++) ps[i].setAttribute('data-side', i < x.second ? 'a' : 'b');
  const counts = spMeasure(ps, false);
  const pg = spPaginate(lines.map((l, i) => ({ type: l.type, side: ps[i].getAttribute('data-side'), marked: l.type === 'shot' && spIsShot(l.text), lines: counts[i], newPage: l.newPage })));
  const pages = [];
  const line = (l, above) => `<p${spClassAttr(l.type, l.text)} style="margin-top:${above}em">${spRunsHtml(l) || '&nbsp;'}</p>`;
  lines.forEach((l, i) => {
    const a = pg.at[i];
    const two = pairs.find((x) => i >= x.first && i < x.to);
    if (two && i > two.first) return; // it went with the first line of the two
    if (!pages[a.page - 1]) pages[a.page - 1] = [];
    // two people at once: a column each, in a row of its own
    const column = (from, to) => `<div>${lines.slice(from, to).map((x, k) => line(x, k ? pg.at[from + k].before : 0)).join('')}</div>`;
    const put = two ? (above) => `<div class="two" style="margin-top:${above}em">${column(two.first, two.second)}${column(two.second, two.to)}</div>` : (above) => line(l, above);
    const high = two ? a.takes - a.before : counts[i];
    pages[a.page - 1].push(put(a.before));
    // longer than the room left on its page: the rest is carried onto the
    // pages after, each showing the next slice of the same paragraph
    let shown = SP_LINES_PER_PAGE - (a.top || 0);
    for (let k = a.page; shown < high; k++) {
      if (!pages[k]) pages[k] = [];
      pages[k].push(put(-shown));
      shown += SP_LINES_PER_PAGE;
    }
  });
  const esc = (s) => escHtml(String(s || ''));
  const title = book.title && !isUntitled(book.title) ? book.title : t('Untitled');
  const credit = book.credit === undefined ? t('Written by') : book.credit;
  const fonts = await spFontFaces();
  const lines2 = (s) => esc(s).replace(/\n/g, '<br>');
  const titlePage = `<div class="page title">
    <div class="tp-main"><div class="tp-t${['b', 'u', 'i'].filter((k) => (book.titleStyle || {})[k]).map((k) => ' tp-' + k).join('')}">${esc(title.toUpperCase())}</div>${credit ? `<div class="gap">${esc(credit)}</div>` : ''}<div class="${credit ? '' : 'gap'}">${esc(book.author || '')}</div></div>
    <div class="tp-contact">${lines2(library.scriptContact || '')}</div>
    <div class="tp-draft">${lines2(book.draft || '')}</div>
  </div>`;
  const body = pages.map((rows, k) => `<div class="page"><div class="num">${spPageLabel(k + 1)}</div><div class="room">${(rows || []).join('')}</div></div>`).join('');
  return `<!DOCTYPE html><html lang="${escHtml(writingLanguage())}"><head><meta charset="utf-8"><title>${esc(title)}</title><style>
${fonts}
@page { size: 8.5in 11in; margin: 0; }
html, body { margin: 0; padding: 0; background: #fff; }
body { font-family: 'Courier Prime', 'Courier New', Courier, monospace; font-size: 12pt; line-height: 12pt; color: #000; }
.page { width: 8.5in; height: 11in; box-sizing: border-box; padding: 1in 1in 0 1.5in; position: relative; overflow: hidden; break-after: page; }
.page:last-child { break-after: auto; }
.num { position: absolute; top: 0.5in; right: 1in; }
.room { height: ${SP_LINES_PER_PAGE}em; overflow: hidden; }
p { margin: 0; width: 36.3em; white-space: pre-wrap; overflow-wrap: anywhere; }
p.sp-character { margin-left: 13.2em; width: 23.1em; }
p.sp-paren { margin-left: 9.6em; width: 15.3em; }
p.sp-dialogue { margin-left: 6em; width: 21.3em; }
p.sp-transition { text-align: right; }
p.sp-heading, p.sp-shot { font-weight: bold; }
p.sp-marked { border-left: 2pt solid #000; margin-left: -8pt; padding-left: 6pt; }
.two { display: flex; width: 36.3em; }
.two > div { flex: none; width: 17.1em; }
.two > div + div { margin-left: 2.1em; }
.two p { width: 17.1em; }
.two p.sp-dialogue { width: 17.1em; margin-left: 0; }
.two p.sp-paren { width: 13.5em; margin-left: 1.8em; }
.two p.sp-character { width: 13.5em; margin-left: 3.6em; }
${spUnderlineOn() ? 'p.sp-heading { text-decoration: underline; }' : ''}
.title { text-align: center; }
.tp-main { position: absolute; top: 3.5in; left: 1.5in; width: 6in; }
.tp-main .gap { margin-top: 2em; }
.tp-t.tp-b { font-weight: bold; } .tp-t.tp-u { text-decoration: underline; } .tp-t.tp-i { font-style: italic; }
.tp-main div + div:not(.gap) { margin-top: 1em; }
.tp-contact { position: absolute; left: 1.5in; bottom: 1in; width: 3.5in; text-align: left; }
.tp-draft { position: absolute; right: 1in; bottom: 1in; width: 2.5in; text-align: right; }
</style></head><body>${titlePage}${body}</body></html>`;
}
// Courier Prime travels inside the PDF
async function spFontFaces() {
  return embedFontFaces((name) => name === 'Courier Prime');
}
// Runs as marked-up text (Markdown, Fountain): a mark opens where its style
// starts and closes where it ends, hugging the words, so runs that touch
// ("un" + bold-italic "believ" + "able") come out as **un*believ*able**,
// not as markers piled into each other
function markedRuns(runs, marks, esc) {
  let out = '';
  const open = [];
  const closeTo = (want) => {
    const k = open.findIndex((key) => !want[key]);
    if (k === -1) return;
    const shut = open.splice(k).reverse().map((key) => marks.find((m) => m.key === key).close).join('');
    const ws = out.match(/\s*$/)[0];
    out = out.slice(0, out.length - ws.length) + shut + ws;
  };
  for (const r of runs) {
    if (r.mark !== undefined) continue;
    const text = esc(r.text || '');
    if (!text.trim()) { out += text; continue; }
    const want = {};
    for (const m of marks) want[m.key] = !!r[m.key];
    closeTo(want);
    const lead = text.match(/^\s*/)[0];
    const opening = marks.filter((m) => want[m.key] && !open.includes(m.key));
    open.push(...opening.map((m) => m.key));
    out += lead + opening.map((m) => m.open).join('') + text.slice(lead.length);
  }
  closeTo({});
  return out;
}

function spFountain() {
  const marks = [{ key: 'b', open: '**', close: '**' }, { key: 'i', open: '*', close: '*' }, { key: 'u', open: '_', close: '_' }];
  const lines = spExportLines().map((l) => ({
    type: l.type,
    newPage: l.newPage,
    text: markedRuns(l.runs, marks, (t) => t.replace(spIsBranch(l.text) ? /([\\*]|\b_|_\b)/g : /([\\*_])/g, '\\$1'))
  }));
  return spToFountain(lines, spTitleFields());
}
// what the title page says, for the files a script leaves as
function spTitleFields() {
  return {
    title: book.title && !isUntitled(book.title) ? book.title : '',
    titleStyle: book.titleStyle || null,
    credit: book.credit === undefined ? t('Written by') : book.credit,
    author: book.author || '',
    draft: book.draft || '',
    contact: library.scriptContact || ''
  };
}
async function spExport(format) {
  flushAllSaves();
  const defaultName = safeName(book.title);
  try {
    let payload;
    if (format === 'pdf') payload = { format: 'pdf', defaultName, content: await spPdfHtml(), print: 'screenplay' };
    else if (format === 'fdx') payload = { format: 'fdx', defaultName, content: spToFdx(spExportLines(), { ...spTitleFields(), underlineHeadings: spUnderlineOn() }) };
    else payload = { format: 'fountain', defaultName, content: spFountain() };
    const saved = await window.neo.exportSave(payload);
    if (saved) toast(t('Exported: {file}', { file: saved.split('/').pop() }));
  } catch (err) {
    window.neo.logError('export ' + format + ': ' + (err && err.stack || err));
    toast(t('Couldn’t export: {error}', { error: plainError(err) }), 8000);
  }
}

// ---- the shelf: a new script, and its tile ----
async function createScriptOnShelf(shelf) {
  const meta = await window.neo.createBook({ author: displayAuthor() });
  const chId = 'ch-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6);
  await window.neo.writeChapter(meta.id, chId, '<p><br></p>');
  meta.format = 'screenplay';
  meta.chapterOrder = [chId];
  meta.credit = t('Written by');
  meta.tabNames = { notes: (library.tabDefaults && library.tabDefaults.notes) || 'Notes', outline: 'Outline' };
  await writeBookMeta(meta.id, meta);
  await placeTitle(shelf, meta.id);
  await writeLibrary(library);
  await openBook(meta.id);
}
function scriptTile(el, meta) {
  el.classList.add('script-tile');
  el.innerHTML = `
    <div class="st-text"><div class="st-title"></div><div class="st-author"></div></div>
    <span class="st-brad top"></span><span class="st-hole"></span><span class="st-brad bot"></span>
    <div class="b-progress" hidden><div></div></div>`;
  const title = isUntitled(meta.title) ? t('Untitled') : meta.title;
  const tEl = el.querySelector('.st-title');
  tEl.textContent = title;
  tEl.classList.toggle('long', title.length > 36);
  el.querySelector('.st-author').textContent = meta.author || '';
}

// ---- a book's own screenplay ----
// Switched on for one book, from its menu on the shelf. The screenplay is one
// script, a folder of its own like any script, that the shelf doesn't show:
// a tab beside Manuscript opens it, and the same tab there leads back. The
// book's book.json holds { screenplay: { id, on } } and the script's holds
// { scriptOf: <book id> }. Switched off, the tab goes and the script stays
// on disk until it's switched on again.
const hasScreenplay = (m) => !!(m && !isScript(m) && m.screenplay && m.screenplay.on && m.screenplay.id);
async function setScreenplay(meta, on) {
  const kept = meta.screenplay && meta.screenplay.id;
  let id = kept && await window.neo.readBookMeta(kept) ? kept : null;
  if (on && !id) {
    // the script is whole on disk before the book points at it
    const script = await window.neo.createBook({ author: meta.author || displayAuthor(), title: meta.title });
    const chId = 'ch-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6);
    await window.neo.writeChapter(script.id, chId, '<p><br></p>');
    Object.assign(script, {
      title: meta.title, format: 'screenplay', scriptOf: meta.id, chapterOrder: [chId], credit: t('Written by'),
      tabNames: { notes: (library.tabDefaults && library.tabDefaults.notes) || 'Notes', outline: 'Outline' }
    });
    await writeBookMeta(script.id, script);
    id = script.id;
  }
  if (!id) return;
  meta.screenplay = { id, on: !!on };
  await writeBookMeta(meta.id, meta);
}
// the book is going to the trash: its screenplay takes its place on the
// shelf, so its words stay within reach
async function shelveScreenplayOf(meta) {
  const id = meta.screenplay && meta.screenplay.id;
  const script = id && await window.neo.readBookMeta(id);
  if (!script) return false;
  delete script.scriptOf;
  await writeBookMeta(id, script);
  const shelf = library.shelves.find((s) => s.bookIds.includes(meta.id) && !isBound(s)) || library.shelves.find((s) => !isBound(s));
  if (!shelf) return false;
  await placeTitle(shelf, id);
  return true;
}
// the screenplay's book, or the book's screenplay
const otherHalf = () => (!book ? null : isScript() ? book.scriptOf || null : hasScreenplay(book) ? book.screenplay.id : null);
function showOtherTab() {
  let tab = $('#tab-other');
  const id = otherHalf();
  if (!id) { if (tab) tab.remove(); return; }
  if (!tab) {
    tab = document.createElement('button');
    tab.id = 'tab-other';
    tab.type = 'button';
    tab.onclick = openOtherHalf;
  }
  setText(tab, isScript() ? t('Manuscript') : t('Screenplay'));
  const here = $('.tab[data-tab="manuscript"]');
  // the book's words always come first, whichever of the two is open
  if (isScript()) here.before(tab); else here.after(tab);
}
async function openOtherHalf() {
  const id = otherHalf();
  if (!id) return;
  if (!(await window.neo.readBookMeta(id))) { toast(t('It isn’t in your library. It may still be on its way from another device.'), 6000); return; }
  await backToShelf();
  await openBook(id);
}
