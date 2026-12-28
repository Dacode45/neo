'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const examples = require('./script-lines.examples.json');
const { scriptRead, scriptCheck, scriptCondition, scriptNearest, scriptTokens, scriptPairs } = require('../app/script-lines.js');

test('what each line of a script is, from the shared examples', () => {
  for (const { text, in: type = 'action', menu, is } of examples.lines) {
    const read = scriptRead([...(menu ? [{ type: 'action', text: 'menu' }] : []), { type, text }]).pop();
    for (const [k, v] of Object.entries(is)) assert.deepEqual(read[k], v, `${JSON.stringify(text)}: ${k} is ${JSON.stringify(read)}`);
  }
});

const linesOf = (script) => script.map((l) => (typeof l === 'string' ? { type: 'action', text: l } : { type: l[0], text: l[1] }));
test('who talks at once with whom, from the shared examples', () => {
  for (const { script, over } of examples.pairs) {
    const read = scriptRead(linesOf(script));
    assert.deepEqual(read.map((x) => (x.over === undefined ? null : x.over)), over, JSON.stringify(script));
    for (const x of read) if (x.kind === 'speaker') assert.doesNotMatch(x.name, /\^/);
  }
  const two = linesOf(examples.pairs[0].script);
  assert.deepEqual(scriptPairs(two), [{ first: 0, second: 2, to: 4 }]);
  two[2].newPage = true;
  assert.deepEqual(scriptPairs(two), [], 'a page of its own keeps them apart');
  assert.deepEqual(scriptTokens(' Bo ^ ', { kind: 'speaker', name: 'BO' }), [[4, 5, 'word']]);
});

test('what the check finds, from the shared examples', () => {
  for (const { script, finds } of examples.checks) {
    const lines = script.map((l) => (typeof l === 'string' ? { type: 'action', text: l } : { type: l[0], text: l[1] }));
    assert.deepEqual(scriptCheck(lines).map((f) => [f.line, f.code]), finds, JSON.stringify(script));
  }
});

test('a fix, once taken, leaves nothing to say about that line', () => {
  for (const { script } of examples.checks) {
    const lines = script.map((l) => (typeof l === 'string' ? { type: 'action', text: l } : { type: l[0], text: l[1] }));
    for (const f of scriptCheck(lines)) {
      if (!f.fix) continue;
      const after = lines.map((l) => ({ ...l }));
      if (f.fix.set) after[f.line].text = f.fix.set;
      else if (f.fix.type) after[f.line].type = f.fix.type;
      else after.splice(f.fix.at + 1, 0, { type: 'action', text: f.fix.after });
      assert.ok(!scriptCheck(after).some((g) => g.line === f.line && g.code === f.code), JSON.stringify([script, f]));
    }
  }
});

test('a condition is one only when all of it is', () => {
  for (const s of ['a', 'not a', 'a and b or c', '(a or b) and not c()', 'x == 3', 'x >= 8', 'name == "Bo"', 'x == “Bo”']) assert.ok(scriptCondition(s), s);
  for (const s of ['', 'a b', 'a and', 'a,', 'a = b', 'a!', '(a', 'a)', '8 x', 'she is tired']) assert.equal(scriptCondition(s), null, s);
  assert.equal(scriptNearest('dock_1_2', ['dock_1_1', 'dock_1_3']), '', 'two just as near: no guess');
});

test('the parts of a line to color stand where they were typed', () => {
  const parts = (text, menu) => {
    const is = scriptRead([...(menu ? [{ type: 'action', text: 'menu' }] : []), { type: 'action', text }]).pop();
    return scriptTokens(text, is).map(([a, b, what]) => `${what}:${text.slice(a, b)}`);
  };
  assert.deepEqual(parts('  Label kitchen_1:'), ['word:Label', 'name:kitchen_1']);
  assert.deepEqual(parts('if not a and b() >= 5'), ['word:if', 'word:not', 'flag:a', 'word:and', 'flag:b()', 'value:5']);
  assert.deepEqual(parts('\u201cOpen \u201cit\u201d.\u201d (kind, cost=2) if tired', true), ['said:\u201cOpen \u201cit\u201d.\u201d', 'flag:(kind, cost=2)', 'word:if', 'flag:tired']);
  assert.deepEqual(parts('"Go." (kind, off="no")', true), ['said:"Go."', 'flag:(kind, off="no")']);
  assert.deepEqual(parts('/ her hands'), ['word:/']);
  assert.deepEqual(parts('$ a = 1'), ['word:$', 'game: a = 1']);
  assert.deepEqual(parts('SUPER: Later'), ['word:SUPER:']);
  assert.deepEqual(parts('!If only'), ['word:!']);
  assert.deepEqual(parts('She sits.'), []);
  for (const { text, in: type = 'action', menu } of examples.lines) {
    const is = scriptRead([...(menu ? [{ type: 'action', text: 'menu' }] : []), { type, text }]).pop();
    let at = 0;
    for (const [a, b] of scriptTokens(text, is)) { assert.ok(a >= at && b > a && b <= text.length, JSON.stringify([text, a, b])); at = b; }
  }
});
