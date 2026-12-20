'use strict';

// Measures the checker against a book whose contradictions are known (design
// section 12.2). It works in a temp copy, so neither the source nor a library
// changes. Each run is a first read of the whole book with the real CLI.
//
//   npm run bible:eval -- [--fixture <folder>] [--runs 3]
//   npm run bible:eval -- --chapters <folder of .txt or .md> --gold <file>

const fs = require('fs');
const os = require('os');
const path = require('path');
const B = require('../../bible.js');
const { runClaude } = require('./claude.js');
const { listBooks, readBook } = require('./library.js');
const W = require('./watch.js');

const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\ufeff/, ''));

/* ---------------- the temp copy ---------------- */

function copyFixture(fixture, lib) {
  const meta = readJson(path.join(fixture, 'book.json'));
  const dir = path.join(lib, 'book-eval');
  fs.mkdirSync(path.join(dir, 'bible'), { recursive: true });
  fs.cpSync(path.join(fixture, 'chapters'), path.join(dir, 'chapters'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'book.json'), JSON.stringify(meta));
  const bible = path.join(fixture, 'bible'); // the writer's tables only; the AI makes the rest
  if (fs.existsSync(bible)) for (const name of fs.readdirSync(bible)) if (name.endsWith('.csv')) fs.copyFileSync(path.join(bible, name), path.join(dir, 'bible', name));
}

// Plain text chapters as a book. Returns file name (without its ending) -> chapter id.
function copyChapters(folder, lib) {
  const dir = path.join(lib, 'book-eval');
  for (const d of ['bible', 'chapters']) fs.mkdirSync(path.join(dir, d), { recursive: true });
  const asHtml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const names = fs.readdirSync(folder).filter((n) => /\.(?:txt|md)$/i.test(n)).sort(new Intl.Collator('en', { numeric: true }).compare);
  if (!names.length) throw new Error('no .txt or .md file in ' + folder);
  const ids = new Map();
  names.forEach((name, i) => {
    const id = 'ch-' + String(i + 1).padStart(3, '0');
    ids.set(name.replace(/\.\w+$/, ''), id);
    const paras = fs.readFileSync(path.join(folder, name), 'utf8').replace(/^\ufeff/, '').split(/\r?\n/).filter((l) => l.trim());
    fs.writeFileSync(path.join(dir, 'chapters', id + '.html'), paras.map((p) => `<p>${asHtml(p)}</p>`).join(''));
  });
  fs.writeFileSync(path.join(dir, 'book.json'), JSON.stringify({ title: 'Evaluation', chapterOrder: [...ids.values()] }));
  return ids;
}

/* ---------------- the score ---------------- */

// Sets what the checker says of one book beside what is planted in it.
// A planted item is caught when one side of a conflict stands in the
// paragraph of one planted quote, and the other side stands in the other
// paragraph, or says the same as a fact there, or is a world rule.
// `near` has the conflicts between the same two chapters that miss that test,
// and "likely" means that one of them is of the same kind or a fixed rule found it. The AI often quotes
// another sentence for the same fault, so a reader must judge those.
async function score(lib, bookId, gold) {
  const book = await readBook(lib, bookId);
  const m = W.modelOf(book);
  const paras = new Map(book.order.map((id) => [id, B.plain(book.input.chapters[id]).paras.map((p) => p.text)]));
  const facts = new Map(m.facts.map((f) => [f.fid, f]));
  const parasOf = (chapter, quote) => (paras.get(chapter) || []).flatMap((p, i) => (B.hasQuote(p, quote) || B.hasQuote(quote, p) ? [i] : []));
  const inPara = (side, spot) => side.chapter === spot.chapter && !!side.quote && parasOf(side.chapter, side.quote).some((i) => parasOf(spot.chapter, spot.quote).includes(i));
  const says = (f) => [f.subject || B.norm(f.subjectText), f.key, B.normValue(f.value, B.keyDef(f.key, book.input.keys)).text].join('|');
  const factsAt = (spot) => m.facts.filter((f) => !f.stale && inPara(f, spot));
  const same = (side, spot) => { const f = facts.get(side.id); return !!f && factsAt(spot).some((g) => says(g) === says(f)); };
  const stands = (x, y, a, b) => (inPara(x, a) || same(x, a)) && (inPara(y, b) || same(y, b) || y.type === 'rule') && (inPara(x, a) || inPara(y, b));

  const brief = (c) => ({ level: c.level, kind: c.kind, source: c.source, confidence: c.confidence, a: `${c.a.chapter || 'writer'}: ${c.a.label}`, b: `${c.b.chapter || 'writer'}: ${c.b.label}`, why: c.why });
  const used = new Set();
  const planted = gold.planted.map((g) => {
    const hits = m.conflicts.filter((c) => stands(c.a, c.b, g.a, g.b) || stands(c.b, c.a, g.a, g.b) || stands(c.a, c.b, g.b, g.a) || stands(c.b, c.a, g.b, g.a));
    for (const c of hits) used.add(c);
    const near = hits.length ? [] : m.conflicts.filter((c) => [c.a.chapter, c.b.chapter].sort().join() === [g.a.chapter, g.b.chapter].sort().join());
    // where the partner stands in the list of related facts; null when it is not in it
    const rank = (from, to) => {
      const at = B.packet(m, from.chapter, { cap: 1e6 }).related.findIndex((f) => factsAt(to).includes(f));
      return at < 0 ? null : at + 1;
    };
    return { id: g.id, kind: g.kind, rules: !!g.rules, by: [...new Set(hits.map((c) => c.source))], caught: hits.some((c) => c.level !== 'weak'), hits: hits.map(brief), near: near.map(brief), likely: near.some((c) => c.level !== 'weak' && (c.kind === g.kind || (g.rules && c.source === 'rule'))), rank: [rank(g.a, g.b), rank(g.b, g.a)] };
  });
  const rest = m.conflicts.filter((c) => !used.has(c));
  const overlaps = (side, spot) => side.chapter === spot.chapter && !!side.quote && (B.hasQuote(side.quote, spot.quote) || B.hasQuote(spot.quote, side.quote));
  const controls = (gold.controls || []).map((g) => ({ id: g.id, why: g.why, alarms: rest.filter((c) => c.level !== 'weak' && (overlaps(c.a, g) || overlaps(c.b, g))).map(brief) }));
  const read = Object.values(book.found);
  const made = read.flatMap((f) => f.facts || []);
  const rejected = read.reduce((n, f) => n + (f.rejected || 0), 0);
  return {
    planted, controls, others: rest.map(brief),
    facts: made.length, onePass: made.filter((f) => f.passes === 1).length, rejected,
    coverage: Object.fromEntries(['checked', 'partial', 'read', 'unread'].map((s) => [s, book.order.filter((id) => m.coverage[id] === s)]))
  };
}

function print(s, log) {
  const kinds = [...new Set(s.planted.map((p) => p.kind))];
  const caught = s.planted.filter((p) => p.caught);
  log(`Planted caught: ${caught.length} of ${s.planted.length} (${Math.round(100 * caught.length / (s.planted.length || 1))}%)`);
  for (const k of kinds) { const of = s.planted.filter((p) => p.kind === k); log(`  ${k}: ${of.filter((p) => p.caught).length} of ${of.length}`); }
  log(`  and likely, through other sentences of the same two chapters: ${s.planted.filter((p) => p.likely).map((p) => p.id).join(', ') || 'none'}`);
  log(`  with the AI: ${caught.filter((p) => p.by.includes('ai')).length}; by a fixed rule alone: ${caught.filter((p) => !p.by.includes('ai')).length}`);
  for (const p of s.planted.filter((x) => !x.caught)) log(`  ${p.likely ? 'likely' : 'missed'}: ${p.id} (${p.kind})${p.hits.length ? ', weak hint only' : ''}${p.near.length ? `, look at: ${p.near.map((n) => `${n.a} / ${n.b}`).join('; ')}` : ''}`);
  const alarms = s.controls.filter((c) => c.alarms.length);
  log(`False alarms on controls: ${alarms.length} of ${s.controls.length}`);
  for (const c of alarms) for (const x of c.alarms) log(`  ${c.id}: ${x.level}, ${x.source}, ${x.a} / ${x.b}`);
  log(`Other conflicts, for a reader to judge: ${s.others.length}`);
  log(`Quotes rejected: ${s.rejected}. Facts: ${s.facts}, in one pass only: ${s.onePass}`);
  log(`Place of the partner among the related facts, from each side: ${s.planted.map((p) => `${p.id} ${p.rank.map((r) => r || '-').join('/')}`).join(', ')}`);
  log(`Chapters: ${Object.entries(s.coverage).filter(([, v]) => v.length).map(([k, v]) => `${v.length} ${k}`).join(', ')}`);
}

async function runEval({ flags, config, home, run = runClaude, log = console.log }) {
  const runs = Math.max(1, Number(flags.runs) || 3);
  if (flags.chapters && !flags.gold) throw new Error('--chapters needs --gold <file>');
  const fixture = flags.fixture || path.join(__dirname, '..', 'fixtures', 'bible');
  const gold = readJson(flags.gold || path.join(fixture, 'gold.json'));
  const results = [];
  for (let n = 1; n <= runs; n++) {
    const lib = fs.mkdtempSync(path.join(os.tmpdir(), 'neo-bible-eval-'));
    try {
      let planted = gold;
      if (flags.chapters) {
        const ids = copyChapters(flags.chapters, lib);
        const at = (spot) => { const id = ids.get(spot.chapter.replace(/\.(?:txt|md)$/i, '')); if (!id) throw new Error('the gold file names no chapter file: ' + spot.chapter); return { ...spot, chapter: id }; };
        planted = { planted: gold.planted.map((g) => ({ ...g, a: at(g.a), b: at(g.b) })), controls: (gold.controls || []).map(at) };
      } else copyFixture(fixture, lib);
      log(`\nRun ${n} of ${runs}`);
      const set = { ...config, quietMinutes: 0, maxCallsPerDay: Infinity };
      const did = [];
      for (;;) { const more = await W.tick({ lib, config: set, now: Date.now, run, log }); did.push(...more); if (!more.some((d) => d.ok)) break; }
      const [bookId] = await listBooks(lib);
      const s = await score(lib, bookId, planted);
      const calls = did.reduce((c, d) => c + d.calls, 0);
      const costUsd = did.reduce((c, d) => c + d.costUsd, 0);
      print(s, log);
      log(`Calls: ${calls}, $${costUsd.toFixed(2)} at list prices`);
      const failures = did.filter((d) => !d.ok);
      for (const d of failures) log(`  not done: ${d.file}, ${d.error}`);
      results.push({ ...s, calls, costUsd, failures });
    } finally { fs.rmSync(lib, { recursive: true, force: true, maxRetries: 5 }); }
  }
  const dir = path.join(home, 'eval');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, new Date().toISOString().replace(/[:.]/g, '-') + '.json');
  fs.writeFileSync(file, JSON.stringify({ model: config.model, passes: config.passes, source: flags.chapters || fixture, runs: results }, null, 1));
  log(`\nReport: ${file}`);
  return 0;
}

module.exports = { score, print, runEval, copyFixture };
