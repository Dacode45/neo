'use strict';

// STORY BIBLE, the AI script. It runs on the writer's PC beside NEO, reads
// each chapter that changed into facts, and judges those facts against the
// few that they touch. No call sees the whole book. It writes only
// bible/found, bible/checks and bible/status.json (library.js holds that line).
//
//   node scripts/bible-ai/watch.js watch|once|audit|status|stop|eval --library <folder>
//
// docs/superpowers/specs/2026-12-20-story-bible-design.md, section 9, says why.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { parseArgs } = require('util');
const B = require('../../bible.js');
const { runClaude, killAll } = require('./claude.js');
const { listBooks, readBook, writeBible, removeBible } = require('./library.js');
const P = require('./prompts.js');

const MINUTE = 60000;
const POLL_MS = 30000;
const RETRY_MIN = [1, 5, 30]; // after the first, second and third failure; then it waits for a new text or an ask
const CAP = 40; // NeoBible.packet's own page of related facts
const RULES = 60; // a broken rule seldom shares a word with the fact that breaks it, so nearly all go along
const SPLIT_WORDS = 4000;
const WRITER = '_writer';
const AUDIT = '_audit';
const DEFAULTS = { library: '', model: 'sonnet', passes: 2, quietMinutes: 5, maxCallsPerDay: 200, maxBudgetUsd: 0.5 };

const list = (x) => (Array.isArray(x) ? x : []);
const iso = (ms) => new Date(ms).toISOString();
const clockOf = (now) => (typeof now === 'function' ? now : () => now);
const dayOf = (ms) => { const d = new Date(ms); return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-'); };

/* ---------------- the model of one book ---------------- */

const caches = new Map(); // a book's folder -> the text work that NeoBible keeps between builds
function modelOf(book, changes) {
  if (!caches.has(book.dir)) caches.set(book.dir, {});
  return B.build({ ...book.input, ...changes }, caches.get(book.dir));
}
// the conflict that a finding still makes; none when one of its sides is gone
const conflictOf = (book, n) => modelOf(book, { checks: { one: { findings: [n] } } }).conflicts
  .find((c) => c.source === 'ai' || c.key === B.conflictKey(n.a, n.b));
const isOpen = (book, n) => { const c = conflictOf(book, n); return !!c && !c.decision; };
const removedSide = (n) => [n.a, n.b].find((id) => String(id).startsWith('x:'));

// the book's chapters among these, the earliest in the story first (as bible.js orders them)
function storyOrder(book, ids) {
  const times = new Map(book.input.times.filter((r) => String(r.time).trim() && Number.isFinite(Number(r.time))).map((r) => [String(r.chapter).trim(), Number(r.time)]));
  const timeOf = (id) => (times.has(id) ? times.get(id) : book.order.indexOf(id) + 1);
  return book.order.filter((id) => ids.has(id)).sort((a, b) => timeOf(a) - timeOf(b) || book.order.indexOf(a) - book.order.indexOf(b));
}

// Work done without a chapter that iCloud keeps back would count its facts as cut
const hidden = (book) => book.order.find((id) => book.chapters[id].away && book.found[id]);
const awayError = (id) => Object.assign(new Error(`${id} is still in iCloud`), { kind: 'away' });

/* ---------------- reading a chapter into facts ---------------- */

const cut = (s, n) => String(s == null ? '' : s).trim().slice(0, n);
const wordCount = (s) => (s.match(/\S+/g) || []).length;

// the chapter's text, cut at scene breaks when it is long
function partsOf(html) {
  const whole = B.plain(html).text;
  if (wordCount(whole) <= SPLIT_WORDS) return whole.trim() ? [whole] : [];
  const parts = [];
  let words = Infinity;
  for (const scene of html.split(/(?=<p\b[^>]*\bclass="[^"]*\bscene-break\b)/i)) {
    const { text } = B.plain(scene);
    const n = wordCount(text);
    if (!n) continue;
    if (words + n > SPLIT_WORDS) {
      parts.push(text);
      words = n;
    } else {
      parts[parts.length - 1] += '\n' + text;
      words += n;
    }
  }
  return parts;
}

// What one pass returned, cut to size, less every item whose quote is not in the chapter
function cleanPass(output, text, keyRows) {
  let rejected = 0;
  // "19 days" called a text would take part in no fixed rule
  const typeOf = (f) => (f.vtype === 'text' && B.normValue(f.value, B.keyDef(f.key, keyRows)).num !== null ? 'num' : f.vtype);
  const real = (x) => { const ok = B.hasQuote(text, x.quote); if (!ok) rejected++; return ok; };
  const topics = (x) => list(x.topics).slice(0, 3).map((t) => cut(t, 40).toLowerCase()).filter(Boolean);
  const facts = list(output.facts).slice(0, 500).map((f) => ({
    subject: cut(f.subject, 120), key: cut(f.key, 60).toLowerCase(), value: cut(f.value, 200), vtype: typeOf(f), mode: f.mode, how: f.how,
    by: cut(f.by, 120) || 'narrator', truth: f.truth, when: f.when, quote: cut(f.quote, 400), topics: topics(f)
  })).filter((f) => real(f) && f.subject && f.key && f.value);
  const rules = list(output.rules).slice(0, 50).map((r) => ({ text: cut(r.text, 300), quote: cut(r.quote, 400), topics: topics(r) })).filter((r) => real(r) && r.text);
  const entities = list(output.entities).slice(0, 200).map((e) => ({ name: cut(e.name, 120), kind: e.kind, aliases: list(e.aliases).slice(0, 10).map((a) => cut(a, 80)).filter(Boolean) })).filter((e) => e.name);
  return { output: { entities, facts, rules }, rejected };
}

async function readChapter({ lib, bookId, chapterId, model = DEFAULTS.model, passes = DEFAULTS.passes, maxBudgetUsd = DEFAULTS.maxBudgetUsd, now = Date.now(), run = runClaude }) {
  const book = await readBook(lib, bookId);
  const { html } = book.chapters[chapterId] || {};
  if (typeof html !== 'string') throw awayError(chapterId); // never take it for an empty chapter
  const { text } = B.plain(html);
  const m = modelOf(book);
  const named = m.mentions[chapterId];
  const known = m.entities.filter((e) => named[e.id]).sort((a, b) => named[b.id] - named[a.id]).slice(0, 150);
  const keys = P.knownKeys(book.input.keys);
  const parts = partsOf(html);

  const onePass = async () => {
    const all = { entities: [], facts: [], rules: [] };
    for (const part of parts) {
      const token = P.newToken(text);
      const { output } = await run({ system: P.extractSystem(token, keys), prompt: P.extractPrompt(token, part, known), schema: P.EXTRACT_SCHEMA, model, maxBudgetUsd });
      for (const k of Object.keys(all)) all[k].push(...list(output[k]));
    }
    return cleanPass(all, text, book.input.keys);
  };
  // every pass ends before a failure is thrown, so no call runs on beside the next job
  const done = await Promise.allSettled(Array.from({ length: passes }, onePass));
  const broke = done.find((d) => d.status === 'rejected');
  if (broke) throw broke.reason;
  const outs = done.map((d) => d.value);

  // facts of the last read stay while their words do (design section 17.2)
  const last = book.found[chapterId];
  let old = null;
  if (last) {
    const check = book.checks[chapterId];
    const judged = check && check.rev === last.rev ? list(check.seen).filter((id) => id.startsWith('x:')).map((id) => id.slice(2)) : [];
    const keepRemoved = Object.values(book.checks).flatMap((c) => list(c.findings)).filter((n) => removedSide(n) && isOpen(book, n)).map((n) => removedSide(n).slice(2));
    old = { ...last, judged, keepRemoved };
  }
  const found = B.reread(chapterId, html, old, B.mergeFound(chapterId, outs.map((o) => o.output)));
  return {
    v: 1, chapter: chapterId, rev: B.rev(html), at: iso(now), model, prompt: P.PROMPT_VERSION, passes,
    rejected: outs.reduce((n, o) => n + o.rejected, 0), entities: found.entities, facts: found.facts, rules: found.rules, removed: found.removed
  };
}

/* ---------------- judging facts ---------------- */

// the paragraphs around the ids that the AI asked for: six at most, 1,500 words
function passagesFor(book, packet, need) {
  const sides = new Map([...packet.own, ...packet.related].map((f) => [f.fid, f]));
  for (const x of packet.mentions) sides.set(x.id, x);
  for (const r of packet.rules) sides.set(r.rid, r);
  const out = [];
  let words = 0;
  for (const id of new Set(list(need))) {
    const side = sides.get(id);
    const html = side && side.quote && book.input.chapters[side.chapter];
    if (!html || out.length === 6) continue;
    const text = B.plain(html).paras.map((p) => p.text).filter((p) => B.hasQuote(p, side.quote) || B.hasQuote(side.quote, p)).join(' ');
    const n = wordCount(text);
    if (!n || words + n > 1500) continue;
    words += n;
    out.push({ id, chapter: side.chapter, text });
  }
  return out;
}

// Judges packets until none is left, or maxPackets. packetAt(skip) gives each one.
// `text` is the changed chapter: its facts leave out much of what breaks a rule.
async function judge({ book, packetAt, text = '', maxPackets, model, maxBudgetUsd, run }) {
  const seen = new Set();
  const findings = new Map();
  let dropped = 0;
  let rejected = 0;
  for (let n = 0; n < maxPackets; n++) {
    const p = packetAt(n * CAP);
    dropped = p.dropped;
    for (const id of p.ids) seen.add(id);
    if (p.ids.length < 2) break; // nothing to compare
    const chapters = storyOrder(book, new Set([...p.own, ...p.removed, ...p.related, ...p.mentions, ...p.rules].map((x) => x.chapter)));
    const token = text && P.newToken(text + p.text);
    const ask = (passages) => run({ system: P.judgeSystem(passages.length > 0, token), prompt: P.judgePrompt(p.text, chapters, passages, text && P.tagged(token, text)), schema: P.JUDGE_SCHEMA, model, maxBudgetUsd });
    let { output } = await ask([]);
    const passages = passagesFor(book, p, output.need);
    if (passages.length) ({ output } = await ask(passages));
    const ids = new Set(p.ids);
    for (const c of list(output.conflicts)) {
      if (!ids.has(c.a) || !ids.has(c.b) || c.a === c.b) { rejected++; continue; }
      const key = B.conflictKey(c.a, c.b);
      const confidence = Math.max(0, Math.min(1, Number(c.confidence) || 0));
      if (!findings.has(key) || findings.get(key).confidence < confidence) findings.set(key, { a: c.a, b: c.b, kind: cut(c.kind, 20), confidence, why: cut(c.why, 300) });
    }
    if (!p.dropped) break;
  }
  return { seen: [...seen], dropped, rejected, findings: [...findings.values()] };
}
const checkFile = (chapter, rev, order, out, { model, now }) => ({ v: 1, chapter, rev, packet: B.hash([...out.seen].sort().join('|')), order, at: iso(now), model, ...out });

// the writer's own rows that are new or changed, against every chapter (design section 17.3)
async function judgeWriter(book, m, opts) {
  const facts = m.facts.filter((f) => f.source === 'writer').map((f) => ({ id: f.fid, sig: [f.fid, f.mode, f.how, f.by, f.truth, f.when, f.canon].join('|') }));
  const rules = m.rules.filter((r) => r.source === 'writer').map((r) => ({ id: r.rid, sig: r.rid }));
  const old = book.checks[WRITER] || {};
  const before = new Set(opts.all ? [] : list(old.rows));
  const fresh = (rows) => rows.filter((r) => !before.has(r.sig)).map((r) => r.id);
  const changed = { facts: fresh(facts), rules: fresh(rules) };
  const ids = new Set([...changed.facts, ...changed.rules]);
  const out = ids.size ? await judge({ book, packetAt: (skip) => B.writerPacket(m, changed, { skip, maxRules: RULES }), ...opts }) : { seen: [], dropped: 0, rejected: 0, findings: [] };
  // the rows that did not change keep what the last check said of them
  if (ids.size < facts.length + rules.length) {
    out.dropped += Number(old.dropped) || 0;
    out.findings.push(...list(old.findings).filter((n) => !ids.has(n.a) && !ids.has(n.b) && conflictOf(book, n)));
  }
  return { ...checkFile(WRITER, m.writerRev, '', out, opts), rows: [...facts, ...rules].map((r) => r.sig) };
}

// The check file of a chapter, of a chapter that left the book, or of '_writer'.
// `all` judges every row of the writer's again, not only the changed ones.
async function judgeChapter({ lib, bookId, chapterId, model = DEFAULTS.model, maxBudgetUsd = DEFAULTS.maxBudgetUsd, maxPackets = 3, all = false, now = Date.now(), run = runClaude }) {
  const book = await readBook(lib, bookId);
  if (hidden(book)) throw awayError(hidden(book));
  const m = modelOf(book);
  const opts = { maxPackets, model, maxBudgetUsd, now, run, all };
  if (chapterId === WRITER) return judgeWriter(book, m, opts);
  const out = await judge({ book, packetAt: (skip) => B.packet(m, chapterId, { skip, maxRules: RULES }), text: book.order.includes(chapterId) ? B.plain(book.chapters[chapterId].html || '').text : '', ...opts });
  // an open orphan stays until someone mends it, also when this answer leaves it out
  const pairs = new Set(out.findings.map((n) => B.conflictKey(n.a, n.b)));
  const old = list((book.checks[chapterId] || {}).findings);
  out.findings.push(...old.filter((n) => removedSide(n) && !pairs.has(B.conflictKey(n.a, n.b)) && isOpen(book, n)));
  const file = checkFile(chapterId, book.found[chapterId].rev, m.orderHash(out.seen), out, opts);
  return book.order.includes(chapterId) ? file : { ...file, left: true };
}

/* ---------------- what there is to do ---------------- */

// The work that waits in one book, in order: { kind, id, rev, wait }. `wait`
// says why a job can't start yet, and is empty when it can.
function jobsOf(book, config, now) {
  const m = modelOf(book);
  const quiet = (time) => Math.abs(now - time) >= config.quietMinutes * MINUTE;
  const askedAt = (id) => Math.max(0, ...book.asks.filter((a) => !id || a.text.includes(JSON.stringify(id))).map((a) => a.mtime));
  const blind = hidden(book) ? 'in iCloud' : '';
  const jobs = [];
  const add = (kind, id, rev, wait) => {
    const row = ((book.status || {}).chapters || {})[id];
    if (!wait && row && row.rev === rev && askedAt(id) <= Date.parse(row.at)) {
      if (row.tries > RETRY_MIN.length) wait = 'failed';
      else if (now < Date.parse(row.at) + RETRY_MIN[row.tries - 1] * MINUTE) wait = 'failed, tries again';
    }
    jobs.push({ kind, id, rev, wait });
  };
  for (const id of book.order) {
    const ch = book.chapters[id];
    const found = book.found[id];
    const check = book.checks[id];
    if (ch.away) { add('read', id, null, 'in iCloud'); continue; }
    if (ch.html === null) continue;
    const rev = B.rev(ch.html);
    const asked = askedAt(id) >= ch.mtime;
    if (!found || found.rev !== rev || !(found.prompt >= P.PROMPT_VERSION)) {
      // NEO writes through a .tmp; one that a crash left behind an hour ago holds nothing up
      const writing = Math.abs(now - ch.tmpTime) < 60 * MINUTE;
      add('read', id, rev, writing ? 'being saved' : asked || quiet(ch.mtime) ? '' : 'still changing');
    } else if (!check || check.rev !== rev || check.left || !(check.at >= found.at)) add('judge', id, rev, blind);
    // only the order of the chapters changed: the writer may still be moving them
    else if (m.coverage[id] === 'read') add('judge', id, rev, blind || (asked || quiet(book.metaTime) ? '' : 'still changing'));
  }
  for (const id of Object.keys(book.found)) {
    const check = book.checks[id];
    if (!book.order.includes(id) && !(check && check.left && check.rev === book.found[id].rev)) add('judge', id, book.found[id].rev, blind || (quiet(book.metaTime) ? '' : 'still changing'));
  }
  if (m.coverage[WRITER] === 'read') add('judge', WRITER, m.writerRev, blind || (askedAt('') >= book.writerTime || quiet(book.writerTime) ? '' : 'still changing'));
  return jobs;
}

/* ---------------- doing it ---------------- */

// The calls, pauses and failures of one run over a library. What must
// outlive the run is in each book's status.json.
async function openSession({ lib, config, now, run = runClaude, log = () => {} }) {
  const clock = clockOf(now);
  const books = new Map(); // book id -> { status, saved }
  const compact = (status) => JSON.stringify({ ...status, at: '' });
  for (const id of await listBooks(lib)) {
    try {
      const old = (await readBook(lib, id)).status;
      books.set(id, { status: { v: 1, at: '', host: os.hostname(), state: 'stopped', calls: { day: '', n: 0 }, chapters: {}, ...old }, saved: old ? compact(old) : '' });
    } catch (err) { log(`${id}: waits. ${err.message}`); }
  }
  const all = () => [...books.values()].map((b) => b.status);
  const used = () => all().reduce((n, s) => n + (s.calls.day === dayOf(clock()) ? s.calls.n : 0), 0);

  const session = {
    ids: [...books.keys()],
    used,
    statusOf: (id) => books.get(id).status,
    // writes status.json, only when it says something new
    async save(id, state = 'running') {
      const b = books.get(id);
      Object.assign(b.status, { state, host: os.hostname() });
      if (!(Date.parse(b.status.pausedUntil) > clock())) delete b.status.pausedUntil;
      if (compact(b.status) === b.saved) return;
      b.status.at = iso(clock());
      await writeBible(lib, id, 'bible/status.json', b.status);
      b.saved = compact(b.status);
    },
    // why no call can start now, or ''
    stopped() {
      if (all().some((s) => Date.parse(s.pausedUntil) > clock())) return 'a usage limit; it goes on within the hour';
      return used() >= config.maxCallsPerDay ? `today's limit of ${config.maxCallsPerDay} calls (maxCallsPerDay)` : '';
    },
    // runs one piece of work, writes its file and keeps count of its failures
    async work(id, name, rev, make) {
      const { status } = books.get(id);
      const key = path.basename(name, '.json');
      const spent = { calls: 0, usd: 0 };
      const metered = async (opts) => {
        if (used() >= config.maxCallsPerDay) throw Object.assign(new Error('the daily limit of calls'), { kind: 'limit' });
        if (status.calls.day !== dayOf(clock())) status.calls = { day: dayOf(clock()), n: 0 };
        status.calls.n++;
        spent.calls++;
        const r = await run(opts);
        spent.usd += r.costUsd || 0;
        return r;
      };
      let error = '';
      try {
        const object = await make({ lib, bookId: id, chapterId: key, model: config.model, passes: config.passes, maxBudgetUsd: config.maxBudgetUsd, now: clock(), run: metered });
        await writeBible(lib, id, name, object);
        delete status.chapters[key];
      } catch (err) {
        error = cut(err.message, 300) || 'failed';
        if (err.kind === 'rate') status.pausedUntil = iso(clock() + 60 * MINUTE);
        else if (err.kind !== 'limit' && err.kind !== 'away') {
          const row = status.chapters[key];
          const tries = row && row.rev === rev ? row.tries + 1 : 1;
          status.chapters[key] = { state: tries >= RETRY_MIN.length ? 'failed' : 'waiting', error, tries, at: iso(clock()), rev };
        }
      }
      await session.save(id);
      log(`${id} ${name}: ${error ? 'not done. ' + error : 'done'} (${spent.calls} calls, $${spent.usd.toFixed(3)})`);
      return { book: id, file: name, ok: !error, error, calls: spent.calls, costUsd: spent.usd };
    }
  };
  return session;
}

// One poll: does all the work that is ready, one job at a time, and returns
// what it did. `now` is a time, or a function that gives it.
async function tick({ lib, config, now, run, log = () => {} }) {
  const set = { ...DEFAULTS, ...config };
  const clock = clockOf(now);
  const session = await openSession({ lib, config: set, now: clock, run, log });
  const did = [];
  for (const id of session.ids) {
    const status = session.statusOf(id);
    const tried = new Set();
    for (;;) {
      let jobs;
      try {
        const book = await readBook(lib, id); // again for each job: the writer may be at work
        jobs = jobsOf({ ...book, status }, set, clock());
      } catch (err) { log(`${id}: waits. ${err.message}`); break; }
      // a failure belongs to the text it happened on
      for (const [key, row] of Object.entries(status.chapters)) {
        if (!jobs.some((j) => j.id === key && (j.rev === row.rev || j.rev === null))) delete status.chapters[key];
      }
      await session.save(id);
      const job = jobs.find((j) => !j.wait && !tried.has(j.kind + j.id));
      if (!job) break;
      const stop = session.stopped();
      if (stop) { log('Waits: ' + stop); return did; }
      tried.add(job.kind + job.id);
      const reads = job.kind === 'read';
      did.push(await session.work(id, `bible/${reads ? 'found' : 'checks'}/${job.id}.json`, job.rev, reads ? readChapter : judgeChapter));
    }
  }
  return did;
}

/* ---------------- the full audit ---------------- */

// Judges every chapter again with nothing left out, then all facts of each
// big entity together (design section 8.4). It can take more than a day's
// calls: status.json keeps the place, and the next run goes on from there.
async function audit({ lib, bookId, config, now, run, log = () => {} }) {
  const set = { ...DEFAULTS, ...config };
  const clock = clockOf(now);
  const session = await openSession({ lib, config: set, now: clock, run, log });
  if (!session.ids.includes(bookId)) throw new Error(`no book with a bible folder is named ${bookId}`);
  const status = session.statusOf(bookId);
  const start = await readBook(lib, bookId);
  if (hidden(start)) throw awayError(hidden(start));
  const m = modelOf(start);
  const done = new Set(list(status.audit));
  let whole = true;
  const step = async (key, name, rev, make) => {
    if (done.has(key)) return;
    if (session.stopped() || !(await session.work(bookId, name, rev, make)).ok) { whole = false; return; }
    done.add(key);
    status.audit = [...done];
    await session.save(bookId);
  };
  const everything = (args) => judgeChapter({ ...args, maxPackets: Infinity, all: true });
  for (const id of start.order) if (start.found[id]) await step(id, `bible/checks/${id}.json`, start.found[id].rev, everything);
  if (m.coverage[WRITER]) await step(WRITER, `bible/checks/${WRITER}.json`, m.writerRev, everything);

  const order = storyOrder(start, new Set(start.order));
  for (const { id } of m.entities) {
    const fids = m.facts.filter((f) => f.subject === id && !f.stale).sort((f, g) => order.indexOf(f.chapter) - order.indexOf(g.chapter) || f.pos - g.pos).map((f) => f.fid);
    if (fids.length <= CAP) continue;
    await step('entity:' + id, `bible/checks/${AUDIT}.json`, '', async (args) => {
      const book = await readBook(lib, bookId);
      const packetAt = () => ({ ...B.writerPacket(modelOf(book), { facts: fids }, { cap: 0, maxOwn: Infinity, maxRules: RULES }), dropped: 0 });
      const out = await judge({ ...args, book, packetAt, maxPackets: 1 });
      const old = [...done].some((k) => k.startsWith('entity:')) ? list((book.checks[AUDIT] || {}).findings) : []; // the first one starts the file anew
      const fresh = new Set(out.findings.map((n) => B.conflictKey(n.a, n.b)));
      out.findings.push(...old.filter((n) => !fresh.has(B.conflictKey(n.a, n.b))));
      return checkFile(AUDIT, '', '', { ...out, seen: [] }, args);
    });
  }

  // files of chapters that left the book 30 days ago
  for (const [id, check] of Object.entries(start.checks)) {
    if (!check.left || start.order.includes(id) || clock() - Date.parse(check.at) < 30 * 24 * 60 * MINUTE) continue;
    for (const kind of ['found', 'checks']) await removeBible(lib, bookId, `bible/${kind}/${id}.json`);
    log(`${bookId}: removed the bible files of ${id}, which left the book`);
  }
  if (whole) { delete status.audit; await session.save(bookId); }
  return { whole, stop: session.stopped(), unread: start.order.filter((id) => m.coverage[id] === 'unread') };
}

/* ---------------- settings, lock, commands ---------------- */

const home = () => process.env.NEO_BIBLE_HOME || path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), '.local', 'share'), 'neo-bible');
const homeFile = (name) => path.join(home(), name);

function loadConfig(flags = {}) {
  let text = '{}';
  try { text = fs.readFileSync(homeFile('config.json'), 'utf8').replace(/^\ufeff/, ''); } catch (err) { if (err.code !== 'ENOENT') throw err; }
  let set;
  try { set = JSON.parse(text); } catch (err) { throw new Error(`${homeFile('config.json')} does not read: ${err.message}`); }
  const config = { ...DEFAULTS, ...set };
  if (flags.library) config.library = path.resolve(flags.library);
  for (const k of ['passes', 'quietMinutes', 'maxCallsPerDay', 'maxBudgetUsd']) {
    if (typeof config[k] !== 'number' || !(config[k] >= (k === 'passes' ? 1 : 0))) throw new Error(`config.json: ${k} is not a number that works`);
  }
  return config;
}

// The process that holds the lock, or 0. A lock from before this PC started
// is stale, though another program may have its number now.
function lockHolder() {
  try {
    const pid = Number(fs.readFileSync(homeFile('lock'), 'utf8'));
    if (!pid || fs.statSync(homeFile('lock')).mtimeMs < Date.now() - os.uptime() * 1000) return 0;
    try { process.kill(pid, 0); } catch (err) { if (err.code !== 'EPERM') return 0; }
    return pid;
  } catch { return 0; }
}
function takeLock() {
  fs.mkdirSync(home(), { recursive: true });
  const holder = lockHolder();
  if (holder) throw new Error(`the checker runs already (process ${holder}); npm run bible:stop ends it`);
  fs.rmSync(homeFile('lock'), { force: true });
  fs.writeFileSync(homeFile('lock'), String(process.pid), { flag: 'wx' });
  fs.rmSync(homeFile('stop'), { force: true });
}

let lastLine = '';
function logLine(line) {
  if (line === lastLine) return; // the same wait at each poll is said once
  lastLine = line;
  console.log(line);
  // names of files, counts and errors only, never the words of a book
  // shortcut: the log never gets shorter, until someone finds it too long.
  try { fs.appendFileSync(homeFile('log.txt'), `${new Date().toISOString()} ${line}\n`); } catch {}
}

// Runs `work` as the one instance. A stop file, Ctrl+C or the end of the
// work ends it. A call in flight is cut off: files are written whole or not
// at all, so the next run does that work again.
async function asTheOnlyOne(config, work) {
  takeLock();
  let ending = false;
  const end = async (code) => {
    if (ending) return;
    ending = true;
    killAll();
    try {
      const session = await openSession({ lib: config.library, config, now: Date.now });
      for (const id of session.ids) await session.save(id, 'stopped');
    } catch (err) { logLine(`status.json not written. ${err.message}`); }
    for (const name of ['lock', 'stop']) fs.rmSync(homeFile(name), { force: true });
    process.exit(code);
  };
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => end(0));
  setInterval(() => { if (!ending && fs.existsSync(homeFile('stop'))) { logLine('Stopped.'); end(0); } }, 2000);
  let code = 1;
  try { code = await work(); } catch (err) { logLine('Error: ' + err.message); }
  await end(code);
}

async function printStatus(config) {
  const session = await openSession({ lib: config.library, config, now: Date.now, log: console.log });
  if (!session.ids.length) console.log('No book in this library has a bible folder.');
  let failures = 0;
  for (const id of session.ids) {
    const book = await readBook(config.library, id);
    const { coverage } = modelOf(book, { status: book.status });
    const count = (state) => book.order.filter((c) => coverage[c] === state).length;
    console.log(`\n${book.meta.title || id} (${id})`);
    console.log(`  ${count('checked')} of ${book.order.length} chapters checked, ${count('partial')} checked in part, ${count('read')} read but not judged, ${count('unread')} not read, ${count('failed')} failed`);
    for (const j of jobsOf(book, config, Date.now())) console.log(`  waits: ${j.kind} ${j.id}${j.wait ? ` (${j.wait})` : ''}`);
    for (const [key, row] of Object.entries(session.statusOf(id).chapters)) { failures++; console.log(`  ${row.state}: ${key}, ${row.tries} tries, ${row.error}`); }
  }
  const stop = session.stopped();
  console.log(`\nCalls today: ${session.used()} of ${config.maxCallsPerDay}. Failures: ${failures}.${stop ? ` Waits for ${stop}.` : ''}`);
  return failures ? 1 : 0;
}

async function main(argv) {
  const { values: flags, positionals: [command] } = parseArgs({
    args: argv, allowPositionals: true,
    options: Object.fromEntries(['library', 'book', 'fixture', 'chapters', 'gold', 'runs', 'chapter', 'kind'].map((k) => [k, { type: 'string' }]))
  });
  if (command === 'stop') {
    if (!lockHolder()) { console.log('The checker does not run.'); return 0; }
    fs.writeFileSync(homeFile('stop'), '');
    console.log('The checker stops within a few seconds.');
    return 0;
  }
  const config = loadConfig(flags);
  if (command === 'eval') return require('./eval.js').runEval({ flags, config, home: home() });
  if (command === 'review-eval') return require('./review-eval.js').runEval({ flags, config, home: home() });
  if (!['watch', 'once', 'audit', 'status', 'review'].includes(command)) throw new Error('say watch, once, audit, status, stop, eval, review or review-eval');
  if (!config.library) throw new Error(`say where the library is: --library "<folder>", or "library" in ${homeFile('config.json')}`);
  if (!fs.existsSync(config.library)) throw new Error('no such folder: ' + config.library);
  if (command === 'status') {
    const holder = lockHolder();
    console.log(holder ? `The checker runs (process ${holder}).` : 'The checker does not run.');
    return printStatus(config);
  }
  if (command === 'audit' && !flags.book) throw new Error('say which book: --book <the name of its folder>');

  const only = command === 'review' && (flags.book || flags.chapter || flags.kind) ? { book: flags.book, chapter: flags.chapter, kind: flags.kind } : null;
  if (only && !(only.book && only.chapter && /^(?:review|proof)$/.test(only.kind))) throw new Error('say all three: --book <the name of its folder> --chapter <id> --kind review or proof');

  return asTheOnlyOne(config, async () => {
    const opts = { lib: config.library, config, now: Date.now, log: logLine };
    const { reviewTick, usage } = require('./review.js');
    if (command === 'review') {
      const did = await reviewTick({ ...opts, only, retry: true });
      if (!did.length) logLine('No review was done.');
      return did.every((d) => d.ok) && (did.length || !only) ? 0 : 1;
    }
    if (command === 'watch') {
      logLine(`Watching ${config.library}. Ctrl+C or npm run bible:stop ends it.`);
      for (;;) {
        try {
          // the reviews and the bible share one daily limit
          const { review } = await usage(config.library, Date.now());
          await tick({ ...opts, config: { ...config, maxCallsPerDay: config.maxCallsPerDay - review } });
          await reviewTick(opts);
        } catch (err) { logLine('Error: ' + err.message); }
        await new Promise((resolve) => { setTimeout(resolve, POLL_MS); });
      }
    }
    // the writer asked for it now: nothing has to be quiet, and what failed gets a new try
    config.quietMinutes = 0;
    const session = await openSession(opts);
    for (const id of session.ids) { session.statusOf(id).chapters = {}; await session.save(id); }
    while ((await tick(opts)).length);
    if (command === 'audit') {
      const { whole, stop, unread } = await audit({ ...opts, bookId: flags.book });
      logLine(whole ? `The audit is complete.${unread.length ? ` Not read yet: ${unread.join(', ')}.` : ''}` : `The audit is not complete${stop ? '. It waits for ' + stop : ''}. Run it again to go on.`);
    }
    return printStatus(config);
  });
}

// before main runs: eval.js requires this file back
module.exports = { DEFAULTS, readChapter, judgeChapter, jobsOf, modelOf, openSession, tick, audit, loadConfig, takeLock, lockHolder };

if (require.main === module) {
  main(process.argv.slice(2)).then((code) => { if (typeof code === 'number') process.exitCode = code; }, (err) => { console.error(err.message); process.exitCode = 1; });
}
