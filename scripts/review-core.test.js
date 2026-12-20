'use strict';

// The editor's review without a window and without an AI (review.js): the
// guard, which lets an AI change spelling and punctuation and nothing else,
// where a fix stands, the fixes of fixed code, habit counts, and the model the
// pages draw. Every name and sentence here is invented for these tests.
//
// The second part of the guard's tests is an attack: each row is a change of
// meaning that an earlier version let through, or could have.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const B = require('../bible.js');
const R = require('../review.js');

// The stand-in for the dictionary: every word is right but these, each with
// the dictionary's suggestions
const WRONG = {
  recieved: ['received', 'relieved'], brigde: ['bridge', 'brigade'], beleive: ['believe'], wether: ['weather', 'whether'], dont: ["don't", 'done'], alot: ['allot', 'a lot'],
  glimmerwort: [], glimmerworts: [], veyra: ['vera'], veyras: [], dormwarden: ['dorm warden'], "nothin": ['nothing'], doin: ['doing'], nooo: ['no'], gonna: ['gone'], creeped: ['crept'],
  jumpd: ['jumped', 'jumps', 'jump'], didnt: ["didn't", 'did'], wouldnt: ["wouldn't"], unhelpfull: ['unhelpful', 'helpful'], noone: ['none', 'one'], nto: ['to', 'not'], teh: ['the'], brlge: [],
  em: ['them'], shes: ["she's"], lanturn: ['lantern'], thecat: [], recéived: [], zeppra: [], didn: ["didn't", 'did'], nhappy: ['happy', 'unhappy'], anhappy: ['unhappy', 'happy'], "couldd't": ["couldn't", 'could']
};
const known = (w) => !Object.hasOwn(WRONG, w.toLowerCase()) && !/[^a-z'’é]/i.test(w);
const OWN = new Set(['Veyra', 'glimmerwort', 'dormwarden']);
const CTX = { known, suggest: (w) => WRONG[w.toLowerCase()] || [], own: (w) => OWN.has(w), box: false, inSpeech: false, english: true };
const ask = (before, after, o = {}) => {
  const { pre, post, ...ctx } = o;
  return R.guard({ before, after, ...(pre === undefined ? {} : { pre, post }) }, { ...CTX, ...ctx });
};
const short = (r) => (r.ok ? `${r.group} ${r.kind}` : r.byHand ? 'hand' : 'drop');
const all = (rows) => {
  for (const [before, after, want, o] of rows) {
    const r = ask(before, after, o);
    assert.equal(short(r), want, `${before} -> ${after}: ${r.why || ''}`);
  }
};
const p = (...lines) => lines.map((l) => `<p>${l}</p>`).join('');

/* ---------------- the guard ---------------- */

test('the guard gives every row of the design its group or its refusal', () => {
  all([
    ['recieved a letter', 'received a letter', 'sure misspelling'],
    ['the brigde', 'the bridge', 'sure misspelling'],
    ['“I beleive you,” he said', '“I believe you,” he said', 'check misspelling', { inSpeech: true }],
    ['the wether turned', 'the weather turned', 'sure misspelling'],
    ['a pear of boots', 'a pair of boots', 'check soundalike'],
    ['over their by the wall', 'over there by the wall', 'check soundalike'],
    ['to tired to stand', 'too tired to stand', 'check soundalike'],
    ['form the north', 'from the north', 'check soundalike'],
    ['he past the gate', 'he passed the gate', 'hand'],
    ['the cat laid on the step', 'the cat lay on the step', 'hand'],
    ['fog creeped in', 'fog crept in', 'hand'],
    ['the road winded up', 'the road wound up', 'hand'],
    ['she walk home', 'she walked home', 'hand'],
    ['he ran, they run', 'he ran, they ran', 'hand'],
    ['all her belongs', 'all her belongings', 'hand'],
    ['the sailor hat', 'the sailor’s hat', 'hand'],
    ['not drop left', 'not a drop left', 'hand'],
    ['said softly', 'whispered', 'hand'],
    ['the old gray dog', 'the gray old dog', 'hand'],
    ['It was very cold.', 'It was cold.', 'hand'],
    ['was glad', 'was sad', 'hand'],
    ['when its raining', 'when it’s raining', 'check apostrophe'],
    ['the captains chair', 'the captain’s chair', 'check apostrophe'],
    ['dont wait', "don't wait", 'check apostrophe'],
    ['“Fine”, she said', '“Fine,” she said', 'check punct'],
    ['Sit down Tomas', 'Sit down, Tomas', 'check punct'],
    ['well known', 'well-known', 'check punct'],
    ['“No.” she turned away', '“No.” She turned away', 'check capital'],
    ['“Wait.” He said', '“Wait,” he said', 'check capital'],
    ['“Where were you.”', '“Where were you?”', 'call tone'],
    ['he waited; then', 'he waited, then', 'hand'],
    ['She stopped. Then ran.', 'She stopped—then ran.', 'hand'],
    ['Wait... what', 'Wait… what', 'hand'],
    ['red green blue gold', 'red, green, blue, gold.', 'hand'],
    ['He went went out', 'He went out', 'check doubled'],
    ['she had had enough', 'she had enough', 'check doubled'],
    ['alot of rain', 'a lot of rain', 'check join'],
    ['every one knew', 'everyone knew', 'check join'],
    ['over there', 'overt here', 'drop'],
    ['the glimmerwort', 'the glimmerworm', 'drop'],
    ['Veyra said', 'Vera said', 'drop'],
    ['the dormwarden', 'the dorm warden', 'drop'],
    ['nothin’ doin’', 'nothing doin’', 'drop'],
    ['Nooo', 'No', 'drop'],
    ['gonna rain', 'going to rain', 'hand'],
    ['[Skill gained: Ember Step  Lv 2]', '[Skill gained: Ember Step, Lv 2]', 'drop', { box: true }],
    ['He said "no".', 'He said “no.”', 'hand'],
    ['42 crates', '24 crates', 'hand']
  ]);
  assert.equal(ask('dont wait', "don't wait").after, 'don’t wait');
});

test('the limits: a line break, a digit, 81 characters, a fourth mark, a new straight quote', () => {
  all([
    ['helo', 'hello\nthere', 'drop'],
    ['helo', 'hello\u2028', 'drop'],
    ['mark7 here', 'mark8 here', 'hand'],
    ['a'.repeat(40) + ' ' + 'b'.repeat(40), 'a'.repeat(40) + ', ' + 'b'.repeat(40), 'hand'],
    ['a'.repeat(39) + ' ' + 'b'.repeat(39), 'a'.repeat(39) + ', ' + 'b'.repeat(39), 'check punct'],
    ['red green blue gold', 'red, green, blue, gold', 'check punct'],
    ['red green blue gold tin', 'red, green, blue, gold, tin', 'hand'],
    ['Go, he said', '"Go, he said', 'hand'],
    ['Go', '', 'drop'],
    ['Go', 'Go', 'drop'],
    ["I don't know", 'I don’t know', 'drop'] // nothing to fix but the shape of the mark
  ]);
  for (const bad of [null, undefined, {}, { before: 1, after: 2 }, { before: 'a' }, { before: ['a'], after: ['b'] }]) assert.equal(R.guard(bad, CTX).ok, false);
});

test('with no dictionary one changed word is a "word", and an added word is refused', () => {
  const ctx = { own: () => false, box: false, inSpeech: false, english: true };
  assert.deepEqual(R.guard({ before: 'recieved', after: 'received' }, ctx), { ok: true, kind: 'word', group: 'check', after: 'received' });
  assert.equal(R.guard({ before: 'end was number', after: 'end was a number' }, ctx).byHand, true);
  assert.equal(R.guard({ before: 'they run', after: 'they ran' }, ctx).byHand, true);
  assert.equal(R.guard({ before: 'he left; she', after: 'he left—she' }, ctx).byHand, true);
});

test('a word the dictionary has not answered for stops the fix', () => {
  const r = ask('the brigde', 'the bridge', { known: (w) => (w === 'bridge' ? undefined : known(w)) });
  assert.deepEqual([r.ok, r.byHand], [false, false]);
  assert.equal(ask('the brigde', 'the bridge', { suggest: () => undefined }).ok, false);
});

test('outside English two dictionary words are never swapped, and a misspelling passes', () => {
  all([
    ['a pear of boots', 'a pair of boots', 'hand', { english: false }],
    ['when its raining', 'when it’s raining', 'hand', { english: false }],
    ['every one knew', 'everyone knew', 'hand', { english: false }],
    ['the brigde', 'the bridge', 'sure misspelling', { english: false }],
    ['Sit down Tomas', 'Sit down, Tomas', 'check punct', { english: false }]
  ]);
});

test('small words that carry the meaning go to By hand; the named sets stay', () => {
  const pairs = ['now not', 'not now', 'he she', 'his him', 'her he', 'the they', 'we me', 'my me', 'nor not', 'none one', 'never ever', 'sing sang', 'sung sang', 'hid had', 'fall fell',
    'grew grow', 'know now', 'this these', 'you your', 'our your', 'where there', 'here there', 'choose chose', 'man men', 'is in', 'was has', 'would could', 'or of', 'five fine', 'a an'];
  all(pairs.map((x) => [...x.split(' '), 'hand']));
  const sets = [['its', 'it’s'], ['their', 'there', 'they’re'], ['your', 'you’re'], ['whose', 'who’s'], ['to', 'too', 'two'], ['then', 'than'], ['of', 'off'], ['were', 'where'], ['lead', 'led'], ['lose', 'loose']];
  for (const set of sets) for (const a of set) for (const b of set) if (a !== b) assert.equal(ask(a, b).group, 'check', `${a} -> ${b}`);
});

test('the Sure group holds only what needs no look', () => {
  all([
    ['the brigde', 'the bridge', 'check misspelling', { suggest: () => ['ridge'] }], // not in the list
    ['the brigde', 'the bridge', 'check misspelling', { suggest: undefined }],
    ['the brigde', 'the bridge', 'check misspelling', { inSpeech: true }],
    ['the brigde .', 'the bridge.', 'check misspelling'],
    ['the brigde.', 'the bridge?', 'call misspelling'],
    ['the Brigde', 'the Bridge', 'check misspelling'], // maybe a name
    ['he jumpd', 'he jumps', 'check misspelling'],
    ['he jumpd', 'he jump', 'check misspelling'],
    ['teh end', 'the end', 'sure misspelling']
  ]);
});

/* ---------------- the attack ---------------- */

test('attack: a lost "not", "un-" or "no" is refused however small the edit', () => {
  all([
    ['I didnt go', 'I did go', 'hand'],
    ['I didnt go', 'I didn’t go', 'check apostrophe'],
    ['I wouldnt go', 'I couldn’t go', 'hand'],
    ['I don’t go', 'I won’t go', 'hand'],
    ['I can’t go', 'I can go', 'hand'],
    ['an unhelpfull man', 'an helpful man', 'hand'],
    ['an unhelpfull man', 'an unhelpful man', 'sure misspelling'],
    ['noone came', 'one came', 'hand'],
    ['he is nto here', 'he is to here', 'hand'],
    ['he is nto here', 'he is not here', 'check misspelling'],
    ['not able', 'notable', 'hand'],
    ['notable', 'not able', 'hand'],
    ['a moral man', 'a amoral man', 'hand'],
    ['an anhappy man', 'an happy man', 'hand'], // a nearer word is in the dictionary's list
    ['an anhappy man', 'an unhappy man', 'check misspelling'],
    ['he couldd’t go', 'he could go', 'hand'],
    ['he didn go', 'he did go', 'hand'],
    ['a nhappy man', 'a happy man', 'hand']
  ]);
});

test('attack: real words are not joined or split into others', () => {
  all([
    ['therapist', 'the rapist', 'hand'],
    ['a way', 'away', 'hand'],
    ['so on', 'soon', 'hand'],
    ['may be', 'maybe', 'hand'],
    ['I resign', 'I re-sign', 'hand'],
    ['at 9 a.m. today', 'at 9 am. today', 'hand'],
    ['grade d work', 'graded work', 'hand'],
    ['every one of them', 'everyone of them', 'hand'],
    ['every one', 'everyone', 'hand', { pre: 'She met ', post: ' of them.' }],
    ['it s cold', 'it’s cold', 'check join'],
    ['threw her self flat', 'threw herself flat', 'check join'],
    ['‘Nothin’ here', '‘No thin’ here', 'drop']
  ]);
});

test('attack: an apostrophe does not make another word', () => {
  all([
    ['we’re here', 'were here', 'hand'],
    ['were here', 'we’re here', 'hand'],
    ['well go', 'we’ll go', 'hand'],
    ['she’ll', 'shell', 'hand'],
    ['he does', 'he doe’s', 'hand'],
    ['won’t', 'wont', 'hand'],
    ['wont', 'won’t', 'check apostrophe'],
    ['shes right', 'she’s right', 'check apostrophe'],
    ['i’m', 'am', 'hand'],
    ['captain’s men', 'captain men', 'hand'],
    ['over the hill', 'o’er the hill', 'hand']
  ]);
});

test('attack: a mark that moves, a pair of quotation marks, a number', () => {
  all([
    ['she stopped—then ran', 'she—stopped then ran', 'hand'],
    ['one; two three', 'one two; three', 'hand'],
    ['I left. He lied.', '“I left.” He lied.', 'hand'], // telling into speech
    ['“I know he lied.”', 'I know “he lied.”', 'hand'],
    ['“No, I said.”', '“No,” I said.', 'hand'],
    ['he ran - fast', 'he ran fast', 'hand'],
    ['he ran fast', 'he ran - fast', 'hand'],
    ['he ran--fast', 'he ran-fast', 'hand'],
    ['Wait...', 'Wait.', 'hand'],
    ['Wait . . .', 'Wait.', 'hand'],
    ['3.14 miles', '314 miles', 'hand'],
    ['1,000 men', '1.000 men', 'hand'],
    ['at 5 degrees', 'at -5 degrees', 'hand'],
    ['room 1 2', 'room 12', 'hand'],
    ['5 5 men', '5 men', 'hand'],
    ['a long, long road', 'a long road', 'hand'],
    ['know the way', 'know,the way', 'hand'],
    ['know the way', 'know ,the way', 'hand'],
    ['Go there? Go', 'Go there. Go', 'call tone']
  ]);
});

test('attack: look-alike, invisible and accented letters', () => {
  all([
    ['the pear', 'the p\u0430ir', 'drop'], // Cyrillic a
    ['the brigde', 'the br\u0456dge', 'drop'],
    ['the brigde', 'the b\uff52idge', 'drop'], // full width
    ['the bridge', 'the bri\u200bdge', 'hand'],
    ['the bridge', 'the bridge\u200b', 'hand'],
    ['the bridge', 'the\u00a0bridge', 'hand'],
    ['the bridge', 'the bridge\u202e', 'hand'],
    ['the brigde', 'the bridge\ufe0f', 'drop'],
    ['received', 'rece\u0301ived', 'drop'],
    ['a caf\u00e9', 'a cafe\u0301', 'drop'], // the same letters in two writings
    ['the brigde', 'the brld\u0336ge', 'drop']
  ]);
  assert.equal(ask('the kings', 'the \u212aings').after, 'the Kings'); // the Kelvin sign is written out as a plain K
});

test('attack: the edge of a fix does not join the next word, and dialect is seen past it', () => {
  all([
    ['the ', 'the', 'hand'],
    ['cat,', 'cat', 'hand'],
    ['cat,', 'cat', 'check punct', { pre: 'the ', post: ' sat' }],
    ['the ', 'the', 'drop', { pre: 'saw ', post: 'cat sat' }],
    ['nothin', 'nothing', 'drop', { pre: 'There was ', post: '’ here' }],
    ['em', 'them', 'drop', { pre: 'told ’', post: ' so' }],
    ['em', 'them', 'drop', { pre: "told '", post: ' so' }]
  ]);
});

test('attack: the writer\'s words in every form, and case', () => {
  all([
    ['Veyra’s hand', 'Vera’s hand', 'drop'],
    ['the glimmerworts', 'the glimmerwood', 'drop'],
    ['GLIMMERWORT', 'GLIMMERWOOD', 'drop'],
    ['Veyras hand', 'Veyra’s hand', 'check apostrophe'],
    ['Veyra said', 'veyra said', 'drop'],
    ['said Zeppra', 'said zeppra', 'drop'],
    ['i know', 'I know', 'check capital'],
    ['so I know', 'so i know', 'drop'],
    ['the end', 'the END', 'drop'],
    ['one day he ran', 'One Day He ran', 'hand']
  ]);
});

/* ---------------- words and places ---------------- */

test('distance counts a swap of two neighbours as one, and span is the smallest change', () => {
  assert.deepEqual([R.distance('form', 'from'), R.distance('brigde', 'bridge'), R.distance('', 'abc'), R.distance('pear', 'pair'), R.distance('same', 'same')], [1, 1, 3, 2, 0]);
  assert.deepEqual(R.span('its raining', 'it’s raining'), { at: 2, cut: 0, put: '’' });
  for (const [a, b] of [['went went', 'went'], ['aa', 'a'], ['a', 'aa'], ['“Fine”, she', '“Fine,” she'], ['x', 'y'], ['same', 'same']]) {
    const s = R.span(a, b);
    assert.equal(a.slice(0, s.at) + s.put + a.slice(s.at + s.cut), b);
  }
});

test('locate finds one of four equal words, and never guesses', () => {
  const text = 'We came here at dawn. I could here the bell from the gate, and here the road ends. Nobody here spoke.';
  const at = text.indexOf('here the bell');
  const fix = { before: 'here', after: 'hear', ...R.anchor(text, at, 4) };
  assert.deepEqual([fix.pre, fix.post], [text.slice(0, at), ' the bell from the gate, and her']);
  assert.deepEqual(Object.values(R.anchor('x'.repeat(99), 50, 2)).map((x) => x.length), [32, 32]);
  assert.equal(R.locate(text, fix), at);
  const edited = text.replace('at dawn', 'at first light').replace('the bell', 'a bell');
  assert.equal(R.locate(edited, fix), edited.indexOf('here a bell'));
  assert.equal(R.locate(text.replace('could here', 'heard'), fix), -1);
  assert.equal(R.locate('I could here the bell. I could here the bell.', { before: 'here', pre: 'I could ', post: ' the bell.' }), -1);
  // whole words
  assert.equal(R.locate('over there now', { before: 'here', pre: '', post: '' }), -1);
  assert.equal(R.locate('I don’t know', { before: 'don', pre: 'I ', post: '’t know' }), -1);
  assert.equal(R.locate('near 3.14 now', { before: '3', pre: 'near ', post: '.14 now' }), -1);
  assert.equal(R.locate('a well-knwon man', { before: 'knwon', pre: 'a well-', post: ' man' }), 7);
  assert.equal(R.locate('abc', { before: '', pre: '', post: '' }), -1);
});

test('nowPara gives the paragraph that shares the most words, or none below a third', () => {
  const paras = B.plain(p('Rain fell on the harbor all night.', 'Tomas carried the lantern down to the quay and waited.', 'She slept.')).paras;
  assert.equal(R.nowPara(paras, 'Tomas took the lantern to the quay.'), 1);
  assert.equal(R.nowPara(paras, 'The council voted against every proposal.'), -1);
});

test('speech: curly, straight double and single marks, and every doubt counts as speech', () => {
  const at = (text, word) => R.inSpeech(text, text.indexOf(word));
  assert.equal(at('“Go now,” he said.', 'now'), true);
  assert.equal(at('“Go now,” he said.', 'said'), false);
  assert.equal(at('"Go now," he said.', 'now'), true);
  assert.equal(at('"Go now," he said.', 'said'), false);
  assert.equal(at('\'Go now,\' he said.', 'now'), true);
  assert.equal(at('\'Go now,\' he said.', 'said'), false);
  assert.equal(at('‘Go now,’ he said.', 'now'), true);
  assert.equal(at('‘Go now,’ he said.', 'said'), false);
  assert.equal(at('The captain’s men didn’t stop.', 'stop'), false);
  assert.equal(at('He said "go and left.', 'left'), true); // one straight mark
  assert.equal(at('Go now,” he said.', 'now'), true); // the opening mark is missing
  assert.equal(at('— Go now, he said.', 'said'), true);
  assert.equal(at('He told ’em so.', 'so'), false);
});

/* ---------------- fixes with no AI ---------------- */

const found = (...lines) => {
  const r = R.fixedFixes(B.plain(p(...lines)).paras);
  return [...r.fixes.map((f) => [f.p, f.before, f.after]), ...r.byhand.map((h) => [h.p, h.quote])];
};

test('fixed code finds four kinds of slip, with the shortest run of whole words', () => {
  assert.deepEqual(found('Rain.', 'He went went out.'), [[2, 'went went', 'went']]);
  assert.deepEqual(found('“All is fine”, she said.'), [[1, 'fine”,', 'fine,”']]);
  assert.deepEqual(found('He ran , then stopped .'), [[1, 'ran ,', 'ran,'], [1, 'stopped .', 'stopped.']]);
  assert.deepEqual(found('“Did you ?” he said.'), [[1, 'you ?', 'you?']]);
  assert.deepEqual(found('“I know, she said. “Go.”'), [[1, '“I know, she said. “Go.”']]);
  for (const clean of ['She had had enough of that that day.', 'He ran . . . and fell.', 'It cost .5 of it.', 'No, no. An inch and an inch.', '“Fine,” she said.', '"Fine," she said.']) assert.deepEqual(found(clean), [], clean);
  assert.deepEqual(R.fixedFixes(B.plain('<p class="litrpg">Level  up up , now</p>' + p('[The the box ,]')).paras), { fixes: [], byhand: [] });
});

test('speech that runs on into the next paragraph is silent', () => {
  assert.deepEqual(found('“I walked all night.', '“Then I slept.”'), []);
  assert.deepEqual(found('He sat. “I walked all night.', '"Then I slept."'), []);
  assert.deepEqual(found('“I walked all night.', 'He slept.'), [[1, '“I walked all night.']]);
  // a mark missing inside the paragraph shows, whatever comes next
  assert.deepEqual(found('“I walked, he said. “All night.”', '“Then I slept.”').length, 1);
  assert.deepEqual(found('I walked,” he said.', '“Then I slept.”'), [[1, 'I walked,” he said.']]);
});

test('habits count whole words that no hyphen joins, in any case, outside a box', () => {
  const text = 'She felt cold. He FELT it too.\nThe felt-lined box was heartfelt, unfelt. She thought about it.\n[Felt: felt]\nIt’s thought about';
  const out = R.habitCounts(text, [{ id: 'a', words: ['felt'] }, { id: 'b', words: ['thought about'] }, { id: 'c', words: ['it'] }, { id: 'd', words: [] }]);
  assert.deepEqual([out.a.n, out.b.n, out.c.n, out.d.n], [2, 2, 2, 0]);
  assert.equal(R.habitCounts('felt one two three', [{ id: 'a', words: ['felt'] }]).a.per1000, 250);
});

/* ---------------- the model ---------------- */

const CH = p('Tomas carried the lantern down to the quay.', 'The brigde was out.', 'He waited there until the tide turned.');
const NOTE = (id, quote, para) => ({ id, quote, para: para || quote + '.', note: 'Who waits?' });
const READ = {
  v: 1, chapter: 'c1', rev: B.rev(CH), at: '2026-01-02T10:00:00Z', words: 19, letter: 'It works.',
  keepers: [{ id: 'k1', quote: 'until the tide turned', skill: 'image', why: 'It is exact.' }],
  passes: [
    { id: 'p1', title: 'Give Tomas a want', skill: 'want', level: 'story', model: 'k1', notes: [NOTE('n1', 'Tomas carried the lantern', 'Tomas carried the lantern down to the quay.')] },
    { id: 'p2', title: 'Place the bridge', skill: 'blocking', level: 'scene', model: 'kx', notes: [NOTE('n2', 'He waited there', 'He waited there until the tide turned.')] }
  ],
  habits: [{ id: 'h1', label: 'waiting', words: ['waited'], why: '' }],
  grades: { runs: 3, areas: [{ area: 'clarity', grades: ['C+', 'B-', 'B-'], quote: 'q', reason: 'r' }] },
  second: { p1: { verdict: 'better', why: 'He wants it.', at: 'x' } }
};
const fixOf = (text, before, after, o = {}) => ({ before, after, ...R.anchor(text, text.indexOf(before), before.length), why: 'Slip.', ...o });
const TEXT = B.plain(CH).text;
const PROOF = { v: 1, chapter: 'c1', rev: B.rev(CH), at: '2026-01-02T10:00:00Z', words: 500, fixes: [fixOf(TEXT, 'brigde', 'bridge')], byhand: [] };
const model = (o = {}) => {
  const input = { order: ['c1', 'c2'], chapters: { c1: CH, c2: p('Another brigde fell.') }, read: { c1: READ }, proof: { c1: PROOF }, past: [], marks: [], habits: [], brief: 'Dry.', asks: [], status: null, own: [], english: true, ...o };
  const words = R.wordsToCheck(input);
  return R.build({ known: Object.fromEntries(words.map((w) => [w, known(w)])), suggest: WRONG, ...input });
};
const mark = (key, kind, verdict, o = {}) => ({ key, kind, verdict, scope: 'here', reason_kind: '', reason: '', at: '2026-01-03T10:00:00Z', quote: '', label: '', ...o });

test('build: a cut quote is rewritten, and shows the paragraph that stands there now', () => {
  const m = model({ chapters: { c1: CH.replace('Tomas carried the lantern down', 'Tomas took the old lantern down') } }).chapters.c1;
  const [note] = m.passes[0].notes;
  assert.deepEqual([note.state, note.at, note.now], ['rewritten', -1, 'Tomas took the old lantern down to the quay.']);
  assert.deepEqual(m.passes.map((x) => x.ready), [true, false]);
  assert.equal(m.passes[0].model.quote, 'until the tide turned');
  assert.equal(m.passes[1].model, null);
  assert.equal(m.passes[0].second.verdict, 'better');
  assert.equal(m.wordsChanged, 1);
});

test('build: rulings move a pass, reopen brings it back, and the newest row wins', () => {
  const states = (marks) => model({ marks }).chapters.c1.passes.map((x) => [x.id, x.state, x.notes[0].state]);
  assert.deepEqual(states([mark('p1', 'pass', 'done')]), [['p1', 'done', 'open'], ['p2', 'open', 'open']]);
  assert.deepEqual(states([mark('p1', 'pass', 'not', { reason_kind: 'later' })]), [['p2', 'open', 'open'], ['p1', 'later', 'open']]);
  assert.deepEqual(states([mark('p1', 'pass', 'not', { reason_kind: 'purpose' })]), [['p1', 'ruled', 'ruled'], ['p2', 'open', 'open']]);
  const back = mark('p1', 'pass', 'reopen', { at: '2026-01-04T10:00:00Z' });
  assert.deepEqual(states([back, mark('p1', 'pass', 'not')])[0], ['p1', 'open', 'open']);
  assert.deepEqual(states([mark('n2', 'note', 'not')])[1], ['p2', 'open', 'ruled']);
  assert.equal(model({ marks: [mark('n2', 'note', 'not')] }).chapters.c1.passes[1].ready, true);
});

test('build: a fix whose words are gone is skipped, and one the writer took is not', () => {
  assert.deepEqual(model().fixes.map((f) => [f.chapter, f.at, f.after, f.kind, f.group, f.source]), [['c1', TEXT.indexOf('brigde'), 'bridge', 'misspelling', 'sure', 'ai']]);
  const gone = model({ chapters: { c1: CH.replace('The brigde was out', 'Nothing crossed') } });
  assert.deepEqual([gone.fixes.length, gone.skipped.c1], [0, 1]);
  const taken = model({ chapters: { c1: CH.replace('brigde', 'bridge') } });
  assert.deepEqual([taken.fixes.length, taken.skipped.c1], [0, 0]);
});

test('build: a kept misspelling hides the word in every chapter; another kept fix only itself', () => {
  const c2 = p('Another brigde fell.');
  const proof = { c1: PROOF, c2: { ...PROOF, chapter: 'c2', fixes: [fixOf(B.plain(c2).text, 'brigde', 'bridge')] } };
  assert.equal(model({ proof }).fixes.length, 2);
  const id = model({ proof }).fixes[0].id;
  assert.equal(R.keepKey({ before: 'The Brigde', after: 'The Bridge' }, 'misspelling'), 'w:brigde');
  assert.equal(R.keepKey({ id, before: 'went went', after: 'went' }, 'doubled'), id);
  assert.equal(model({ proof, marks: [mark('w:brigde', 'fix', 'keep')] }).fixes.length, 0);

  // the AI and fixed code both find the doubled word: one row, and one keep
  const html = p('He went went out.');
  const text = B.plain(html).text;
  const input = { order: ['c1'], chapters: { c1: html }, read: {}, proof: { c1: { ...PROOF, fixes: [fixOf(text, 'He went went out', 'He went out')] } } };
  const [both, ...rest] = model(input).fixes;
  assert.deepEqual([both.source, rest.length], ['ai', 0]);
  assert.equal(model({ ...input, marks: [mark(both.id, 'fix', 'keep')] }).fixes.length, 0);
});

test('build: two answers for one slip never both show', () => {
  const html = p('The wether turned.');
  const fixes = [fixOf('The wether turned.', 'wether', 'weather'), fixOf('The wether turned.', 'wether', 'whether')];
  assert.deepEqual(model({ order: ['c1'], chapters: { c1: html }, read: {}, proof: { c1: { ...PROOF, fixes } } }).fixes.map((f) => f.after), ['weather']);
});

test('build: what the guard refuses is By hand or nowhere, never a fix', () => {
  const html = p('At the end was number.', 'The glimmerwort grew.', 'Nobody came.') + '<p class="litrpg">Brigde found</p><p class="first poetry">The brigde at dusk</p>';
  const text = B.plain(html).text;
  const fixes = [fixOf(text, 'end was number', 'end was a number'), fixOf(text, 'glimmerwort', 'glimmerworm'), fixOf(text, 'Nobody came.', 'A crowd arrived at once.'),
    fixOf(text, 'Brigde', 'Bridge'), fixOf(text, 'brigde', 'bridge'), null, { before: 7 }];
  const m = model({ order: ['c1'], chapters: { c1: html }, read: {}, own: ['glimmerwort'], proof: { c1: { ...PROOF, fixes } } });
  assert.deepEqual(m.fixes, []);
  assert.deepEqual(m.byHand.map((h) => [h.quote, h.source]), [['end was number', 'guard'], ['Nobody came.', 'guard']]);
});

test('build: a name of two words protects each, and a missing answer shows nothing', () => {
  const html = p('Old Veyra Skarne slept.');
  const proof = { c1: { ...PROOF, fixes: [fixOf('Old Veyra Skarne slept.', 'Skarne', 'Scarne')] } };
  assert.equal(model({ order: ['c1'], chapters: { c1: html }, read: {}, proof, own: ['Veyra Skarne'] }).fixes.length, 0);
  assert.equal(model({ known: {} }).fixes.length, 0);
  assert.equal(model({ known: { the: true } }).byHand.length, 0);
});

test('build: states, asks, failures, grades that moved, mechanics and habits', () => {
  const asks = [{ chapter: 'c1', kind: 'review', pass: '', at: '2026-01-05T10:00:00Z' }, { chapter: 'c2', kind: 'proof', pass: '', at: '2026-01-05T10:00:00Z' }];
  const status = (at) => ({ chapters: { c1: { state: 'failed', at } } });
  const m = model({ asks, past: [{ ...READ, at: '2026-01-01T10:00:00Z', grades: { areas: [{ area: 'clarity', grades: ['D', 'C-', 'D+'] }] } }], habits: [{ id: 'h1', label: 'waits', words: 'waited|turned', why: '' }] });
  assert.equal(m.chapters.c1.state, 'asked');
  assert.deepEqual([m.chapters.c2.state, m.proofState.c2.state, m.proofState.c1.state], ['none', 'asked', 'read']);
  assert.equal(model({ asks, status: status('2026-01-05T11:00:00Z') }).chapters.c1.state, 'failed');
  assert.equal(model({ asks, status: status('2026-01-04T11:00:00Z') }).chapters.c1.state, 'asked');
  assert.deepEqual(m.chapters.c1.grades, [{ area: 'clarity', mid: 'B-', low: 'C+', high: 'B-', quote: 'q', reason: 'r', moved: 'up' }]);
  assert.deepEqual(m.chapters.c1.mechanics, { per1000: 2 });
  assert.deepEqual(m.habits.map((h) => [h.id, h.source, h.label, h.counts.c1.n, h.counts.c2.n]), [['h1', 'writer', 'waits', 2, 0]]);
  assert.equal(model({ marks: [mark('h1', 'habit', 'not')] }).habits.length, 0);
  assert.equal(m.keepers.image[0].chapter, 'c1');
  assert.equal(model({ order: ['c2'] }).chapters.c1, undefined);
  assert.equal(model({ read: { c1: { ...READ, rev: 'old', text: TEXT + ' More words.' } } }).chapters.c1.wordsChanged, 2);
});

test('dropRuled keeps a ruled point from coming back', () => {
  const was = 'Wenna felt nervous about the crossing';
  const read = {
    chapter: 'c1', habits: [{ id: 'h1', words: ['felt'] }],
    passes: [
      { id: 'p9', title: 'x', skill: 'interior', notes: [{ id: 'a', quote: 'She felt nervous about that crossing' }] },
      { id: 'p8', title: 'y', skill: 'blocking', notes: [{ id: 'b', quote: was }, { id: 'c', quote: 'the door opened twice' }] }
    ]
  };
  const ruling = mark(R.ids.note('c1', 'interior', was), 'note', 'not', { quote: was, reason_kind: 'purpose' });
  const out = R.dropRuled(read, [ruling, mark('h1', 'habit', 'not')]);
  assert.deepEqual(out.passes.map((x) => [x.id, x.notes.map((n) => n.id)]), [['p8', ['b', 'c']]]); // blocking is another point
  assert.equal(out.habits.length, 0);
  assert.equal(R.dropRuled(read, [{ ...ruling, reason_kind: 'later' }]).passes.length, 2);
  assert.deepEqual(R.dropRuled(read, [mark('p7', 'pass', 'not', { quote: 'the door opened twice|' + was })]).passes, []);
});

test('grades show the middle and the range, and move only when the ranges part', () => {
  assert.deepEqual(R.gradeView({ areas: [{ area: 'prose', grades: ['C+', 'B-', 'A'] }, { area: 'scene', grades: ['?'] }] }), [{ area: 'prose', mid: 'B-', low: 'C+', high: 'A' }]);
  assert.equal(R.gradeMoved({ low: 'C', high: 'B' }, { low: 'D', high: 'C' }), 'same');
  assert.equal(R.gradeMoved({ low: 'B-', high: 'B' }, { low: 'D', high: 'C' }), 'up');
  assert.equal(R.gradeMoved({ low: 'D', high: 'C' }, { low: 'B-', high: 'B' }), 'down');
});

/* ---------------- the fixture ---------------- */

const FIX = path.join(__dirname, 'fixtures/review');
const file = (name) => fs.readFileSync(path.join(FIX, name), 'utf8');
const gold = JSON.parse(file('gold.json'));
const expected = JSON.parse(file('expected.json'));

test('the fixture: fixed code finds every slip of its kinds, and nothing in the clean twin', () => {
  const { paras } = B.plain(file('chapters/proof.html'));
  const out = R.fixedFixes(paras);
  const slips = gold.slips.filter((s) => s.fixed);
  const rows = [...out.fixes.map((f) => ({ ...f, fixed: paras[f.p - 1].text.slice(0, f.at) + f.after + paras[f.p - 1].text.slice(f.at + f.before.length) })), ...out.byhand];
  for (const s of slips) {
    const n = paras.findIndex((x) => x.text.includes(s.wrong));
    const hit = rows.filter((r) => r.p === n + 1 && (s.kind === 'closing' ? r.quote : r.fixed && r.fixed.includes(s.right)));
    assert.equal(hit.length, 1, s.id);
  }
  assert.equal(rows.length, slips.length);
  assert.deepEqual(R.fixedFixes(B.plain(file('chapters/proof-clean.html')).paras), { fixes: [], byhand: [] });
});

const canned = (o = {}) => {
  const order = JSON.parse(file('book.json')).chapterOrder;
  const { unknown, ...given } = expected.given;
  const input = {
    order, chapters: Object.fromEntries(order.map((id) => [id, file(`chapters/${id}.html`)])), ...given,
    read: { middle: JSON.parse(file('review/read/middle.json')) }, proof: { proof: JSON.parse(file('review/proof/proof.json')) },
    marks: B.parseCsv(file('review/marks-fixt01.csv')), habits: B.parseCsv(file('review/habits.csv')), brief: file('review/brief.md'), ...o
  };
  return R.build({ ...input, suggest: unknown, known: Object.fromEntries(R.wordsToCheck(input).map((w) => [w, !Object.hasOwn(unknown, w) && !expected.given.own.includes(w)])) });
};

test('the fixture: the model equals the result worked out by hand', () => {
  const m = canned();
  const text = B.plain(file('chapters/proof.html')).text;
  // the slip a row covers: their places in the chapter overlap
  const slipAt = (at, length) => gold.slips.filter((s) => { const i = text.indexOf(s.wrong); return i < at + length && at < i + s.wrong.length; }).map((s) => s.id);
  const sorted = (rows) => rows.map((r) => JSON.stringify(r)).sort();

  assert.equal(m.fixes.length, expected.fixes.length);
  for (const want of expected.fixes) {
    const hit = m.fixes.filter((f) => slipAt(f.at, f.before.length).includes(want.slip) && f.kind === want.kind);
    assert.equal(hit.length, 1, want.slip);
    const [f] = hit;
    assert.deepEqual([f.chapter, f.source, f.group, want.before ? f.before : '', want.after ? f.after : ''], [want.chapter, want.source, want.group, want.before || '', want.after || ''], want.slip);
  }
  assert.deepEqual(sorted(m.byHand.filter((h) => h.source !== 'fixed').map((h) => [h.chapter, h.source, h.quote])), sorted(expected.byHand.filter((h) => h.source !== 'fixed').map((h) => [h.chapter, h.source, h.quote])));
  const paras = B.plain(file('chapters/proof.html')).paras;
  const paraOf = (at) => paras.findIndex((x) => at >= x.start && at < x.start + x.text.length);
  assert.deepEqual(m.byHand.filter((h) => h.source === 'fixed').map((h) => paraOf(h.at)).sort(), expected.byHand.filter((h) => h.source === 'fixed').map((h) => paraOf(text.indexOf(gold.slips.find((s) => s.id === h.slip).wrong))).sort());
  for (const a of expected.absent) assert.ok(![...m.fixes.map((f) => f.before), ...m.byHand.map((h) => h.quote)].includes(a.before), a.before);
  for (const id of Object.keys(m.skipped)) assert.equal(m.skipped[id], expected.skipped[id] || 0);

  for (const id of Object.keys(expected.states)) assert.deepEqual([m.chapters[id].state, m.proofState[id].state], [expected.states[id], expected.proofStates[id]]);
  const passes = (got, want) => {
    assert.deepEqual(got.chapters.middle.passes.map((x) => x.id).sort(), want.map((x) => x.id).sort());
    for (const w of want) {
      const g = got.chapters[w.chapter].passes.find((x) => x.id === w.id);
      assert.equal(g.state, w.state);
      if ('ready' in w) assert.equal(g.ready, w.ready, w.id);
      if ('model' in w) assert.equal(g.model && g.model.id, w.model);
      if (w.notes) assert.deepEqual(Object.fromEntries(g.notes.map((n) => [n.id, n.state])), w.notes);
      if (w.state === 'ruled') assert.ok(g.notes.every((n) => n.state === 'ruled')); // design section 19.7
    }
  };
  passes(m, expected.passes);
  passes(canned({ chapters: { middle: file('chapters/middle-2.html') } }), expected.passesAfterRevision);
  assert.deepEqual(m.chapters.middle.grades.map(({ area, mid, low, high, moved }) => ({ chapter: 'middle', area, mid, low, high, moved })), expected.grades);
  for (const h of expected.habitCounts) {
    const got = m.habits.find((x) => x.id === h.id);
    assert.equal(got.source, h.source);
    for (const id of Object.keys(h.n)) assert.equal(got.counts[id].n, h.n[id], `${h.id} in ${id}`);
  }
  assert.equal(m.habits.length, expected.habitCounts.length);
});

test('the core loads in a window with no module system', () => {
  const vm = require('node:vm');
  const window = vm.createContext({});
  for (const name of ['bible.js', 'review.js']) vm.runInContext(fs.readFileSync(path.join(__dirname, '..', name), 'utf8'), window);
  assert.deepEqual(Object.keys(window.NeoReview).sort(), Object.keys(R).sort());
  assert.equal(R.VERSION, 1);
});
