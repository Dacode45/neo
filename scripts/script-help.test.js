'use strict';

// The help page for a script's lines (app/script-help.js) against the rules
// themselves: every example is what the page says it is, every mistake gets
// the mark it's said to get, and nothing the rules know is left unexplained.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

const rules = require('../app/script-lines.js');
const { SCRIPT_HELP_PASTED, scriptHelpParts, scriptHelpFor } = require('../app/script-help.js');
const app = require('./app-files').appSource();
const context = vm.createContext({});
vm.runInContext(app.slice(app.indexOf('const SCRIPT_SHOT_MARK'), app.indexOf('if (typeof module')), context);
vm.runInContext(app.slice(app.indexOf('// ---- screenplay rules:'), app.indexOf('// ---- end of screenplay rules ----')), context);
vm.runInContext('this.api = { SP_TYPES, spFromFountain, spToFountain, spRunsFromFountain, spLooksLikeCharacter };', context);
const sp = context.api;

const parts = scriptHelpParts();
const bare = (lines) => lines.map((l) => ({ type: l.type, text: sp.spRunsFromFountain(l.text).map((r) => r.text).join('') }));
const linesOf = (x) => (x.typed ? x.typed.map(([type, text]) => ({ type, text })) : bare(sp.spFromFountain(x.script)));
const kinds = (lines) => [...rules.scriptRead(lines)].map((x) => x.kind).filter((k) => k !== 'empty');
const examples = parts.flatMap((x) => x.examples.map((e) => ({ part: x.id, ...e })));
const mistakes = parts.flatMap((x) => x.mistakes.map((m) => ({ part: x.id, ...m })));

test('the examples: plenty of them, and the check has nothing to say about any', () => {
  assert.ok(examples.length >= 50, `${examples.length} examples`);
  for (const e of examples) {
    const found = rules.scriptCheck(linesOf(e)).filter((f) => !['empty-choice', 'empty-side'].includes(f.code));
    // (a jump out of a short example goes to a label the example doesn't show)
    assert.deepEqual(found, [], `${e.part}: ${e.script}`);
  }
});

test('each part shows the kind of line it is about', () => {
  const want = { place: 'heading', direction: 'direction', speech: 'speech', aside: 'aside', together: 'speaker', shot: 'shot', cut: 'shot', camera: 'shot', transition: 'transition', screen: 'screen', label: 'label', jump: 'jump', menu: 'menu', kind: 'choice', sometimes: 'choice', flag: 'game', if: 'if', end: 'end', call: 'call' };
  for (const [id, kind] of Object.entries(want)) {
    const x = parts.find((p) => p.id === id);
    for (const e of x.examples.slice(0, 1)) assert.ok(kinds(linesOf(e)).includes(kind), `${id}: ${kinds(linesOf(e))}`);
  }
  // single lines are only what the part says
  for (const id of ['place', 'camera', 'screen', 'transition']) for (const e of parts.find((p) => p.id === id).examples) assert.deepEqual([...new Set(kinds(linesOf(e)))], [want[id]], e.script);
  for (const e of parts.find((p) => p.id === 'plain').examples) assert.deepEqual(kinds(linesOf(e)), ['direction'], e.script);
  for (const e of parts.find((p) => p.id === 'voice').examples) assert.equal(rules.scriptRead(linesOf(e))[0].voice.length, 1, e.script);
});

test('a cut in a speech stays in the speech, and what is said goes on after it', () => {
  for (const e of parts.find((p) => p.id === 'cut').examples) {
    const k = kinds(linesOf(e));
    assert.equal(k[0], 'speaker');
    assert.equal(k.filter((x) => x === 'speaker').length, 1);
    assert.equal(k[k.length - 1], 'speech');
  }
});

test('two people at once: every example is a pair, and each reads as said together', () => {
  for (const e of parts.find((p) => p.id === 'together').examples) {
    const read = rules.scriptRead(linesOf(e));
    const [a, b] = read.filter((x) => x.kind === 'speaker');
    assert.equal(read[a.over], b, e.script);
    assert.equal(read[b.over], a, e.script);
  }
});

test('the mistakes: each gets exactly the marks the page says, or none', () => {
  for (const m of mistakes) {
    const lines = linesOf(m);
    const found = rules.scriptCheck(lines).map((f) => f.code);
    for (const code of m.finds) assert.ok(found.includes(code), `${m.part}: ${JSON.stringify(m.script || m.typed)} gives ${found}`);
    assert.deepEqual(found.filter((c) => !m.finds.includes(c) && !['empty-side', 'empty-choice'].includes(c)), [], `${m.part}: ${JSON.stringify(m.script || m.typed)}`);
    if (!m.finds.length) {
      assert.deepEqual(found, []);
      assert.deepEqual([...new Set(kinds(lines))], [...new Set(m.reads)], `${m.part}: ${JSON.stringify(m.script || m.typed)}`);
    }
    assert.ok(m.note, m.part);
    // what's said to come out as a name at the keyboard would
    for (const [type, text] of m.typed || []) if (type === 'character') assert.ok(sp.spLooksLikeCharacter(text), text);
  }
});

test('nothing the check can say is left out, and each mark leads to a part', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'app', 'script-lines.js'), 'utf8');
  const codes = new Set([...src.matchAll(/(?:say\([^,]+, |\? )'([a-z]+(?:-[a-z]+)+)'/g), ...src.matchAll(/: '([a-z]+-side)'/g), ...src.matchAll(/, '([a-z]+-like)'/g)].map((m) => m[1]));
  assert.ok(codes.size >= 17, [...codes].join(' '));
  for (const code of codes) assert.ok(scriptHelpFor(code), code);
  // and the editor has words for each
  for (const code of codes) assert.ok(app.includes(`case '${code}'`), code);
});

test('nothing the rules know is left out', () => {
  const all = examples.flatMap((e) => linesOf(e).map((l) => l.text)).join('\n').toLowerCase();
  const told = parts.map((x) => JSON.stringify([x.what, x.does, x.table, x.examples])).join('\n');
  for (const w of rules.SCRIPT_WORDS) assert.match(all, new RegExp(`^${w}\\b`, 'm'), w);
  for (const w of rules.SCRIPT_SCREEN_WORDS) assert.match(all, new RegExp(`^${w}:`, 'mi'), w);
  for (const w of [...rules.SCRIPT_CAMERA_WORDS, ...rules.SCRIPT_SEQUENCE_WORDS, ...rules.SCRIPT_TRANSITIONS]) assert.ok(told.includes(w), w);
  for (const op of ['and', 'or', 'not', '==', '!=', '>=', '<=', '>', '<', '(']) assert.ok(JSON.stringify(parts.find((x) => x.id === 'if').table).includes(op), op);
});

test('the lists in the parts hold to the rules', () => {
  const table = (id) => parts.find((x) => x.id === id).table.map((r) => r[0]);
  for (const w of table('camera')) assert.equal(rules.scriptLine(w + ' X').kind, 'shot', w);
  for (const w of table('transition')) assert.equal(sp.spFromFountain(w)[0].type, 'transition', w);
  for (const w of table('sequence')) { assert.equal(sp.spLooksLikeCharacter(w), false, w); assert.equal(rules.scriptLine(w).kind, 'direction', w); }
  for (const c of table('if')) assert.ok(rules.scriptCondition(c), c);
});

test('a script pasted with Fountain\'s marks reads the way the page says', () => {
  for (const [text, becomes] of SCRIPT_HELP_PASTED) {
    const lines = sp.spFromFountain(`Rain.\n\n${text}\n\nMore rain.`).map((l) => [l.type, l.text]).slice(1, -1);
    if (becomes) assert.deepEqual([...lines[0]], becomes, text);
    else assert.deepEqual([...lines], [], text);
  }
  assert.equal(sp.spFromFountain('Rain.\n\n===\n\nMore rain.')[1].newPage, true);
});

test('what Copy gives comes back from a paste, and from Fountain, as the same lines', () => {
  for (const e of examples) {
    const once = sp.spFromFountain(e.script).map((l) => [l.type, l.text]);
    const again = sp.spFromFountain(sp.spToFountain(sp.spFromFountain(e.script))).map((l) => [l.type, l.text]);
    assert.deepEqual(JSON.stringify(again).toLowerCase(), JSON.stringify(once).toLowerCase(), e.script);
  }
});

test('a blank one is only a shape to fill in: no example sentence goes into a script', () => {
  const blanks = parts.filter((x) => x.blank);
  assert.ok(blanks.length >= 6);
  const said = new Set(examples.flatMap((e) => linesOf(e)).filter((l) => l.type === 'dialogue').map((l) => l.text));
  for (const { id, blank } of blanks) {
    const lines = sp.spFromFountain(blank.script);
    assert.ok(lines.some((l) => l.text.includes(blank.pick)), id);
    for (const l of lines) assert.ok(!said.has(l.text), id);
    assert.deepEqual(rules.scriptCheck(bare(lines)), [], id);
  }
});

test('the page has no two parts with one name', () => {
  const ids = parts.map((x) => x.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const x of parts) for (const k of ['title', 'glance', 'what', 'does']) assert.ok(x[k], x.id + ' ' + k);
});
