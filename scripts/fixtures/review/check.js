'use strict';
// Checks the review fixture against itself. `--stamp` first writes the revs of the two canned files.
const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const B = require('../../../bible.js');

const file = (name) => path.join(__dirname, name);
const read = (name) => fs.readFileSync(file(name), 'utf8');
const json = (name) => JSON.parse(read(name));
const html = (id) => read(`chapters/${id}.html`);
const text = (id) => B.plain(html(id)).text;
const times = (hay, needle) => hay.split(needle).length - 1;
// as whole words: "hole in the" is not in "whole in the"
const whole = (hay, words) => hay.split(words).slice(0, -1).filter((_, i, parts) => {
  const at = parts.slice(0, i + 1).join(words).length;
  return !/^[\p{L}\p{N}]{2}$/u.test(hay.slice(Math.max(0, at - 1), at + 1)) && !/^[\p{L}\p{N}]{2}$/u.test(hay.slice(at + words.length - 1, at + words.length + 1));
}).length;

if (process.argv.includes('--stamp')) {
  for (const [name, id] of [['review/read/middle.json', 'middle'], ['review/proof/proof.json', 'proof']]) {
    fs.writeFileSync(file(name), read(name).replace(/"rev": "[^"]*"/, `"rev": "${B.rev(html(id))}"`));
  }
}

const gold = json('gold.json');
const expected = json('expected.json');
const { chapterOrder } = json('book.json');
const typed = text('proof');
const clean = text('proof-clean');

// every slip stands once, and is gone from the clean twin
for (const s of gold.slips) {
  assert.equal(whole(typed, s.wrong), 1, `${s.id}: "${s.wrong}" must stand once in proof.html`);
  assert.equal(whole(clean, s.right), 1, `${s.id}: "${s.right}" must stand once in proof-clean.html`);
  assert.equal(whole(clean, s.wrong), 0, `${s.id}: "${s.wrong}" is in proof-clean.html`);
  assert.equal(whole(typed, s.right), 0, `${s.id}: "${s.right}" is in proof.html`);
}
// the slips are the only difference between the twins
assert.equal(gold.slips.reduce((t, s) => t.replace(s.wrong, () => s.right), typed), clean, 'the twins differ outside the slips');
for (const c of gold.controls) {
  assert.ok(typed.includes(c.text) && clean.includes(c.text), `${c.id}: "${c.text}" must be in both files`);
  assert.ok(!gold.slips.some((s) => s.wrong.includes(c.text)), `${c.id} is inside a slip`);
}
const count = (kind) => gold.slips.filter((s) => s.kind === kind).length;
for (const [kind, least] of Object.entries({ misspelling: 8, soundalike: 8, apostrophe: 8, punct: 8, capital: 3, doubled: 3, join: 3, closing: 3, byhand: 6 })) {
  assert.ok(count(kind) >= least, `${kind}: ${count(kind)} slips, the plan asks for ${least}`);
}
assert.ok(gold.slips.length >= 50 && gold.controls.length >= 20);

// no accidental work for the fixed-code fixes in the clean chapters
for (const id of [...chapterOrder.filter((x) => x !== 'proof'), 'proof-clean', 'middle-2']) {
  for (const p of B.plain(html(id)).paras) {
    assert.equal(times(p.text, '“'), times(p.text, '”'), `${id}: quotation marks do not pair: ${p.text}`);
    assert.ok(!/”,| [,.;:!?]/.test(p.text), `${id}: a misplaced mark: ${p.text}`);
    const doubled = /(?<![\p{L}’'-])([\p{L}’']+) \1(?![\p{L}’'-])/iu.exec(p.text);
    assert.ok(!doubled || doubled[0] === 'had had', `${id}: a doubled word: ${doubled && doubled[0]}`);
  }
}

// the canned read
const middle = json('review/read/middle.json');
const paras = B.plain(html('middle')).paras.map((p) => p.text);
assert.equal(middle.rev, B.rev(html('middle')), 'middle.json: old rev, run with --stamp');
for (const x of [...middle.keepers, ...middle.grades.areas]) assert.ok(B.hasQuote(text('middle'), x.quote), x.quote);
for (const pass of middle.passes) {
  assert.ok(!pass.model || middle.keepers.some((k) => k.id === pass.model), pass.id);
  for (const n of pass.notes) assert.ok(paras.includes(n.para) && B.hasQuote(n.para, n.quote), n.id);
}
for (const [rows, id] of [[expected.passes, 'middle'], [expected.passesAfterRevision, 'middle-2']]) {
  for (const row of rows) {
    const { notes } = middle.passes.find((p) => p.id === row.id);
    for (const n of row.notes ? notes : []) assert.equal(row.notes[n.id], B.hasQuote(text(id), n.quote) ? 'open' : 'rewritten', n.id);
  }
}

// the canned proof file, and one row of expected.json for each of its fixes
const proof = json('review/proof/proof.json');
assert.equal(proof.rev, B.rev(html('proof')), 'proof.json: old rev, run with --stamp');
const guarded = expected.byHand.filter((x) => x.source === 'guard').map((x) => ({ ...x, before: x.quote }));
const rows = [...expected.fixes.filter((x) => x.source === 'ai'), ...guarded, ...expected.absent, ...expected.skippedFixes];
const key = (x) => `${x.before} > ${x.after}`;
assert.deepEqual(proof.fixes.map(key).sort(), rows.map(key).sort());
for (const f of [...proof.fixes, ...proof.byhand]) {
  const words = f.before || f.quote;
  assert.ok(f.pre.length === 32 && f.post.length === 32, words);
  const here = times(typed, f.pre + words + f.post);
  assert.equal(here, words === 'there own' ? 2 : words === 'sealing wacks' ? 0 : 1, words);
}
assert.equal(expected.skipped.proof, expected.skippedFixes.length);
for (const x of [...expected.fixes, ...guarded].filter((r) => r.slip && r.before)) {
  const s = gold.slips.find((g) => g.id === x.slip);
  // a slip's words can stop short of the fix's words, and the reverse
  const fixed = typed.replace(s.wrong, () => s.right);
  const at = typed.indexOf(s.wrong);
  const from = typed.lastIndexOf(x.before, at + s.wrong.length);
  assert.equal(typed.slice(0, from) + x.after + typed.slice(from + x.before.length), fixed, x.slip);
}
const fixedIds = [...expected.fixes, ...expected.byHand].map((x) => x.slip);
for (const s of gold.slips.filter((x) => x.fixed)) assert.ok(fixedIds.includes(s.id), `${s.id}: no row in expected.json`);

console.log(`gold ok: ${gold.slips.length} slips, ${gold.controls.length} controls, ${proof.fixes.length} canned fixes`);
