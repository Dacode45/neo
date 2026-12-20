// End-to-end tests for the editor's review (app/review.js) on a copy of the
// fixture book in scripts/fixtures/review: the pages in the Notes tab, the
// marks in the manuscript, and above all that an accepted fix changes its own
// letters and nothing else.
// Run with `npm run test:e2e -- review`. NEO_SHOTS=<folder> saves pictures.

'use strict';

const { app, BrowserWindow } = require('electron');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const NeoBible = require('../bible.js');

for (const name of fs.readdirSync(os.tmpdir())) {
  const pid = /^neo-review-test-(\d+)-/.exec(name);
  if (!pid || +pid[1] === process.pid) continue;
  try { process.kill(+pid[1], 0); continue; } catch (err) { if (err.code === 'EPERM') continue; }
  fs.rmSync(path.join(os.tmpdir(), name), { recursive: true, force: true });
}
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), `neo-review-test-${process.pid}-`));
app.setPath('userData', path.join(tmp, 'app'));
app.setPath('documents', tmp);
const lib = path.join(tmp, 'NEO Library');
const fixture = path.join(__dirname, 'fixtures', 'review');
const readFixture = (...p) => fs.readFileSync(path.join(fixture, ...p), 'utf8');
const expected = JSON.parse(readFixture('expected.json'));
const gold = JSON.parse(readFixture('gold.json'));
const BOOK = 'book-the-winter-post';
const PLAIN = 'book-no-review';
// the book as the fixture has it, without the two chapters that are only states of others
const copyBook = (id) => {
  fs.rmSync(path.join(lib, id), { recursive: true, force: true });
  fs.mkdirSync(path.join(lib, id, 'chapters'), { recursive: true });
  const meta = JSON.parse(readFixture('book.json'));
  for (const ch of meta.chapterOrder) fs.copyFileSync(path.join(fixture, 'chapters', ch + '.html'), path.join(lib, id, 'chapters', ch + '.html'));
  if (id === BOOK) fs.cpSync(path.join(fixture, 'review'), path.join(lib, id, 'review'), { recursive: true });
  else meta.title = 'No Review';
  fs.writeFileSync(path.join(lib, id, 'book.json'), JSON.stringify({ ...meta, id }));
};
copyBook(BOOK);
copyBook(PLAIN);
const at = (...p) => path.join(lib, BOOK, ...p);
// words that are HTML, in what the AI said of a chapter
const evil = '<img src=x onerror="window.pwned=1">';
const read = JSON.parse(readFixture('review', 'read', 'middle.json'));
read.letter += '\n' + evil;
fs.writeFileSync(at('review', 'read', 'middle.json'), JSON.stringify(read));
fs.writeFileSync(path.join(lib, 'library.json'), JSON.stringify({
  authorName: '', penNames: [], firstRunDone: true, pageTheme: 'light', features: { cards: false, notesPages: true, bible: false, review: false },
  customWords: expected.given.own, shelves: [{ id: 'shelf-1', name: 'Works in Progress', bookIds: [PLAIN, BOOK] }]
}));
// a covered window, or a locked screen, still draws
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
const loadFile = BrowserWindow.prototype.loadFile;
BrowserWindow.prototype.loadFile = function (file, opts) {
  return loadFile.call(this, path.resolve(__dirname, '..', file), opts);
};
require('../main.js');

let win;
let wc;
const errors = [];
const js = (code) => wc.executeJavaScript(code, true);
const tick = (ms = 40) => new Promise((resolve) => setTimeout(resolve, ms));
const until = async (code, what = code) => {
  const end = Date.now() + 10000;
  while (Date.now() < end) { if (typeof code === 'function' ? code() : await js(code)) return; await tick(50); }
  throw new Error('timed out waiting for ' + what);
};
const onDisk = (name) => { try { return fs.readFileSync(at('review', name), 'utf8'); } catch { return null; } };
const mine = (start) => fs.readdirSync(at('review')).filter((n) => n.startsWith(start) && !n.includes('fixt01'));
const marks = () => (mine('marks-').length ? NeoBible.parseCsv(onDisk(mine('marks-')[0])) : []);
const snapshots = (kind) => { try { return fs.readdirSync(at('snapshots')).filter((n) => n.split('-')[1] === kind).length; } catch { return 0; } };
const tab = async (name) => { await js(`document.querySelector('.tab[data-tab="${name}"]').click()`); await tick(300); };
const view = `document.getElementById('review-view')`;
const open = async (page, chapter = '') => {
  await js(`reviewOpen('${page}', '${chapter}' || reviewHere()); 0`);
  await until(`(${view}.dataset.page || '').startsWith('${page}') && !!${view}.firstChild`, page);
  await js(`reviewLoad().then(() => true)`);
};
const text = (sel = '#review-view') => js(`(document.querySelector(${JSON.stringify(sel)}) || { innerText: '' }).innerText`);
const press = async (keyCode, modifiers = []) => {
  for (const kind of ['keyDown', 'keyUp']) wc.sendInputEvent({ type: kind, keyCode, modifiers });
  await tick(150);
};
const undoKey = () => press('z', [process.platform === 'darwin' ? 'meta' : 'control']);
const chapter = (chId) => js(`document.querySelector('#chapters .chapter[data-id="${chId}"] .chapter-body').innerHTML`);
// the caret, or a selection of these words, in a chapter
const caretIn = async (chId, words = '') => {
  await js(`(() => {
    const body = document.querySelector('.chapter[data-id="${chId}"] .chapter-body');
    body.focus({ preventScroll: true });
    const r = document.createRange();
    const words = ${JSON.stringify(words)};
    const walk = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
    let n = walk.nextNode();
    while (words && n && !n.data.includes(words)) n = walk.nextNode();
    if (!n) throw new Error('not in ${chId}: ' + words);
    r.setStart(n, words ? n.data.indexOf(words) : 0);
    r.setEnd(n, words ? n.data.indexOf(words) + words.length : 0);
    getSelection().removeAllRanges();
    getSelection().addRange(r);
    currentChapterId = '${chId}';
  })()`);
  await tick(150);
};
const type = async (words) => { await wc.insertText(words); await tick(150); };
const reopen = async (id) => {
  await js(`(async () => { if (book) await backToShelf(); await openBook('${id}'); })()`);
  await until(`!!book && book.id === '${id}' && !!document.querySelector('.chapter-body')`, 'the book');
  await tick(300);
};
// the book as it first was, whatever the test before did to it
const fresh = async () => {
  await js(`(async () => { if (book) await backToShelf(); })()`);
  await tick(200);
  copyBook(BOOK);
  await reopen(BOOK);
};
const fixRow = (before, then) => js(`(() => {
  const r = [...document.querySelectorAll('#review-view .rv-fix')].find((x) => x.querySelector('.rv-old').textContent === ${JSON.stringify(before)});
  return r ? (${then})(r) : null;
})()`);
const model = (what) => js(`(() => { const m = reviewModel(); return ${what}; })()`);
// one place in the text, changed by hand: the test's own idea of a fix
const swap = (html, from, to) => {
  assert.equal(html.split(from).length, 2, 'stands once: ' + from);
  return html.replace(from, () => to);
};
// the chapter's HTML with these slips put right, worked out from gold.json alone
const corrected = (html, ids) => ids.reduce((h, id) => {
  const s = gold.slips.find((x) => x.id === id);
  // the flag's own HTML stands between two words of this one
  return id === 'S4' ? swap(h, 'thick leter<span', 'thick letter<span') : swap(h, s.wrong, s.right);
}, html);

const tests = [];
const test = (name, fn) => tests.push({ name, fn });

test('feature off and no review folder: the Notes tab is as it was', async () => {
  await reopen(PLAIN);
  await tab('notes');
  await tick(300);
  assert.equal(await js(`document.querySelectorAll('#notes-nav .review-item').length`), 0);
  await js(`openNotesPage('review:proof')`);
  assert.equal(await js('notesPage'), 'book', 'and its pages can’t be opened');
  assert.equal(fs.existsSync(path.join(lib, PLAIN, 'review')), false);
  await tab('manuscript');
});

test('a book with a review folder shows the block with the feature off', async () => {
  await reopen(BOOK);
  assert.equal(await js('reviewWork.on || !!CSS.highlights.get("neo-review")'), false, 'no marks when a book opens');
  await tab('notes');
  await until(`document.querySelectorAll('#notes-nav .review-item').length === 4`, 'the block');
  assert.deepEqual(await js(`[...document.querySelectorAll('#notes-nav .review-item .n-label')].map((x) => x.textContent)`),
    ['Review', 'Proofread', 'Craft sheet', 'For my editor']);
  await until(`document.querySelector('#notes-nav .review-item[data-page="review:proof"] .n-words').textContent === '25'`, 'the waiting fixes');
  assert.equal(await js(`document.querySelector('#notes-nav .notes-book .n-label').textContent`), 'The Book', 'the notes pages follow');
});

test('the review page: letter, passes, what to keep, where it stands', async () => {
  await open('review:chapter:middle');
  assert.equal(await js(`document.getElementById('aux-title').textContent`), 'Review');
  assert.equal(await js(`document.getElementById('aux-editor').hidden && !${view}.hidden`), true);
  assert.match(await text('.sb-coverage'), /^Read on 20 December at 505 words\. It hasn’t changed since\.$|^Read on December 20 at 505 words\. It hasn’t changed since\.$/);
  assert.match(await text('.rv-letter'), /^The talk in this chapter is dry and quick/);
  const passes = await js(`[...document.querySelectorAll('.rv-pass')].map((p) => [p.dataset.key, p.open, p.className.split('rv-').pop()])`);
  assert.deepEqual(passes, [['p-want', true, 'open'], ['p-place', false, 'open'], ['p-feeling', false, 'ruled']]);
  const want = await text('.rv-pass');
  for (const words of ['Give each person a want', 'A scene moves when one person wants something now', 'What is it, and what would it cost her?', 'You did this here', 'I’d have charged more', 'On a scratch page']) assert.ok(want.includes(words), words);
  assert.equal(await js(`document.querySelector('#notes-nav .current').dataset.page`), 'review:chapter:middle');
  assert.match(await text('.rv-grades'), /Opening\s+C\s+A place and people[\s\S]*Clarity\s+C-\s+C- to C/);
  assert.match(await text(), /Not judged[\s\S]*Whether Highgarth/);
  // every grade the fixture names, and no one number for the chapter
  assert.equal(await js(`document.querySelectorAll('.rv-grades b').length`), 5);
});

test('HTML in a read file shows as text', async () => {
  assert.ok((await text('.rv-letter')).includes(evil));
  assert.equal(await js(`document.querySelectorAll('#review-view img').length`), 0);
  assert.equal(await js('window.pwned'), undefined);
});

test('Work on this marks the pass’s passages, and the saved chapter has no trace of it', async () => {
  const before = await chapter('middle');
  await js(`document.querySelector('.rv-pass .rv-work').click()`);
  await until(`currentTab === 'manuscript' && !!CSS.highlights.get('neo-review')`);
  assert.equal(await js(`CSS.highlights.get('neo-review').size`), 4);
  assert.equal(await js(`getSelection().toString()`), 'They can do what they like. It’s their route', 'the first in the chapter');
  assert.match(await text('#review-side'), /Give each person a want[\s\S]*Is he tired, afraid, or hiding something\?/);
  assert.equal(await chapter('middle'), before);
  await js('flushAllSaves()');
  await tick(300);
  assert.equal(fs.readFileSync(at('chapters', 'middle.html'), 'utf8'), readFixture('chapters', 'middle.html'));
});

test('typing elsewhere changes nothing beside the page; the caret in the next passage does', async () => {
  const side = () => js(`document.getElementById('review-side').innerHTML`);
  const before = await side();
  await js(`window.loads = 0; window.load0 = NeoReview.build; NeoReview.build = (...a) => { window.loads++; return load0(...a); }; 0`);
  await caretIn('middle', '“We could,” said Wenna.');
  await js('getSelection().collapseToEnd()');
  await type(' She did not.');
  await tick(900);
  assert.equal(await side(), before);
  assert.equal(await js('loads'), 0, 'and no work was done');
  await caretIn('middle', 'It might not do any good');
  await until(`/Two people agree to do nothing/.test(document.getElementById('review-side').textContent)`, 'the next note');
  await js(`document.querySelector('#review-side .rv-next').click()`);
  await until(`/first want in the chapter/.test(document.getElementById('review-side').textContent)`, 'Next');
});

test('a rewritten passage loses its mark after a pause; the page shows it as rewritten', async () => {
  await caretIn('middle', 'It might not do any good');
  await type('It might not do us a bit of good, and you know it');
  assert.equal(await js(`CSS.highlights.get('neo-review').size`), 4, 'not while the writer types');
  await until(`CSS.highlights.get('neo-review').size === 3`, 'the mark gone');
  await open('review:chapter:middle');
  const note = await js(`document.querySelector('.rv-note[data-key="n-want-3"]').innerText`);
  assert.match(note, /Rewritten[\s\S]*It was\s+“It might not do any good\.”[\s\S]*It is now\s+“It might not do us a bit of good, and you know it\.”/);
  assert.match(await text('.sb-coverage'), /You changed \d+ words since\./);
});

test('Done folds the pass and opens the next; the row holds after the book is opened again', async () => {
  await js(`document.querySelector('.rv-pass[data-key="p-want"] .rv-done').click()`);
  await until(`document.querySelector('.rv-pass[data-key="p-place"]').open && !document.querySelector('.rv-pass[data-key="p-want"]').open`, 'the next pass');
  assert.equal(marks().length, 1);
  assert.deepEqual([marks()[0].key, marks()[0].kind, marks()[0].verdict], ['p-want', 'pass', 'done']);
  assert.match(mine('marks-')[0], /^marks-[a-z0-9]{6}\.csv$/);
  await reopen(BOOK);
  await open('review:chapter:middle');
  assert.equal(await js(`document.querySelector('.rv-pass[data-key="p-want"]').className.includes('rv-done')`), true);
});

test('Not for this book, for the whole book, adds a line to the writer’s own rules', async () => {
  await js(`document.querySelector('.rv-pass[data-key="p-place"] .rv-not').click()`);
  await js(`(() => { const f = document.querySelector('#review-view .sb-form'); f.querySelector('select').value = 'disagree'; f.querySelector('input:not([type=checkbox])').value = 'The room is meant to blur.'; f.querySelector('[type=checkbox]').checked = true; f.requestSubmit(); })()`);
  await until(() => /Keep track of hands and feet/.test(onDisk('brief.md')), 'the rule');
  const brief = onDisk('brief.md');
  assert.ok(brief.startsWith(readFixture('review', 'brief.md').trimEnd()), 'what she wrote is as it was');
  assert.match(brief.slice(brief.indexOf('## Standing rules')), /\n- Leave this alone: Keep track of hands and feet\. The room is meant to blur\.\n$/);
  await until(`document.querySelector('.rv-pass[data-key="p-place"]').className.includes('rv-ruled')`, 'the pass set aside');
  const row = marks()[1];
  assert.deepEqual([row.key, row.verdict, row.scope, row.reason_kind, row.reason], ['p-place', 'not', 'book', 'disagree', 'The room is meant to blur.']);
  assert.equal(row.quote.split('|').length, 3);
  // and the page for my editor shows it, and saves what is typed there
  await open('review:brief');
  assert.match(await text('.rv-brief'), /Leave this alone: Keep track of hands and feet/);
  await js(`(() => { const f = document.querySelector('.rv-brief'); f.focus(); getSelection().selectAllChildren(f); getSelection().collapseToEnd(); })()`);
  await type(' Thank you.');
  await js(`document.activeElement.blur()`);
  await until(() => /blur\. Thank you\.\n$/.test(onDisk('brief.md')), 'the brief saved');
});

test('the proofread page groups the fixes as the design says, and By hand has no Fix', async () => {
  await fresh();
  await open('review:proof', 'proof');
  const groups = await js(`Object.fromEntries([...document.querySelectorAll('#review-view .sb-section')].map((s) => [s.querySelector('h3, summary').firstChild.textContent, [...s.querySelectorAll('.rv-row')].map((r) => [(r.querySelector('.rv-old') || {}).textContent || '', (r.querySelector('.rv-new') || {}).textContent || '', [...r.querySelectorAll('button')].map((b) => b.textContent)])]))`);
  const want = (group) => expected.fixes.filter((f) => f.group === group && f.source === 'ai').map((f) => f.before + '|' + f.after).sort();
  const got = (title) => groups[title].map((r) => r[0] + '|' + r[1]).sort();
  assert.deepEqual(got('Sure'), want('sure'));
  assert.deepEqual(got('Your call'), want('call'));
  for (const row of want('check')) assert.ok(got('Check each').includes(row), row);
  assert.equal(groups['Check each'].length, expected.fixes.filter((f) => f.group === 'check').length);
  assert.equal(groups['By hand'].length, expected.byHand.length);
  for (const r of groups['By hand']) assert.deepEqual(r[2], ['Go to ↗', 'Done']);
  assert.equal(await js(`document.querySelector('#review-view .rv-all').textContent`), 'Fix these 6');
  assert.match(await text('.rv-skipped'), /^2 fixes no longer fit, because the sentence changed\.$/);
  assert.doesNotMatch(await text(), /tarrel →|barrel/);
  // a whole sentence for a whole sentence is never a fix
  assert.ok((await js(`[...document.querySelectorAll('.rv-hand mark')].map((m) => m.textContent)`)).some((q) => q.startsWith('He was not a dog who helped')));
  assert.equal(await fixRow('He was not a dog who helped', '() => true'), null);
});

test('EVERY fix applied: the chapter’s HTML differs by the accepted fixes alone, and undo leaves no difference', async () => {
  const all = ['proof', 'strong', 'middle', 'weak'];
  const before = {};
  for (const c of all) before[c] = await chapter(c);
  // (the opening paragraph carries data-first on the page, for its drop cap, and not in the file)
  const file = (html) => html.replace(' data-first=""', '');
  const original = readFixture('chapters', 'proof.html').replace(/\r\n/g, '\n');
  assert.equal(file(before.proof), original, 'the page is the file');
  const taken = expected.fixes.filter((f) => f.apply !== 'by hand').map((f) => f.slip);
  const res = await js(`reviewApply(reviewModel().fixes).then((r) => ({ fixed: r.fixed, skipped: r.skipped.map((s) => [s.fix.before, s.why]) }))`);
  assert.deepEqual(res, { fixed: 24, skipped: [['Marigold”, said', 'format']] });
  const after = await chapter('proof');
  const right = corrected(before.proof, taken);
  assert.equal(after, right);
  for (const c of ['strong', 'middle', 'weak']) assert.equal(await chapter(c), before[c], c);
  assert.equal(await js('chapterHTML.proof'), file(after), 'what will be saved is what is on the page');
  await js('flushAllSaves()');
  await until(() => fs.readFileSync(at('chapters', 'proof.html'), 'utf8') === corrected(original, taken), 'the saved chapter');
  console.log(`     ${taken.length} fixes applied to ${before.proof.length} characters of HTML: equal to the original with only those ${taken.length} slips put right`);
  assert.equal(snapshots('p'), 1);
  await js('document.activeElement && document.activeElement.blur()');
  await undoKey();
  for (const c of all) assert.equal(await chapter(c), before[c], c + ' after undo');
  assert.equal(await js('chapterHTML.proof'), original);
  await js('flushAllSaves()');
  await until(() => fs.readFileSync(at('chapters', 'proof.html'), 'utf8') === original, 'the saved chapter after undo');
  await reopen(BOOK);
  for (const c of all) assert.equal(await chapter(c), before[c], c + ' opened again');
  console.log('     after undo: no difference, on the page, in the file, and after the book is opened again');
});

test('Fix changes one row’s letters and nothing else; ⌘Z puts them back', async () => {
  await open('review:proof', 'proof');
  const before = await chapter('proof');
  const held = snapshots('p');
  await fixRow('Companys', `(r) => r.querySelector('.rv-take').click()`);
  await until(`document.querySelector('.chapter[data-id="proof"] .chapter-body').textContent.includes('Company’s crow')`, 'the fix');
  assert.equal(await chapter('proof'), corrected(before, ['S5']));
  assert.match(await text('#hint'), /^Fixed\. .*Z puts it back\.$/);
  assert.equal(snapshots('p'), held, 'one fix takes no snapshot');
  await until(`![...document.querySelectorAll('.rv-old')].some((x) => x.textContent === 'Companys')`, 'the row gone');
  await js('document.activeElement && document.activeElement.blur()');
  await undoKey();
  assert.equal(await chapter('proof'), before);
  await until(`[...document.querySelectorAll('.rv-old')].some((x) => x.textContent === 'Companys')`, 'the row back');
});

test('⌘Z with the caret in the chapter takes the fix back too', async () => {
  const before = await chapter('proof');
  await js(`reviewApply([reviewModel().fixes.find((f) => f.before === 'egde')]).then(() => 0)`);
  assert.equal(await chapter('proof'), corrected(before, ['S32']));
  await tab('manuscript');
  await caretIn('proof', 'Old ice talked');
  await undoKey();
  assert.equal(await chapter('proof'), before);
});

test('Enter on a row takes its fix, and the focus goes to the next row', async () => {
  await open('review:proof', 'proof');
  win.focus();
  await js(`document.querySelector('#review-view .rv-fix').focus({ focusVisible: true })`);
  const [first, second] = await js(`[...document.querySelectorAll('#review-view .rv-fix')].slice(0, 2).map((r) => r.dataset.key)`);
  const before = await chapter('proof');
  await press('Enter');
  await until(`![...document.querySelectorAll('.rv-fix')].some((r) => r.dataset.key === '${first}')`, 'the fix');
  await until(`document.activeElement.dataset.key === '${second}'`, 'the next row');
  await js('document.activeElement.blur()');
  await undoKey();
  assert.equal(await chapter('proof'), before);
});

test('Fix these N: the Sure group in one step, one snapshot, one undo', async () => {
  await open('review:proof', 'proof');
  // words no snapshot holds yet, so that a new one is due
  await tab('manuscript');
  await caretIn('weak');
  await type('It snowed. ');
  await open('review:proof', 'proof');
  const before = await chapter('proof');
  const held = snapshots('p');
  await js(`document.querySelector('#review-view .rv-all').click()`);
  await until(`!document.querySelector('#review-view .rv-all')`, 'the group');
  const sure = expected.fixes.filter((f) => f.group === 'sure').map((f) => f.slip);
  assert.equal(await chapter('proof'), corrected(before, sure));
  assert.match(await text('#hint'), /^6 fixed in .*A snapshot holds the chapter as it was\.$/);
  assert.equal(snapshots('p'), held + 1);
  await js('document.activeElement && document.activeElement.blur()');
  await undoKey();
  assert.equal(await chapter('proof'), before);
  await tab('darlings');
  await until(`/Before proofreading/.test(document.getElementById('side-pane').textContent)`, 'the snapshot’s name');
});

test('a slip inside italics is fixed and the italics stay; one that crosses them is left alone', async () => {
  await open('review:proof', 'proof');
  const before = await chapter('proof');
  await fixRow('recieve', `(r) => r.querySelector('.rv-take').click()`);
  await until(`document.querySelector('.chapter[data-id="proof"] em').textContent.includes('did not receive your')`, 'the fix');
  assert.equal(await chapter('proof'), corrected(before, ['S7']));
  const now = await chapter('proof');
  await fixRow('Marigold”, said', `(r) => r.querySelector('.rv-take').click()`);
  await until(`[...document.querySelectorAll('.rv-said')].some((x) => /Do this one by hand/.test(x.textContent))`, 'the reason');
  assert.equal(await chapter('proof'), now);
  assert.equal(await js(`document.querySelectorAll('.chapter[data-id="proof"] .ph-mark').length`), 1, 'the flag is there');
  await js('structuralUndo()');
  assert.equal(await chapter('proof'), before);
});

test('a sentence changed by hand since the page was drawn: nothing changes, and the row says so', async () => {
  await open('review:proof', 'proof');
  // the page still shows the fix while the sentence goes
  await js(`(() => {
    const body = document.querySelector('.chapter[data-id="proof"] .chapter-body');
    const walk = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
    let n; while ((n = walk.nextNode()) && !n.data.includes('explaned')) { /* look on */ }
    n.data = n.data.replace('explaned', 'showed');
    syncChapter(body, 'proof');
  })()`);
  const before = await chapter('proof');
  await fixRow('explaned', `(r) => r.querySelector('.rv-take').click()`);
  await until(`[...document.querySelectorAll('.rv-said')].some((x) => /The sentence changed/.test(x.textContent))`, 'the reason');
  assert.equal(await chapter('proof'), before);
  assert.equal(await fixRow('explaned', `(r) => !r.querySelector('.rv-take')`), true);
  await fresh();
});

test('Keep mine on a misspelling is for the whole book: both rows go, one mark is saved', async () => {
  await open('review:proof', 'proof');
  assert.equal(await js(`[...document.querySelectorAll('.rv-old')].filter((x) => x.textContent === 'becuase').length`), 2);
  await fixRow('becuase', `(r) => r.querySelector('.rv-keep').click()`);
  await until(`![...document.querySelectorAll('.rv-old')].some((x) => x.textContent === 'becuase')`, 'both rows gone');
  assert.deepEqual(marks().map((m) => [m.key, m.kind, m.verdict, m.scope]), [['w:becuase', 'fix', 'keep', 'book']]);
  // and a page that was drawn before the ruling can't fix the word any more
  const r = await js(`reviewApply([{ id: 'x-old', chapter: 'proof', at: 0, before: 'becuase', after: 'because', pre: 'She got up at five, ', post: ' the stove needed an hour', kind: 'misspelling', group: 'sure', why: '' }]).then((x) => [x.fixed, x.skipped[0].why])`);
  assert.deepEqual(r, [0, 'refused']);
  await js(`[...document.querySelectorAll('details')].find((d) => /Kept as you wrote them/.test(d.textContent)).querySelector('.rv-row:has(p) button').click()`);
  await tick(300);
});

test('reviewApply trusts nothing it is handed: a rewrite, a name, a box line, a swapped result', async () => {
  const before = {};
  for (const c of ['proof', 'middle']) before[c] = await chapter(c);
  const one = (f) => js(`reviewApply([${JSON.stringify({ id: 'x', pre: '', post: '', at: 0, why: '', kind: 'misspelling', group: 'sure', ...f })}]).then((r) => [r.fixed, r.skipped[0].why])`);
  const fix = await model(`m.fixes.find((f) => f.before === 'egde')`);
  for (const bad of [
    { ...fix, after: 'ledge' },                                            // not what the guard gives back
    { ...fix, group: 'check' },                                            // a group the page did not show
    { chapter: 'proof', before: 'He was not a dog who helped', after: 'He was never a helpful dog' },
    { chapter: 'middle', before: 'Corm read', after: 'Corn read' },
    { chapter: 'middle', before: 'Highgarth', after: '<b>Highgarth</b>' },
    { chapter: 'no-such-chapter', before: 'a', after: 'b' }
  ]) assert.equal((await one(bad))[0], 0, JSON.stringify(bad));
  for (const c of ['proof', 'middle']) assert.equal(await chapter(c), before[c]);
});

test('the writer types while the snapshot is taken: every fix still lands on its own word', async () => {
  await fresh();
  await open('review:proof', 'proof');
  const before = await chapter('proof');
  await js(`window.hold = new Promise((go) => { window.letGo = go; }); window.take0 = takeSnapshot; window.held = false;
    takeSnapshot = async (k) => { const r = await take0(k); if (k === 'p') { window.held = true; await hold; } return r; };
    document.querySelector('#review-view .rv-all').click(); 0`);
  await until('held', 'the snapshot');
  await tab('manuscript');
  // before a fix in its own paragraph, and a word beside another
  await caretIn('proof', 'She got up at five, ');
  await js('getSelection().collapseToStart()');
  await type('It was dark. ');
  await caretIn('proof', 'explaned');
  await js('getSelection().collapseToStart()');
  await type('never ');
  await js(`letGo(); takeSnapshot = take0; 0`);
  await until(`document.querySelector('.chapter[data-id="proof"] .chapter-body').textContent.includes('never explained')`, 'the fixes');
  const typed = swap(swap(before, '<p>She got up at five, ', '<p>It was dark. She got up at five, '), 'explaned', 'never explaned');
  const sure = expected.fixes.filter((f) => f.group === 'sure' && f.slip !== 'S19').map((f) => f.slip);
  assert.equal(await chapter('proof'), swap(corrected(typed, sure), 'never explaned', 'never explained'));
  // the fixes go back, the typing stays
  await js('structuralUndo()');
  assert.equal(await chapter('proof'), typed);
});

test('a snapshot that can’t be taken: nothing is changed', async () => {
  await fresh();
  await open('review:proof', 'proof');
  const before = await chapter('proof');
  await js(`takeSnapshot = async () => { throw new Error('disk full'); }; document.querySelector('#review-view .rv-all').click(); 0`);
  await until(`/nothing was changed/.test(document.getElementById('hint').textContent)`, 'the toast');
  await js('takeSnapshot = take0; 0');
  assert.equal(await chapter('proof'), before);
});

test('a box line, a footnote and a hidden character: words there are not touched', async () => {
  const html = '<p>He bent\u200bthe rod.</p><p>[She will recieve 3 XP]</p><p class="litrpg">She will recieve 4 XP</p><p>It was a leter\u00adbox day, she said teh\u2060m all.</p>';
  await js(`(() => { const b = document.querySelector('.chapter[data-id="weak"] .chapter-body'); b.innerHTML = ${JSON.stringify(html)}; syncChapter(b, 'weak'); })()`);
  const before = await chapter('weak');
  for (const [word, right, pre, post] of [['recieve', 'receive', '[She will ', ' 3 XP]'], ['recieve', 'receive', 'She will ', ' 4 XP'], ['leterbox', 'letterbox', 'It was a ', ' day'], ['tehm', 'them', 'she said ', ' all.']]) {
    const r = await js(`reviewApply([${JSON.stringify({ id: 'x', chapter: 'weak', at: 0, before: word, after: right, pre, post, kind: 'misspelling', group: 'sure', why: '' })}]).then((x) => x.fixed)`);
    const now = await chapter('weak');
    if (r) {
      // only letters beside the hidden character may have changed, and it is still there
      assert.equal((now.match(/[\u200b\u00ad\u2060]/g) || []).length, 3);
      await js('structuralUndo()');
    } else assert.equal(now, before, word);
    if (word === 'recieve') assert.equal(r, 0, 'a box line');
  }
  assert.equal(await chapter('weak'), before);
  await fresh();
});

test('Ask for a Review writes this device’s ask file, and the page says that it waits', async () => {
  await tab('manuscript');
  await caretIn('weak');
  wc.send('menu', { type: 'review-ask', kind: 'review' });
  await until(() => mine('ask-').length === 1, 'the ask file');
  assert.match(mine('ask-')[0], /^ask-[a-z0-9]{6}\.json$/);
  const ask = JSON.parse(onDisk(mine('ask-')[0]));
  assert.deepEqual([ask.v, ask.asks.length, ask.asks[0].chapter, ask.asks[0].kind, ask.asks[0].pass], [1, 1, 'weak', 'review', '']);
  await until(`notesPage === 'review:chapter:weak' && /^Asked /.test((document.querySelector('.sb-coverage') || {}).textContent || '')`, 'the page');
  assert.match(await text('.sb-coverage'), /^Asked .+\. Your PC reads this chapter when the script runs\. The script has not run on this book\.$/);
  // a proofread beside it, and the same ask again: no second row
  await tab('manuscript');
  await caretIn('weak');
  wc.send('menu', { type: 'review-ask', kind: 'proof' });
  await until(() => JSON.parse(onDisk(mine('ask-')[0])).asks.length === 2, 'the second ask');
  await js(`reviewAsk('proof', 'weak').then(() => 0)`);
  assert.equal(JSON.parse(onDisk(mine('ask-')[0])).asks.length, 2);
});

test('a revision that reaches every note of a pass: the second read is offered and asked for', async () => {
  await js(`(() => { const b = document.querySelector('.chapter[data-id="middle"] .chapter-body'); b.innerHTML = ${JSON.stringify(readFixture('chapters', 'middle-2.html').trim())}; syncChapter(b, 'middle'); })()`);
  await open('review:chapter:middle');
  for (const p of expected.passesAfterRevision.filter((x) => x.notes)) {
    const states = await model(`Object.fromEntries(m.chapters.middle.passes.find((p) => p.id === '${p.id}').notes.map((n) => [n.id, n.state]))`);
    assert.deepEqual(states, p.notes);
  }
  assert.equal(await js(`!!document.querySelector('.rv-pass[data-key="p-want"] .rv-second-ask')`), false);
  await js(`document.querySelector('.rv-pass[data-key="p-place"] .rv-second-ask').click()`);
  await until(() => JSON.parse(onDisk(mine('ask-')[0])).asks.some((a) => a.kind === 'second' && a.pass === 'p-place'), 'the ask');
  await until(`/You asked for a second read/.test(document.querySelector('.rv-pass[data-key="p-place"]').textContent)`, 'the page');
});

test('the craft sheet counts habits by chapter, and a count rises with the words', async () => {
  await open('review:craft');
  assert.match(await text(), /Keep doing[\s\S]*Voice[\s\S]*I’d have charged more[\s\S]*Watch/);
  const n = () => model(`m.habits.find((h) => h.id === 'hfelt01').counts.weak.n`);
  assert.equal(await n(), expected.habitCounts[0].n.weak);
  const shown = () => js(`document.querySelector('.rv-habit[data-key="hfelt01"] .rv-counts').textContent`);
  const was = await shown();
  await tab('manuscript');
  await caretIn('weak');
  await type('She felt a feeling. ');
  await open('review:craft');
  assert.equal(await n(), expected.habitCounts[0].n.weak + 2);
  assert.notEqual(await shown(), was);
  // one of the writer's own, then deleted: its words go to Darlings
  await js(`document.querySelector('#review-view .sb-add').click()`);
  await js(`(() => { const f = document.querySelector('#review-view .sb-form'); f.querySelector('input').value = 'just, Only'; f.requestSubmit(); })()`);
  const habits = () => NeoBible.parseCsv(onDisk('habits.csv'));
  await until(() => habits().length === 3, 'the habit');
  assert.deepEqual([habits()[2].label, habits()[2].words], ['just', 'just|only']);
  await until(`document.querySelectorAll('.rv-habit .rv-delete').length === 3`, 'its card');
  await js(`document.querySelector('.rv-habit[data-key="' + ${JSON.stringify(habits()[2].id)} + '"] .rv-delete').click()`);
  await until(() => habits().length === 2, 'it gone');
  assert.match(await js('darlings[0].text'), /just, only/);
});

test('Copy to this chapter’s notes adds the exercise to the notes page', async () => {
  await open('review:chapter:middle');
  await js(`[...document.querySelectorAll('.rv-pass[data-key="p-want"] .rv-try button')][0].click()`);
  await until(`notesPage === 'middle' && /On a scratch page/.test(document.getElementById('aux-editor').textContent)`, 'the notes page');
});

test('no page of the review leaves a notes file, and no export holds a word of it', async () => {
  for (const page of ['review:proof', 'review:craft', 'review:brief']) await open(page);
  for (const name of ['darlings', 'outline']) { await tab(name); assert.equal(await js(`${view}.hidden`), true, name); }
  await tab('manuscript');
  assert.deepEqual(fs.readdirSync(at()).filter((n) => /^notes.*review/.test(n)), []);
  const out = await js(`(() => { const d = bookExportData(); return buildMd(d) + buildTxt(d) + buildHtml(d); })()`);
  assert.ok(out.includes('The lake had been talking'));
  for (const words of ['Give each person a want', 'The talk in this chapter is dry', 'Standing rules', 'On a scratch page']) assert.ok(!out.includes(words), words);
});

test('nothing threw while these ran', async () => {
  assert.deepEqual(errors, []);
});

/* ---------- pictures (NEO_SHOTS) ---------- */

async function shots(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const shot = async (name) => {
    await js(`document.getElementById('hint').hidden = true`);
    await tick(350);
    fs.writeFileSync(path.join(dir, name + '.png'), (await wc.capturePage()).toPNG());
  };
  const read1 = JSON.parse(readFixture('review', 'read', 'middle.json'));
  await fresh();
  fs.writeFileSync(at('review', 'read', 'middle.json'), JSON.stringify(read1));
  win.setSize(1360, 900);
  await js(`pinPane('nav', true); pinPane('side', true)`);
  for (const theme of ['light', 'night']) {
    await js(`(async () => { library.pageTheme = '${theme}'; applyLook(); })()`);
    for (const [page, name, chId] of [['review:chapter:middle', 'review', 'middle'], ['review:proof', 'proofread', 'proof'], ['review:craft', 'craft', 'middle'], ['review:brief', 'brief', 'middle']]) {
      await open(page, chId);
      await js(`document.getElementById('paper-scroll').scrollTop = 0`);
      await shot(`${name}-${theme}`);
      if (name === 'proofread') {
        wc.sendInputEvent({ type: 'mouseMove', x: 600, y: 470 }); // a row under the pointer shows its buttons
        await shot(`proofread-hover-${theme}`);
        wc.sendInputEvent({ type: 'mouseMove', x: 1040, y: 20 });
      }
      if (name === 'brief') continue;
      await js(`document.getElementById('paper-scroll').scrollTop = ${name === 'review' ? 800 : 1e6}`);
      await shot(`${name}-more-${theme}`);
      if (name !== 'review') continue;
      await js(`document.getElementById('paper-scroll').scrollTop = 1e6`);
      await shot(`${name}-end-${theme}`);
    }
    await tab('manuscript');
    await js(`reviewWorkOn('middle', 'p-want'); 0`);
    await tick(600);
    await js('getSelection().collapseToEnd()');
    await shot(`marks-${theme}`);
    await js('reviewMarksOff()');
  }
}

/* ---------- runner ---------- */

async function main() {
  await app.whenReady();
  let failed = 0;
  try {
    while (!(win = BrowserWindow.getAllWindows()[0])) await tick(50);
    wc = win.webContents;
    wc.on('console-message', (e) => { if (/Uncaught|is not defined|before initialization/.test(String(e.message))) errors.push(String(e.message)); });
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
    if (process.env.NEO_SHOTS) await shots(process.env.NEO_SHOTS);
  } catch (err) {
    failed++;
    console.error(err);
  } finally {
    app.exit(failed ? 1 : 0);
  }
}
main();
