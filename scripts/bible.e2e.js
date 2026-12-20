// End-to-end tests for the Story Bible (app/bible.js) on a copy of the fixture
// book in scripts/fixtures/bible: its pages in the Notes tab, the conflicts,
// what the writer decides, and the block beside the chapter.
// Run with `npm run test:e2e -- bible`. NEO_SHOTS=<folder> saves pictures.

'use strict';

const { app, BrowserWindow } = require('electron');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const NeoBible = require('../bible.js');

for (const name of fs.readdirSync(os.tmpdir())) {
  const pid = /^neo-bible-test-(\d+)-/.exec(name);
  if (!pid || +pid[1] === process.pid) continue;
  try { process.kill(+pid[1], 0); continue; } catch (err) { if (err.code === 'EPERM') continue; }
  fs.rmSync(path.join(os.tmpdir(), name), { recursive: true, force: true });
}
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), `neo-bible-test-${process.pid}-`));
app.setPath('userData', path.join(tmp, 'app'));
app.setPath('documents', tmp);
const lib = path.join(tmp, 'NEO Library');
const fixture = path.join(__dirname, 'fixtures', 'bible');
const BOOK = 'book-the-gannet-road';
const PLAIN = 'book-no-bible';
fs.cpSync(fixture, path.join(lib, BOOK), { recursive: true });
fs.cpSync(fixture, path.join(lib, PLAIN), { recursive: true });
fs.rmSync(path.join(lib, PLAIN, 'bible'), { recursive: true });
const meta = JSON.parse(fs.readFileSync(path.join(fixture, 'book.json'), 'utf8'));
fs.writeFileSync(path.join(lib, PLAIN, 'book.json'), JSON.stringify({ ...meta, id: PLAIN, title: 'No Bible' }));
const at = (...p) => path.join(lib, BOOK, ...p);
// a chapter nobody read yet, and a value that is HTML
fs.rmSync(at('bible', 'found', 'ch-04.json'));
const found = JSON.parse(fs.readFileSync(at('bible', 'found', 'ch-03.json'), 'utf8'));
found.facts.push({ ...found.facts.find((f) => f.subject === 'Nessa Corrow'), key: 'motto', value: '<img src=x onerror="window.pwned=1">', vtype: 'text', mode: 'state' });
fs.writeFileSync(at('bible', 'found', 'ch-03.json'), JSON.stringify(found));
fs.writeFileSync(path.join(lib, 'library.json'), JSON.stringify({
  authorName: '', penNames: [], firstRunDone: true, pageTheme: 'light', features: { cards: true, notesPages: true, bible: false },
  shelves: [{ id: 'shelf-1', name: 'Works in Progress', bookIds: [PLAIN, BOOK] }]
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
const js = (code) => wc.executeJavaScript(code, true);
const tick = (ms = 40) => new Promise((resolve) => setTimeout(resolve, ms));
const until = async (code, what = code) => {
  const end = Date.now() + 10000;
  while (Date.now() < end) { if (typeof code === 'function' ? code() : await js(code)) return; await tick(50); }
  throw new Error('timed out waiting for ' + what);
};
const onDisk = (name) => { try { return fs.readFileSync(at('bible', name), 'utf8'); } catch { return null; } };
const rows = (name) => NeoBible.parseCsv(onDisk(name) || '');
const mine = (start) => fs.readdirSync(at('bible')).filter((n) => n.startsWith(start));
const tab = async (name) => { await js(`document.querySelector('.tab[data-tab="${name}"]').click()`); await tick(300); };
const open = async (page) => {
  await js(`bibleOpen('${page}')`);
  await until(`document.getElementById('bible-view').dataset.page === '${page}' && !!document.getElementById('bible-view').firstChild`, page);
  await js(`bibleLoad().then(() => true)`);
};
const text = (sel) => js(`(document.querySelector(${JSON.stringify(sel)}) || { innerText: '' }).innerText`);
const card = (words, then) => js(`(() => {
  const c = [...document.querySelectorAll('#bible-view .sb-card')].find((x) => ${JSON.stringify(words)}.every((w) => x.textContent.includes(w)));
  return c ? (${then})(c) : null;
})()`);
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
const field = async (sel, value) => {
  await js(`(() => { const f = document.querySelector('${sel}'); f.focus(); getSelection().selectAllChildren(f); })()`);
  await type(value);
  await js(`document.activeElement.blur()`);
};

const tests = [];
const test = (name, fn) => tests.push({ name, fn });

test('feature off and no bible folder: the Notes tab is as it was', async () => {
  await reopen(PLAIN);
  await tab('notes');
  await tick(300);
  assert.equal(await js(`document.querySelectorAll('#notes-nav .bible-item').length`), 0);
  assert.doesNotMatch(await js(`document.getElementById('notes-nav').textContent`), /Story Bible/);
  await js(`openNotesPage('bible:conflicts')`);
  assert.equal(await js('notesPage'), 'book', 'and its pages can’t be opened');
  await tab('manuscript');
  assert.equal(await js(`(document.getElementById('side-bible') || {}).textContent || ''`), '');
});

test('a book with a bible folder shows the block with the feature off', async () => {
  await reopen(BOOK);
  await tab('notes');
  await until(`document.querySelectorAll('#notes-nav .bible-item').length === 6`, 'the block');
  assert.deepEqual(await js(`[...document.querySelectorAll('#notes-nav .bible-item .n-label')].map((x) => x.textContent)`),
    ['Conflicts', 'Characters', 'Places', 'Skills', 'Terms', 'World rules']);
  assert.equal(await js(`document.querySelector('#notes-nav .notes-book .n-label').textContent`), 'The Book', 'the notes pages follow');
});

test('the Conflicts page lists the fixture’s conflicts, and names the chapter nobody read', async () => {
  await js(`document.querySelector('#notes-nav .bible-item').click()`);
  await until(`document.querySelectorAll('#bible-view .sb-card').length > 0`);
  assert.equal(await js(`document.getElementById('aux-editor').hidden && !document.getElementById('bible-view').hidden`), true);
  const shown = await js(`[...document.querySelectorAll('#bible-view .sb-certain, #bible-view .sb-possible')].map((c) => c.dataset.key)`);
  const model = await js(`bibleModel().conflicts.map((c) => ({ key: c.key, level: c.level, chapters: [c.a.chapter, c.b.chapter, ...c.also] }))`);
  assert.deepEqual([...shown].sort(), model.filter((c) => c.level !== 'weak').map((c) => c.key).sort());
  // ch-04 is not read in this copy, so what rests on it can't show
  const gold = JSON.parse(fs.readFileSync(path.join(fixture, 'expected-conflicts.json'), 'utf8')).filter((c) => ![c.aChapter, c.bChapter].includes('ch-04'));
  for (const g of gold) assert.ok(model.some((c) => c.level === g.level && [g.aChapter, g.bChapter].filter(Boolean).every((ch) => c.chapters.includes(ch))), JSON.stringify(g));
  const cover = await text('.sb-coverage');
  assert.match(cover, /^0 of 14 chapters checked\. Not read by the AI yet: Chapter 4\./);
  assert.match(await card(['Petra Lisk', 'eye colour'], '(c) => c.innerText'), /Chapter 1Go[\s\S]*“[^”]*grey[\s\S]*Chapter 12Go[\s\S]*“[^”]*brown/);
});

test('typing changes nothing beside the page; the caret in another chapter does', async () => {
  await tab('manuscript');
  await caretIn('ch-02');
  await until(`/Tobin/.test((document.getElementById('side-bible') || {}).textContent || '')`, 'the side block');
  const before = await js(`document.getElementById('side-bible').innerHTML`);
  await js(`window.builds = 0; window.build0 = NeoBible.build; NeoBible.build = (...a) => { const at = performance.now(); const m = build0(...a); window.builds++; window.buildMs = performance.now() - at; return m; }; 0`);
  await type('Dorrit Vane and Ambrose Keld came in. ');
  await tick(600);
  assert.equal(await js(`document.getElementById('side-bible').innerHTML`), before);
  assert.equal(await js('builds'), 0);
  await caretIn('ch-12');
  await until(`document.getElementById('side-bible').innerHTML !== ${JSON.stringify(before)}`, 'the next chapter’s block');
  assert.equal(await js('builds'), 1);
  console.log(`     the model took ${(await js('buildMs')).toFixed(1)} ms on leaving the chapter`);
  assert.match(await text('#side-bible'), /Conflicts: \d/);
});

test('a changed eye colour, then Check Continuity: Certain, and the ask file is written', async () => {
  for (const ch of ['ch-05', 'ch-11']) { await caretIn(ch); await type('Tobin’s eyes were green. '); }
  await open('bible:conflicts');
  assert.equal(await card(['Tobin Lisk', 'eye colour'], '() => true'), null);
  await tab('manuscript');
  await caretIn('ch-11', 'green');
  await type('blue');
  await caretIn('ch-01');
  wc.send('menu', { type: 'bible-check' });
  await until(`/Tobin Lisk/.test((document.querySelector('#bible-view .sb-certain') ? [...document.querySelectorAll('#bible-view .sb-certain')].map((x) => x.textContent).join() : ''))`, 'the conflict');
  await until(() => mine('ask-').length === 1, 'the ask file');
  const ask = JSON.parse(onDisk(mine('ask-')[0]));
  assert.ok(ask.chapters.includes('ch-05') && ask.chapters.includes('ch-11'));
  assert.match(mine('ask-')[0], /^ask-[a-z0-9]{6}\.json$/);
  assert.match(await text('.sb-coverage'), /Changed since the AI read them: .*Chapter 5/);
});

test('Not a conflict hides the card, writes one row, and holds after the book is opened again', async () => {
  await card(['Tobin Lisk', 'eye colour'], `(c) => c.querySelector('.sb-not').click()`);
  await until(() => mine('decisions-').length === 1, 'the decision');
  const decided = rows(mine('decisions-')[0]);
  assert.equal(decided.length, 1);
  assert.equal(decided[0].verdict, 'not');
  const there = () => card(['Tobin Lisk', 'eye colour'], `(c) => !!c.closest('details')`);
  await until(`[...document.querySelectorAll('#bible-view details summary')].some((s) => s.textContent.startsWith('Decided'))`);
  assert.equal(await there(), true, 'only under Decided');
  await reopen(BOOK);
  await open('bible:conflicts');
  assert.equal(await there(), true);
  // and Intentional, with its reason
  await card(['Dorrit Vane', 'handedness'], `(c) => c.querySelector('.sb-intend').click()`);
  await js(`document.querySelector('.sb-form select').value = 'lie'; document.querySelector('.sb-form input').value = 'She hides it, "always"'; document.querySelector('.sb-form').requestSubmit()`);
  await until(() => rows(mine('decisions-')[0]).length === 2, 'the second decision');
  assert.deepEqual([rows(mine('decisions-')[0])[1].reason_kind, rows(mine('decisions-')[0])[1].reason], ['lie', 'She hides it, "always"']);
  await until(`[...document.querySelectorAll('#bible-view details .sb-card')].some((c) => c.textContent.includes('A lie · She hides it'))`);
  await card(['Tobin Lisk', 'eye colour'], `(c) => [...c.querySelectorAll('button')].find((b) => b.textContent === 'Reopen').click()`);
  await until(`[...document.querySelectorAll('#bible-view > .sb-section:not(details) .sb-card')].some((c) => c.textContent.includes('Tobin Lisk'))`, 'the card back');
});

test('a cut sentence that a fact quotes comes up under To recheck, with what leans on it', async () => {
  const quote = await js(`bibleModel().facts.find((f) => f.chapter === 'ch-01' && f.key === 'eye_colour').quote`);
  await tab('manuscript');
  await js(`(() => {
    const body = document.querySelector('.chapter[data-id="ch-01"] .chapter-body');
    body.focus({ preventScroll: true });
    const r = bibleFindWords(body, [${JSON.stringify(quote)}]);
    getSelection().removeAllRanges(); getSelection().addRange(r);
  })()`);
  await tick(100);
  await js(`document.execCommand('delete')`);
  await caretIn('ch-02');
  await open('bible:conflicts');
  const said = await card(['Petra Lisk', 'eye colour: grey', 'no longer in the chapter'], '(c) => c.textContent');
  assert.ok(said, 'it is listed');
  assert.match(said, /Chapter (3|6|9|12)Go/, 'with a fact of another chapter: ' + said);
});

test('a card: rename keeps the old name and the facts; a fact, a note and its links are saved', async () => {
  await open('bible:card:petra-lisk');
  const facts = await js(`bibleModel().facts.filter((f) => f.subject === 'petra-lisk').length`);
  await field('.sb-title', 'Petra Marsh');
  await until(() => rows('entities.csv').find((r) => r.id === 'petra-lisk').name === 'Petra Marsh', 'the name');
  assert.equal(rows('entities.csv').find((r) => r.id === 'petra-lisk').aliases, 'Petra|Petra Lisk');
  await until(`bibleEntity('petra-lisk').name === 'Petra Marsh'`);
  assert.equal(await js(`bibleModel().facts.filter((f) => f.subject === 'petra-lisk').length`), facts);
  await field('.sb-note', 'Runs the inn with [[Tobin]], not [[Nobody Known]].');
  await until(() => /\[\[Tobin\]\]/.test(rows('entities.csv').find((r) => r.id === 'petra-lisk').note), 'the note');
  await until(`document.querySelectorAll('#bible-links .sb-link').length === 2`, 'Links on this page');
  assert.equal(await js(`CSS.highlights.get('neo-bible-link').size`), 2);
  await js(`document.querySelector('#bible-links button.sb-link').click()`);
  await until(`notesPage === 'bible:card:tobin-lisk'`);
  await until(`/Linked from[\\s\\S]*Petra Marsh/.test(document.getElementById('bible-view').innerText)`, 'Linked from');
  // a typed fact: a quote that is not in the chapter is refused, the plan is kept
  await js(`[...document.querySelectorAll('#bible-view .sb-add')].pop().click()`);
  const fill = (v) => js(`(() => { const f = document.querySelector('.sb-form'); const [k, val, q] = f.querySelectorAll('input'); k.value = ${JSON.stringify(v[0])}; val.value = ${JSON.stringify(v[1])}; f.querySelector('select').value = '${v[2]}'; q.value = ${JSON.stringify(v[3])}; f.requestSubmit(); })()`);
  await fill(['age', '12', 'ch-02', 'words nobody wrote']);
  await until(`/aren’t in that chapter/.test(document.querySelector('.sb-form').innerText)`);
  assert.equal(onDisk('facts.csv'), null);
  await fill(['age', '12', '', '']);
  await until(() => rows('facts.csv').length === 1, 'the fact');
  assert.deepEqual([rows('facts.csv')[0].subject, rows('facts.csv')[0].key, rows('facts.csv')[0].canon], ['tobin-lisk', 'age', 'planned']);
  // deleted, it goes to Darlings
  await until(`[...document.querySelectorAll('.sb-fact button')].some((b) => b.textContent === 'Delete')`);
  await js(`[...document.querySelectorAll('.sb-fact button')].find((b) => b.textContent === 'Delete').click()`);
  await until(() => rows('facts.csv').length === 0, 'the fact gone');
  assert.match(await js('darlings[0].text'), /Tobin Lisk, age: 12/);
  assert.match(fs.readFileSync(at('darlings.json'), 'utf8'), /Tobin Lisk, age: 12/);
});

test('a card only chapters name becomes the writer’s with the first edit', async () => {
  const id = await js(`bibleModel().entities.find((e) => e.name === 'Ida Corrow').id`);
  await open('bible:card:' + id);
  await field('.sb-note', 'Nessa’s mother.');
  await until(() => rows('entities.csv').some((r) => r.id === id), 'its row');
  assert.equal(rows('entities.csv').find((r) => r.id === id).name, 'Ida Corrow');
  assert.equal(rows('entities.csv').length, 11);
});

test('Go to opens the chapter with the quote selected', async () => {
  await open('bible:conflicts');
  const quote = await js(`bibleModel().conflicts.find((c) => c.b.label.includes('brown')).b.quote`);
  await card(['eye colour', 'brown'], `(c) => c.querySelectorAll('.sb-pair .sb-ch')[1].click()`);
  await until(`currentTab === 'manuscript'`);
  assert.equal(NeoBible.norm(await js(`getSelection().toString()`)), NeoBible.norm(quote));
  assert.equal(await js('currentChapterId'), 'ch-12');
  assert.equal(await js(`document.activeElement.closest('.chapter').dataset.id`), 'ch-12');
});

test('HTML in a found file shows as text', async () => {
  await open('bible:card:nessa-corrow');
  assert.match(await text('#bible-view'), /<img src=x onerror="window\.pwned=1">/);
  assert.equal(await js(`document.querySelectorAll('#bible-view img').length`), 0);
  assert.equal(await js('window.pwned'), undefined);
});

test('world rules: Keep makes an AI rule the writer’s, Not a rule sets it aside', async () => {
  await open('bible:rules');
  await card(['under thirteen'], `(c) => c.querySelector('.sb-keep').click()`);
  await until(() => rows('rules.csv').length === 3, 'the rule');
  await until(`![...document.querySelectorAll('.sb-keep')].some((b) => b.closest('.sb-card').textContent.includes('under thirteen'))`);
  await card(['wait for the tide'], `(c) => c.querySelector('.sb-not').click()`);
  await until(`[...document.querySelectorAll('details .sb-card')].some((c) => c.textContent.includes('wait for the tide'))`, 'it set aside');
});

test('a table another program saved in another encoding is not written over', async () => {
  const broken = onDisk('entities.csv').replace('Lamp keeper', 'Lamp \ufffd keeper');
  fs.writeFileSync(at('bible', 'entities.csv'), broken);
  await open('bible:card:marrick-stowe');
  await field('.sb-note', 'Glass blower no more.');
  await until(`darlings.some((d) => d.text === 'Glass blower no more.')`, 'the words in Darlings');
  assert.equal(onDisk('entities.csv'), broken);
  fs.writeFileSync(at('bible', 'entities.csv'), broken.replace('\ufffd ', ''));
});

test('other tabs and the notes pages hide the bible’s page, and no notes file came of it', async () => {
  await open('bible:kind:character');
  for (const name of ['darlings', 'outline']) { await tab(name); assert.equal(await js(`document.getElementById('bible-view').hidden`), true, name); }
  await tab('notes');
  assert.equal(await js(`document.getElementById('bible-view').hidden && !document.getElementById('aux-editor').hidden`), true);
  assert.deepEqual(fs.readdirSync(at()).filter((n) => /^notes.*bible/.test(n)), []);
});

test('a book with no bible folder yet, the feature on: the first card makes its first file', async () => {
  await js(`(async () => { library.features = { ...library.features, bible: true }; await writeLibrary(library); })()`);
  await reopen(PLAIN);
  await open('bible:conflicts');
  assert.match(await text('.sb-coverage'), /^0 of 14 chapters checked\. [\s\S]*The AI checker has not run on this book\./);
  assert.match(await text('#bible-view'), /No conflicts found so far\. Chapters not checked yet: 14\.|Certain|Possible/);
  await open('bible:kind:character');
  await js(`document.querySelector('#bible-view .sb-add').click()`);
  await until(`!!document.querySelector('body > .modal-backdrop:last-child input')`);
  await js(`document.querySelector('body > .modal-backdrop:last-child input').value = 'Nessa Corrow'; document.querySelector('body > .modal-backdrop:last-child .m-ok').click()`);
  await until(`notesPage === 'bible:card:nessa-corrow' && /Appearances/.test(document.getElementById('bible-view').innerText)`, 'the new card');
  const made = NeoBible.parseCsv(fs.readFileSync(path.join(lib, PLAIN, 'bible', 'entities.csv'), 'utf8'));
  assert.deepEqual([made.length, made[0].id, made[0].kind, made[0].name], [1, 'nessa-corrow', 'character', 'Nessa Corrow']);
  await reopen(BOOK);
});

/* ---------- pictures (NEO_SHOTS) ---------- */

async function shots(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const shot = async (name) => {
    await js(`document.getElementById('hint').hidden = true`);
    await tick(350);
    fs.writeFileSync(path.join(dir, name + '.png'), (await wc.capturePage()).toPNG());
  };
  win.setSize(1360, 900);
  await js(`pinPane('nav', true); pinPane('side', true)`);
  for (const theme of ['light', 'night']) {
    await js(`(async () => { library.pageTheme = '${theme}'; applyLook(); })()`);
    for (const [page, name] of [['bible:conflicts', 'conflicts'], ['bible:kind:character', 'characters'], ['bible:card:nessa-corrow', 'card'], ['bible:rules', 'world-rules']]) {
      await open(page);
      await js(`document.getElementById('paper-scroll').scrollTop = 0`);
      await shot(`${name}-${theme}`);
      if (name !== 'conflicts') continue;
      wc.sendInputEvent({ type: 'mouseMove', x: 560, y: 480 }); // a card under the pointer shows its buttons
      await shot(`conflicts-hover-${theme}`);
      wc.sendInputEvent({ type: 'mouseMove', x: 1040, y: 480 });
    }
    await open('bible:conflicts');
    await js(`document.getElementById('paper-scroll').scrollTop = 1e6`);
    await shot(`conflicts-end-${theme}`);
    await tab('manuscript');
    await caretIn('ch-12');
    await js(`document.querySelector('.chapter[data-id="ch-12"] .chapter-body').scrollIntoView()`);
    await tick(400);
    await shot(`side-block-${theme}`);
  }
}

/* ---------- runner ---------- */

async function main() {
  await app.whenReady();
  let failed = 0;
  try {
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
    if (process.env.NEO_SHOTS) await shots(process.env.NEO_SHOTS);
  } catch (err) {
    failed++;
    console.error(err);
  } finally {
    app.exit(failed ? 1 : 0);
  }
}
main();
