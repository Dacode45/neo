// End-to-end tests for the typographic dash and ellipsis NEO sets as you type
// (-- becomes —, ... becomes …) in a book, and that a script keeps what is
// typed (#460). NEO runs on a throwaway library; each key goes to the page
// as a keydown and, where the page leaves it alone, is typed in as the engine
// would. Run with `npm run test:script-keys`.

'use strict';

const { app, BrowserWindow } = require('electron');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

// A folder of its own for each run (see words.e2e.js for why earlier runs'
// folders are the ones removed).
for (const name of fs.readdirSync(os.tmpdir())) {
  const pid = /^neo-script-keys-test-(\d+)-/.exec(name);
  if (!pid || +pid[1] === process.pid) continue;
  try { process.kill(+pid[1], 0); continue; } catch (err) { if (err.code === 'EPERM') continue; }
  fs.rmSync(path.join(os.tmpdir(), name), { recursive: true, force: true });
}
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), `neo-script-keys-test-${process.pid}-`));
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

// every character as a key the page can answer; one it leaves alone is typed in
const typeKeys = (text) => js(`(() => {
  for (const c of ${JSON.stringify(text)}) {
    const e = new KeyboardEvent('keydown', { key: c, bubbles: true, cancelable: true });
    document.activeElement.dispatchEvent(e);
    if (!e.defaultPrevented) document.execCommand('insertText', false, c);
  }
})()`);
// the caret at the end of the last line of the open book
const caretAtEnd = () => js(`(() => {
  const body = document.querySelector('.chapter-body');
  body.focus();
  const r = document.createRange();
  r.selectNodeContents(body.lastElementChild);
  r.collapse(false);
  getSelection().removeAllRanges();
  getSelection().addRange(r);
})()`);
const lastLine = () => js(`document.querySelector('.chapter-body').lastElementChild.textContent`);

const tests = [];
const test = (name, fn) => tests.push({ name, fn });

test('in a book, -- and ... become a dash and an ellipsis', async () => {
  await caretAtEnd();
  await typeKeys(' -- and... then');
  assert.equal(await lastLine(), 'Rain fell on the harbor — and… then');
});

test('in a script, -- and ... stay as typed, and so does a spaced hyphen', async () => {
  await js(`(async () => { await backToShelf(); await createScriptOnShelf(library.shelves[0]); })()`);
  await tick(500);
  assert.equal(await js('isScript()'), true);
  await js(`(() => {
    const body = document.querySelector('.chapter-body');
    body.innerHTML = '<p class="sp-heading">INT. KITCHEN - DAY</p><p>He waits</p>';
    syncChapter(body, book.chapterOrder[0]);
  })()`);
  await caretAtEnd();
  await typeKeys(' - then -- gone...');
  assert.equal(await lastLine(), 'He waits - then -- gone...');
});

// a script holding these lines, the caret at offset `at` of line `k`
const setLines = (html, k, at) => js(`(() => {
  const body = document.querySelector('.chapter-body');
  body.innerHTML = ${JSON.stringify(html)};
  syncChapter(body, book.chapterOrder[0]);
  body.focus();
  placeCaret(body.children[${k}].firstChild || body.children[${k}], ${at});
})()`);
const lines = () => js(`[...document.querySelector('.chapter-body').children].map((p) => [p.className, p.textContent])`);
const enter = () => js(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))`);

test('a slash at the start of a line makes a shot, as typed; without it the line is action again', async () => {
  await setLines('<p class="sp-character">KIM</p><p class="sp-dialogue">Hello.</p>', 1, 6);
  await enter();
  await typeKeys('/ close on Kim');
  await enter();
  await typeKeys('she waits');
  assert.deepEqual((await lines()).slice(2), [['sp-shot sp-marked', '/ close on Kim'], ['', 'She waits']]);
  assert.equal(await js(`getComputedStyle(document.querySelector('.sp-marked')).textTransform`), 'none');
  await js(`(() => { const p = document.querySelector('.sp-marked'); placeCaret(p.firstChild, 1); document.execCommand('delete'); })()`);
  assert.deepEqual((await lines())[2], ['', ' close on Kim']);
});

test('Enter in the middle of a speech, then a slash: a cut, and the speech goes on', async () => {
  await setLines('<p class="sp-character">KIM</p><p class="sp-dialogue">I knew it, and I went.</p>', 1, 11);
  await enter();
  // a real key: the page answers it with an edit of its own, which it can't
  // do inside one made with execCommand
  wc.sendInputEvent({ type: 'keyDown', keyCode: '/' });
  wc.sendInputEvent({ type: 'char', keyCode: '/' });
  wc.sendInputEvent({ type: 'keyUp', keyCode: '/' });
  await tick(200);
  await typeKeys(' her hands');
  assert.deepEqual(await lines(), [['sp-character', 'KIM'], ['sp-dialogue', 'I knew it, '], ['sp-shot sp-marked', '/ her hands'], ['sp-dialogue', 'and I went.']]);
  assert.equal(await js('spFountain()'), (await js('spToFountain([], spTitleFields())')).trimEnd() + '\n\nKIM\nI knew it,\n/ her hands\nand I went.\n');
});

test('Shot in the pane adds the slash, and another element takes it off', async () => {
  await setLines('<p>close on Kim</p>', 0, 3);
  await js(`spSetElement('shot')`);
  assert.deepEqual(await lines(), [['sp-shot sp-marked', '/ close on Kim']]);
  await js(`spSetElement('action')`);
  assert.deepEqual(await lines(), [['', 'close on Kim']]);
});

test('a standard camera line in capitals is a shot, and END MONTAGE is nobody speaking', async () => {
  await setLines('<p><br></p>', 0, 0);
  await typeKeys('CLOSE ON KIM');
  await enter();
  await typeKeys('END MONTAGE');
  await enter();
  await typeKeys('KIM');
  await enter();
  assert.deepEqual((await lines()).slice(0, 3), [['sp-shot sp-marked', '/ CLOSE ON KIM'], ['', 'END MONTAGE'], ['sp-character', 'KIM']]);
});

// where each line stands: [side, top, left], in lines from the first one
const places = () => js(`(() => {
  const ps = [...document.querySelector('.chapter-body').children];
  const lh = parseFloat(getComputedStyle(ps[0]).lineHeight);
  const at = ps[0].getBoundingClientRect();
  return ps.map((p) => { const r = p.getBoundingClientRect(); return [p.getAttribute('data-side'), Math.round((r.top - at.top) / lh), r.left > document.querySelector('.chapter-body').getBoundingClientRect().left + document.querySelector('.chapter-body').getBoundingClientRect().width / 2 ? 'right' : 'left', Math.round(r.height / lh)]; });
})()`);
const TWO = '<p>Rain.</p><p class="sp-character">KIM</p><p class="sp-dialogue">Take the coat, the key and the lamp, and don\'t stop on the bridge, whatever you hear.</p><p class="sp-character">BO</p><p class="sp-paren">(low)</p><p class="sp-dialogue">Stay.</p><p>The door.</p>';

test('the button beside a speech puts it next to the one before, and takes it back', async () => {
  await setLines(TWO, 5, 5);
  await tick(100);
  const before = await lines();
  assert.equal(await js(`document.querySelector('#sp-pair').textContent`), 'At once');
  await js(`document.querySelector('#sp-pair').click()`);
  await tick(200);
  assert.deepEqual((await lines())[3], ['sp-character', 'BO ^']);
  const at = await places();
  assert.deepEqual(at.map((x) => x[0]), [null, 'a', 'a', 'b', 'b', 'b', null]);
  assert.equal(at[3][1], at[1][1], 'the names on one row');
  assert.deepEqual([at[1][2], at[3][2]], ['left', 'right']);
  assert.equal(at[6][1], at[1][1] + 1 + at[2][3] + 1, 'what follows comes under the longer one, with an empty line');
  assert.equal(await js(`document.querySelector('#sp-pair').textContent`), 'Take turns');
  // the caret is still where it was, so typing goes on
  await js(`document.execCommand('insertText', false, ' Here.')`);
  assert.equal((await lines())[5][1], 'Stay. Here.');
  await js(`document.execCommand('undo')`);
  await tick(200);
  assert.doesNotMatch(await js(`captureBody(document.querySelector('.chapter-body'))`), /data-/, 'only the ^ is saved');
  await js(`document.querySelector('#sp-pair').click()`);
  await tick(200);
  assert.deepEqual(await lines(), before);
  assert.deepEqual((await places()).map((x) => x[0]), [null, null, null, null, null, null, null]);
});

test('⌘Z takes the pairing back, and ⌘8 does what the button does', async () => {
  await setLines(TWO, 5, 5);
  await js(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: '8', code: 'Digit8', metaKey: ${process.platform === 'darwin'}, ctrlKey: ${process.platform !== 'darwin'}, bubbles: true, cancelable: true }))`);
  await tick(200);
  assert.equal((await lines())[3][1], 'BO ^');
  await js(`document.execCommand('undo')`);
  await tick(300);
  assert.equal((await lines())[3][1], 'BO');
  assert.equal((await places())[3][0], null);
  await js(`document.execCommand('redo')`);
  await tick(300);
  assert.equal((await places())[3][0], 'b');
});

test('typed: a name with a ^, Return, and the speech is written beside the other', async () => {
  await setLines('<p class="sp-character">KIM</p><p class="sp-dialogue">Go.</p>', 1, 3);
  await enter();
  await typeKeys('BO ^');
  await enter();
  await typeKeys('no');
  await tick(300);
  assert.deepEqual((await lines()).slice(2), [['sp-character', 'BO ^'], ['sp-dialogue', 'No']]);
  assert.deepEqual((await places()).map((x) => x.slice(0, 3)), [['a', 0, 'left'], ['a', 1, 'left'], ['b', 0, 'right'], ['b', 1, 'right']]);
  // Return in a name, before its ^, goes to the speech
  await js(`(() => { const p = document.querySelector('.chapter-body').children[2]; placeCaret(p.firstChild, 2); })()`);
  await enter();
  await tick(200);
  assert.deepEqual((await lines()).slice(2), [['sp-character', 'BO ^'], ['sp-dialogue', ''], ['sp-dialogue', 'No']]);
});

test('a longer second speech, and one that grows as it is typed', async () => {
  await setLines(TWO.replace('BO<', 'BO ^<'), 5, 5);
  await js('spRepaginate()');
  await js(`document.execCommand('insertText', false, ${JSON.stringify(' And when it stops, count to ten, open the door and look at nothing but the floor. Then the stairs, both flights.')})`);
  await tick(300);
  const at = await places();
  assert.ok(at[5][3] > at[2][3]);
  assert.equal(at[3][1], at[1][1]);
  assert.equal(at[6][1], at[5][1] + at[5][3] + 1);
  // the first one grows: the second stays beside it, at once
  await js(`(() => { placeCaret(document.querySelector('.chapter-body').children[2].firstChild, 4); document.execCommand('insertText', false, ${JSON.stringify('everything you can carry in one go, and then, if there is time, but only then, ')}); })()`);
  const now = await places();
  assert.equal(now[3][1], now[1][1]);
});

test('a pair counts on the page, in the PDF and in the scenes as high as it stands', async () => {
  await setLines('<p class="sp-heading">INT. HALL - DAY</p>' + TWO.replace('BO<', 'BO ^<'), 1, 3);
  await js('spRepaginate()');
  const used = await js('spLayout.used');
  const at = await places();
  assert.equal(used, at[7][1] + at[7][3], 'the lines counted are the lines shown');
  assert.equal(await js('spLayout.scenes[0].lines'), used);
  const pdf = await js('spPdfHtml()');
  assert.equal(pdf.split('<div class="two"').length, 2);
  assert.doesNotMatch(pdf.slice(pdf.indexOf('</style>')), /\^/);
  assert.match(await js('spFountain()'), /bridge, whatever you hear\.\n\nBO \^\n\(low\)\nStay\./);
});

test('a copy keeps the pair, pasted with its looks or as plain text', async () => {
  const paste = (html, text) => js(`(() => { const d = new DataTransfer(); ${html ? `d.setData('text/html', ${JSON.stringify(html)});` : ''} d.setData('text/plain', ${JSON.stringify(text)}); const body = document.querySelector('.chapter-body'); return spPaste({ clipboardData: d, preventDefault() {} }, body, book.chapterOrder[0]); })()`);
  const two = [['sp-character', 'KIM'], ['sp-dialogue', 'Go.'], ['sp-character', 'BO ^'], ['sp-dialogue', 'Stay.']];
  for (const [html, text] of [['<p class="sp-character">KIM</p><p class="sp-dialogue">Go.</p><p class="sp-character">BO ^</p><p class="sp-dialogue">Stay.</p>', 'x'], ['', 'KIM\nGo.\n\nBO ^\nStay.']]) {
    await setLines('<p>Rain.</p><p><br></p>', 1, 0);
    assert.equal(await paste(html, text), true);
    await tick(300);
    assert.deepEqual((await lines()).filter((l) => l[1] && l[1] !== 'Rain.'), two);
    assert.deepEqual((await places()).map((x) => x[0]).filter(Boolean), ['a', 'a', 'b', 'b']);
  }
});

test('a ^ with nobody to talk at once with is marked, and the fix takes it off', async () => {
  await setLines('<p class="sp-character">KIM</p><p class="sp-dialogue">Go.</p><p>She waits.</p><p class="sp-character">BO ^</p><p class="sp-dialogue">Stay.</p>', 2, 3);
  await js('spRepaginate()');
  assert.deepEqual(await js('spFound.map((f) => f.code)'), ['no-pair']);
  assert.equal(await js(`!!document.querySelector('#sp-pair')`), false, 'no button on a stage direction');
  await js('spTakeFix(spFound[0])');
  assert.equal((await lines())[3][1], 'BO');
});

test('a script checks itself: what is wrong is marked, a fix is offered, and nothing of it is saved', async () => {
  await setLines('<p>label dock_1_0</p><p>jump dock_1_1</p><p>menu</p><p>"Open <i>it</i>."</p><p>He sits.</p>', 4, 8);
  await js('spRepaginate()');
  const marks = () => js(`[...document.querySelector('.chapter-body').children].map((p) => [p.getAttribute('data-line'), p.hasAttribute('data-check')])`);
  assert.deepEqual(await marks(), [['label', false], ['jump', true], ['menu', true], ['choice', false], [null, false]]);
  assert.equal(await js(`document.querySelectorAll('#sp-checks .sp-check').length`), 2, 'the jump, and the menu that never ends and is never reached');
  assert.ok(await js(`CSS.highlights.has('neo-script-name') && CSS.highlights.has('neo-script-said')`));
  assert.doesNotMatch(await js(`captureBody(document.querySelector('.chapter-body'))`), /data-/);
  await js('spTakeFix(spFound.find((f) => f.code === "no-label"))');
  await js('spTakeFix(spFound.find((f) => f.code === "not-closed"))');
  assert.deepEqual((await lines()).map((l) => l[1]), ['label dock_1_0', 'jump dock_1_0', 'menu', '"Open it."', 'He sits.', 'end']);
  assert.match(await js('spFountain()'), /label dock_1_0\n\njump dock_1_0\n\nmenu\n\n"Open \*it\*\."\n\nHe sits\.\n\nend\n/);
  await js('renderScriptNav()');
  assert.equal(await js(`document.querySelectorAll('#nav-list .sp-found').length`), 1, 'what follows the jump is never reached');
});

test('sides of an if with nothing in them are listed in the pane, by name', async () => {
  await setLines('<p>$ late = True</p><p>if late</p><p>else</p><p>if late</p><p>He runs.</p><p>else</p><p>end</p><p>end</p><p>He waits.</p>', 8, 3);
  await js('spRepaginate()');
  await js('renderScriptNav()');
  assert.deepEqual(await js(`[...document.querySelectorAll('#nav-list .sp-found.quiet')].map((e) => e.textContent)`), ['if late', 'if late › else']);
});

test('a button in the margin opens the words and the fix', async () => {
  await setLines('<p>label dock_1_0</p><p>jump dock_1_1</p><p>label dock_2_0</p><p>He waits.</p>', 3, 3);
  await js('spRepaginate()');
  await js(`document.querySelector('#sp-checks .sp-check').click()`);
  assert.equal(await js(`document.querySelector('.pop-menu .pm-title').textContent`), 'There’s no label dock_1_1 in this script. Did you mean dock_1_0?');
  await js(`document.querySelector('.pop-menu button').click()`);
  await tick(100);
  assert.deepEqual((await lines())[1], ['', 'jump dock_1_0']);
  assert.equal(await js(`!!document.querySelector('#sp-checks')`), false, 'nothing left to say');
});

test('menu on a line that was waiting for a name is a menu', async () => {
  await setLines('<p class="sp-character"><br></p>', 0, 0);
  await typeKeys('menu');
  await enter();
  assert.deepEqual((await lines())[0], ['', 'Menu'], 'NEO capitalizes the first letter, which changes nothing');
});

test('a long script that branches keeps up with typing', async () => {
  const scene = (k) => `<p>label dock_${k}</p><p class="sp-heading">EXT. DOCK - DAY</p><p class="sp-shot sp-marked">/ wide</p>`
    + Array.from({ length: 12 }, (_, i) => `<p class="sp-character">${i % 2 ? 'ANNA' : 'BO'}</p><p class="sp-dialogue">Line ${i} of what they say, and a few words more to fill it.</p>`).join('')
    + `<p>menu</p><p>"Open it." (polite)</p><p>$ lamp_${k} = True</p><p>"Wait." (blunt) if lamp_${k}</p><p>He waits.</p><p>end</p><p>if lamp_${k}</p><p>It rains.</p><p>end</p><p>jump dock_${k === 39 ? 0 : k + 1}</p>`;
  await setLines(Array.from({ length: 40 }, (_, k) => scene(k)).join(''), 4, 3);
  await js('spRepaginate()');
  assert.deepEqual(await js('spFound.map((f) => f.code)'), []);
  const ms = await js(`(() => { const a = performance.now(); for (let k = 0; k < 5; k++) spRepaginate(); return (performance.now() - a) / 5; })()`);
  console.log(`     ${await js(`document.querySelector('.chapter-body').children.length`)} lines counted, colored and checked in ${ms.toFixed(0)} ms`);
  assert.ok(ms < 300, `${ms} ms`);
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
      await addImportedBooks([{ name: 'Dashes', chapters: [
        { title: 'One', paras: [{ text: 'Rain fell on the harbor' }] }
      ] }], library.shelves[0]);
      const ids = library.shelves[0].bookIds;
      await openBook(ids[ids.length - 1]);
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
