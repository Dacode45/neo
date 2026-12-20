'use strict';

// Measures the review against chapters whose slips and rank are known (review
// design section 12.2). It works in a temp copy, with the real CLI.
//
//   npm run review:eval -- [--fixture <folder>] [--runs 3]
//   npm run review:eval -- --chapter <text file> --gold <file> [--runs 3]

const fs = require('fs');
const os = require('os');
const path = require('path');
const B = require('../../bible.js');
const R = require('../../review.js');
const { runClaude } = require('./claude.js');
const V = require('./review.js');

const BOOK = 'book-eval';
const GRADE_RUNS = 5;
const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\ufeff/, ''));

// the dictionary that NEO uses for English (as spell-worker.js loads it)
async function dictionary() {
  const factory = await require('@farscrl/hunspell-wasm').loadModule();
  const dir = path.dirname(require.resolve('dictionary-en-us/package.json'));
  const [aff, dic] = ['index.aff', 'index.dic'].map((n) => factory.mountBuffer(fs.readFileSync(path.join(dir, n)), n));
  const spell = factory.create(aff, dic);
  return { known: (w) => spell.spell(w), suggest: (w) => spell.suggest(w).slice(0, 6) };
}

/* ---------------- the score of a proofread ---------------- */

// Sets what the writer would see beside the planted slips. A fix is right
// when it gives the text that one slip's repair gives, and no other text.
function scoreProof({ html, proof, gold, own, marks = [], dict }) {
  const { text } = B.plain(html);
  const input = { order: [proof.chapter], chapters: { [proof.chapter]: html }, read: {}, proof: { [proof.chapter]: proof }, marks, own, english: true };
  const words = R.wordsToCheck(input);
  input.known = Object.fromEntries(words.map((w) => [w, dict.known(w)]));
  input.suggest = Object.fromEntries(words.filter((w) => !input.known[w]).map((w) => [w, dict.suggest(w)]));
  const m = R.build(input);

  const put = (at, before, after) => text.slice(0, at) + after + text.slice(at + before.length);
  // `core` is the place and the length of what is wrong, without the words around it
  const slips = gold.slips.map((s) => { const at = R.locate(text, { before: s.wrong }); const c = R.span(s.wrong, s.right); return { ...s, at, core: [at + c.at, Math.max(1, c.cut)] }; });
  for (const s of slips) if (s.at < 0) throw new Error(`the gold file: "${s.wrong}" does not stand once in the chapter`);
  const repaired = new Map(slips.map((s) => [put(s.at, s.wrong, s.right), s.id]));
  const meets = (a, aLength, b, bLength) => a < b + bLength && b < a + aLength;
  const slipsAt = (at, length) => slips.filter((s) => meets(at, length, ...s.core)).map((s) => s.id);
  const controlsAt = (at, length) => list(gold.controls).filter((c) => {
    for (let i = text.indexOf(c.text); i >= 0; i = text.indexOf(c.text, i + 1)) if (meets(at, length, i, c.text.length)) return true;
    return false;
  }).map((c) => c.id);

  const fixes = m.fixes.map((f) => {
    const { at, cut } = R.span(f.before, f.after);
    const slip = repaired.get(put(f.at, f.before, f.after)) || '';
    const place = [f.at + at, Math.max(1, cut)];
    return { slip, group: f.group, kind: f.kind, source: f.source, before: f.before, after: f.after, why: f.why, near: slip ? [] : slipsAt(...place), controls: slip ? [] : controlsAt(...place) };
  });
  const byHand = m.byHand.filter((h) => h.at >= 0).map((h) => {
    // fixed code names the paragraph that lacks a closing mark, not the place
    const closing = h.source === 'fixed' ? slips.filter((s) => s.kind === 'closing' && s.at >= h.at && !text.slice(h.at, s.at).includes('\n')).map((s) => s.id) : [];
    const near = closing.length ? closing : slipsAt(h.at, h.quote.length);
    return { slips: near, source: h.source, quote: h.quote, why: h.why, controls: near.length ? [] : controlsAt(h.at, h.quote.length) };
  });
  const fixed = new Set(fixes.map((f) => f.slip).filter(Boolean));
  const named = new Set(byHand.flatMap((h) => h.slips));
  const ids = (keep) => slips.filter(keep).map((s) => s.id);
  return {
    slips: slips.length, fixed: ids((s) => fixed.has(s.id)), named: ids((s) => !fixed.has(s.id) && named.has(s.id)), missed: ids((s) => !fixed.has(s.id) && !named.has(s.id)),
    groups: Object.fromEntries(['sure', 'check', 'call'].map((g) => [g, { right: fixes.filter((f) => f.group === g && f.slip).length, wrong: fixes.filter((f) => f.group === g && !f.slip).length }])),
    wrong: fixes.filter((f) => !f.slip), byHand, controls: [...new Set([...fixes, ...byHand].flatMap((x) => x.controls))],
    skipped: m.skipped[proof.chapter], rejected: proof.rejected
  };
}
const list = (x) => (Array.isArray(x) ? x : []);

function printProof(s, gold, log) {
  const slip = (id) => { const x = gold.slips.find((y) => y.id === id); return `${id} "${x.wrong}"`; };
  log(`  slips: ${s.slips}. Fixed: ${s.fixed.length}. Named, for the writer to do by hand: ${s.named.length}. Missed: ${s.missed.length}`);
  for (const [g, n] of Object.entries(s.groups)) log(`  ${g}: ${n.right} right, ${n.wrong} wrong`);
  for (const f of s.wrong) log(`    wrong (${f.group}): "${f.before}" > "${f.after}"${f.near.length ? `, on ${f.near.join(', ')}` : ''}${f.controls.length ? `, on control ${f.controls.join(', ')}` : ''}. ${f.why}`);
  log(`  missed: ${s.missed.map(slip).join('; ') || 'none'}`);
  log(`  controls touched: ${s.controls.join(', ') || 'none'} of ${list(gold.controls).length}. Dropped by the script: ${s.rejected}. No place now: ${s.skipped}`);
}

/* ---------------- the runs ---------------- */

// the fixture, or one chapter of plain text, as a library of one book
function makeLibrary(lib, { fixture, chapter }) {
  const dir = path.join(lib, BOOK);
  fs.mkdirSync(path.join(dir, 'chapters'), { recursive: true });
  if (chapter) {
    const asHtml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const paras = fs.readFileSync(chapter, 'utf8').replace(/^\ufeff/, '').split(/\r?\n/).filter((l) => l.trim());
    fs.writeFileSync(path.join(dir, 'chapters', 'proof.html'), paras.map((p) => `<p>${asHtml(p)}</p>`).join(''));
    fs.writeFileSync(path.join(dir, 'book.json'), JSON.stringify({ title: 'Evaluation', chapterOrder: ['proof'] }));
    return [];
  }
  fs.cpSync(path.join(fixture, 'chapters'), path.join(dir, 'chapters'), { recursive: true });
  fs.copyFileSync(path.join(fixture, 'book.json'), path.join(dir, 'book.json'));
  fs.mkdirSync(path.join(dir, 'review'));
  // the writer's files only; the AI makes the rest
  for (const name of fs.readdirSync(path.join(fixture, 'review'))) if (/\.(?:md|csv)$/.test(name)) fs.copyFileSync(path.join(fixture, 'review', name), path.join(dir, 'review', name));
  const { own } = readJson(path.join(fixture, 'expected.json')).given;
  fs.writeFileSync(path.join(lib, 'library.json'), JSON.stringify({ customWords: own }));
  return own;
}

async function measureGrades({ lib, gold, config, run, log }) {
  const at = (g) => R.GRADES.indexOf(g);
  const rows = [];
  for (const id of gold.rank) {
    const { text } = B.plain(fs.readFileSync(path.join(lib, BOOK, 'chapters', `${id}.html`), 'utf8'));
    for (const a of await V.gradeText(text, { config, run, runs: GRADE_RUNS })) rows.push({ chapter: id, area: a.area, grades: a.grades, spread: Math.max(...a.grades.map(at)) - Math.min(...a.grades.map(at)) });
  }
  const mean = (id) => { const all = rows.filter((r) => r.chapter === id).flatMap((r) => r.grades.map(at)); return all.reduce((n, x) => n + x, 0) / all.length; };
  const steady = rows.filter((r) => r.spread <= 1).length;
  const kept = gold.rank.every((id, i) => !i || mean(gold.rank[i - 1]) < mean(id));
  for (const r of rows) log(`  ${r.chapter} ${r.area}: ${r.grades.join(' ')}`);
  log(`Grades: ${steady} of ${rows.length} cells within one step (target 90%). The rank order is ${kept ? 'kept' : 'NOT kept'}`);
  return { rows, steady, kept };
}

async function measureDrafts({ lib, gold, problem, config, run, log }) {
  const text = (id) => B.plain(fs.readFileSync(path.join(lib, BOOK, 'chapters', `${id}.html`), 'utf8')).text;
  const [was, is] = [text(gold.revised.old), text(gold.revised.new)];
  const drafts = [];
  for (let i = 0; i < 3; i++) drafts.push(await V.compareVersions(problem, was, is, { config, run }));
  const equal = await V.compareVersions(problem, was, was, { config, run });
  log(`Second read: the revised draft is ${drafts.map((d) => d.verdict).join(', ')} (target: better). Two equal texts: ${equal.verdict} (target: same)`);
  for (const d of drafts) log(`  ${d.why}`);
  return { drafts, equal };
}

// a review, a ruling on its first pass, and the review again
async function measureRepeats({ lib, config, run, log }) {
  const args = { lib, bookId: BOOK, chapterId: 'middle', config: { ...config, gradeRuns: 0 } };
  const first = await V.reviewChapter({ ...args, run });
  const [pass] = first.passes;
  const file = path.join(lib, BOOK, 'review', 'marks-evalrun.csv');
  const mark = { key: pass.id, kind: 'pass', verdict: 'not', scope: 'here', reason_kind: 'disagree', reason: 'I want it this way.', at: new Date().toISOString(), quote: pass.notes.map((n) => n.quote).join('|'), label: pass.title };
  fs.writeFileSync(file, B.toCsv([mark], Object.keys(mark)));
  let said = null;
  const second = await V.reviewChapter({ ...args, run: async (opts) => { const r = await run(opts); said = r.output; return r; } });
  const notes = (passes) => passes.reduce((n, p) => n + p.notes.length, 0);
  const all = said.passes.map((p) => ({ ...p, id: R.ids.pass('middle', p.title), notes: p.notes.map((n) => ({ ...n, id: R.ids.note('middle', p.skill, n.quote) })) }));
  const repeats = (passes) => notes(passes) - notes(R.dropRuled({ chapter: 'middle', passes }, [mark]).passes);
  const out = { ruledOut: pass.title, passes: second.passes.map((p) => p.title), before: repeats(all), after: repeats(second.passes), notes: notes(all), rejected: first.rejected + second.rejected };
  log(`Repeats after a ruling on "${pass.title}": ${out.before} of ${out.notes} notes before the filter, ${out.after} after it (target 0)`);
  log(`Quotes that are not in the chapter, in two reviews: ${out.rejected}`);
  return out;
}

async function runEval({ flags, config, home, run = runClaude, log = console.log }) {
  if (flags.chapter && !flags.gold) throw new Error('--chapter needs --gold <file>');
  const runs = Math.max(1, Number(flags.runs) || 3);
  const fixture = flags.fixture || path.join(__dirname, '..', 'fixtures', 'review');
  const gold = readJson(flags.gold || path.join(fixture, 'gold.json'));
  const lib = fs.mkdtempSync(path.join(os.tmpdir(), 'neo-review-eval-'));
  const spent = { calls: 0, costUsd: 0 };
  const metered = async (opts) => { spent.calls++; const r = await run(opts); spent.costUsd += r.costUsd || 0; return r; };
  const report = { model: config.reviewModel || V.DEFAULTS.reviewModel, source: flags.chapter || fixture, proof: [] };
  try {
    const own = makeLibrary(lib, { fixture, chapter: flags.chapter });
    const dir = path.join(lib, BOOK);
    const html = fs.readFileSync(path.join(dir, 'chapters', 'proof.html'), 'utf8');
    const marksFile = path.join(dir, 'review', 'marks-fixt01.csv');
    const marks = fs.existsSync(marksFile) ? B.parseCsv(fs.readFileSync(marksFile, 'utf8')) : [];
    const dict = await dictionary();
    for (let n = 1; n <= runs; n++) {
      const proof = await V.proofChapter({ lib, bookId: BOOK, chapterId: 'proof', config, run: metered });
      const s = scoreProof({ html, proof, gold, own, marks, dict });
      log(`\nProofread ${n} of ${runs}`);
      printProof(s, gold, log);
      report.proof.push(s);
    }
    if (!flags.chapter) {
      log('');
      const opts = { lib, gold, config, run: metered, log };
      const [pass] = readJson(path.join(fixture, 'review', 'read', `${gold.revised.old}.json`)).passes;
      report.grades = await measureGrades(opts);
      report.drafts = await measureDrafts({ ...opts, problem: `${pass.title}. ${pass.why} ${pass.rule}` });
      report.repeats = await measureRepeats(opts);
    }
  } finally { fs.rmSync(lib, { recursive: true, force: true, maxRetries: 5 }); }
  log(`\nCalls: ${spent.calls}, $${spent.costUsd.toFixed(2)} at list prices`);
  const out = path.join(home, 'eval');
  fs.mkdirSync(out, { recursive: true });
  const file = path.join(out, 'review-' + new Date().toISOString().replace(/[:.]/g, '-') + '.json');
  fs.writeFileSync(file, JSON.stringify({ ...report, ...spent }, null, 1));
  log(`Report: ${file}`);
  return 0;
}

module.exports = { runEval, scoreProof, printProof, dictionary };
