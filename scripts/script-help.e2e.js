// The help page for a script's lines (app/script-help.js), on NEO Pocket's own
// page in windows the size of an iPad and a phone: it opens over the script,
// shows every part, gives the caret and the scroll back, and puts in only what
// it's asked to. With NEO_SHOTS set to a folder it leaves pictures there.
// Run with `npm run test:e2e -- script-help`.

'use strict';

const { app, BrowserWindow } = require('electron');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const root = path.join(__dirname, '..');
require('./pocket-www.js'); // the shared editor, copied into pocket/www as the robot build does

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), `neo-script-help-test-${process.pid}-`));
app.setPath('userData', path.join(tmp, 'app'));
const lib = path.join(tmp, 'docs', 'NEO Library');
fs.mkdirSync(lib, { recursive: true });
const ALL = { cards: true, notesPages: true, poetry: true, footnotes: true, formatting: true, penNames: true, covers: true, pages: true, focus: true, readAloud: true, vim: false, exports: true };
fs.writeFileSync(path.join(lib, 'library.json'), JSON.stringify({
  authorName: '', penNames: [], firstRunDone: true, pageTheme: 'night', features: ALL,
  shelves: [{ id: 'shelf-1', name: 'Works in Progress', bookIds: [] }]
}));

// Capacitor, as much of it as the bridge uses: Filesystem over a real folder
const preload = path.join(tmp, 'capacitor-stand-in.js');
fs.writeFileSync(preload, `
const fs = require('fs');
const path = require('path');
const base = ${JSON.stringify(path.join(tmp, 'docs'))};
const cache = ${JSON.stringify(path.join(tmp, 'cache'))};
const real = (o) => path.join(o.directory === 'CACHE' ? cache : base, o.path || '');
const gone = () => new Error('File does not exist');
const Filesystem = {
  async readdir(o) { const d = real(o); if (!fs.existsSync(d)) throw gone(); return { files: fs.readdirSync(d).map((name) => { const s = fs.statSync(path.join(d, name)); return { name, type: s.isDirectory() ? 'directory' : 'file', size: s.size, mtime: s.mtimeMs }; }) }; },
  async mkdir(o) { fs.mkdirSync(real(o), { recursive: !!o.recursive }); },
  async readFile(o) { const f = real(o); if (!fs.existsSync(f)) throw gone(); return { data: fs.readFileSync(f, o.encoding ? 'utf8' : 'base64') }; },
  async writeFile(o) { const f = real(o); if (o.recursive) fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, o.data, o.encoding ? 'utf8' : 'base64'); return { uri: 'file://' + f }; },
  async deleteFile(o) { const f = real(o); if (!fs.existsSync(f)) throw gone(); fs.rmSync(f); },
  async rename(o) { fs.renameSync(real({ path: o.from, directory: o.directory }), real({ path: o.to, directory: o.toDirectory || o.directory })); },
  async rmdir(o) { fs.rmSync(real(o), { recursive: !!o.recursive, force: true }); },
  async stat(o) { const f = real(o); if (!fs.existsSync(f)) throw gone(); const s = fs.statSync(f); return { type: s.isDirectory() ? 'directory' : 'file', size: s.size, mtime: s.mtimeMs, uri: 'file://' + f }; },
  async getUri(o) { return { uri: 'file://' + real(o) }; }
};
window.pocketShared = [];
window.Capacitor = {
  getPlatform: () => 'android',
  isNativePlatform: () => true,
  Plugins: { Filesystem, Share: { share: async (o) => { window.pocketShared.push(o.title); } } },
  registerPlugin: (name) => new Proxy({}, { get: () => async () => { throw new Error(name + ' is not in this test'); } })
};
`);

const errors = [];
app.on('web-contents-created', (_e, contents) => {
  contents.on('console-message', (...args) => {
    const msg = typeof args[0] === 'object' && args[0] && 'message' in args[0] ? args[0].message : args[2];
    if (/Uncaught|is not defined|before initialization/.test(String(msg))) errors.push(String(msg));
  });
});

const tick = (ms = 40) => new Promise((resolve) => setTimeout(resolve, ms));
let js;
let failed = 0;
let passed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log('ok   ' + name); } catch (err) { failed++; console.log('FAIL ' + name + '\n     ' + String(err && err.stack || err).split('\n').slice(0, 6).join('\n     ')); }
}
const until = async (code, what) => {
  for (let i = 0; i < 150; i++) { if (await js(code).catch(() => false)) return; await tick(50); }
  throw new Error('waited for ' + what);
};
const shots = process.env.NEO_SHOTS;

async function main() {
  await app.whenReady();
  try {
    const win = new BrowserWindow({ width: 1180, height: 820, useContentSize: true, show: !!shots, webPreferences: { preload, contextIsolation: false, nodeIntegration: false, sandbox: false } });
    js = (code) => win.webContents.executeJavaScript(code, true);
    const shoot = async (name) => {
      if (!shots) return;
      await tick(350);
      const picture = await win.webContents.capturePage();
      fs.mkdirSync(shots, { recursive: true });
      fs.writeFileSync(path.join(shots, name + '.jpg'), picture.toJPEG(62));
    };
    const { scriptHelpParts } = require('../app/script-help.js');
    const parts = scriptHelpParts();
    await win.loadFile(path.join(root, 'pocket', 'www', 'index.html'));
    await until(`typeof library !== 'undefined' && !!library && !!library.features`, 'the library');
    await tick(500);
    await js(`(async () => {
      await addImportedBooks([{ name: 'A novel', chapters: [{ title: 'One', paras: [{ text: 'A line of words.' }] }] }], library.shelves[0]);
      await openBook(library.shelves[0].bookIds[library.shelves[0].bookIds.length - 1]);
    })()`);
    await until(`!document.getElementById('editor-view').hidden`, 'the book');
    const helpShows = () => js(`getComputedStyle(document.getElementById('pocket-help')).display !== 'none'`);
    const typed = () => js(`spParas().map((p) => [spType(p), p.textContent])`);

    await test('the ? is there for a script, not for a novel', async () => {
      assert.equal(await helpShows(), false);
      await js(`(async () => { await backToShelf(); await createScriptOnShelf(library.shelves[0]); })()`);
      await until(`!document.getElementById('editor-view').hidden && isScript()`, 'the script');
      await tick(400);
      assert.equal(await helpShows(), true);
    });

    // a script long enough to scroll, the caret in the middle of a word far down
    await js(`(() => {
      const body = document.querySelector('.chapter-body');
      const p = (cls, text) => '<p' + (cls ? ' class="sp-' + cls + '"' : '') + '>' + text + '</p>';
      body.innerHTML = p('', 'label dock_1') + p('heading', 'EXT. DOCK - NIGHT') + Array.from({ length: 60 }, (_, i) => p('', 'The rope creaks, ' + (i + 1) + '.') + p('character', 'JUNE') + p('dialogue', 'That makes ' + (i + 1) + '.')).join('') + p('', 'jump dock_7') ;
      syncChapter(body, book.chapterOrder[0]);
      spRepaginate();
    })()`);
    await tick(400);
    const put = () => js(`(() => {
      const p = spParas().find((q) => q.textContent === 'That makes 40.');
      spBodyOf(p).focus({ preventScroll: true });
      spGoTo(p);
      placeCaret(p.firstChild, 5);
    })()`);
    const where = () => js(`(() => { const s = getSelection(); const p = s.anchorNode && s.anchorNode.parentElement.closest('p'); return [p && p.textContent, s.anchorOffset, Math.round(document.getElementById('paper-scroll').scrollTop), document.activeElement === document.querySelector('.chapter-body')]; })()`);

    await test('? opens the help over the page, with every part, every example and every mark in NEO\'s own words', async () => {
      await put();
      await tick(200);
      await js(`document.getElementById('pocket-help').click()`);
      assert.equal(await js(`document.querySelectorAll('#script-help').length`), 1);
      const ids = await js(`[...document.querySelectorAll('#script-help .sh-part')].map((e) => e.id.slice(3))`);
      assert.deepEqual(ids, ['start', 'glance', ...parts.map((x) => x.id), 'pasted']);
      assert.equal(await js(`document.querySelectorAll('#script-help .sh-copy').length`), parts.reduce((n, x) => n + x.examples.length, 0));
      const says = await js(`[...document.querySelectorAll('#script-help .sh-says')].map((e) => e.textContent)`);
      assert.equal(says.length, parts.reduce((n, x) => n + x.mistakes.length, 0));
      const all = await js(`document.querySelector('#script-help').textContent`);
      assert.doesNotMatch(all, /undefined|\[object|NaN|\{\w+\}/);
      for (const s of says) assert.match(s, /^(!|…)?NEO (says: .+|marks nothing\. It reads .+)/, s);
      assert.ok(says.some((s) => s.includes('There’s no label dock_3 in this script.')), 'the check\'s own words');
    });

    await test('the examples look as they do in the script: elements, colors and marks', async () => {
      const got = await js(`(() => {
        const page = document.querySelector('#sh-scene .sh-page');
        const color = (e) => getComputedStyle(e).color;
        const p = (t) => [...page.children].find((e) => e.textContent.startsWith(t));
        return { shot: p('/ wide').className, name: p('OTTO').className, said: color(p('"Climb').querySelector('.sh-said')), ink: color(p('Rain.')), label: p('label').dataset.line, italic: !!page.querySelector('.sp-dialogue i'),
          marked: document.querySelectorAll('#sh-jump .sh-page p[data-check]').length, clean: document.querySelectorAll('#sh-scene [data-check]').length };
      })()`);
      assert.equal(got.shot, 'sp-shot sp-marked');
      assert.equal(got.name, 'sp-character');
      assert.notEqual(got.said, got.ink);
      assert.equal(got.label, 'label');
      assert.equal(got.italic, true);
      assert.equal(got.marked, 3);
      assert.equal(got.clean, 0);
    });

    await test('Done gives the caret and the place on the page back', async () => {
      await js(`document.querySelector('#script-help .sh-done').click()`);
      await put();
      await tick(200);
      const before = await where();
      const text = JSON.stringify(await typed());
      await js(`document.getElementById('pocket-help').click()`);
      await js(`[...document.querySelectorAll('#script-help nav button')].find((b) => b.dataset.to === 'menu').click()`);
      await tick(100);
      assert.ok(await js(`(() => { const a = document.querySelector('#sh-menu').getBoundingClientRect().top - document.querySelector('.sh-text').getBoundingClientRect().top; return a >= 0 && a < 40; })()`), 'the contents go there');
      assert.equal(await js(`document.querySelector('#script-help nav button.on').dataset.to`), 'menu');
      await js(`document.querySelector('#script-help .sh-done').click()`);
      await tick(200);
      assert.deepEqual(await where(), before);
      assert.equal(JSON.stringify(await typed()), text, 'not a letter of the script changed');
      // and it opens where it was left
      await js(`document.getElementById('pocket-help').click()`);
      await tick(100);
      assert.equal(await js(`document.querySelector('#script-help nav button.on').dataset.to`), 'menu');
    });

    await test('a blank one goes in under the speech the caret is in, ready to write over, and undo takes it back', async () => {
      const before = await typed();
      await js(`document.querySelector('#sh-menu .sh-insert').click()`);
      await tick(200);
      assert.equal(await js(`!!document.querySelector('#script-help')`), false);
      const after = await typed();
      const at = before.findIndex((l) => l[1] === 'That makes 40.');
      assert.deepEqual(after.slice(at, at + 8).map((l) => l[1]), ['That makes 40.', 'menu', '"First choice"', '…', '"Second choice"', '…', 'end', 'The rope creaks, 41.']);
      assert.equal(after.length, before.length + 6);
      assert.equal(await js(`getSelection().toString()`), 'First choice');
      const undo = () => js(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', code: 'KeyZ', ctrlKey: true, bubbles: true, cancelable: true }))`);
      await undo();
      await tick(300);
      assert.deepEqual(await typed(), before);
      // the first words typed go over the ones that hold the place
      await put();
      await js(`showScriptHelp('menu'); document.querySelector('#sh-menu .sh-insert').click()`);
      await tick(150);
      await js(`document.execCommand('insertText', false, 'Run.')`);
      assert.equal((await typed())[at + 2][1], '"Run."');
      // and each blank one keeps the shape it has in the help
      for (const x of parts.filter((q) => q.blank)) {
        await js(`document.querySelector('.chapter-body').innerHTML = '<p>Rain.</p>'; syncChapter(document.querySelector('.chapter-body'), book.chapterOrder[0]); spBodyOf(spParas()[0]).focus(); placeCaret(spParas()[0].firstChild, 2); showScriptHelp('${x.id}'); document.querySelector('#sh-${x.id} .sh-insert').click()`);
        await tick(60);
        assert.equal(await js(`getSelection().toString()`), x.blank.pick, x.id);
        assert.deepEqual((await typed()).map((l) => l[1]), ['Rain.', ...x.blank.script.split(/\n+/)], x.id);
      }
      await js(`document.querySelector('.chapter-body').innerHTML = '<p>label dock_1</p><p>jump dock_7</p>'; syncChapter(document.querySelector('.chapter-body'), book.chapterOrder[0])`);
    });

    await test('the ! on a line leads to the part about it', async () => {
      await js(`document.activeElement.blur(); spRepaginate()`);
      await tick(200);
      await js(`document.querySelector('#sp-checks .sp-check').click()`);
      await tick(100);
      const items = await js(`[...document.querySelectorAll('.pop-menu button')].map((b) => b.textContent)`);
      assert.deepEqual(items.slice(-2), ['How this works', 'Leave it']);
      await js(`[...document.querySelectorAll('.pop-menu button')].find((b) => b.textContent === 'How this works').click()`);
      await until(`!!document.querySelector('#script-help')`, 'the help');
      await tick(100);
      assert.equal(await js(`document.querySelector('#script-help nav button.on').dataset.to`), 'jump');
      await js(`document.querySelector('#script-help .sh-done').click()`);
    });

    await test('Copy says it copied, and what it copies is the example', async () => {
      await js(`window.neoCopied = null; Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (s) => { window.neoCopied = s; } } })`);
      await js(`showScriptHelp('shot')`);
      await js(`document.querySelector('#sh-shot .sh-copy').click()`);
      await tick(60);
      assert.equal(await js('window.neoCopied'), parts.find((x) => x.id === 'shot').examples[0].script + '\n');
      assert.equal(await js(`document.querySelector('#sh-shot .sh-copy').textContent`), 'Copied');
      await js(`document.querySelector('#script-help .sh-done').click()`);
    });

    for (const [name, w, h] of [['ipad-wide', 1180, 820], ['ipad-tall', 820, 1180], ['phone', 402, 860]]) {
      await test(`it fits: ${name}`, async () => {
        win.setContentSize(w, h);
        await tick(300);
        await js(`showScriptHelp('start')`);
        await tick(150);
        const wide = await js(`(() => {
          const out = [];
          const box = document.querySelector('.sh-modal').getBoundingClientRect();
          if (box.left < 0 || box.right > innerWidth + 1 || box.bottom > innerHeight + 1) out.push('the page ' + [box.left, box.right, box.bottom]);
          const text = document.querySelector('.sh-text');
          if (text.scrollWidth > text.clientWidth + 1) out.push('scrolls sideways');
          for (const e of text.querySelectorAll('.sh-page > p, .sh-typed > p, .sh-table > *, .sh-glance > button')) if (e.scrollWidth > e.clientWidth + 2 && !/data-check/.test(e.outerHTML)) out.push(e.textContent.slice(0, 40));
          for (const b of document.querySelectorAll('#script-help button')) if (b.getBoundingClientRect().height < 35) out.push('small: ' + b.textContent);
          return out;
        })()`);
        assert.deepEqual(wide, []);
        if (shots) {
          await shoot(name + '-1-start');
          for (const id of name === 'phone' ? ['shot'] : ['speech', 'cut', 'camera', 'jump', 'menu', 'if', 'scene']) { await js(`$('#script-help').neoGo('${id}')`); await shoot(name + '-' + id); }
        }
        await js(`document.querySelector('#script-help .sh-done').click()`);
        if (shots && name !== 'phone') await shoot(name + '-0-script');
      });

      await test(`two people at once, side by side: ${name}`, async () => {
        const p = (cls, words) => '<p' + (cls ? ' class="sp-' + cls + '"' : '') + '>' + words + '</p>';
        const html = p('heading', 'INT. LAMP ROOM - NIGHT') + p('', 'The bulb hums. Someone is on the stairs.') + p('character', 'JUNE') + p('paren', '(into the phone)') + p('dialogue', 'No, he’s here. He’s wet through, he won’t sit down, and he keeps looking at the door.')
          + p('character', 'OTTO (O.S.) ^') + p('paren', '(to himself)') + p('dialogue', 'Left at the buoy. Left again.') + p('', 'She covers the phone with her hand.')
          + p('character', 'JUNE') + p('dialogue', 'Otto.') + p('character', 'OTTO') + p('dialogue', 'What?') + p('', 'Nothing. The bulb.');
        await js(`(() => { const body = document.querySelector('.chapter-body'); body.innerHTML = ${JSON.stringify(html)}; syncChapter(body, book.chapterOrder[0]); body.focus(); document.getElementById('paper-scroll').scrollTop = 0; })()`);
        const at = (k, off) => js(`(() => { placeCaret(document.querySelector('.chapter-body').children[${k}].firstChild, ${off}); spRepaginate(); document.getElementById('paper-scroll').scrollTop += document.querySelector('.chapter-body').getBoundingClientRect().top - 120; })()`);
        const look = () => js(`(() => {
          const ps = [...document.querySelector('.chapter-body').children];
          const box = (e) => { const r = e.getBoundingClientRect(); return { top: Math.round(r.top), bottom: Math.round(r.bottom), left: Math.round(r.left), right: Math.round(r.right) }; };
          const b = document.querySelector('#sp-pair');
          return { narrow: document.querySelector('#paper').classList.contains('narrow'), ps: ps.map(box), wide: ps.slice(1).filter((q) => q.scrollWidth > q.clientWidth + 2).map((q) => q.textContent), button: b && { ...box(b), says: b.textContent }, page: box(document.querySelector('#chapters')), high: innerHeight };
        })()`);
        await at(7, 4);
        await tick(300);
        let now = await look();
        assert.equal(now.narrow, name === 'phone');
        const [june, , said, otto, , left, after] = now.ps.slice(2);
        assert.ok(Math.abs(june.top - otto.top) <= 1, JSON.stringify([june, otto]));
        for (const a of now.ps.slice(2, 5)) for (const b of now.ps.slice(5, 8)) assert.ok(a.right <= b.left, 'the columns don\'t touch');
        assert.ok(left.bottom <= after.top && said.bottom <= after.top, 'what follows is under both');
        for (const q of now.ps) assert.ok(q.left >= now.page.left && q.right <= now.page.right + 1);
        assert.deepEqual(now.wide, []);
        assert.equal(now.button.says, 'Take turns');
        assert.ok(now.button.bottom <= otto.top + 3 && now.button.bottom - now.button.top < 24 && now.button.left >= now.page.left && now.button.right <= now.page.right, JSON.stringify(now.button));
        await shoot(name + '-two-on');
        await at(12, 2);
        await tick(300);
        now = await look();
        assert.equal(now.button.says, 'At once');
        assert.ok(Math.abs(now.button.top - now.ps[11].top) < 12);
        await shoot(name + '-two-off');
        await js(`document.querySelector('#sp-pair').click()`);
        await tick(300);
        now = await look();
        assert.ok(Math.abs(now.ps[9].top - now.ps[11].top) <= 1);
        assert.equal(await js(`document.activeElement === document.querySelector('.chapter-body')`), true, 'the keyboard stays up');
        await js(`showScriptHelp('together')`);
        await tick(200);
        const help = await js(`[...document.querySelectorAll('#sh-together .sh-page')].slice(0, 3).map((x) => [x.querySelector('[data-side="a"]').getBoundingClientRect().top, x.querySelector('[data-side="b"]').getBoundingClientRect().top].map(Math.round))`);
        for (const [a, b] of help) assert.ok(Math.abs(a - b) <= 1, JSON.stringify(help));
        await shoot(name + '-two-help');
        await js(`document.querySelector('#script-help .sh-done').click()`);
      });
    }

    await test('the button for two at once stays with the script', async () => {
      assert.equal(await js(`!!document.querySelector('#sp-pair')`), true);
      for (const id of await js(`library.shelves[0].bookIds`)) {
        await js(`(async () => { await backToShelf(); await openBook('${id}'); })()`);
        await tick(200);
        if (await js('isScript()')) continue;
        assert.equal(await js(`!!document.querySelector('#sp-pair')`), false);
        return;
      }
      throw new Error('no novel to open');
    });

    await test('no uncaught error in all that', async () => { assert.deepEqual(errors, []); });
    if (shots) {
      win.setContentSize(1180, 820);
      for (const theme of ['paper', 'light']) { await js(`(() => { library.pageTheme = '${theme}'; applyLook(); showScriptHelp('shot'); })()`); await shoot('theme-' + theme); await js(`document.querySelector('#script-help .sh-done').click()`); }
    }
    console.log(`\n${passed} passed, ${failed} failed`);
  } catch (err) {
    failed++;
    console.error(err);
  } finally {
    app.exit(failed ? 1 : 0);
  }
}
main();
