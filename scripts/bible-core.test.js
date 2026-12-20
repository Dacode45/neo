'use strict';

// The story bible's fixed layer (bible.js), without a window and without an
// AI: text and fingerprints, the writer's tables, names, pattern facts, the
// fixed rules, coverage, what a cut leaves behind, and the packet an AI
// judges. Every name and sentence here is invented for these tests. The two
// things that matter most: a "certain" conflict is never false, and a cut
// sentence is never lost. The last tests run the fixture book.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const B = require('../bible.js');

const p = (...lines) => lines.map((l) => `<p>${l}</p>`).join('');
const box = (...lines) => lines.map((l) => `<p class="litrpg">${l}</p>`).join('');
const WREN = { id: 'wren-tallis', kind: 'character', name: 'Wren Tallis', aliases: 'Wren' };
const ODO = { id: 'odo', kind: 'character', name: 'Odo Brack', aliases: 'Odo' };
const CAST = [WREN, ODO, { id: 'lamp', kind: 'term', name: 'Salt Lamp', aliases: '' }];

// one fact as the script writes it; its quote is put into the chapter by book()
const fact = (subject, key, value, o = {}) => ({
  subject, key, value, vtype: /^\d+$/.test(value) ? 'num' : 'word', mode: 'fixed', how: 'is', by: 'narrator', truth: 'true', when: 'now',
  quote: `${subject} has ${key} ${value} here`, topics: [], passes: 2, ...o
});
const foundFor = (html, facts = [], o = {}) => ({ v: 1, rev: B.rev(html), entities: [], facts, rules: [], removed: [], ...o });
// a book of chapters c1, c2, …: each a list of facts, whose quotes make its text
function book(lists, o = {}) {
  const order = lists.map((_, i) => 'c' + (i + 1));
  const chapters = {};
  const found = {};
  lists.forEach((facts, i) => {
    chapters[order[i]] = p(...facts.map((f) => f.quote + '.'), 'Rain fell.');
    found[order[i]] = foundFor(chapters[order[i]], facts);
  });
  return { order, chapters, entities: CAST, facts: [], rules: [], keys: [], times: [], questions: [], decisions: [], found, checks: {}, status: null, ...o };
}
const brief = (m) => m.conflicts.map((c) => [c.level, c.rule, c.a.chapter, c.b.chapter]);
const eyes = (value, o) => fact('Wren Tallis', 'eye_colour', value, o);
const level = (value, o) => fact('Odo', 'level', value, { mode: 'up', ...o });
const alive = (value, o) => fact('Odo', 'alive', value, { mode: 'final', how: 'becomes', ...o });
const present = (o) => fact('Odo', 'present', 'yes', { mode: 'state', ...o });
const rank = (value, o) => fact('Odo', 'rank', value, { mode: 'state', ...o });
const fidIn = (chapter, f) => B.fid(chapter, f.subject, f.key, f.value);
const patterns = (html, entities = CAST) => B.build({ order: ['c1'], chapters: { c1: html }, entities }).facts.map((f) => [f.subject, f.key, f.value]);

/* ---------------- text, tables, values ---------------- */

test('plain drops ghost paragraphs and NEO\'s own marks, marks box lines, decodes entities', () => {
  const html = '<p class="first">Salt &amp; &lt;rope&gt;&nbsp;&#39;n&#x27; &quot;tar&quot;</p><p class="ghost" data-sec-id="s1">A plan for <b>later</b></p>'
    + '<p class="litrpg lt-top">Level: 4</p><p>She ran<span class="fn" data-note="a > b">1</span> on<span class="ph-mark">\u2691</span>.<br>Then not.</p><p><br></p>';
  const out = B.plain(html);
  assert.deepEqual(out.paras.map((x) => [x.text, x.box]), [['Salt & <rope>\u00a0\'n\' "tar"', false], ['Level: 4', true], ['She ran on.\nThen not.', false]]);
  assert.equal(out.text, out.paras.map((x) => x.text).join('\n'));
  for (const x of out.paras) assert.equal(out.text.slice(x.start, x.start + x.text.length), x.text);
  assert.equal(B.plain('<p class="ghost">gone<p>kept</p>').text, 'kept'); // an unclosed ghost takes nothing with it
  assert.equal(B.plain('').text, '');
});

test('rev keeps through formatting and changes with one word', () => {
  const a = B.rev('<p>Wren\u2019s lamp was lit.</p><p>She slept.</p>');
  assert.equal(B.rev('<p class="flush">Wren\'s <i>lamp</i>  was\nlit.</p>\n<p>She slept.</p><p class="ghost">a note</p>'), a);
  assert.notEqual(B.rev('<p>Wren\u2019s lamp was out.</p><p>She slept.</p>'), a);
});

test('hasQuote takes whole words only, so an edit that adds to a number is seen', () => {
  assert.ok(B.hasQuote('He said \u201cRun\u201d,  and ran.', 'said "run", and'));
  assert.ok(!B.hasQuote('Odo reached Level 12 today', 'Level 1'));
  assert.ok(!B.hasQuote('Wren was twenty-six then', 'Wren was twenty'));
  assert.ok(!B.hasQuote('It cost 1.5 crowns', 'cost 1'));
  assert.ok(!B.hasQuote('It cost 1,500 crowns', 'cost 1'));
  assert.ok(B.hasQuote('Level 12, then Level 1.', 'Level 1'));
  assert.ok(B.hasQuote('It was Wren\u2019s lamp\u2014lit.', 'Wren\'s lamp'));
  assert.ok(!B.hasQuote('anything', '  '));
});

test('a table survives its way to CSV and back', () => {
  const rows = [{ id: '1', note: 'salt, rope' }, { id: '2', note: 'she said "no"\nand left' }, { id: '', note: ' kept ' }, { id: '4', note: '' }];
  assert.deepEqual(B.parseCsv(B.toCsv(rows, ['id', 'note'])), rows);
  assert.deepEqual(B.parseCsv(B.toCsv([{ a: '' }, { a: 'x' }], ['a'])), [{ a: '' }, { a: 'x' }]);
  assert.equal(B.toCsv([{ id: 1 }], ['id', 'note']), 'id,note\n1,\n');
  // what a spreadsheet writes: a mark at the start, CRLF, no line end at the close
  assert.deepEqual(B.parseCsv('\ufeffid,note\r\n1,"a\r\nb"\r\n\r\n2'), [{ id: '1', note: 'a\r\nb' }, { id: '2', note: '' }]);
  assert.deepEqual(B.parseCsv(''), []);
});

test('normValue: number words, spans of time, spellings', () => {
  const v = (value, key) => B.normValue(value, B.keyDef(key, []));
  assert.equal(v('thirty-four', 'age').num, 34);
  assert.equal(v('34 years old', 'age').num, 34);
  assert.equal(v('Level Twelve', 'level:mage').num, 12);
  assert.equal(v('two thousand three hundred and five', 'count').num, 2305);
  assert.equal(v('1,200', 'count').num, 1200);
  assert.deepEqual(v('three weeks', 'duration'), { text: '21 days', num: 21 });
  assert.equal(v('gray', 'eye_colour').text, v('Grey.', 'eye_colour').text);
  for (const loose of ['almost thirty', 'a hundred', 'two three']) assert.equal(v(loose, 'count').num, null, loose);
});

test('keyDef: the part before the colon, synonyms, the writer\'s rows, unknown keys', () => {
  assert.equal(B.keyDef('level:mage', []).mode, 'up');
  assert.equal(B.keyDef('eye_color', []).key, 'eye_colour');
  for (const k of ['location', 'held_by', 'present']) assert.equal(B.keyDef(k, []).single, false, k);
  assert.equal(B.keyDef('favourite_soup', []).single, false);
  const rows = [{ key: 'oath', single: 'yes', mode: 'fixed', type: 'word', synonyms: 'sworn to', values: 'crown=king' }];
  assert.deepEqual([B.keyDef('sworn_to', rows).key, B.keyDef('oath', rows).single, B.normValue('the Crown', B.keyDef('oath', rows)).text], ['oath', true, 'king']);
});

/* ---------------- names ---------------- */

test('names: an alias resolves, a shared one resolves to neither, a rename keeps the id', () => {
  const chapters = { c1: p('Wren lit the lamp.') };
  const build = (entities, facts) => B.build({ order: ['c1'], chapters, entities, found: { c1: foundFor(chapters.c1, facts) } });
  const f = eyes('grey', { subject: 'Wren', quote: 'Wren lit the lamp' });
  assert.equal(build(CAST, [f]).facts[0].subject, 'wren-tallis');

  const two = build([WREN, { id: 'other', kind: 'character', name: 'Wren Oakes', aliases: 'Wren' }], [f]);
  assert.equal(two.names.wren, null);
  assert.deepEqual(two.unnamed.map((x) => x.subjectText), ['Wren']);

  const renamed = build([{ ...WREN, name: 'Ivo Marsh', aliases: 'Wren|Wren Tallis' }], [f]);
  assert.equal(renamed.facts[0].subject, 'wren-tallis');
  assert.equal(renamed.entities[0].name, 'Ivo Marsh');
  assert.equal(renamed.facts[0].fid, build(CAST, [f]).facts[0].fid); // so decisions still fit
});

test('names: a found name joins the longer one, whichever chapter comes first', () => {
  const chapters = { c1: p('Brother Tam sang.'), c2: p('Brother Tam Orrel sang.'), c3: p('Orrel slept.') };
  const ent = (name, aliases = []) => [{ name, kind: 'character', aliases }];
  const build = (c3) => B.build({ order: ['c1', 'c2', 'c3'], chapters, found: {
    c1: foundFor(chapters.c1, [], { entities: ent('Brother Tam') }), c2: foundFor(chapters.c2, [], { entities: ent('Brother Tam Orrel', ['she', 'the singer']) }), c3: foundFor(chapters.c3, [], { entities: c3 })
  } });
  const m = build([]);
  assert.deepEqual(m.entities.map((e) => e.id), ['brother-tam-orrel']);
  assert.equal(m.names['brother tam'], 'brother-tam-orrel');
  assert.equal(m.names.she, undefined);
  assert.deepEqual(m.mentions.c1, { 'brother-tam-orrel': 1 });
  // two Orrels: the bare name stays apart, and says who it may be
  const apart = build([...ent('Orrel'), ...ent('Captain Orrel')]).entities.find((e) => e.name === 'Orrel');
  assert.deepEqual(apart.maybeSame.sort(), ['brother-tam-orrel', 'captain-orrel']);
});

test('names: the writer\'s row wins over what a chapter was read as', () => {
  const chapters = { c1: p('The Finch came in.') };
  const m = B.build({ order: ['c1'], chapters, entities: [ODO, WREN], found: { c1: foundFor(chapters.c1, [], { entities: [{ name: 'Finch', kind: 'character', aliases: ['Odo'] }] }) } });
  assert.equal(m.names.odo, 'odo');
});

test('links in a note', () => {
  const m = B.build({ order: [], entities: CAST });
  assert.deepEqual(m.links('See [[Wren]] and [[Odo Brack|the smith]], not [[Nobody]].'), [
    { target: 'Wren', shown: 'Wren', entityId: 'wren-tallis' }, { target: 'Odo Brack', shown: 'the smith', entityId: 'odo' }, { target: 'Nobody', shown: 'Nobody', entityId: null }]);
});

/* ---------------- pattern facts ---------------- */

test('patterns read a level in a box, an age, a colour beside a name or a safe pronoun', () => {
  assert.deepEqual(patterns(box('[Wren Tallis]', '[Class: Mage]', '[Level: 12]')), [['wren-tallis', 'level', '12']]);
  assert.deepEqual(patterns(box('NAME     Wren Tallis', 'CLASS    Mage', 'LEVEL    12')), [['wren-tallis', 'level', '12']]);
  assert.deepEqual(patterns(box('Odo Brack \u2014 Level 7')), [['odo', 'level', '7']]);
  assert.deepEqual(patterns(p('Wren was level twelve.')), [['wren-tallis', 'level', '12']]);
  assert.deepEqual(patterns(p('Wren was twenty-six that spring.')), [['wren-tallis', 'age', '26']]);
  assert.deepEqual(patterns(p('Wren\u2019s pale gray eyes were open.')), [['wren-tallis', 'eye_colour', 'grey']]);
  assert.deepEqual(patterns(p('Wren put the lamp down. Her eyes were green.')), [['wren-tallis', 'eye_colour', 'green']]);
  const f = B.build({ order: ['c1'], chapters: { c1: p('Wren put the lamp down. Her brown hair was wet.') }, entities: CAST }).facts[0];
  assert.deepEqual([f.source, f.quote, f.stale, f.mode, f.vtype], ['pattern', 'Her brown hair was wet.', false, 'fixed', 'word']);
  assert.deepEqual(patterns(p('Wren walked 40 miles.')), [['wren-tallis', 'quantity', '40 miles']]);
});

test('patterns write nothing where the sentence leaves a doubt', () => {
  for (const line of [
    'Wren looked at him. His eyes were green.',
    'Wren spoke to her. Her eyes were green.',
    'Wren sat by the old woman. Her eyes were green.',
    'Wren followed Tobiah in. Her eyes were green.', // a person the bible has not met
    'Her eyes were green.',
    'The boy beside Wren was twenty-six.',
    'Wren was twenty-six feet up.',
    'Wren was two, behind the cart.',
    '\u201cWren was twenty-six,\u201d he said.',
    '"Wren was twenty-six," he said.',
    'If Wren was twenty-six, so was the house.',
    'Ten years ago Wren was twelve years old.',
    'Wren\u2019s eyes were red with smoke.',
    'Wren\u2019s eyes were green once.',
    'Wren dreamed that Odo\u2019s blue eyes watched.'
  ]) assert.deepEqual(patterns(p(line)).filter((f) => f[1] !== 'quantity'), [], line);
  for (const lines of [['[Wren Tallis]', '[Skill: Ember]', '[Level: 3]'], ['[Wren Tallis]', '[Ember Palm]', '[Level: 3]'], ['[Level: 3]'], ['[Wren Tallis]', '[Level: 12 -> 13]'], ['[Ash Wolf]', '[Level: 9]']]) {
    assert.deepEqual(patterns(box(...lines)), [], lines.join(' '));
  }
});

test('ruling: a pronoun counts only right after a sentence whose subject is the one name', () => {
  for (const line of [
    'Wren met Odo. Her eyes were green.', // two people
    'The lamp lit Wren. Her eyes were green.', // named, but not the subject
    'Wren\u2019s lamp went out. Her eyes were green.',
    'Wren sat down. The lamp smoked. Her eyes were green.', // not the sentence just before
    'Wren closed her green eyes.',
    '\u201cIn here,\u201d said Wren. Her eyes were green.'
  ]) assert.deepEqual(patterns(p(line)), [], line);
  assert.deepEqual(patterns(p('The lamp smoked. Wren sat down. She had green eyes.')), [['wren-tallis', 'eye_colour', 'green']]);
});

test('where the AI read the same words, its reading stands', () => {
  const html = p('Wren set the plates. Her eyes were green.');
  const build = (f) => B.build({ order: ['c1'], chapters: { c1: html }, entities: CAST, found: { c1: foundFor(html, [f]) } }).facts.map((x) => [x.source, x.subject, x.value, x.truth]);
  assert.deepEqual(build(eyes('green', { quote: 'Her eyes were green' })), [['ai', 'wren-tallis', 'green', 'true']]);
  assert.deepEqual(build(eyes('green', { quote: 'Her eyes were green', truth: 'figurative' })), [['ai', 'wren-tallis', 'green', 'figurative']]);
  assert.deepEqual(build(eyes('green', { subject: 'Odo', quote: 'Her eyes were green' })), [['ai', 'odo', 'green', 'true']]);
});

/* ---------------- the fixed rules ---------------- */

test('R1: a fixed value that differs is certain; a claim is possible; a lie, a plan for later and a finer word are nothing', () => {
  const run = (a, b, o) => brief(B.build(book([[a], [b]], o)));
  assert.deepEqual(run(eyes('grey'), eyes('brown')), [['certain', 'R1', 'c1', 'c2']]);
  assert.deepEqual(run(eyes('gray'), eyes('Grey')), []);
  assert.deepEqual(run(eyes('grey'), eyes('pale grey')), []);
  assert.deepEqual(run(eyes('grey'), eyes('brown', { by: 'Odo' })), [['possible', 'R1', 'c1', 'c2']]);
  assert.deepEqual(run(eyes('grey'), eyes('brown', { truth: 'lie' })), []);
  assert.deepEqual(run(eyes('grey'), eyes('brown', { truth: 'figurative' })), []);
  assert.deepEqual(run(eyes('grey'), eyes('brown', { when: 'after' })), []);
  assert.deepEqual(run(eyes('grey'), eyes('brown', { when: 'before' })), [['certain', 'R1', 'c1', 'c2']]);
  assert.deepEqual(run(eyes('grey'), eyes('brown', { vtype: 'text' })), []);
  assert.deepEqual(run(eyes('grey'), eyes('brown', { how: 'becomes' })), [['possible', 'R1', 'c1', 'c2']]); // the text tells the change
});

test('ruling: R1 reads the mode of the fact, not of the key', () => {
  const hair = (value, o) => fact('Wren Tallis', 'hair_colour', value, o);
  const run = (...facts) => brief(B.build(book(facts.map((f) => [f]))));
  assert.deepEqual(run(hair('brown'), hair('black')), [['certain', 'R1', 'c1', 'c2']]);
  assert.deepEqual(run(hair('brown'), hair('black', { mode: 'state', how: 'becomes' }), hair('black', { mode: 'state' })), []); // dyed
  assert.deepEqual(run(hair('brown'), hair('black', { mode: 'state' })), [['possible', 'R4', 'c1', 'c2']]); // dyed, and no sentence says so
  assert.deepEqual(run(rank('sailor', { mode: 'fixed' }), rank('captain', { mode: 'fixed' })), [['possible', 'R1', 'c1', 'c2']]); // the key says ranks change
});

test('R1: who made a thing, and how long it took', () => {
  const made = (value) => fact('Salt Lamp', 'made_by', value, { vtype: 'entity' });
  const took = (value) => fact('Salt Lamp', 'duration', value, { vtype: 'num' });
  const run = (a, b) => brief(B.build(book([[a], [b]]))).map((c) => c[0]);
  assert.deepEqual(run(made('Wren Tallis'), made('Odo')), ['certain']);
  assert.deepEqual(run(made('Wren Tallis'), made('Wren')), []);
  assert.deepEqual(run(made('Wren Tallis'), made('the old smith')), ['possible']); // it can be her
  assert.deepEqual(run(took('nine days'), took('three weeks')), ['certain']);
  assert.deepEqual(run(took('three weeks'), took('21 days')), []);
  assert.deepEqual(run(took('almost 9 days'), took('8 days')), []);
});

test('ruling: near-equal times in different units are possible; in the same unit they are certain', () => {
  const run = (a, b) => brief(B.build(book([[fact('Salt Lamp', 'duration', a, { vtype: 'num' })], [fact('Salt Lamp', 'duration', b, { vtype: 'num' })]]))).map((c) => c[0]);
  assert.deepEqual(run('19 days', 'three weeks'), ['possible']);
  assert.deepEqual(run('a month', 'four weeks'), ['possible']);
  assert.deepEqual(run('18 days', 'three weeks'), ['certain']);
  assert.deepEqual(run('19 days', '20 days'), ['certain']);
});

test('R1: one contradiction is one conflict, and it names the other chapters', () => {
  const m = B.build(book([[eyes('grey')], [eyes('grey')], [eyes('brown')], [eyes('grey')], [eyes('grey')]]));
  assert.deepEqual(brief(m), [['certain', 'R1', 'c1', 'c3']]);
  assert.deepEqual(m.conflicts[0].also, ['c2', 'c4', 'c5']);
  assert.equal(m.conflicts[0].a.quote, eyes('grey').quote);
});

test('R1: an early claim does not hide two facts that the narrator states', () => {
  const m = B.build(book([[eyes('blue', { by: 'Odo' })], [eyes('grey')], [eyes('brown')]]));
  assert.deepEqual(brief(m), [['certain', 'R1', 'c2', 'c3'], ['possible', 'R1', 'c1', 'c2']]);
});

test('two values in one sentence are the writer\'s own', () => {
  const quote = 'Wren had one grey eye and one brown';
  assert.deepEqual(brief(B.build(book([[eyes('grey', { quote }), eyes('brown', { quote })]]))), []);
  const rose = 'Odo went from level 12 to level 13';
  assert.deepEqual(brief(B.build(book([[level('13', { quote: rose }), level('12', { quote: rose })]]))), []);
});

test('R2: a level that drops is certain, one that rises is nothing', () => {
  assert.deepEqual(brief(B.build(book([[level('12')], [level('9')]]))), [['certain', 'R2', 'c1', 'c2']]);
  assert.deepEqual(brief(B.build(book([[level('9')], [level('12')], [level('12')]]))), []);
  assert.deepEqual(brief(B.build(book([[level('12')], [level('20', { by: 'Odo' })], [level('13')]]))), [['possible', 'R2', 'c2', 'c3']]);
  assert.deepEqual(brief(B.build(book([[level('12')], [level('9', { when: 'before' })]]))), []);
  assert.deepEqual(brief(B.build(book([[level('12')], [fact('Odo', 'level:smith', '3', { mode: 'up' })]]))), []); // another ladder
  // a claim of 20 does not hide the narrator's 12 and 9
  assert.deepEqual(brief(B.build(book([[level('12')], [level('20', { by: 'Odo' })], [level('9')]]))), [['certain', 'R2', 'c1', 'c3']]);
});

test('R2: a slow climb after one drop is the same conflict; a second drop is a new one', () => {
  const m = B.build(book([[level('12')], [level('9')], [level('10')], [level('11')], [level('8')]]));
  assert.deepEqual(brief(m), [['certain', 'R2', 'c1', 'c2'], ['certain', 'R2', 'c1', 'c5']]);
  assert.deepEqual(m.conflicts[0].also, ['c3', 'c4']);
});

test('R3: alive again after a death is certain; in a flashback or a claim it is not', () => {
  const back = (o) => fact('Odo', 'alive', 'yes', { mode: 'state', ...o });
  assert.deepEqual(brief(B.build(book([[alive('dead')], [back()]]))), [['certain', 'R3', 'c1', 'c2']]);
  assert.deepEqual(brief(B.build(book([[alive('dead')], [back({ when: 'before' })]]))), []);
  assert.deepEqual(brief(B.build(book([[alive('dead')], [back({ by: 'Wren' })]]))), [['possible', 'R3', 'c1', 'c2']]);
  assert.deepEqual(brief(B.build(book([[back()], [alive('no')], [alive('dead', { how: 'is' })]]))), []);
});

test('R4: a state that changes with no sentence that tells it is possible', () => {
  assert.deepEqual(brief(B.build(book([[rank('sailor')], [rank('captain')]]))), [['possible', 'R4', 'c1', 'c2']]);
  assert.deepEqual(brief(B.build(book([[rank('sailor')], [rank('captain', { how: 'becomes' })], [rank('captain')]]))), []);
  assert.deepEqual(brief(B.build(book([[rank('sailor')], [rank('captain', { how: 'becomes', when: 'before' }), rank('captain')]]))), []);
  // the odd one out in the middle is one conflict, not two
  const m = B.build(book([[rank('sailor')], [rank('captain')], [rank('sailor')]]));
  assert.deepEqual([brief(m), m.conflicts[0].also], [[['possible', 'R4', 'c1', 'c2']], ['c3']]);
  // a claim between them does not hide it
  assert.deepEqual(brief(B.build(book([[rank('sailor')], [rank('captain', { by: 'Wren' })], [rank('captain')]]))), [['possible', 'R4', 'c1', 'c2'], ['possible', 'R4', 'c1', 'c3']]);
});

test('R5: the dead who act in a later chapter are possible, not in the chapter they die in', () => {
  assert.deepEqual(brief(B.build(book([[present(), alive('dead')], [present()], [present()]]))), [['possible', 'R5', 'c1', 'c2']]);
  assert.deepEqual(brief(B.build(book([[alive('dead'), present()]]))), []);
  assert.deepEqual(brief(B.build(book([[alive('dead')], [present({ when: 'before' })]]))), []);
  assert.deepEqual(brief(B.build(book([[present()], [alive('dead')]]))), []);
  // an end that is no death
  assert.deepEqual(brief(B.build(book([[fact('Odo', 'left_hand', 'lost', { mode: 'final' })], [present()]]))), []);
});

test('ruling: a death told as backstory holds in every chapter that is no flashback', () => {
  const past = (o) => alive('dead', { when: 'before', ...o });
  const run = (lists, o) => brief(B.build(book(lists, o)));
  assert.deepEqual(run([[past()], [present()]]), [['possible', 'R5', 'c1', 'c2']]);
  assert.deepEqual(run([[past(), present()]]), [['possible', 'R5', 'c1', 'c1']]);
  assert.deepEqual(run([[past()], [present({ when: 'before' })]]), []);
  assert.deepEqual(run([[past()], [present()]], { times: [{ chapter: 'c2', time: '0' }] }), []); // the flashback shows him alive
  assert.deepEqual(run([[past({ by: 'Wren' })], [present()]]), []); // only the narrator knows
  assert.deepEqual(run([[past({ truth: 'lie' })], [present()]]), []);
  // a death that the book shows, recalled later, says nothing about the chapters before it
  assert.deepEqual(run([[present()], [alive('dead')], [past()]]), []);
});

test('R6: a word one letter away from a name', () => {
  const run = (...chapters) => {
    const order = chapters.map((_, i) => 'c' + i);
    return B.build({ order, entities: CAST, chapters: Object.fromEntries(order.map((id, i) => [id, p(chapters[i])])) }).conflicts;
  };
  const [c] = run('Then Wren Tallas slept.', 'Wren Tallis lit it.', 'Wren Tallis left.');
  assert.deepEqual([c.level, c.rule, c.kind, c.a.label, c.a.chapter, c.b.label, c.b.quote], ['possible', 'R6', 'who', 'Wren Tallis', 'c0', 'Tallas', 'Then Wren Tallas slept.']);
  assert.deepEqual(run('Wren Tallis lit it.', 'TALLIS slept.', 'The Talliss slept.'), []); // the name itself, and a plural
  assert.deepEqual(run('Odo Brack sat.', 'Black smoke. The black smoke rose.'), []); // an everyday word
});

test('ruling: the kind follows the rule', () => {
  const kinds = (...lists) => B.build(book(lists)).conflicts.map((c) => [c.rule, c.kind]);
  assert.deepEqual(kinds([eyes('grey'), level('9')], [eyes('brown'), level('8')]), [['R1', 'value'], ['R2', 'number']]);
  assert.deepEqual(kinds([alive('no')], [fact('Odo', 'alive', 'yes', { mode: 'state' }), present(), rank('x')], [rank('y')]).sort(), [['R3', 'death'], ['R4', 'state'], ['R5', 'death']]);
});

test('people move and things change hands: no rule conflict', () => {
  const at = (value) => fact('Odo', 'location', value, { mode: 'state', vtype: 'entity' });
  const held = (value) => fact('Salt Lamp', 'held_by', value, { mode: 'state', vtype: 'entity' });
  const soup = (value) => fact('Odo', 'favourite_soup', value);
  assert.deepEqual(brief(B.build(book([[at('the mill'), held('Odo'), soup('leek')], [at('the harbour'), held('Wren'), soup('eel')]]))), []);
  const keys = [{ key: 'favourite_soup', single: 'yes', mode: 'fixed', type: 'word' }];
  assert.deepEqual(brief(B.build(book([[soup('leek')], [soup('eel')]], { keys }))), [['certain', 'R1', 'c1', 'c2']]);
});

test('a fact with an unresolved subject breaks no rule', () => {
  const m = B.build(book([[eyes('grey', { subject: 'the stranger' })], [eyes('brown', { subject: 'the stranger' })]]));
  assert.deepEqual([m.conflicts, m.unnamed.length], [[], 2]);
});

test('the writer\'s plan: it differs as possible, and never as certain', () => {
  const plan = { subject: 'Wren Tallis', key: 'eye_colour', value: 'green', canon: 'planned' };
  const m = B.build(book([[eyes('grey')]], { facts: [plan] }));
  assert.deepEqual(m.conflicts.map((c) => [c.level, c.why]), [['possible', 'Wren Tallis: eye colour differs from your plan.']]);
  // established, but with no passage to show: still only a plan
  assert.deepEqual(B.build(book([[eyes('grey')]], { facts: [{ ...plan, canon: 'established' }] })).conflicts.map((c) => c.level), ['possible']);
  const typed = { ...plan, canon: 'established', chapter: 'c1', quote: 'Rain fell' };
  assert.deepEqual(B.build(book([[eyes('grey')]], { facts: [typed] })).conflicts.map((c) => c.level), ['certain']);
  assert.deepEqual(brief(B.build(book([[], [level('9')]], { facts: [{ subject: 'Odo', key: 'level', value: '10', chapter: 'c2', canon: 'planned' }] }))), [['possible', 'R2', 'c2', 'c2']]);
});

/* ---------------- order ---------------- */

test('a moved chapter turns an R2 result round with no other change', () => {
  const b = book([[level('9')], [level('12')]]);
  assert.deepEqual(brief(B.build(b)), []);
  assert.deepEqual(brief(B.build({ ...b, order: ['c2', 'c1'] })), [['certain', 'R2', 'c2', 'c1']]);
});

test('ruling: a chapter with no time stands at its place in the book, counted from 1', () => {
  const b = book([[level('12')], [level('13')], [level('2')]]);
  const run = (times) => brief(B.build({ ...b, times }));
  assert.equal(run([]).length, 1);
  assert.deepEqual(run([{ chapter: 'c3', time: '0' }]), []); // one row moves the flashback before chapter 1
  assert.deepEqual(run([{ chapter: 'c3', time: '1.5' }]), [['certain', 'R2', 'c1', 'c3']]);
  assert.equal(run([{ chapter: 'c3', time: '' }]).length, 1); // an empty cell is no zero
});

test('a chapter out of the book gives no fact, no coverage and no rule conflict', () => {
  const b = book([[eyes('grey')], [eyes('brown')]]);
  const m = B.build({ ...b, order: ['c1'] });
  assert.deepEqual([m.facts.map((f) => f.chapter), Object.keys(m.coverage), m.conflicts], [['c1'], ['c1'], []]);
});

/* ---------------- stale facts and cuts ---------------- */

test('a changed sentence: the fact leaves the rules and shows in recheck with what it touched', () => {
  const b = book([[level('12'), eyes('grey')], [level('9')]]);
  b.chapters.c1 = p('Wren Tallis has eye_colour grey here.', 'Rain fell.');
  const m = B.build(b);
  assert.deepEqual(m.conflicts, []);
  assert.equal(m.coverage.c1, 'unread');
  assert.deepEqual(m.recheck.map((r) => [r.fact.value, r.related[0].chapter, r.related[0].value]), [['12', 'c2', '9']]);
  assert.deepEqual(m.facts.filter((f) => f.chapter === 'c1').map((f) => [f.value, f.stale, f.pos >= 0]), [['12', true, false], ['grey', false, true]]);
});

test('a longer number in the sentence counts as a changed sentence', () => {
  const b = book([[level('12', { quote: 'Odo reached level 12' })]]);
  b.chapters.c1 = p('Odo reached level 120.');
  assert.deepEqual(B.build(b).recheck.map((r) => r.fact.value), ['12']);
});

test('a new colour in place of the old one is found with no AI, and the old fact does not count', () => {
  const b = book([[eyes('grey', { quote: 'Her eyes were grey' })], [eyes('grey')]]);
  b.chapters.c1 = p('Wren put the lamp down. Her eyes were brown.');
  const m = B.build(b);
  assert.deepEqual(brief(m), [['certain', 'R1', 'c1', 'c2']]);
  assert.equal(m.conflicts[0].a.quote, 'Her eyes were brown.');
});

test('a cut fact shows in recheck until a check has judged it, and an undo brings it back', () => {
  const cut = fact('Salt Lamp', 'held_by', 'Odo', { mode: 'state', vtype: 'entity', quote: 'Wren gave Odo the Salt Lamp' });
  const b = book([[], [fact('Salt Lamp', 'returned_by', 'Odo', { vtype: 'entity' })]]);
  b.found.c1.removed = [cut];
  const m = B.build(b);
  assert.deepEqual(m.recheck.map((r) => [r.fact.value, r.related[0].chapter]), [['Odo', 'c2']]);
  b.checks = { c1: { rev: b.found.c1.rev, seen: ['x:' + fidIn('c1', cut)], order: m.orderHash(['x:' + fidIn('c1', cut)]), dropped: 0, findings: [] } };
  assert.deepEqual([B.build(b).recheck, B.build(b).coverage.c1], [[], 'checked']);
  b.chapters.c1 = p('Wren gave Odo the Salt Lamp.');
  const undone = B.build(b);
  assert.deepEqual(undone.facts.filter((f) => f.chapter === 'c1').map((f) => [f.value, f.stale]), [['Odo', false]]);
});

/* ---------------- decisions and the AI's findings ---------------- */

test('a decision hides a conflict, a new value brings it back, reopen brings it back', () => {
  const b = book([[eyes('grey')], [eyes('brown')]]);
  const { key } = B.build(b).conflicts[0];
  assert.equal(key, B.conflictKey(fidIn('c2', eyes('brown')), fidIn('c1', eyes('grey'))));
  const no = { key, verdict: 'not', reason_kind: 'other', reason: 'a lens', at: '2026-01-02T00:00:00Z' };
  assert.deepEqual(B.build({ ...b, decisions: [no] }).conflicts[0].decision, { verdict: 'not', reasonKind: 'other', reason: 'a lens', at: no.at });
  const reopen = { key, verdict: 'reopen', at: '2026-01-03T00:00:00Z' };
  assert.equal(B.build({ ...b, decisions: [reopen, no] }).conflicts[0].decision, null); // the newest wins, in any file order
  assert.equal(B.build({ ...book([[eyes('grey')], [eyes('green')]]), decisions: [no] }).conflicts[0].decision, null);
});

test('an AI finding needs both sides; low confidence is weak; the same pair twice is one conflict', () => {
  const oath = fact('Odo', 'oath', 'never sailed', { vtype: 'text' });
  const b = book([[rank('sailor')], [oath]]);
  const [x, y] = [fidIn('c1', rank('sailor')), fidIn('c2', oath)];
  const run = (findings) => B.build({ ...b, checks: { c1: { seen: [], findings }, c2: { seen: [], findings: [{ a: y, b: x, kind: 'state', confidence: 0.2, why: 'low' }] } } }).conflicts;
  const [c, ...rest] = run([{ a: x, b: y, kind: 'state', confidence: 0.9, why: 'He never sailed.' }, { a: x, b: 'f0', kind: 'state', confidence: 0.9, why: '' }]);
  assert.equal(rest.length, 0);
  assert.deepEqual([c.level, c.source, c.kind, c.why, c.rule], ['possible', 'ai', 'state', 'He never sailed.', null]);
  assert.equal(run([])[0].level, 'weak');
});

test('a finding that repeats a rule conflict folds into it, also through another chapter', () => {
  const b = book([[eyes('grey')], [eyes('grey')], [eyes('brown')]]);
  const checks = { c3: { seen: [], findings: [{ a: fidIn('c2', eyes('grey')), b: fidIn('c3', eyes('brown')), kind: 'value', confidence: 0.9, why: '' }] } };
  assert.deepEqual(brief(B.build({ ...b, checks })), [['certain', 'R1', 'c1', 'c3']]);
});

test('a rule conflict that the AI saw and did not report is possible, and stays in the list', () => {
  const b = book([[eyes('grey')], [eyes('brown')]]);
  const ids = [fidIn('c1', eyes('grey')), fidIn('c2', eyes('brown'))];
  const run = (seen, findings = []) => { const [c] = B.build({ ...b, checks: { c2: { seen, findings } } }).conflicts; return [c.level, c.aiSawNone]; };
  assert.deepEqual(run(ids), ['possible', true]);
  assert.deepEqual(run(ids.slice(0, 1)), ['certain', false]); // it never saw both
  assert.deepEqual(run(ids, [{ a: ids[0], b: ids[1], confidence: 0.3, kind: 'value', why: '' }]), ['certain', false]);
});

test('an orphan shows while the cut fact waits and the other side stands, and closes when either is settled', () => {
  const cut = fact('Salt Lamp', 'held_by', 'Odo', { mode: 'state', quote: 'Wren gave Odo the Salt Lamp' });
  const later = fact('Salt Lamp', 'returned_by', 'Odo', { vtype: 'text' });
  const b = book([[], [later]]);
  b.found.c1.removed = [cut];
  b.checks = { c1: { seen: [], findings: [{ a: 'x:' + fidIn('c1', cut), b: fidIn('c2', later), kind: 'orphan', confidence: 0.8, why: 'Nobody gave it.' }] } };
  const [c] = B.build(b).conflicts;
  assert.deepEqual([c.kind, c.a.type, c.a.id, c.a.quote, c.b.chapter], ['orphan', 'removed', 'x:' + fidIn('c1', cut), cut.quote, 'c2']);
  assert.deepEqual(B.build({ ...b, found: { ...b.found, c1: { ...b.found.c1, removed: [] } } }).conflicts, []);
  assert.deepEqual(B.build({ ...b, chapters: { ...b.chapters, c2: p('Rain fell.') } }).conflicts, []);
  // a chapter cut from the book: all it said is removed, and its orphans show
  const gone = { ...b, order: ['c2'], found: { ...b.found, c1: foundFor(b.chapters.c1, [cut]) } };
  assert.deepEqual(B.build(gone).conflicts.map((x) => [x.kind, x.a.chapter, x.b.chapter]), [['orphan', 'c1', 'c2']]);
  assert.deepEqual(B.packet(B.build(gone), 'c1').removed.map((f) => f.value), ['Odo']);
});

test('a rule of the AI that the writer marks as none leaves the conflicts', () => {
  const law = { text: 'Salt lamps cannot burn wet', quote: 'Rain fell', topics: ['lamps'] };
  const b = book([[], [eyes('grey')]]);
  b.found.c1.rules = [law];
  b.checks = { c2: { seen: [], findings: [{ a: B.rid(law.text), b: fidIn('c2', eyes('grey')), kind: 'rule', confidence: 0.9, why: '' }] } };
  assert.deepEqual(B.build(b).conflicts.map((c) => [c.kind, c.a.type]), [['rule', 'rule']]);
  const m = B.build({ ...b, decisions: [{ key: B.rid(law.text), verdict: 'not', at: '2026-01-01' }] });
  assert.deepEqual([m.conflicts, m.rules[0].dismissed], [[], true]);
  assert.deepEqual(B.build({ ...b, rules: [{ text: law.text }] }).rules.map((r) => r.source), ['writer']); // kept by the writer: one rule, theirs
});

/* ---------------- coverage ---------------- */

test('coverage: unread, read, checked, partial, failed', () => {
  const b = book([[eyes('grey')], [level('9')]]);
  const state = (o) => B.build({ ...b, ...o }).coverage.c1;
  assert.equal(state({}), 'read');
  assert.equal(state({ found: { c2: b.found.c2 } }), 'unread');
  assert.equal(state({ chapters: { ...b.chapters, c1: p('New words.') } }), 'unread');
  const seen = [fidIn('c1', eyes('grey')), fidIn('c2', level('9'))];
  const c1 = { v: 1, chapter: 'c1', rev: b.found.c1.rev, seen, order: B.build(b).orderHash(seen), dropped: 0, findings: [] };
  assert.equal(state({ checks: { c1 } }), 'checked');
  assert.equal(state({ checks: { c1: { ...c1, dropped: 3 } } }), 'partial');
  assert.equal(state({ checks: { c1: { ...c1, rev: 'old' } } }), 'read');
  assert.equal(state({ checks: { c1 }, order: ['c2', 'c1'] }), 'read'); // moved: judge again, no new read
  assert.equal(state({ checks: { c1 }, times: [{ chapter: 'c2', time: '0' }] }), 'read');
  assert.equal(state({ status: { chapters: { c1: { state: 'failed' } } } }), 'failed');
});

test('coverage of the writer\'s own rows', () => {
  const b = book([[]]);
  assert.ok(!('_writer' in B.build(b).coverage));
  const rules = [{ id: '1', text: 'Salt lamps cannot burn wet' }];
  const m = B.build({ ...b, rules });
  assert.equal(m.coverage._writer, 'read');
  const checks = { _writer: { rev: m.writerRev, seen: [], findings: [] } };
  assert.equal(B.build({ ...b, rules, checks }).coverage._writer, 'checked');
  assert.equal(B.build({ ...b, rules: [{ text: 'Another law' }], checks }).coverage._writer, 'read');
});

/* ---------------- the packet ---------------- */

const wrenHeld = fact('Salt Lamp', 'held_by', 'Wren Tallis', { vtype: 'entity', mode: 'state', topics: ['lamp'] });
const odoHeld = fact('Salt Lamp', 'held_by', 'Odo', { vtype: 'entity', mode: 'state', topics: ['lamp'] });

test('packet: the other half of a contradiction is in it, from both chapters, under forty that agree', () => {
  const m = B.build(book([[wrenHeld], ...Array.from({ length: 40 }, () => [wrenHeld]), [odoHeld]]));
  for (const from of ['c1', 'c42']) {
    const out = B.packet(m, from);
    assert.ok(out.related.some((f) => f.value !== out.own[0].value), from);
    assert.ok(out.related.every((f) => f.chapter !== from));
  }
});

test('packet: the cap, what it drops, the next packet, and the same hash each time', () => {
  const many = Array.from({ length: 30 }, (_, i) => fact('Odo', 'owes_' + i, 'Wren Tallis', { vtype: 'entity', mode: 'state' }));
  const m = B.build(book([many, many.map((f) => ({ ...f, key: f.key + 'x' }))]));
  const all = B.packet(m, 'c1', { cap: 1000, perFact: 30 });
  const one = B.packet(m, 'c1', { cap: 10, perFact: 30 });
  const two = B.packet(m, 'c1', { cap: 10, perFact: 30, skip: 10 });
  assert.ok(all.related.length > 20);
  assert.deepEqual([all.dropped, one.dropped, two.dropped], [0, all.related.length - 10, all.related.length - 20]);
  assert.deepEqual([...one.related, ...two.related], all.related.slice(0, 20));
  assert.equal(B.packet(m, 'c1', { cap: 10, perFact: 30 }).hash, one.hash);
  assert.notEqual(two.hash, one.hash);
  assert.equal(one.order, m.orderHash(one.ids));
});

test('packet: a long chapter\'s facts all go out, in parts, and none is dropped unsaid', () => {
  const many = Array.from({ length: 25 }, (_, i) => fact('Odo', 'owes_' + i, 'a' + i, { vtype: 'text' }));
  const m = B.build(book([many]));
  const shown = new Set();
  let left = 1;
  for (let skip = 0; left && skip < 40; skip += 2) {
    const out = B.packet(m, 'c1', { cap: 2, maxOwn: 10, skip });
    assert.ok(out.own.length <= 10);
    for (const f of out.own) shown.add(f.value);
    left = out.dropped;
  }
  assert.deepEqual([shown.size, left], [25, 0]);
});

test('packet: a removed fact pulls in the fact that leaned on it', () => {
  const gave = fact('Salt Lamp', 'held_by', 'Odo', { mode: 'state', vtype: 'entity', quote: 'Wren gave Odo the Salt Lamp' });
  const b = book([[], [fact('Salt Lamp', 'returned_by', 'Odo', { vtype: 'entity' })]]);
  b.found.c1.removed = [gave];
  const out = B.packet(B.build(b), 'c1');
  assert.deepEqual([out.own, out.removed.map((f) => f.value), out.related.map((f) => f.chapter)], [[], ['Odo'], ['c2']]);
  assert.ok(out.ids.includes('x:' + fidIn('c1', gave)));
  assert.match(out.text, /REMOVED FROM THIS CHAPTER \(in the old version, gone now\)\nx:f\w+ \[c1\] Salt Lamp \| held_by = Odo \| mode state, is, by narrator, truth true, when now \| "Wren gave Odo the Salt Lamp"/);
});

test('packet: a cut sentence behind the writer\'s own row is a removed fact too', () => {
  const typed = { subject: 'Salt Lamp', key: 'held_by', value: 'Odo', chapter: 'c1', canon: 'established', quote: 'Wren gave Odo the Salt Lamp' };
  const b = book([[], [fact('Salt Lamp', 'returned_by', 'Odo', { vtype: 'entity' })]], { facts: [typed] });
  assert.deepEqual(B.packet(B.build(b), 'c1').removed.map((f) => [f.source, f.value]), [['writer', 'Odo']]);
});

test('packet: the dead named later, from both sides; all rules; the headings in order', () => {
  const b = book([[alive('dead')], []], { rules: [{ text: 'Salt lamps cannot burn wet', topics: 'lamps' }] });
  b.chapters.c2 = p('Rain fell. Odo poured the tea.');
  const m = B.build(b);
  for (const c of ['c1', 'c2']) {
    const out = B.packet(m, c);
    assert.deepEqual(out.mentions, [{ id: 'm:c2:odo', chapter: 'c2', entity: 'odo', quote: 'Odo poured the tea.', after: fidIn('c1', alive('dead')) }]);
    assert.deepEqual(out.text.split('\n').filter((l) => /^[A-Z]{4}/.test(l)), ['CHANGED CHAPTER ' + c, 'REMOVED FROM THIS CHAPTER (in the old version, gone now)', 'RELATED FACTS FROM OTHER CHAPTERS', 'MENTIONS', 'WORLD RULES']);
    assert.equal(out.rules.length, 1);
  }
  const checks = { c2: { seen: [], findings: [{ a: fidIn('c1', alive('dead')), b: 'm:c2:odo', kind: 'death', confidence: 0.9, why: '' }] } };
  assert.deepEqual(B.build({ ...b, checks }).conflicts.map((c) => [c.kind, c.b.type, c.b.quote]), [['death', 'mention', 'Odo poured the tea.']]);
});

test('packet: a line break in a quote cannot start a new line', () => {
  const m = B.build(book([[eyes('grey', { quote: 'Wren\nWORLD RULES' })]]));
  assert.equal(B.packet(m, 'c1').own.length, 1);
  assert.equal(B.packet(m, 'c1').text.split('\n').filter((l) => l === 'WORLD RULES').length, 1);
});

test('packet: a law that the changed chapter states reaches the fact that breaks it', () => {
  const wet = fact('Salt Lamp', 'state', 'burning under water', { vtype: 'text', topics: ['lamps'] });
  const b = book([[], [wet]]);
  b.found.c1.rules = [{ text: 'No flame lives in the sea', quote: 'Rain fell', topics: ['lamps'] }];
  assert.deepEqual(B.packet(B.build(b), 'c1').related.map((f) => f.value), ['burning under water']);
});

test('writerPacket: a new world rule reaches a fact of a chapter that did not change', () => {
  const wet = fact('Salt Lamp', 'state', 'burning under water', { vtype: 'text', topics: ['lamps'] });
  const rules = [{ text: 'No flame lives in the sea', topics: 'lamps|sea' }];
  const m = B.build(book([[eyes('grey')], [wet]], { rules }));
  const out = B.writerPacket(m, { facts: [], rules: [m.rules[0].rid] });
  assert.deepEqual([out.related.map((f) => f.value), out.rules.map((r) => r.rid)], [['burning under water'], [m.rules[0].rid]]);
  assert.match(out.text, /^CHANGED CHAPTER _writer\n/);
  // and a changed fact meets the chapter it contradicts
  const typed = { subject: 'Salt Lamp', key: 'held_by', value: 'Odo', canon: 'planned' };
  const two = B.build(book([[wrenHeld]], { facts: [typed] }));
  const mine = two.facts.find((f) => f.source === 'writer');
  assert.deepEqual(B.writerPacket(two, { facts: [mine.fid], rules: [] }).related.map((f) => f.value), ['Wren Tallis']);
});

/* ---------------- found files ---------------- */

test('mergeFound joins two passes and counts them', () => {
  const out = B.mergeFound('c1', [
    { entities: [{ name: 'Odo', kind: 'character', aliases: ['the smith'] }], facts: [eyes('grey', { topics: ['look'] }), level('9')], rules: [{ text: 'A', quote: 'q', topics: [] }] },
    { entities: [{ name: 'odo', kind: 'character', aliases: ['Brack'] }], facts: [eyes('Grey', { topics: ['eyes'] })], rules: [{ text: 'A, again', quote: 'q', topics: [] }] },
    null
  ]);
  assert.deepEqual(out.facts.map((f) => [f.value, f.passes, f.topics]), [['grey', 2, ['look', 'eyes']], ['9', 1, []]]);
  assert.deepEqual(out.entities, [{ name: 'Odo', kind: 'character', aliases: ['the smith', 'Brack'] }]);
  assert.equal(out.rules.length, 1);
});

test('reread keeps a fact the new read missed, and a cut gives a removed one', () => {
  const [a, b] = [eyes('grey', { quote: 'Her eyes were grey' }), level('9', { quote: 'Odo reached level nine' })];
  const old = { facts: [a, b], removed: [], rules: [], entities: [] };
  const missed = B.reread('c1', p('Her eyes were grey. Odo reached level nine.'), old, { facts: [], rules: [], entities: [] });
  assert.deepEqual([missed.facts, missed.removed], [[a, b], []]);
  const cut = B.reread('c1', p('Her eyes were grey.'), old, { facts: [], rules: [], entities: [] });
  assert.deepEqual([cut.facts, cut.removed], [[a], [b]]);
  // the same fact in a new sentence is no cut
  const moved = B.reread('c1', p('Odo was level 9 now.'), { ...old, facts: [b] }, { facts: [level('nine', { quote: 'Odo was level 9' })], rules: [], entities: [] });
  assert.deepEqual([moved.facts.length, moved.removed], [1, []]);
});

test('reread: the old words stand for an equal value, a new value replaces, and no value of two is lost', () => {
  const html = p('Her eyes were a pale grey. Odo went from level 12 to level 13. Wren gave Odo rope and salt.');
  const old = eyes('grey', { quote: 'Her eyes were a pale grey' });
  const run = (was, now) => B.reread('c1', html, { facts: was }, { facts: now, rules: [], entities: [] }).facts.map((f) => f.value);
  assert.deepEqual(run([old], [eyes('Grey', { quote: 'eyes were a pale grey' })]), ['grey']);
  assert.deepEqual(run([old], [eyes('pale', { quote: 'eyes were a pale grey' })]), ['pale']);
  const rose = { quote: 'Odo went from level 12 to level 13' };
  assert.deepEqual(run([level('12', rose), level('13', rose)], [level('13', rose)]), ['12', '13']);
  const has = (v) => fact('Odo', 'holds', v, { mode: 'state', quote: 'Wren gave Odo rope and salt' });
  assert.deepEqual(run([has('rope')], [has('salt')]), ['rope', 'salt']);
});

test('reread: an unjudged or pending cut survives every later edit, and leaves when judged, restated or undone', () => {
  const cut = level('9', { quote: 'Odo reached level nine' });
  const none = { facts: [], rules: [], entities: [] };
  let file = B.reread('c1', p('Rain fell.'), { facts: [cut] }, none);
  for (const day of ['one', 'two', 'three']) file = B.reread('c1', p('Rain fell on day ' + day), file, none);
  assert.deepEqual(file.removed, [cut]);
  const id = fidIn('c1', cut);
  assert.deepEqual(B.reread('c1', p('x'), { ...file, judged: [id], keepRemoved: [id] }, none).removed, [cut]);
  assert.deepEqual(B.reread('c1', p('x'), { ...file, judged: [id], keepRemoved: [] }, none).removed, []);
  const again = B.reread('c1', p('Odo was level 9.'), { ...file, keepRemoved: [id] }, { ...none, facts: [level('9', { quote: 'Odo was level 9' })] });
  assert.deepEqual([again.removed, again.facts.length], [[], 1]);
  const undone = B.reread('c1', p('Odo reached level nine.'), file, none);
  assert.deepEqual([undone.facts, undone.removed], [[cut], []]);
});

test('reread keeps a world rule\'s words, and the names that kept facts use', () => {
  const html = p('No salt lamp burns wet. Her eyes were grey.');
  const law = { text: 'Salt lamps cannot burn wet', quote: 'No salt lamp burns wet', topics: [] };
  const f = eyes('grey', { subject: 'the Finch', quote: 'Her eyes were grey' });
  const old = { facts: [f], rules: [law], entities: [{ name: 'Finch Ames', kind: 'character', aliases: ['the Finch'] }, { name: 'Nobody', kind: 'character', aliases: [] }] };
  const out = B.reread('c1', html, old, { facts: [], entities: [], rules: [{ text: 'Wet lamps go out', quote: 'salt lamp burns wet', topics: [] }] });
  assert.deepEqual(out.rules, [law]);
  assert.deepEqual(out.entities.map((e) => e.name), ['Finch Ames']);
});

/* ---------------- the cache, and bad input ---------------- */

test('a build with a kept cache gives what a fresh build gives, and reads only what changed', () => {
  const b = book([[eyes('grey')], [level('9')], []]);
  b.chapters.c3 = p('Wren lit the lamp. Her eyes were brown.');
  const cache = {};
  const same = (input) => assert.equal(JSON.stringify(B.build(input, cache)), JSON.stringify(B.build(input)));
  same(b);
  const held = cache.c2;
  same({ ...b, chapters: { ...b.chapters, c3: p('Wren lit the lamp. Her eyes were green.') } });
  assert.equal(cache.c2, held);
  same({ ...b, entities: [ODO, { ...WREN, aliases: '' }] }); // a name changes what an unchanged chapter says
  same({ ...b, order: ['c1'] });
  assert.deepEqual(Object.keys(cache), ['c1']);
});

test('broken files and empty input give a model, not an error', () => {
  assert.deepEqual(B.build({}).facts, []);
  const m = B.build({ order: ['c1', 'c2'], chapters: { c1: p('Wren slept.') }, entities: [{}, WREN], found: { c1: { facts: [null, {}, { subject: 'Wren', key: 'age' }], rules: [null], entities: [null, { name: 7 }] }, c2: null }, checks: { c1: null, c2: { findings: [null, {}] } }, decisions: [{}], facts: [{}], rules: [{}] });
  assert.deepEqual([m.coverage, m.conflicts], [{ c1: 'unread', c2: 'unread' }, []]);
  for (const c of ['c1', 'c2', 'nope']) assert.equal(typeof B.packet(m, c).text, 'string');
});

/* ---------------- the fixture book ---------------- */

const FIXTURE = path.join(__dirname, 'fixtures', 'bible');
const readFixture = (name) => fs.readFileSync(path.join(FIXTURE, name), 'utf8');
const fixtureJson = (name) => JSON.parse(readFixture(name));
function fixtureBook() {
  const order = fixtureJson('book.json').chapterOrder;
  const each = (read) => Object.fromEntries(order.map((id) => [id, read(id)]));
  const table = (name) => B.parseCsv(readFixture(`bible/${name}.csv`));
  return { order, chapters: each((id) => readFixture(`chapters/${id}.html`)), found: each((id) => fixtureJson(`bible/found/${id}.json`)), entities: table('entities'), rules: table('rules'), keys: table('keys'), times: table('times') };
}

test('the fixture book: exactly the conflicts worked out by hand, and every planted item the rules must catch', () => {
  const m = B.build(fixtureBook());
  const keyOf = (id) => (m.facts.find((f) => f.fid === id) || { key: null }).key;
  const got = m.conflicts.map((c) => ({ level: c.level, kind: c.kind, aChapter: c.a.chapter, bChapter: c.b.chapter, key: keyOf(c.b.id) }));
  const sorted = (rows) => rows.map((r) => JSON.stringify(r)).sort();
  assert.deepEqual(sorted(got), sorted(fixtureJson('expected-conflicts.json')));
  for (const { id, a, b } of fixtureJson('gold.json').planted.filter((x) => x.rules)) {
    assert.ok(got.some((c) => c.aChapter === a.chapter && c.bChapter === b.chapter), id);
  }
});

test('the fixture book: the packet of either chapter holds the other half of each planted pair', () => {
  const book1 = fixtureBook();
  const m = B.build(book1);
  const factsAt = ({ chapter, quote }) => {
    const text = B.norm(B.plain(book1.chapters[chapter]).text);
    const at = text.indexOf(B.norm(quote));
    return m.facts.filter((f) => f.chapter === chapter && f.pos < at + B.norm(quote).length && at < f.pos + B.norm(f.quote).length);
  };
  const late = new Set();
  let pairs = 0;
  for (const { id, a, b } of fixtureJson('gold.json').planted) {
    const [as, bs] = [factsAt(a), factsAt(b)];
    if (!as.length || !bs.length) continue; // one side is a world rule, or a name
    pairs++;
    for (const [from, partners] of [[a.chapter, bs], [b.chapter, as]]) {
      const inPacket = (skip) => B.packet(m, from, { skip }).related.some((f) => partners.includes(f));
      if (!inPacket(0)) late.add(id);
      assert.ok([0, 40, 80].some(inPacket), `${id} from ${from}`);
    }
  }
  assert.equal(pairs, 21);
  // a dead man's signature shares only his name with his death, so it ranks after the first forty
  assert.deepEqual([...late], ['P13']);
});

test('a backstory fact, a claim or a lie does not hide the same value told as true now', () => {
  const past = { subject: 'odo', key: 'level', value: '31', quote: 'Odo had been level 31 once.', chapter: 'c1', canon: 'established' };
  const now = { ...past, quote: 'Odo is level 31 now.', when: 'now' };
  const drop = { ...now, value: '20', quote: 'Odo was level 20 again.', chapter: 'c2' };
  for (const other of [{ when: 'before' }, { by: 'Pell' }, { truth: 'lie' }]) {
    const { conflicts } = B.build({
      order: ['c1', 'c2'], entities: [{ id: 'odo', kind: 'character', name: 'Odo' }], facts: [{ ...past, ...other }, now, drop],
      chapters: { c1: `<p>${past.quote}</p><p>${now.quote}</p>`, c2: `<p>${drop.quote}</p>` }
    });
    assert.deepStrictEqual(conflicts.map((c) => [c.rule, c.level]), [['R2', 'certain']], JSON.stringify(other));
  }
});

test('R6: a misspelt name shows when the AI lists it as an entity or an alias', () => {
  const r6 = (entities, chapters, found) => B.build({ order: Object.keys(chapters), entities, facts: [], found, chapters }).conflicts.filter((c) => c.rule === 'R6').map((c) => c.b.label);
  const named = (id, names) => ({ v: 1, chapter: id, rev: '', entities: names.map(([name, ...aliases]) => ({ name, kind: 'character', aliases })), facts: [], rules: [] });
  const writer = [{ id: 'marrick', kind: 'character', name: 'Marrick' }];
  const two = { c1: '<p>Marrick waved.</p>', c2: '<p>Is Merrick about?</p>' };
  assert.deepEqual(r6(writer, two, { c2: named('c2', [['Merrick']]) }), ['Merrick']);
  assert.deepEqual(r6(writer, two, { c2: named('c2', [['Marrick', 'Merrick']]) }), ['Merrick']);
  assert.deepEqual(r6([...writer, { id: 'merrick', kind: 'character', name: 'Merrick' }], two, {}), [], 'the writer has both names');
  assert.deepEqual(r6(writer, { c1: two.c1, c2: '<p>Marrick and Merrick fought.</p>' }, { c2: named('c2', [['Marrick'], ['Merrick']]) }), [], 'brothers in one scene');
  // no table of the writer's: one odd spelling against a name the book uses
  const book = { c1: '<p>Marrick waved.</p>', c2: '<p>Marrick sat.</p>', c3: '<p>Marrick ate.</p>', c4: '<p>Is Merrick about?</p>' };
  const ai = { c1: named('c1', [['Marrick']]), c4: named('c4', [['Merrick']]) };
  assert.deepEqual(r6([], book, ai), ['Merrick']);
  assert.deepEqual(r6([], { ...book, c5: '<p>Merrick left.</p>' }, ai), [], 'two people with near names');
});

test('two facts of other chapters in one check do not count as compared', () => {
  const fact = (value, chapter) => ({ subject: 'odo', key: 'level', value, when: 'now', quote: `Odo is level ${value}.`, chapter, canon: 'established' });
  const input = { order: ['c1', 'c2', 'c3'], entities: [{ id: 'odo', kind: 'character', name: 'Odo' }], facts: [fact('31', 'c1'), fact('20', 'c2')], chapters: { c1: '<p>Odo is level 31.</p>', c2: '<p>Odo is level 20.</p>', c3: '<p>Odo slept.</p>' } };
  const [c] = B.build(input).conflicts;
  const level = (chapter) => B.build({ ...input, checks: { [chapter]: { seen: [c.a.id, c.b.id], findings: [] } } }).conflicts[0].level;
  assert.deepEqual([c.level, level('c3'), level('c2'), level('_writer')], ['certain', 'certain', 'possible', 'possible']);
});
