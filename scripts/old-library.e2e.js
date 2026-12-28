// End-to-end test that books and scripts written by an earlier NEO open,
// close and save as they were: opening changes no file, and typing changes
// only the chapter typed in, by what was typed. The files are on disk before
// NEO starts, as the earlier one left them. With NEO_DUMP set, the library
// is copied there at the end, to compare two versions of NEO (see
// .github/workflows/neo-mia-tests-linux.yml). Run with `npm run test:old-library`.

'use strict';

const { app, BrowserWindow } = require('electron');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

for (const name of fs.readdirSync(os.tmpdir())) {
  const pid = /^neo-old-library-test-(\d+)-/.exec(name);
  if (!pid || +pid[1] === process.pid) continue;
  try { process.kill(+pid[1], 0); continue; } catch (err) { if (err.code === 'EPERM') continue; }
  fs.rmSync(path.join(os.tmpdir(), name), { recursive: true, force: true });
}
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), `neo-old-library-test-${process.pid}-`));
app.setPath('userData', path.join(tmp, 'app'));
app.setPath('documents', tmp);
const root = path.join(tmp, 'NEO Library');
const NOVEL = {
  c1: '<p>Rain fell on the harbor — and <i>nobody</i> came.</p><p>“Menu,” she said. “If only.”</p><p class="scene-break" style="text-align: center;">***</p><p>/ not a shot in a novel</p><p>END</p><p>label on_the_jar</p>',
  c2: '<p style="text-align: center;">A <b>bold</b> and <u>plain</u> page.</p><p>$40, he said… INT. nothing.</p><p>ANNA</p><p>She waited 5\u00a0km.</p>'
};
const SCRIPT = '<p class="sp-heading">INT. KITCHEN - NIGHT</p><p>Fog. If he runs, she follows.</p><p class="sp-shot">THE BELL</p><p class="sp-shot">close on the bell</p><p>He waits.</p><p>Menu</p><p>end</p><p>"Quoted," on a sign.</p><p>!Loud</p>'
  + '<p class="sp-character">ANNA (O.S.)</p><p class="sp-paren">(quietly)</p><p class="sp-dialogue">Three <i>nights</i>. jump back.</p><p class="sp-character">BO</p><p class="sp-dialogue">menu</p><p class="sp-transition">CUT TO:</p><p class="sp-heading">EXT. DOCK - DAY</p><p data-newpage="">$5 on the table.</p><p><br></p>';
// two people at once: a ^ on a name was only a letter before NEO showed them side by side
const TWO = '<p class="sp-character">ANNA</p><p class="sp-dialogue">Go. Take the coat, the key and the lamp, and don\'t stop on the bridge.</p><p class="sp-character">BO ^</p><p class="sp-paren">(low)</p><p class="sp-dialogue">Stay.</p><p>Rain.</p><p class="sp-character">CY^</p><p class="sp-dialogue">Why?</p>';
const when = '2026-12-01T10:00:00.000Z';
const write = (id, meta, chapters, extra = {}) => {
  const dir = path.join(root, id);
  fs.mkdirSync(path.join(dir, 'chapters'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'book.json'), JSON.stringify({ id, author: 'A. Writer', created: when, modified: when, ...meta, chapterOrder: Object.keys(chapters) }, null, 2));
  for (const [ch, html] of Object.entries(chapters)) fs.writeFileSync(path.join(dir, 'chapters', ch + '.html'), html);
  for (const [name, text] of Object.entries(extra)) fs.writeFileSync(path.join(dir, name), text);
};
write('book-novel', { title: 'Old Novel', chapterTitles: { c1: 'One', c2: 'Two' } }, NOVEL, { 'notes.html': '<p>A note.</p>', 'outline.html': '' });
write('book-script', { title: 'Old Script', format: 'screenplay' }, { c1: SCRIPT });
write('book-two', { title: 'Old Two', format: 'screenplay' }, { c1: TWO });
fs.writeFileSync(path.join(root, 'library.json'), JSON.stringify({
  authorName: 'A. Writer', penNames: [], firstRunDone: true, moreFeatures: true, pageTheme: 'night',
  shelves: [{ id: 'shelf-1', name: 'Works in Progress', bookIds: ['book-novel', 'book-script', 'book-two'] }]
}));
const file = (id, ch) => fs.readFileSync(path.join(root, id, 'chapters', ch + '.html'), 'utf8');

// run from scripts/, NEO's window would look for scripts/index.html
const loadFile = BrowserWindow.prototype.loadFile;
BrowserWindow.prototype.loadFile = function (f, opts) {
  return loadFile.call(this, path.resolve(__dirname, '..', f), opts);
};
require('../main.js');

let wc;
const js = (code) => wc.executeJavaScript(code, true);
const tick = (ms = 40) => new Promise((resolve) => setTimeout(resolve, ms));
const open = async (id) => { await js(`openBook('${id}')`); await tick(500); };
const shut = async () => { await js('backToShelf()'); await tick(400); };
// a word at the end of a line, typed as the engine does it
const type = async (chapter, line, words) => {
  await js(`(() => {
    const p = document.querySelectorAll('.chapter-body')[${chapter}].children[${line}];
    p.closest('.chapter-body').focus();
    const r = document.createRange();
    r.selectNodeContents(p);
    r.collapse(false);
    getSelection().removeAllRanges();
    getSelection().addRange(r);
  })()`);
  await wc.insertText(words);
  await tick(200);
};

const tests = [];
const test = (name, fn) => tests.push({ name, fn });

test('both are on the shelf', async () => {
  assert.deepEqual(await js(`library.shelves[0].bookIds`), ['book-novel', 'book-script', 'book-two']);
});

test('a novel opened, looked through and closed is the same on disk', async () => {
  await open('book-novel');
  assert.equal(await js(`document.querySelector('.chapter-body').children.length`), 6);
  assert.equal(await js(`document.querySelectorAll('.chapter-body [data-line], .chapter-body [data-check], #sp-checks').length`), 0);
  for (const tab of ['notes', 'outline', 'darlings', 'manuscript']) await js(`switchTab('${tab}')`);
  await shut();
  assert.equal(file('book-novel', 'c1'), NOVEL.c1);
  assert.equal(file('book-novel', 'c2'), NOVEL.c2);
});

test('a script opened and closed is the same on disk, its lines what they were', async () => {
  await open('book-script');
  assert.equal(await js(`[...document.querySelector('.chapter-body').children].map((p) => spType(p)).join(' ')`),
    'heading action shot shot action action action action action character paren dialogue character dialogue transition heading action action');
  await shut();
  assert.equal(file('book-script', 'c1'), SCRIPT);
});

test('a script with a ^ on its names is the same on disk too', async () => {
  await open('book-two');
  await js(`spRepaginate()`);
  await shut();
  assert.equal(file('book-two', 'c1'), TWO);
  await open('book-two');
  await type(0, 4, ' Please.');
  await shut();
  assert.equal(file('book-two', 'c1'), TWO.replace('Stay.', 'Stay. Please.'));
});

test('a word typed in each changes that line and nothing else', async () => {
  await open('book-novel');
  await type(1, 0, ' Then more.');
  await shut();
  assert.equal(file('book-novel', 'c1'), NOVEL.c1);
  assert.equal(file('book-novel', 'c2'), NOVEL.c2.replace(' page.</p>', ' page. Then more.</p>').replace('\u00a0', '&nbsp;'));
  await open('book-script');
  await type(0, 4, ' And waits.');
  await shut();
  assert.equal(file('book-script', 'c1'), SCRIPT.replace('He waits.', 'He waits. And waits.'));
});

/* ---------- runner ---------- */
async function main() {
  let failed = 0;
  await app.whenReady();
  try {
    let win;
    while (!(win = BrowserWindow.getAllWindows()[0])) await tick(50);
    wc = win.webContents;
    while (!(await js(`typeof library !== 'undefined' && !!library`).catch(() => false))) await tick(50);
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
    if (process.env.NEO_DUMP) fs.cpSync(root, process.env.NEO_DUMP, { recursive: true });
  } catch (err) {
    failed++;
    console.error(err);
  } finally {
    app.exit(failed ? 1 : 0);
  }
}
main();
