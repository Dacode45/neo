'use strict';

// EDITOR'S REVIEW, the AI script. When the writer asks, Claude reads one
// chapter and leaves a letter, a few passes and a list of spelling and
// punctuation fixes in the book's review/ folder. It never writes a chapter
// or a file of the writer's: writeReviewFile refuses every other path. NEO
// checks each fix again with fixed code before it changes a letter.
//
// docs/superpowers/specs/2026-12-20-review-design.md, sections 11 and 19, says why.

const fs = require('fs');
const os = require('os');
const path = require('path');
const B = require('../../bible.js');
const R = require('../../review.js');
const { runClaude } = require('./claude.js');
const { readText, readBook, writeWhole } = require('./library.js');
const { newToken } = require('./prompts.js');
const P = require('./review-prompts.js');

const fsp = fs.promises;
const MINUTE = 60000;
const RETRY_MIN = [1, 5, 30]; // as for the story bible
const PAST_KEPT = 5;
const DEFAULTS = { reviewModel: 'sonnet', gradeRuns: 3, proofChunkWords: 800, maxCallsPerDay: 200, maxBudgetUsd: 0.5 };
const OWN_FILE = /^(read|proof|past)\/[\w-]+\.json$|^status\.json$/;

const list = (x) => (Array.isArray(x) ? x.filter((y) => y != null) : []);
const cut = (s, n) => String(s == null ? '' : s).trim().slice(0, n);
const iso = (ms) => new Date(ms).toISOString();
const time = (s) => Date.parse(s) || 0;
const dayOf = (ms) => { const d = new Date(ms); return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-'); };
const wordCount = (s) => (s.match(/\S+/g) || []).length;
const parse = (text) => { try { return JSON.parse(String(text).replace(/^\ufeff/, '')); } catch { return null; } };
const settings = (config) => ({ ...DEFAULTS, ...config });
const failure = (kind, message) => Object.assign(new Error(message), { kind });

// Runs each piece of work, a few at a time. All that started end before a
// failure is thrown, so no call runs on beside the next job.
async function sideBySide(work, atOnce = 3) {
  const out = [];
  let next = 0;
  let error = null;
  const worker = async () => {
    while (next < work.length && !error) {
      const i = next++;
      try { out[i] = await work[i](); } catch (err) { error = error || err; }
    }
  };
  await Promise.all(Array.from({ length: atOnce }, worker));
  if (error) throw error;
  return out;
}

// one call to the AI; `texts` is all that the token must not stand in
async function ask({ set, run }, schema, texts, system, prompt) {
  const token = newToken(JSON.stringify(texts));
  return (await run({ system: system(token), prompt: prompt(token), schema, model: set.reviewModel, maxBudgetUsd: set.maxBudgetUsd })).output;
}

/* ---------------- files ---------------- */

function reviewDir(lib, bookId) {
  if (!/^book-[^/\\]+$/.test(bookId)) throw new Error('not a book folder: ' + bookId);
  return path.join(lib, bookId, 'review');
}
// the one way to a file that this script may change; `name` is a path inside review/
function ownFile(lib, bookId, name) {
  if (!OWN_FILE.test(name)) throw new Error('the review may not write ' + name);
  return path.join(reviewDir(lib, bookId), name);
}
async function writeReviewFile(lib, bookId, name, object) {
  const file = ownFile(lib, bookId, name);
  await fsp.mkdir(path.dirname(file), { recursive: true });
  await writeWhole(file, JSON.stringify(object, null, 1) + '\n');
}

const namesIn = async (dir) => { try { return await fsp.readdir(dir); } catch (err) { if (err.code === 'ENOENT') return []; throw err; } };
const readJson = async (file) => parse((await readText(file)).text);
const reviewJson = (lib, bookId, name) => readJson(path.join(reviewDir(lib, bookId), name));

// the newest ruling for each key; `reopen` clears it
function newest(marks) {
  const last = new Map();
  for (const m of marks) if (m.key && (!last.has(m.key) || time(m.at) >= time(last.get(m.key).at))) last.set(m.key, m);
  for (const [k, m] of last) if (m.verdict === 'reopen') last.delete(k);
  return last;
}

// The words that no fix may change, and the names among them that this
// chapter holds, for the prompt
function ownWords(custom, book, ruled, pageText) {
  const bare = (w) => w.replace(/\u2019/g, "'");
  const wordsOf = (s) => (String(s).normalize('NFC').match(/[\p{L}\p{M}\p{N}]+(?:['\u2019][\p{L}\p{M}\p{N}]+)*/gu) || []).map(bare);
  const writers = [
    ...list(custom).map(String),
    ...book.input.entities.flatMap((e) => [e.name || e.id, ...String(e.aliases || '').split('|')]),
    ...[...ruled.values()].filter((m) => m.verdict === 'keep' && m.key.startsWith('w:')).map((m) => m.key.slice(2))
  ];
  // The AI can take a slip for a name. So a part of a name that only the AI
  // listed counts when the book holds it twice or more (design section 19.4).
  const count = new Map();
  for (const html of Object.values(book.input.chapters)) {
    for (const w of wordsOf(B.plain(html).text)) { const k = w.replace(/'s$/, ''); count.set(k, (count.get(k) || 0) + 1); }
  }
  const found = Object.values(book.found).flatMap((f) => list(f.entities)).flatMap((e) => [e.name, ...list(e.aliases)])
    .flatMap((n) => { const ws = wordsOf(n || ''); return ws.filter((w) => count.get(w) >= 2 && (ws.length === 1 || w !== w.toLowerCase())); });
  const all = new Set(found);
  for (const entry of writers) { const ws = wordsOf(entry); for (const w of ws) if (ws.length === 1 || !/^(?:the|an?|of|and|in|on)$/i.test(w)) all.add(w); }
  const here = new Set(wordsOf(pageText).map((w) => w.toLowerCase().replace(/'s$/, '')));
  const names = [...new Set([...writers, ...found].map((s) => cut(s, 80)))].filter((n) => wordsOf(n).some((w) => here.has(w.toLowerCase())));
  return { own: (w) => all.has(bare(w)) || all.has(bare(w).toLowerCase()), names: names.slice(0, 300) };
}

// All that the jobs need of one chapter. One that can't be read now throws.
async function openChapter(lib, bookId, chapterId) {
  const dir = reviewDir(lib, bookId);
  const book = await readBook(lib, bookId);
  const ch = book.chapters[chapterId];
  if (ch && ch.away) throw failure('away', `${chapterId} is still in iCloud`);
  if (!ch || typeof ch.html !== 'string' || book.meta.format === 'screenplay') throw failure('none', `${chapterId} is not a story chapter of this book`);
  // a line of poetry is as closed to a fix as a box line, which is all that plain() marks
  const page = B.plain(ch.html.replace(/(<p\b[^>]*\bclass\s*=\s*["'][^"']*)\bpoetry\b/gi, '$1litrpg'));
  const rows = page.paras.map((para, i) => ({ p: i + 1, text: para.text, start: para.start, box: para.box || /^\s*\[.*\]\s*$/.test(para.text) }));
  const marks = [];
  for (const name of await namesIn(dir)) if (/^marks-.*\.csv$/.test(name)) marks.push(...B.parseCsv((await readText(path.join(dir, name))).text));
  const ruled = newest(marks);
  const library = await readJson(path.join(lib, 'library.json'));
  return {
    book, rev: B.rev(ch.html), tmpTime: ch.tmpTime, text: page.text, paras: page.paras, rows, marks, ruled,
    brief: (await readText(path.join(dir, 'brief.md'))).text || '',
    ...ownWords(library && library.customWords, book, ruled, page.text)
  };
}

/* ---------------- the review ---------------- */

const gradeCalls = (text, opts, runs) => Array.from({ length: runs }, () => () => ask(opts, P.GRADE_SCHEMA, [text], P.gradeSystem, (t) => P.gradePrompt(t, text)));

// every grade of each area, and the reason of the run in the middle
function joinGrades(text, outs) {
  return R.AREAS.map((area) => {
    const rows = outs.map((o) => list(o.areas).find((a) => a.area === area)).filter((a) => a && R.GRADES.includes(a.grade));
    if (!rows.length) return null;
    const grades = rows.map((a) => a.grade);
    const [{ mid }] = R.gradeView({ areas: [{ area, grades }] });
    const real = rows.filter((a) => B.hasQuote(text, a.quote));
    const says = real.find((a) => a.grade === mid) || real[0] || { quote: '', reason: '' };
    return { area, grades, quote: cut(says.quote, 400), reason: cut(says.reason, 300) };
  }).filter(Boolean);
}
const gradeText = async (text, { config, run = runClaude, runs }) => joinGrades(text, await sideBySide(gradeCalls(text, { set: settings(config), run }, runs)));

// What the AI returned, less all that does not stand in the chapter (design section 11.4)
function cleanReview(chapter, output, { rows, keepers: others, earlier, examples, marks }) {
  let rejected = 0;
  const rowOf = (x) => {
    const row = rows[x.p - 1];
    if (row && String(x.quote || '').trim() && B.hasQuote(row.text, x.quote)) return row;
    rejected++;
    return null;
  };
  const once = (items) => items.filter((x, i) => items.findIndex((y) => y.id === x.id) === i);
  const keepers = once(list(output.keepers).slice(0, 8).filter(rowOf)
    .map((k) => ({ id: R.ids.keeper(chapter, k.quote), quote: cut(k.quote, 400), skill: k.skill, why: cut(k.why, 300) })));
  const modelOf = (said) => {
    const q = String(said || '').trim();
    const k = q && [...keepers, ...others].find((x) => x.id === q || B.hasQuote(x.quote, q) || B.hasQuote(q, x.quote));
    return k ? k.id : '';
  };
  const known = new Set(earlier.map((p) => p.id));
  const passes = once(list(output.passes).slice(0, 5).map((p) => ({
    id: known.has(p.same_as) ? p.same_as : R.ids.pass(chapter, p.title),
    title: cut(p.title, 100), skill: p.skill, level: p.level, why: cut(p.why, 400), rule: cut(p.rule, 300),
    model: modelOf(p.model), try: cut(p.try, 400), demo: examples ? cut(p.demo, 600) : '',
    notes: once(list(p.notes).slice(0, 6).map((n) => ({ n, row: rowOf(n) })).filter((x) => x.row)
      .map(({ n, row }) => ({ id: R.ids.note(chapter, p.skill, n.quote), quote: cut(n.quote, 400), para: row.text, note: cut(n.note, 300) })))
  })));
  // NEO's own counter decides what a habit is, not the AI
  const story = rows.filter((r) => !r.box).map((r) => r.text).join('\n');
  const habits = once(list(output.habits).slice(0, 4).map((h) => {
    const words = [...new Set(list(h.words).map(B.norm).filter((w) => w.length <= 40 && /^[\p{L}\p{M}\p{N}' -]+$/u.test(w)))].slice(0, 8);
    return { id: R.ids.habit(words), label: cut(h.label, 80), words, why: cut(h.why, 300) };
  })).filter((h) => h.words.length && R.habitCounts(story, [h])[h.id].n >= 3);
  const read = R.dropRuled({ chapter, passes, habits }, marks);
  return { rejected, letter: cut(output.letter, 2000), keepers, passes: read.passes, habits: read.habits, unsure: list(output.unsure).slice(0, 4).map((s) => cut(s, 300)).filter(Boolean) };
}

async function reviewChapter({ lib, bookId, chapterId, config, now = Date.now(), run = runClaude }) {
  const set = settings(config);
  const c = await openChapter(lib, bookId, chapterId);
  const old = await reviewJson(lib, bookId, `read/${chapterId}.json`);

  // the lines of other chapters that work and still stand, the newest read first
  const others = [];
  for (const id of c.book.order) {
    const read = id !== chapterId && await reviewJson(lib, bookId, `read/${id}.json`);
    if (!read) continue;
    const { text } = B.plain(c.book.input.chapters[id]);
    others.push({ at: time(read.at), keepers: list(read.keepers).filter((k) => B.hasQuote(text, k.quote)).map((k) => ({ ...k, id: k.id || R.ids.keeper(id, k.quote) })) });
  }
  const keepers = others.sort((a, b) => b.at - a.at).flatMap((o) => o.keepers).slice(0, 40);
  const earlier = list(old && old.passes).map((p) => ({ ...p, id: p.id || R.ids.pass(chapterId, p.title) })).filter((p) => (c.ruled.get(p.id) || {}).verdict !== 'not');
  const rulings = [...c.ruled.values()].filter((m) => /^(?:pass|note)$/.test(m.kind) && m.verdict === 'not' && /^(?:purpose|disagree)$/.test(m.reason_kind))
    .sort((a, b) => time(a.at) - time(b.at)).slice(-40);
  const notes = [B.plain((await readText(path.join(c.book.dir, `notes-${chapterId}.html`))).text).text, (c.book.meta.chapterNotes || {})[chapterId]];
  const examples = /^\s*examples:\s*yes\s*$/im.test(c.brief);
  const body = { brief: c.brief, notes, examples, rulings, own: c.names, keepers, earlier, rows: c.rows };

  // the same text is not graded twice (design section 9.2)
  const graded = old && old.grades && old.rev === c.rev && old.model === set.reviewModel && old.prompt === P.REVIEW_PROMPT_VERSION && old.grades.runs === set.gradeRuns ? old.grades : null;
  const opts = { set, run };
  const [output, ...grades] = await sideBySide([
    () => ask(opts, P.REVIEW_SCHEMA, body, P.reviewSystem, (t) => P.reviewPrompt(t, body)),
    ...(graded ? [] : gradeCalls(c.text, opts, set.gradeRuns))
  ], 1 + set.gradeRuns);
  return {
    v: 1, chapter: chapterId, rev: c.rev, at: iso(now), model: set.reviewModel, prompt: P.REVIEW_PROMPT_VERSION, words: wordCount(c.text), text: c.text,
    ...cleanReview(chapterId, output, { rows: c.rows, keepers, earlier, examples, marks: c.marks }),
    grades: graded || { runs: set.gradeRuns, areas: joinGrades(c.text, grades) },
    second: {}
  };
}

/* ---------------- the proofread ---------------- */

// the part of the brief under "Standing rules", up to the next heading
function standingRules(brief) {
  const lines = brief.split(/\r?\n/);
  const at = lines.findIndex((l) => /^\s*#*\s*standing rules\s*:?\s*$/i.test(l));
  if (at < 0) return '';
  const rest = lines.slice(at + 1);
  const end = rest.findIndex((l) => /^\s*#/.test(l));
  return rest.slice(0, end < 0 ? rest.length : end).join('\n').trim();
}

// cut at paragraph ends
function chunksOf(rows, size) {
  const chunks = [];
  let words = Infinity;
  for (const r of rows) {
    const n = wordCount(r.text);
    if (words + n > size) { chunks.push([]); words = 0; }
    chunks[chunks.length - 1].push(r);
    words += n;
  }
  return chunks;
}

async function proofChapter({ lib, bookId, chapterId, config, now = Date.now(), run = runClaude }) {
  const set = settings(config);
  const c = await openChapter(lib, bookId, chapterId);
  const rules = standingRules(c.brief);
  const outs = await sideBySide(chunksOf(c.rows.filter((r) => !r.box), set.proofChunkWords).map((rows) => () => {
    const body = { own: c.names, rules, rows };
    return ask({ set, run }, P.PROOF_SCHEMA, body, P.proofSystem, (t) => P.proofPrompt(t, body));
  }));

  let rejected = 0;
  const fixes = new Map();
  const byhand = new Map();
  const rowOf = (p) => { const r = c.rows[p - 1]; return r && !r.box ? r : null; };
  const addHand = (row, quote, why) => {
    const at = row.text.indexOf(quote);
    const around = at < 0 ? { pre: '', post: '' } : R.anchor(c.text, row.start + at, quote.length);
    byhand.set(`${row.p}|${quote}`, { quote, ...around, why });
  };
  for (const f of outs.flatMap((o) => list(o.fixes))) {
    const [row, before, why] = [rowOf(f.p), String(f.before || ''), cut(f.why, 200)];
    // one place only: between two equal words nobody can tell which one was meant
    const at = row ? R.locate(row.text, { before }) : -1;
    if (at < 0) { rejected++; continue; }
    const around = R.anchor(c.text, row.start + at, before.length);
    const verdict = R.guard({ before, after: f.after, ...around }, { own: c.own, box: false, inSpeech: false });
    if (verdict.ok) {
      const fix = { before, after: verdict.after, ...around, why };
      const id = R.ids.fix(chapterId, fix);
      if (![id, R.keepKey({ ...fix, id }, verdict.kind)].some((k) => (c.ruled.get(k) || {}).verdict === 'keep')) fixes.set(id, fix);
    } else if (verdict.byHand) addHand(row, before, why || verdict.why);
    else rejected++;
  }
  for (const h of outs.flatMap((o) => list(o.byhand))) {
    const [row, quote] = [rowOf(h.p), cut(h.quote, 400)];
    if (row && quote && B.hasQuote(row.text, quote)) addHand(row, quote, cut(h.why, 200)); else rejected++;
  }
  return {
    v: 1, chapter: chapterId, rev: c.rev, at: iso(now), model: set.reviewModel, prompt: P.REVIEW_PROMPT_VERSION, words: wordCount(c.text), text: c.text, rejected,
    fixes: [...fixes.values()], byhand: [...byhand.values()]
  };
}

/* ---------------- the second read ---------------- */

// Asks twice, with the order of the two versions swapped. Only two equal answers count.
async function compareVersions(problem, was, is, { config, run = runClaude }) {
  const call = (x, y) => () => ask({ set: settings(config), run }, P.SECOND_SCHEMA, [problem, was, is], P.secondSystem, (t) => P.secondPrompt(t, problem, x, y));
  const [first, swapped] = await sideBySide([call(was, is), call(is, was)]);
  const one = { X: 'worse', Y: 'better' }[first.better] || 'same';
  const two = { X: 'better', Y: 'worse' }[swapped.better] || 'same';
  return one === two ? { verdict: one, why: cut(first.reason, 300) } : { verdict: 'unsure', why: 'Two readings did not agree.' };
}

async function secondRead({ lib, bookId, chapterId, passId, config, run = runClaude }) {
  const read = await reviewJson(lib, bookId, `read/${chapterId}.json`);
  const pass = list(read && read.passes).find((p) => p.id === passId);
  if (!pass) throw new Error('the last read of this chapter has no such pass');
  const { paras } = await openChapter(lib, bookId, chapterId);
  const here = new Set(paras.map((p) => B.norm(p.text)));
  const was = [...new Set(list(pass.notes).map((n) => n.para))].filter((para) => !here.has(B.norm(para)));
  if (!was.length) return { verdict: 'same', why: 'None of its passages changed.' };
  const at = [...new Set(was.map((para) => R.nowPara(paras, para)).filter((i) => i >= 0))].sort((a, b) => a - b);
  return compareVersions(`${pass.title}. ${pass.why} ${pass.rule}`, was.join('\n\n'), at.map((i) => paras[i].text).join('\n\n') || '(The writer cut these passages.)', { config, run });
}

/* ---------------- the asks ---------------- */

const keyOf = (a) => [a.kind, a.chapter, a.kind === 'second' ? a.pass : ''].join(':');

const booksOf = async (lib) => (await fsp.readdir(lib, { withFileTypes: true })).filter((d) => d.isDirectory() && d.name.startsWith('book-')).map((d) => d.name);

// What both checkers used today, and if the writer's plan makes them pause
async function usage(lib, now) {
  const out = { bible: 0, review: 0, paused: false };
  for (const id of await booksOf(lib)) {
    for (const folder of ['bible', 'review']) {
      const s = await readJson(path.join(lib, id, folder, 'status.json'));
      if (!s) continue;
      if (s.calls && s.calls.day === dayOf(now)) out[folder] += Number(s.calls.n) || 0;
      if (time(s.pausedUntil) > now) out.paused = true;
    }
  }
  return out;
}

// The asks of one book that no script file answers yet, the oldest first. An
// ask is done when its file is newer. A later edit does not bring it back:
// nothing runs unless the writer asks.
async function pendingAsks(lib, bookId, now) {
  const dir = reviewDir(lib, bookId);
  const asks = new Map();
  for (const name of await namesIn(dir)) {
    if (!/^ask-.*\.json$/.test(name)) continue;
    for (const a of list((await readJson(path.join(dir, name)) || {}).asks)) {
      if (!/^(?:review|proof|second)$/.test(a.kind) || !/^[\w-]+$/.test(a.chapter) || !time(a.at) || time(a.at) > now) continue;
      const last = asks.get(keyOf(a));
      if (!last || time(a.at) > time(last.at)) asks.set(keyOf(a), a);
    }
  }
  const out = [];
  for (const a of asks.values()) {
    let done = await reviewJson(lib, bookId, `${a.kind === 'proof' ? 'proof' : 'read'}/${a.chapter}.json`);
    if (a.kind === 'second') {
      if (!list(done && done.passes).some((p) => p.id === a.pass)) continue; // a newer read took its place
      done = (done.second || {})[a.pass];
    }
    if (time(done && done.at) < time(a.at)) out.push(a);
  }
  return out.sort((a, b) => time(a.at) - time(b.at));
}

// keeps the read that a new one replaces, and the newest few of those
async function keepPast(lib, bookId, chapterId, old) {
  await writeReviewFile(lib, bookId, `past/${chapterId}-${old.rev}.json`, old);
  const dir = path.join(reviewDir(lib, bookId), 'past');
  const rows = [];
  for (const name of await namesIn(dir)) {
    const o = /\.json$/.test(name) && name.startsWith(chapterId + '-') && await readJson(path.join(dir, name));
    if (o && o.chapter === chapterId) rows.push({ name, at: time(o.at) });
  }
  for (const r of rows.sort((a, b) => b.at - a.at).slice(PAST_KEPT)) await fsp.rm(ownFile(lib, bookId, `past/${r.name}`), { force: true });
}

async function doJob(job, { lib, bookId, config, now, run }) {
  const args = { lib, bookId, chapterId: job.chapter, config, now, run };
  if (job.kind === 'proof') return writeReviewFile(lib, bookId, `proof/${job.chapter}.json`, await proofChapter(args));
  const name = `read/${job.chapter}.json`;
  if (job.kind === 'second') {
    const { rev } = await openChapter(lib, bookId, job.chapter);
    const said = await secondRead({ ...args, passId: job.pass });
    const read = await reviewJson(lib, bookId, name);
    return writeReviewFile(lib, bookId, name, { ...read, second: { ...read.second, [job.pass]: { ...said, at: iso(now), rev } } });
  }
  const read = await reviewChapter(args);
  const old = await reviewJson(lib, bookId, name);
  if (old && old.rev) await keepPast(lib, bookId, job.chapter, old);
  return writeReviewFile(lib, bookId, name, read);
}

// Serves the asks that wait, one job at a time, and returns what it did.
// `only` is one job with no ask file: { book, chapter, kind }. `retry` tries
// again what failed. With no ask it makes no call and writes no file.
async function reviewTick({ lib, config, now = Date.now, run = runClaude, log = () => {}, only = null, retry = false }) {
  const set = settings(config);
  const clock = typeof now === 'function' ? now : () => now;
  const did = [];
  for (const bookId of only ? [only.book] : await booksOf(lib)) {
    let asks;
    let status;
    try {
      asks = only ? [{ ...only, at: iso(clock()) }] : await pendingAsks(lib, bookId, clock());
      if (!asks.length) continue;
      status = { v: 1, at: '', host: '', state: 'stopped', calls: { day: '', n: 0 }, chapters: {}, jobs: {}, ...await reviewJson(lib, bookId, 'status.json') };
    } catch (err) { log(`${bookId}: the review waits. ${err.message}`); continue; }
    const save = (state) => {
      // NEO shows one row for each chapter: one that failed for good before one that is tried again
      const rows = Object.values(status.jobs).sort((a, b) => (a.state === 'failed') - (b.state === 'failed') || time(a.at) - time(b.at));
      Object.assign(status, { state, host: os.hostname(), at: iso(clock()), chapters: Object.fromEntries(rows.map((r) => [r.chapter, r])) });
      if (time(status.pausedUntil) <= clock()) delete status.pausedUntil;
      return writeReviewFile(lib, bookId, 'status.json', status);
    };

    for (const job of asks) {
      const name = `${bookId} ${job.kind} ${job.chapter}`;
      let c;
      try { c = await openChapter(lib, bookId, job.chapter); } catch (err) {
        if (only) throw err;
        if (err.kind !== 'none') log(`${name}: waits. ${err.message}`);
        continue;
      }
      // NEO writes through a .tmp; one that a crash left behind an hour ago holds nothing up
      if (Math.abs(clock() - c.tmpTime) < 60 * MINUTE) { log(`${name}: waits. The chapter is being saved`); continue; }
      if (!c.text.trim()) { log(`${name}: waits. The chapter has no words`); continue; }
      const row = status.jobs[keyOf(job)];
      const again = row && row.rev === c.rev && row.asked === job.at;
      if (again && !retry && (row.tries > RETRY_MIN.length || clock() < time(row.at) + RETRY_MIN[row.tries - 1] * MINUTE)) continue;
      const used = await usage(lib, clock());
      const before = used.bible + used.review;
      if (used.paused || before >= set.maxCallsPerDay) {
        log(`The review waits: ${used.paused ? 'a usage limit; it goes on within the hour' : `today's limit of ${set.maxCallsPerDay} calls (maxCallsPerDay)`}`);
        return did;
      }

      let calls = 0;
      let costUsd = 0;
      const metered = async (opts) => {
        if (before + calls >= set.maxCallsPerDay) throw failure('limit', 'the daily limit of calls');
        calls++;
        if (status.calls.day !== dayOf(clock())) status.calls = { day: dayOf(clock()), n: 0 };
        status.calls.n++;
        const r = await run(opts);
        costUsd += r.costUsd || 0;
        return r;
      };
      let error = '';
      await save('running');
      try {
        await doJob(job, { lib, bookId, config: set, now: clock(), run: metered });
        delete status.jobs[keyOf(job)];
      } catch (err) {
        error = cut(err.message, 300) || 'failed';
        if (err.kind === 'rate') status.pausedUntil = iso(clock() + 60 * MINUTE);
        else if (err.kind !== 'limit' && err.kind !== 'away') {
          const tries = again ? row.tries + 1 : 1;
          status.jobs[keyOf(job)] = { chapter: job.chapter, kind: job.kind, state: tries >= RETRY_MIN.length ? 'failed' : 'waiting', error, tries, at: iso(clock()), rev: c.rev, asked: job.at };
        }
      }
      await save('stopped');
      log(`${name}: ${error ? 'not done. ' + error : 'done'} (${calls} calls, $${costUsd.toFixed(3)})`);
      did.push({ book: bookId, kind: job.kind, chapter: job.chapter, ok: !error, error, calls, costUsd });
    }
  }
  return did;
}

module.exports = { DEFAULTS, reviewChapter, proofChapter, secondRead, reviewTick, writeReviewFile, gradeText, compareVersions, usage };
