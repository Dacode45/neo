'use strict';
// Checks the fixture book. `--stamp` first writes each found file's rev from its chapter.
const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const B = require('../../../bible.js');

const read = (name) => fs.readFileSync(path.join(__dirname, name), 'utf8');
const { chapterOrder } = JSON.parse(read('book.json'));
const gold = JSON.parse(read('gold.json'));
const expected = JSON.parse(read('expected-conflicts.json'));
const html = Object.fromEntries(chapterOrder.map((id) => [id, read(`chapters/${id}.html`)]));
const stamp = process.argv.includes('--stamp');
let quotes = 0;

const quoteOk = (chapter, quote, where) => {
  assert.ok(B.hasQuote(B.plain(html[chapter]).text, quote), `${where}: not in ${chapter}: ${quote}`);
  quotes++;
};

for (const id of chapterOrder) {
  const name = `bible/found/${id}.json`;
  const rev = B.rev(html[id]);
  if (stamp) fs.writeFileSync(path.join(__dirname, name), read(name).replace(/"rev": "[^"]*"/, `"rev": "${rev}"`));
  const found = JSON.parse(read(name));
  assert.equal(found.chapter, id);
  assert.equal(found.rev, rev, `${name}: old rev, run with --stamp`);
  for (const x of [...found.facts, ...found.rules]) quoteOk(id, x.quote, name);
}
for (const p of gold.planted) {
  quoteOk(p.a.chapter, p.a.quote, p.id);
  quoteOk(p.b.chapter, p.b.quote, p.id);
  const listed = expected.some((x) => x.aChapter === p.a.chapter && x.bChapter === p.b.chapter);
  assert.ok(!p.rules || listed, `${p.id}: no row in expected-conflicts.json`);
}
for (const c of gold.controls) quoteOk(c.chapter, c.quote, c.id);
assert.ok(chapterOrder.length >= 12 && gold.planted.length >= 16 && gold.controls.length >= 12);
console.log(`quotes ok: ${quotes} quotes, ${chapterOrder.length} chapters, ${gold.planted.length} planted, ${gold.controls.length} controls, ${expected.length} expected conflicts`);
