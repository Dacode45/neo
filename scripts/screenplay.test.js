'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

// the screenplay rules from app.js, run on their own
const app = require('./app-files').appSource();
const from = app.indexOf('// ---- screenplay rules:');
const to = app.indexOf('// ---- end of screenplay rules ----');
const context = vm.createContext({});
vm.runInContext(app.slice(app.indexOf('const SCRIPT_SHOT_MARK'), app.indexOf("if (typeof module")), context);
vm.runInContext(app.slice(from, to), context);
vm.runInContext(`this.api = { SP_HEAD_RE, SCRIPT_CAMERA_RE, spBareName, spIsBranch, SP_AFTER, SP_EMPTY, spLooksLikeCharacter, spLooksLikeTransition,
  spParseHeading, spGhost, spContd, spPaginate, spEighths, spPageLabel, spPageMark, spToFountain, spFromFountain, spFountainTitle,
  spRunsFromFountain, spFromFdx, spToFdx };`, context);
const sp = context.api;
const L = (type, text) => ({ type, text });
const plain = (x) => JSON.parse(JSON.stringify(x));

test('INT. and EXT. make a scene heading; a word that starts the same does not', () => {
  for (const s of ['INT. HOUSE', 'ext. beach - day', 'I/E CAR', 'INT./EXT. CAR', 'EST. CITY', 'int house']) assert.ok(sp.SP_HEAD_RE.test(s), s);
  for (const s of ['Interior lights flicker.', 'Internal memo', 'Extra! Extra!', 'Estelle walks in.']) assert.ok(!sp.SP_HEAD_RE.test(s), s);
});

test('a short line in capitals is a character; a shout or a sentence is not', () => {
  for (const s of ['KIM', 'VERNON (V.O.)', 'MRS. HANLON', 'DEPUTY #2', 'KIM (CONT\'D)']) assert.ok(sp.spLooksLikeCharacter(s), s);
  for (const s of ['BOOM!', 'FADE IN:', 'Kim walks in.', 'THE WHOLE BUILDING SHAKES AND THEN STOPS', '', '1984']) assert.ok(!sp.spLooksLikeCharacter(s), s);
  assert.ok(sp.spLooksLikeTransition('CUT TO:'));
  assert.ok(sp.spLooksLikeTransition('FADE OUT.'));
  assert.ok(sp.spLooksLikeTransition('Cut to:'), 'the usual ones as typed (NEO capitalizes the first word)');
  assert.ok(!sp.spLooksLikeTransition('He points to:'));
  assert.ok(!sp.spLooksLikeTransition('FADE IN:'));
});

test("the standard's own headings in capitals are nobody's name", () => {
  for (const s of ['CLOSE ON ANNA', 'INSERT - THE CLOCK', 'POV', "KIM'S POV", 'WIDE SHOT', 'BACK TO SCENE', 'ECU']) {
    assert.ok(sp.SCRIPT_CAMERA_RE.test(s), s);
    assert.ok(!sp.spLooksLikeCharacter(s), s);
  }
  for (const s of ['INTERCUT', 'MONTAGE', 'END MONTAGE', 'END FLASHBACK', 'FREEZE FRAME', 'SPLIT SCREEN', 'ON THE CATWALK', 'BEHIND THE FORKLIFT']) {
    assert.ok(!sp.SCRIPT_CAMERA_RE.test(s), s);
    assert.ok(!sp.spLooksLikeCharacter(s), s);
  }
  for (const s of ['ECUADOR', 'POVEY', 'CLOSE', 'SUPERMAN', 'ELSE', 'INGRID', 'ONA', 'SERGEANT (V.O.) (PRE-LAP)']) assert.ok(sp.spLooksLikeCharacter(s), s);
  assert.equal(sp.spBareName('SERGEANT (V.O.) (PRE-LAP)'), 'SERGEANT');
  assert.equal(sp.spBareName('SERGEANT (V.O.) (PR'), 'SERGEANT');
  assert.ok(sp.spLooksLikeTransition('TIME CUT:'));
  // a speaker who really is called that stays one, there and back
  const back = plain(sp.spFromFountain(sp.spToFountain([L('character', 'INTERCUT'), L('dialogue', 'Hi.'), L('transition', 'TIME CUT:')])));
  assert.deepEqual(back.map((l) => l.type), ['character', 'dialogue', 'transition']);
});

test("a game's script: label, jump, menu and if stand alone and keep their names", () => {
  for (const x of ['label dock_1_0', 'Label dock_1_0:', 'jump dock_1_1', 'menu', 'Menu', 'else', 'End', 'return', 'if lamp', 'if is_late() or missed_it', 'If not lamp and score >= 5',
    'elif lamp', '$ lamp = True', '"Open it." (polite)', '"Go." if lamp', '“Go.” (blunt) if not is_late()']) assert.ok(sp.spIsBranch(x), x);
  for (const x of ['If he runs, she follows.', 'Label on the jar.', 'Menu in hand, she sits.', 'Jump scare.', 'Return to the kitchen.', 'The end', 'She says "go" and goes.']) assert.ok(!sp.spIsBranch(x), x);
  const src = 'label dock_1_0\nINT. KITCHEN - NIGHT\n\nKIM\nSo?\n\nmenu\n"Open *it*." (polite) if said_it_all\n$ lamp_is_on = True\njump dock_1_1\nend\nShe waits.\n';
  const lines = plain(sp.spFromFountain(src));
  assert.deepEqual(lines.map((l) => l.type), ['action', 'heading', 'character', 'dialogue', 'action', 'action', 'action', 'action', 'action', 'action']);
  assert.deepEqual(lines.map((l) => l.text).slice(-3), ['jump dock_1_1', 'end', 'She waits.']);
  assert.deepEqual(plain(sp.spFromFountain(sp.spToFountain(lines))), lines);
  const said = (t) => plain(sp.spRunsFromFountain(t)).map((r) => [r.text, !!r.i, !!r.u]);
  assert.deepEqual(said('label dock_1_0'), [['label dock_1_0', false, false]]);
  assert.deepEqual(said('"Open *it*." if said_it_all'), [['"Open ', false, false], ['it', true, false], ['." if said_it_all', false, false]]);
  assert.deepEqual(said('an _underlined_ word'), [['an ', false, false], ['underlined', false, true], [' word', false, false]]);
});

test('Enter: after a name comes speech, after speech action; empty lines change what they are', () => {
  assert.equal(sp.SP_AFTER.character, 'dialogue');
  assert.equal(sp.SP_AFTER.dialogue, 'action');
  assert.equal(sp.SP_AFTER.heading, 'action');
  assert.equal(sp.SP_AFTER.transition, 'heading');
  // Enter twice after a speech: action, then the next speaker
  assert.equal(sp.SP_EMPTY.action, 'character');
  assert.equal(sp.SP_EMPTY.character, 'action');
});

test('the gray suggestion offers only names and places the script already has', () => {
  const s = [
    L('heading', 'EXT. LEEVILLE MARINA - NIGHT'), L('action', 'Fog.'),
    L('heading', 'INT. HARBOR OFFICE - CONTINUOUS'),
    L('character', 'KIM'), L('dialogue', 'Third night.'),
    L('character', 'VERNON'), L('dialogue', 'Fourth.'),
    L('character', 'KIM'), L('dialogue', 'Not on the chart.'),
    L('action', 'He looks at her.'),
    L('character', '')
  ];
  assert.equal(sp.spGhost(s, 10), 'VERNON', 'an empty name line offers whoever is being answered');
  s[10].text = 'k';
  assert.equal(sp.spGhost(s, 10), 'IM', 'lowercase typing still finds the name');
  s[10].text = 'KIM (V';
  assert.equal(sp.spGhost(s, 10), '.O.)');
  s.push(L('heading', 'INT. H'));
  assert.equal(sp.spGhost(s, 11), 'ARBOR OFFICE');
  s[11].text = 'int. harbor office - n';
  assert.equal(sp.spGhost(s, 11), 'IGHT');
  s[11].text = 'INT. HARBOR OFFICE - C';
  assert.equal(sp.spGhost(s, 11), 'ONTINUOUS');
  s[11].text = 'INT. Q';
  assert.equal(sp.spGhost(s, 11), '', 'nothing invented');
  s.push(L('transition', 'SM'));
  assert.equal(sp.spGhost(s, 12), 'ASH CUT TO:');
  assert.deepEqual(plain(sp.spParseHeading('INT. HARBOR OFFICE - NIGHT')), { prefix: 'INT.', loc: 'HARBOR OFFICE', time: 'NIGHT' });
});

test('(CONT\'D) when the same voice comes back after action, in the same scene', () => {
  const s = [L('character', 'KIM'), L('dialogue', 'One.'), L('action', 'She waits.'), L('character', 'Kim'), L('dialogue', 'Two.')];
  assert.equal(sp.spContd(s, 3), true);
  s[2] = L('character', 'VERNON');
  assert.equal(sp.spContd(s, 3), false, 'someone else spoke');
  assert.equal(sp.spContd([L('character', 'KIM'), L('dialogue', 'One.'), L('character', 'KIM')], 2), false, 'no action between');
  assert.equal(sp.spContd([L('character', 'KIM'), L('heading', 'INT. X'), L('action', 'a'), L('character', 'KIM')], 3), false, 'a new scene');
  assert.equal(sp.spContd([L('character', 'KIM'), L('action', 'a'), L('character', 'KIM (V.O.)')], 2), false, 'an extension of its own');
});

test('pages: 54 lines, a heading never alone at the foot, a speech kept with its speaker', () => {
  const lines = (type, n) => ({ type, lines: n });
  // 1 + 26×(1 blank + 1) = 53 lines; the 28th action needs 2 more
  const many = Array.from({ length: 40 }, () => lines('action', 1));
  const pg = sp.spPaginate(many);
  assert.equal(pg.pages, 2);
  assert.equal(pg.at.findIndex((a) => a.brk), 27);
  assert.equal(pg.at[27].fill, 1);
  assert.equal(pg.at[27].before, 0, 'no blank line at the top of a page');
  const h = [...Array.from({ length: 26 }, () => lines('action', 1)), lines('heading', 1), lines('action', 1)];
  assert.ok(sp.spPaginate(h).at[26].brk, 'the heading goes over with its scene');
  const d = [...Array.from({ length: 26 }, () => lines('action', 1)), lines('character', 1), lines('dialogue', 1), lines('dialogue', 1)];
  assert.ok(sp.spPaginate(d).at[26].brk, 'the speech goes over with its speaker');
  const long = [lines('action', 120), lines('action', 1)];
  assert.equal(sp.spPaginate(long).pages, 3, 'a paragraph longer than a page runs on');
  const two = sp.spPaginate([lines('heading', 1), lines('action', 1), lines('heading', 1), lines('action', 1)]);
  assert.deepEqual(two.at.map((a) => a.before), [0, 1, 2, 1], 'two blank lines above a scene heading, none at the top');
  assert.equal(sp.spEighths(54), 8);
  assert.equal(sp.spEighths(7), 1);
  assert.equal(sp.spPageLabel(1), '1.', 'page 1 is numbered like the rest');
  assert.equal(sp.spPageLabel(2), '2.');
  assert.equal(sp.spPageMark(0, false), true, 'the first line opens page 1');
  assert.equal(sp.spPageMark(27, true), true);
  assert.equal(sp.spPageMark(4, false), false, 'a line in the middle of a page has no number');
});

test('Fountain out: forced where Fountain would misread a line', () => {
  const out = sp.spToFountain([
    L('heading', 'int. kitchen - day'), L('action', 'KIM ENTERS'), L('character', 'kim'), L('paren', '(quietly)'),
    L('dialogue', 'Hi.'), L('transition', 'cut to:'), L('heading', 'FLASHBACK'), L('transition', 'BACK TO PRESENT'), L('shot', 'close on the bell')
  ], { title: 'No Wind', credit: 'Written by', author: 'Hugh Howey', contact: 'A\nB' });
  assert.equal(out, [
    'Title: No Wind', 'Credit: Written by', 'Author: Hugh Howey', 'Contact:', '    A', '    B', '',
    'INT. KITCHEN - DAY', '', '!KIM ENTERS', '', 'KIM', '(quietly)', 'Hi.', '', 'CUT TO:', '', '.FLASHBACK', '', '>BACK TO PRESENT', '', 'CLOSE ON THE BELL', ''
  ].join('\n'));
});

test('Fountain in: a pasted script comes back as its elements', () => {
  const src = [
    'Title: No Wind', 'Author: Hugh Howey', '',
    'EXT. MARINA - NIGHT', '', 'Fog. A bell rings.', '', 'KIM', '(quietly)', 'Three nights.', '',
    'VERNON ^', 'Four.', '', 'CUT TO:', '', '.FLASHBACK', '', '!LOUD NOISE', '', '[[a note]]', '/* gone */', '# Act One', '= synopsis', '===', '@McCLANE', 'Yippee.'
  ].join('\n');
  assert.deepEqual(plain(sp.spFromFountain(src)), [
    L('heading', 'EXT. MARINA - NIGHT'), L('action', 'Fog. A bell rings.'), L('character', 'KIM'), L('paren', '(quietly)'),
    L('dialogue', 'Three nights.'), L('character', 'VERNON ^'), L('dialogue', 'Four.'), L('transition', 'CUT TO:'),
    L('heading', 'FLASHBACK'), L('action', 'LOUD NOISE'), { ...L('character', 'McCLANE'), newPage: true }, L('dialogue', 'Yippee.')
  ]);
});

test('page breaks: === in Fountain, StartsNewPage in Final Draft, and a new page in the layout', () => {
  const lines = sp.spFromFountain(['INT. A - DAY', '', 'One.', '', '===', '', 'INT. B - DAY', '', 'Two.'].join('\n'));
  assert.equal(lines[2].newPage, true);
  const out = sp.spToFountain(lines);
  assert.match(out, /One\.\n\n===\n\nINT\. B - DAY/);
  const fdx = sp.spToFdx(lines.map((l) => ({ ...l, runs: [{ text: l.text }] })));
  assert.match(fdx, /<Paragraph Type="Scene Heading" StartsNewPage="Yes">\n\s*<Text>INT\. B - DAY/);
  assert.equal(sp.spFromFdx(fdx).lines[2].newPage, true);
  const pg = sp.spPaginate([{ type: 'heading', lines: 1 }, { type: 'action', lines: 1 }, { type: 'heading', lines: 1, newPage: true }, { type: 'action', lines: 1 }]);
  assert.deepEqual(pg.at.map((a) => a.page), [1, 1, 2, 2]);
});

test('Fountain in: a block\'s lines run on into one paragraph; a PDF\'s page furniture stays out', () => {
  const src = [
    'INT. HARBOR OFFICE - DAWN', '',
    'Gray light. Vernon asleep in his', 'chair. The chain still on the desk.', '',
    '2.', '',
    'KIM (CONT\'D)', 'We should call somebody. The', 'Coast Guard.', '(MORE)', '',
    'CONTINUED:'
  ].join('\n');
  assert.deepEqual(plain(sp.spFromFountain(src)), [
    L('heading', 'INT. HARBOR OFFICE - DAWN'),
    L('action', 'Gray light. Vernon asleep in his chair. The chain still on the desk.'),
    L('character', 'KIM'),
    L('dialogue', 'We should call somebody. The Coast Guard.')
  ]);
});

test('Fountain\'s title page and emphasis', () => {
  const src = 'Title:\n    _**NO WIND**_\nCredit: Written by\nAuthor: Hugh Howey\nDraft date: First Draft\nContact:\n    Kristin Nelson\n    Nelson Literary Agency\n\nEXT. A - DAY';
  assert.deepEqual(plain(sp.spFountainTitle(src)), { title: 'NO WIND', titleStyle: { b: true, u: true }, credit: 'Written by', author: 'Hugh Howey', draft: 'First Draft', contact: 'Kristin Nelson\nNelson Literary Agency' });
  assert.deepEqual(plain(sp.spFountainTitle('EXT. A - DAY')), {});
  const r = (t) => plain(sp.spRunsFromFountain(t)).map((x) => (x.b ? 'B' : '') + (x.i ? 'I' : '') + (x.u ? 'U' : '') + ':' + x.text);
  assert.deepEqual(r('He *really* means it.'), [':He ', 'I:really', ': means it.']);
  assert.deepEqual(r('**Bold** and ***both*** and _under_'), ['B:Bold', ': and ', 'BI:both', ': and ', 'U:under']);
  assert.deepEqual(r('2 * 3 = 6 and snake_case'), [':2 * 3 = 6 and snake_case']);
  assert.deepEqual(r('\\*not italic\\*'), [':*not italic*']);
});

test('Final Draft in: a file screenplain wrote reads the same as the Fountain it came from', () => {
  const fdx = fs.readFileSync(path.join(__dirname, 'fixtures', 'screenplain.fdx'), 'utf8');
  const fountain = fs.readFileSync(path.join(__dirname, 'fixtures', 'screenplain.fountain'), 'utf8');
  const fromFdx = plain(sp.spFromFdx(fdx).lines).map((l) => L(l.type, l.runs.map((x) => x.text).join('')));
  assert.deepEqual(fromFdx, plain(sp.spFromFountain(fountain)));
});

test('Final Draft in: styles, dual dialogue, a title page, (CONT\'D) off the name', () => {
  const xml = `<?xml version="1.0" encoding="UTF-8" standalone="no" ?>
<FinalDraft DocumentType="Script" Template="No" Version="5">
  <Content>
    <Paragraph Type="Scene Heading" Number="1"><SceneProperties Length="1/8"/><Text>INT. GALLEY - NIGHT</Text></Paragraph>
    <Paragraph Type="Action"><Text>The bell </Text><Text Style="Bold+Italic">rings</Text><Text> &amp; stops.</Text></Paragraph>
    <Paragraph Type="Action"><Text></Text></Paragraph>
    <Paragraph><DualDialogue>
      <Paragraph Type="Character"><Text>KIM (CONT'D)</Text></Paragraph>
      <Paragraph Type="Dialogue"><Text>Now.</Text></Paragraph>
      <Paragraph Type="Character"><Text>VERNON</Text></Paragraph>
      <Paragraph Type="Parenthetical"><Text>quietly</Text></Paragraph>
      <Paragraph Type="Dialogue"><Text>Now.</Text></Paragraph>
    </DualDialogue></Paragraph>
    <Paragraph Type="General"><Text>THE END</Text></Paragraph>
  </Content>
  <TitlePage><Content>
    <Paragraph Alignment="Center"><Text>NO WIND</Text></Paragraph>
    <Paragraph Alignment="Center"><Text>Written by</Text></Paragraph>
    <Paragraph Alignment="Center"><Text>Hugh Howey</Text></Paragraph>
    <Paragraph Alignment="Left"><Text>Nelson Literary</Text></Paragraph>
    <Paragraph Alignment="Right"><Text>Draft 2</Text></Paragraph>
  </Content></TitlePage>
</FinalDraft>`;
  const { lines, title } = plain(sp.spFromFdx(xml));
  assert.deepEqual(lines.map((l) => l.type + ':' + l.runs.map((x) => x.text).join('')), [
    'heading:INT. GALLEY - NIGHT', 'action:The bell rings & stops.', 'character:KIM', 'dialogue:Now.',
    'character:VERNON ^', 'paren:(quietly)', 'dialogue:Now.', 'action:THE END'
  ]);
  assert.equal(lines[1].runs[1].b && lines[1].runs[1].i, true);
  assert.deepEqual(title, { title: 'NO WIND', credit: 'Written by', author: 'Hugh Howey', contact: 'Nelson Literary', draft: 'Draft 2' });
});

test('Final Draft out, then in again: the same script', () => {
  const run = (text, extra = {}) => ({ text, b: false, i: false, u: false, s: false, ...extra });
  const lines = [
    { type: 'heading', runs: [run('int. galley - night')] },
    { type: 'action', runs: [run('The bell '), run('rings', { i: true }), run(' <loud> & "clear".')] },
    { type: 'character', runs: [run('Kim')] },
    { type: 'paren', runs: [run('(quietly)')] },
    { type: 'dialogue', runs: [run('Now.')] },
    { type: 'transition', runs: [run('cut to:')] },
    { type: 'shot', runs: [run('close on the bell')] }
  ];
  const tp = { title: 'No Wind', credit: 'Written by', author: 'Hugh Howey', draft: 'First Draft', contact: 'Nelson Literary\nDenver' };
  const xml = sp.spToFdx(lines, tp);
  assert.match(xml, /^<\?xml version="1.0" encoding="UTF-8" standalone="no" \?>\n<FinalDraft DocumentType="Script"/);
  assert.match(xml, /<Text Style="Italic">rings<\/Text>/);
  assert.match(xml, /&lt;loud&gt; &amp; &quot;clear&quot;/);
  const back = plain(sp.spFromFdx(xml));
  assert.deepEqual(back.lines.map((l) => l.type + ':' + l.runs.map((x) => x.text).join('')), [
    'heading:INT. GALLEY - NIGHT', 'action:The bell rings <loud> & "clear".', 'character:KIM', 'paren:(quietly)',
    'dialogue:Now.', 'transition:CUT TO:', 'shot:CLOSE ON THE BELL'
  ]);
  assert.deepEqual(back.title, { ...tp, title: 'NO WIND' });
});

test('a bold, underlined title travels through Fountain and Final Draft and comes back', () => {
  const tp = { title: 'No Wind', titleStyle: { b: true, u: true }, credit: 'Written by', author: 'Hugh Howey' };
  const lines = [{ type: 'heading', text: 'EXT. DOCK - DAY', runs: [{ text: 'EXT. DOCK - DAY' }] }];
  const ftn = sp.spToFountain(lines, tp);
  assert.match(ftn, /^Title: _\*\*No Wind\*\*_$/m);
  assert.deepEqual(plain(sp.spFountainTitle(ftn)).titleStyle, { b: true, u: true });
  assert.equal(sp.spFountainTitle(ftn).title, 'No Wind');
  const xml = sp.spToFdx(lines, tp);
  assert.match(xml, /<Text Style="Bold\+Underline">NO WIND<\/Text>/);
  assert.deepEqual(plain(sp.spFromFdx(xml).title.titleStyle), { b: true, u: true });
  // a plain title stays plain, and a mark in the title stays a mark
  assert.match(sp.spToFountain(lines, { title: 'A*B' }), /^Title: A\*B$/m);
  assert.match(sp.spToFountain(lines, { title: 'A*B', titleStyle: { i: true } }), /^Title: \*A\\\*B\*$/m);
  assert.equal(sp.spFountainTitle(sp.spToFountain(lines, { title: 'Plain' })).titleStyle, undefined);
});

test('a shot marked with a slash travels through Fountain as typed, also in the middle of a speech', () => {
  const lines = [
    L('shot', '/ close on Kim'), L('action', 'She waits.'), L('character', 'KIM'), L('dialogue', 'I knew it,'),
    L('shot', '/ her hands'), L('shot', '/back to Kim'), L('dialogue', 'and I went.'), L('shot', '/ out the window'), L('action', '/ not a shot')
  ];
  const out = sp.spToFountain(lines);
  assert.equal(out, ['/ close on Kim', '', 'She waits.', '', 'KIM', 'I knew it,', '/ her hands', '/ back to Kim', 'and I went.', '',
    '/ out the window', '', '!/ not a shot', ''].join('\n'));
  const back = plain(sp.spFromFountain(out));
  assert.deepEqual(back, lines.map((l) => (l.text === '/back to Kim' ? L('shot', '/ back to Kim') : l.text === '/ not a shot' ? L('action', '!/ not a shot') : l)),
    'the ! stays where it says what the line is');
  assert.equal(sp.spToFountain(back), out);
});

test('a marked shot goes to Final Draft without the slash and in its own capitals', () => {
  const xml = sp.spToFdx([
    { type: 'shot', runs: [{ text: '/ close on ' }, { text: 'Kim', b: true }] }, { type: 'shot', runs: [{ text: '/ ' }] }, { type: 'shot', runs: [{ text: 'the bell' }] }
  ]);
  assert.deepEqual([...xml.matchAll(/<Text[^>]*>(.*?)<\/Text>/g)].map((m) => m[1]), ['close on ', 'Kim', 'THE BELL']);
});

test('one blank line above a marked shot, two above a heading of its own', () => {
  const at = sp.spPaginate([{ type: 'action', lines: 1 }, { type: 'shot', marked: true, lines: 1 }, { type: 'shot', lines: 1 }]).at;
  assert.deepEqual(plain(at.map((a) => a.before)), [0, 1, 2]);
});

test('two people at once: side by side they take the room of the longer one, and stay on one page', () => {
  const it = (type, lines, side, extra) => ({ type, lines, side, ...extra });
  const two = [it('action', 1), it('character', 1, 'a'), it('dialogue', 4, 'a'), it('character', 1, 'b'), it('paren', 1, 'b'), it('dialogue', 1, 'b'), it('action', 1)];
  let pg = plain(sp.spPaginate(two));
  assert.deepEqual(pg.at.map((a) => a.before), [0, 1, 0, 0, 0, 0, 1]);
  assert.deepEqual(pg.at.map((a) => a.top), [0, 2, 3, 2, 3, 4, 8]);
  assert.deepEqual(pg.at.map((a) => a.takes || 0), [1, 6, 0, 0, 0, 0, 2]);
  assert.equal(pg.used, 9);
  // the second one the longer
  pg = plain(sp.spPaginate([it('character', 1, 'a'), it('dialogue', 1, 'a'), it('character', 1, 'b'), it('dialogue', 5, 'b'), it('action', 1)]));
  assert.deepEqual(pg.at.map((a) => a.top), [0, 1, 0, 1, 7]);
  // not room for both: both go over, and the page counts once
  pg = plain(sp.spPaginate([it('action', 50), ...two.slice(1)]));
  assert.deepEqual(pg.at.map((a) => a.page), [1, 2, 2, 2, 2, 2, 2]);
  assert.equal(pg.at.filter((a) => a.brk).length, 1);
  assert.equal(pg.pages, 2);
  // two pairs in a row are two pairs
  pg = plain(sp.spPaginate([...two.slice(1, 6), ...two.slice(1, 6)]));
  assert.deepEqual(pg.at.map((a) => a.top), [0, 1, 0, 1, 2, 6, 7, 6, 7, 8]);
  // longer than a page: what follows comes after the longer one
  pg = plain(sp.spPaginate([it('character', 1, 'a'), it('dialogue', 60, 'a'), it('character', 1, 'b'), it('dialogue', 2, 'b'), it('action', 1)]));
  assert.deepEqual(pg.at.map((a) => a.page), [1, 1, 1, 1, 2]);
  assert.equal(pg.at[4].top, 8);
});

test('two people at once in Fountain: the ^ last on the second name, there and back', () => {
  const said = [L('character', 'KIM'), L('paren', '(quietly)'), L('dialogue', 'Now.'), L('character', 'VERNON (V.O.) ^'), L('dialogue', 'Now.')];
  const out = sp.spToFountain(said);
  assert.equal(out, 'KIM\n(quietly)\nNow.\n\nVERNON (V.O.) ^\nNow.\n');
  assert.deepEqual(plain(sp.spFromFountain(out)), said);
  // however it was spaced, forced or carried in
  for (const [typed, name] of [['STEEL^', 'STEEL ^'], ['STEEL    ^', 'STEEL ^'], ['@McCLANE ^', 'McCLANE ^'], ['STEEL (CONT\'D) ^', 'STEEL ^']]) {
    assert.equal(sp.spFromFountain(`BRICK\nScrew it.\n\n${typed}\nScrew it.`)[2].text, name);
  }
  assert.match(sp.spToFountain([L('character', 'kim'), L('dialogue', 'A.'), L('character', 'man in the blue hat, waving^'), L('dialogue', 'B.')]), /\n@MAN IN THE BLUE HAT, WAVING \^\n/);
});

test('two people at once in Final Draft: a <DualDialogue> of their own, there and back', () => {
  const run = (text, extra = {}) => ({ text, b: false, i: false, u: false, s: false, ...extra });
  const line = (type, text, extra) => ({ type, runs: [run(text)], ...extra });
  const lines = [line('action', 'Rain.'), line('character', 'KIM', { newPage: true }), line('dialogue', 'Now.'), line('character', 'VERNON ^'), line('paren', '(quietly)'),
    { type: 'dialogue', runs: [run('Now'), run(' or never.', { i: true })] }, line('character', 'KIM'), line('dialogue', 'Fine.')];
  const xml = sp.spToFdx(lines);
  assert.doesNotMatch(xml, /\^/);
  assert.match(xml, new RegExp('<Paragraph StartsNewPage="Yes">\\n\\s*<DualDialogue>\\n\\s*<Paragraph Type="Character">\\n\\s*<Text>KIM</Text>[\\s\\S]*<Text>VERNON</Text>[\\s\\S]*or never\\.</Text>\\n\\s*</Paragraph>\\n\\s*</DualDialogue>\\n\\s*</Paragraph>\\n\\s*<Paragraph Type="Character">\\n\\s*<Text>KIM</Text>'));
  assert.equal(xml.split('<Paragraph').length, xml.split('</Paragraph>').length);
  assert.deepEqual(plain(sp.spFromFdx(xml).lines), plain(lines));
  // at the very end of a script, too
  const end = sp.spToFdx(lines.slice(0, 6));
  assert.match(end, /<\/DualDialogue>\n\s*<\/Paragraph>\n\s*<\/Content>/);
  assert.deepEqual(plain(sp.spFromFdx(end).lines), plain(lines.slice(0, 6)));
  // as others write it: a type and an id on the paragraph around the two
  const theirs = xml.replace('<Paragraph StartsNewPage="Yes">', '<Paragraph Type="General" id="7" StartsNewPage="Yes">');
  assert.deepEqual(plain(sp.spFromFdx(theirs).lines), plain(lines));
});

test('a ^ with nobody to talk at once with leaves no mark in Final Draft, and stays in Fountain', () => {
  const alone = [L('action', 'Rain.'), L('character', 'KIM ^'), L('dialogue', 'Now.')];
  assert.match(sp.spToFountain(alone), /KIM \^/);
  const xml = sp.spToFdx(alone.map((l) => ({ ...l, runs: [{ text: l.text }] })));
  assert.doesNotMatch(xml, /\^|Dual/);
});
