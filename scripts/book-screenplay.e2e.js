// End-to-end tests for a book's own screenplay: switched on for one book, it
// adds a tab there and nowhere else, keeps its words when it's switched off,
// and comes onto the shelf when its book goes. NEO runs on a throwaway
// library. Run with `npm run test:book-screenplay`.

'use strict';

const { app, BrowserWindow } = require('electron');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

// A folder of its own for each run (see words.e2e.js for why earlier runs'
// folders are the ones removed).
for (const name of fs.readdirSync(os.tmpdir())) {
  const pid = /^neo-book-screenplay-test-(\d+)-/.exec(name);
  if (!pid || +pid[1] === process.pid) continue;
  try { process.kill(+pid[1], 0); continue; } catch (err) { if (err.code === 'EPERM') continue; }
  fs.rmSync(path.join(os.tmpdir(), name), { recursive: true, force: true });
}
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), `neo-book-screenplay-test-${process.pid}-`));
app.setPath('userData', path.join(tmp, 'app'));
app.setPath('documents', tmp);
fs.mkdirSync(path.join(tmp, 'NEO Library'));
fs.writeFileSync(path.join(tmp, 'NEO Library', 'library.json'), JSON.stringify({
  authorName: '', penNames: [], firstRunDone: true, moreFeatures: true, pageTheme: 'night',
  shelves: [{ id: 'shelf-1', name: 'Works in Progress', bookIds: [] }]
}));
// run from scripts/, NEO's window would look for scripts/index.html
const loadFile = BrowserWindow.prototype.loadFile;
BrowserWindow.prototype.loadFile = function (file, opts) {
  return loadFile.call(this, path.resolve(__dirname, '..', file), opts);
};
require('../main.js');

let wc;
const js = (code) => wc.executeJavaScript(code, true);
const tick = (ms = 40) => new Promise((resolve) => setTimeout(resolve, ms));


const tests = [];
const test = (name, fn) => tests.push({ name, fn });
const idOf = (title) => js(`(async () => { for (const id of library.shelves[0].bookIds) { const m = await window.neo.readBookMeta(id); if (m.title === ${JSON.stringify(title)}) return id; } })()`);
const meta = (id) => js(`window.neo.readBookMeta(${JSON.stringify(id)})`);
const open = async (id) => { await js(`(async () => { if (book) await backToShelf(); await openBook(${JSON.stringify(id)}); })()`); await tick(200); };
const tab = () => js(`(() => { const x = document.getElementById('tab-other'); return x && x.textContent; })()`);
const turn = (id, on) => js(`(async () => { if (book) await backToShelf(); await setScreenplay(await window.neo.readBookMeta(${JSON.stringify(id)}), ${on}); })()`);
let withId;

test('switched on for one book, the tab is there and nowhere else', async () => {
  withId = await idOf('With');
  const other = await idOf('Without');
  const shelf = await js('library.shelves[0].bookIds.length');
  await turn(withId, true);
  assert.equal(await js('library.shelves[0].bookIds.length'), shelf, 'the script is not one more book on the shelf');
  await open(other);
  assert.equal(await tab(), null);
  await open(withId);
  assert.equal(await tab(), 'Screenplay');
});

test('the tab opens the script and leads back, and the words stay', async () => {
  await js('openOtherHalf()');
  await tick(300);
  assert.equal(await js('isScript()'), true);
  assert.equal(await tab(), 'Manuscript');
  await js(`(() => { const b = document.querySelector('.chapter-body'); b.innerHTML = '<p class="sp-shot sp-marked">/ the harbor</p>'; syncChapter(b, book.chapterOrder[0]); })()`);
  await js('openOtherHalf()');
  await tick(400);
  assert.equal(await js('isScript()'), false);
  assert.equal(await tab(), 'Screenplay');
  await js('openOtherHalf()');
  await tick(300);
  assert.match(await js('chapterHTML[book.chapterOrder[0]]'), /sp-marked">\/ the harbor/);
});

test('switched off, the tab goes and the script is kept for next time', async () => {
  const id = (await meta(withId)).screenplay.id;
  await turn(withId, false);
  await open(withId);
  assert.equal(await tab(), null);
  assert.ok(await meta(id));
  await turn(withId, true);
  assert.deepEqual((await meta(withId)).screenplay, { id, on: true });
});

test('when the book goes, its screenplay takes a place on the shelf', async () => {
  const id = (await meta(withId)).screenplay.id;
  await js(`(async () => { if (book) await backToShelf(); await shelveScreenplayOf(await window.neo.readBookMeta(${JSON.stringify(withId)})); await writeLibrary(library); })()`);
  assert.ok((await js('library.shelves[0].bookIds')).includes(id));
  assert.equal((await meta(id)).scriptOf, undefined);
});

/* ---------- runner ---------- */

async function main() {
  await app.whenReady();
  let failed = 0;
  try {
    let win;
    while (!(win = BrowserWindow.getAllWindows()[0])) await tick(50);
    wc = win.webContents;
    win.setBounds({ width: 1200, height: 800 });
    while (!(await js(`typeof library !== 'undefined' && !!library`).catch(() => false))) await tick(50);
    await tick(300);
    await js(`(async () => {
      document.getElementById('firstrun').hidden = true;
      await addImportedBooks([{ name: 'With', chapters: [{ title: 'One', paras: [{ text: 'Rain fell' }] }] },
        { name: 'Without', chapters: [{ title: 'One', paras: [{ text: 'Snow fell' }] }] }], library.shelves[0]);
    })()`);
    await tick(300);
    win.focus();
    for (const t of tests) {
      try {
        await t.fn();
        console.log('ok   ' + t.name);
      } catch (err) {
        failed++;
        console.log('FAIL ' + t.name + '\n     ' + String(err.message).replace(/\n/g, '\n     '));
      }
    }
    console.log(`\n${tests.length - failed} passed, ${failed} failed`);
  } catch (err) {
    failed++;
    console.error(err);
  } finally {
    app.exit(failed ? 1 : 0);
  }
}
main();
