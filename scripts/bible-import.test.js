'use strict';

// Moving a Novel Studio bible into a NEO book (bible-import.js), on an
// invented story in fixtures/bible-import. What matters most: no row
// disappears without a word in the report, and the facts that come in don't
// make the checker shout.

const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { after, test } = require('node:test');
const B = require('../bible.js');
const { importBible } = require('./bible-import.js');

const FIXTURE = path.join(__dirname, 'fixtures', 'bible-import');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'neo-bible-import-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const copy = () => { const dir = fs.mkdtempSync(path.join(tmp, 'c-')); fs.cpSync(FIXTURE, dir, { recursive: true }); return { from: path.join(dir, 'source'), book: path.join(dir, 'book') }; };
const at = { from: path.join(FIXTURE, 'source'), book: path.join(FIXTURE, 'book') };
const rows = (files, name) => B.parseCsv(files[name]);
const byId = (files, name) => Object.fromEntries(rows(files, name).map((r) => [r.id, r]));
const CLI = path.join(__dirname, 'bible-import.js');
const run = (dirs, ...more) => spawnSync(process.execPath, [CLI, '--from', dirs.from, '--book', dirs.book, ...more], { encoding: 'utf8' });

function modelOf(files, book = at.book, more = {}) {
  const order = ['ch-a', 'ch-b'];
  const chapters = Object.fromEntries(order.map((id) => [id, fs.readFileSync(path.join(book, 'chapters', id + '.html'), 'utf8')]));
  return B.build({ order, chapters, entities: rows(files, 'entities.csv'), facts: rows(files, 'facts.csv'), questions: rows(files, 'questions.csv'), ...more });
}

test('each source table lands in its file, with ids, names and notes', () => {
  const { files, report } = importBible(at);
  assert.deepEqual(Object.keys(files), ['entities.csv', 'facts.csv', 'questions.csv']);
  const e = byId(files, 'entities.csv');
  assert.deepEqual(Object.values(e).map((r) => [r.id, r.kind]), [['ch-hesper', 'character'], ['ch-bram', 'character'], ['ch-moth', 'character'],
    ['loc-vale', 'place'], ['loc-orchard', 'place'], ['skill-graft', 'skill'], ['term-knife', 'term'], ['term-salt', 'term']]);
  assert.equal(e['ch-hesper'].aliases, 'Hesper|the Grafter');
  assert.equal(e['ch-hesper'].note, 'Role: Keeps the orchard, and\nthe bees.\nTier: main\nClasses: Orchardist\nAppearance: Tall.\nRelationships: Sister of ch-bram');
  assert.equal(e['ch-bram'].note, 'Role: Ferryman\nAge: Unknown. Never stated.'); // an age nobody knows is no fact
  assert.equal(e['ch-moth'].note, 'Role: Comes later\nCanon: planned, not in the text');
  assert.equal(e['skill-graft'].note, 'Owner: Hesper Quill\nEffect: Joins living wood.\nLimits: Once a day');

  const brief = Object.fromEntries(rows(files, 'facts.csv').map((f) => [f.id, [f.subject, f.key, f.value, f.chapter, f.when]]));
  assert.deepEqual(brief, {
    'ch-hesper-species': ['ch-hesper', 'species', 'marshkin', 'ch-a', 'now'],
    'ch-hesper-sex': ['ch-hesper', 'sex', 'female', 'ch-a', 'now'],
    'ch-hesper-age': ['ch-hesper', 'age', '26', 'ch-a', 'now'],
    'ch-bram-species': ['ch-bram', 'species', 'marshkin', 'ch-b', 'now'],
    'ch-bram-sex': ['ch-bram', 'sex', 'male', 'ch-b', 'now'],
    'loc-orchard-location': ['loc-orchard', 'location', 'Sallow Vale', 'ch-a', 'now'],
    'skill-graft-owner': ['ch-hesper', 'ability', 'Graft', 'ch-a', 'now'],
    'lv-old': ['ch-hesper', 'level', '11', 'ch-a', 'before'],
    'lv-1': ['ch-hesper', 'level', '9', 'ch-a', 'now'],
    'lv-2': ['ch-hesper', 'level', '10', 'ch-b', 'now'],
    'lv-class': ['ch-hesper', 'level:tree_warden', '3', 'ch-b', 'now'],
    'lv-gain': ['ch-hesper', 'level_change', '2', 'ch-b', 'before'],
    'inv-knife': ['ch-hesper', 'holds', 'Moon Knife', 'ch-a', 'now'],
    'inv-salt': ['ch-hesper', 'inventory_change', 'River Salt (+2 bags)', 'ch-b', 'now'],
    'inv-ghost': ['ch-nobody', 'inventory_change', 'River Salt (-1 bags)', 'ch-b', 'now'],
    'se-1': ['ch-hesper', 'skill_event', 'Graft, used at level 2: The branch held, and bloomed.', 'ch-a', 'now'],
    'tl-flood': ['ch-hesper', 'event', 'A flood takes the lower trees. (Two years before Chapter 1; at Sallow Vale; with Bram Quill)', 'ch-a', 'before'],
    'tl-ferry': ['ch-bram', 'event', 'Bram takes Hesper over the river.\nShe pays. (Chapter 2 morning; with Hesper Quill)', 'ch-b', 'now'],
    'tl-plan': ['ch-moth', 'event', 'The Moth King lands. (Later)', 'ch-b', 'now']
  });
  assert.deepEqual(rows(files, 'questions.csv'), [{ id: 'flag-belt', chapter: 'ch-a', topic: 'Where the knife is', passages: '"in her belt", "in her boot"', status: 'Open', decision: '', rationale: 'Two places, one scene' }]);
  assert.deepEqual([report.entities, report.facts, report.questions], [8, 19, 1]);
});

test('every row that has no place is named, and every column that stays behind is counted', () => {
  const { report } = importBible(at);
  assert.deepEqual(report.skipped.map((s) => [s.table, s.id]), [['name-decisions.json', 'the whole file'], ['plot-threads', 'thread-moth'], ['levels-log', 'lv-none']]);
  assert.deepEqual(report.unknownIds, [{ id: 'inv-ghost', names: 'ch-nobody', table: 'characters' }]);
  assert.equal(report.columns['terms.quote'], 2);
  assert.equal(report.columns['locations.quote'], 1); // the vale's; the orchard's went with its fact
  assert.equal(report.columns['timeline.scene'], 3);
});

test('a column the import does not know, a missing table and a row with no id are reported', () => {
  const dirs = copy();
  fs.writeFileSync(path.join(dirs.from, 'bible', 'terms.csv'), 'id,name,kind,canon,mood\nt1,Bell,item,established,sad\n,Lost,item,established,\n');
  fs.rmSync(path.join(dirs.from, 'bible', 'skill-events.csv'));
  const { report } = importBible(dirs);
  assert.equal(report.columns['terms.mood'], 1);
  assert.deepEqual(report.noTable, ['skill-events.csv']);
  assert.ok(report.skipped.some((s) => s.table === 'terms' && s.id === 'row 2'));
});

test('chapters map by sequence past the book\'s other pages, and a map overrides', () => {
  assert.deepEqual(importBible(at).report.chapters.map((c) => [c.from, c.to]), [['b1-c1', 'ch-a'], ['b1-c2', 'ch-b']]);
  const { files, report } = importBible({ ...at, map: { 'b1-c1': 'ch-b', 'b1-c2': null } });
  assert.equal(byId(files, 'facts.csv')['lv-1'].chapter, 'ch-b');
  const left = byId(files, 'facts.csv')['lv-2'];
  assert.equal(left.chapter, '');
  assert.match(left.note, /Novel Studio chapter: b1-c2/);
  assert.equal(report.chapters.find((c) => c.from === 'b1-c2').facts, 9);
  assert.equal(modelOf(files).facts.filter((f) => f.source === 'writer').length, 19); // a fact with no chapter still shows
  assert.throws(() => importBible({ ...at, map: { 'b1-c9': 'ch-b' } }), /not in chapters\.csv/);
  assert.throws(() => importBible({ ...at, map: { 'b1-c1': 'ch-title' } }), /not a story chapter/);
});

test('a passage the NEO chapter lacks still imports and is counted; Markdown marks don\'t hide one', () => {
  const { files, report } = importBible(at);
  assert.equal(report.quotesMissing, 1);
  assert.deepEqual(report.missing, ['inv-knife']);
  const f = byId(files, 'facts.csv');
  assert.equal(f['inv-knife'].quote, 'She kept the Moon Knife in her boot.');
  assert.equal(f['ch-hesper-species'].quote, 'Hesper Quill, a marshkin woman, was twenty-six.');
  assert.equal(f['lv-1'].quote, 'Level nine');
  assert.deepEqual(modelOf(files).recheck.map((r) => r.fact.value), ['Moon Knife']);
});

test('the checker stays quiet after an import, and still sees a real drop', () => {
  const { files, report } = importBible(at);
  const m = modelOf(files);
  assert.deepEqual(m.conflicts, []);
  assert.deepEqual(m.unnamed.map((f) => f.subjectText), ['ch-nobody']);
  // the AI reads another word where the import's passage states none: worth a look, never "certain"
  assert.deepEqual(report.asPlan, ['ch-bram-species', 'ch-bram-sex']);
  const html = fs.readFileSync(path.join(at.book, 'chapters', 'ch-b.html'), 'utf8');
  const said = { subject: 'Bram Quill', key: 'species', value: 'human', vtype: 'word', mode: 'fixed', how: 'is', by: 'narrator', truth: 'true', when: 'now', quote: 'Bram paid her two bags', topics: [] };
  const read = modelOf(files, at.book, { found: { 'ch-b': { rev: B.rev(html), entities: [], facts: [said], rules: [], removed: [] } } });
  assert.deepEqual(read.conflicts.map((c) => [c.level, c.rule]), [['possible', 'R1']]);

  const dirs = copy();
  const log = path.join(dirs.from, 'bible', 'levels-log.csv');
  fs.writeFileSync(log, fs.readFileSync(log, 'utf8').replace('lv-old,b1-c1,1,ch-hesper,,level eleven,11,,no', 'lv-old,b1-c1,1,ch-hesper,,level eleven,11,,yes'));
  assert.deepEqual(modelOf(importBible(dirs).files).conflicts.map((c) => [c.level, c.rule]), [['certain', 'R2']]);
});

test('one id in two tables, and one name on two entities', () => {
  const dirs = copy();
  fs.appendFileSync(path.join(dirs.from, 'bible', 'terms.csv'), 'ch-bram,Bram,ferry,A ferry.,,,,,,established\n');
  const { files, report } = importBible(dirs);
  assert.equal(byId(files, 'entities.csv')['terms-ch-bram'].name, 'Bram');
  assert.equal(byId(files, 'facts.csv')['tl-ferry'].subject, 'ch-bram');
  assert.deepEqual(report.sameName, [{ name: 'bram', ids: ['ch-bram', 'terms-ch-bram'] }]);
});

test('a cell with a comma and a line break survives on disk', () => {
  const dirs = copy();
  assert.match(execFileSync(process.execPath, [CLI, '--from', dirs.from, '--book', dirs.book], { encoding: 'utf8' }), /Added 8 entities, 19 facts, 1 questions\.[\s\S]*thread-moth/);
  const read = (name) => B.parseCsv(fs.readFileSync(path.join(dirs.book, 'bible', name), 'utf8'));
  assert.match(read('entities.csv')[0].note, /Keeps the orchard, and\nthe bees\./);
  assert.match(read('facts.csv').find((r) => r.id === 'tl-ferry').value, /over the river\.\nShe pays\./);
  assert.deepEqual(fs.readdirSync(path.join(dirs.book, 'bible')).sort(), ['entities.csv', 'facts.csv', 'questions.csv']);
});

test('a second run refuses; --merge adds only new ids and leaves the old text as it is', () => {
  const dirs = copy();
  assert.equal(run(dirs).status, 0);
  const file = (name) => path.join(dirs.book, 'bible', name);
  const before = fs.readFileSync(file('entities.csv'), 'utf8');
  const again = run(dirs);
  assert.equal(again.status, 1);
  assert.match(again.stderr, /--merge/);

  // the writer renames someone, and a spreadsheet adds a column and drops the last line end
  const edited = before.replace('Bram Quill', 'Bram Reed').replace(/^(.*)$/m, '$1,mine').trimEnd();
  fs.writeFileSync(file('entities.csv'), edited);
  assert.deepEqual(importBible({ ...dirs, merge: true }).files, {}); // nothing new, nothing to write
  fs.appendFileSync(path.join(dirs.from, 'bible', 'terms.csv'), 'term-bell,Tide Bell,item,Rings at flood.,,,,,,established\n');
  assert.match(run(dirs, '--merge').stdout, /Added 1 entities, 0 facts, 0 questions\./);
  const now = fs.readFileSync(file('entities.csv'), 'utf8');
  assert.ok(now.startsWith(edited + '\n'));
  assert.deepEqual(B.parseCsv(now).pop(), { ...B.parseCsv(now).pop(), id: 'term-bell', name: 'Tide Bell', note: 'Kind: item\nDefinition: Rings at flood.', mine: '' });
});

test('wrong folders and a table in another encoding stop the import before it writes', () => {
  const dirs = copy();
  assert.throws(() => importBible({ ...dirs, from: dirs.book }), /Novel Studio story folder/);
  assert.throws(() => importBible({ ...dirs, book: dirs.from }), /NEO book folder/);
  fs.writeFileSync(path.join(dirs.from, 'bible', 'terms.csv'), Buffer.from([0x69, 0x64, 0x0a, 0xe9, 0x0a]));
  assert.match(run(dirs).stderr, /not UTF-8/);
  assert.equal(fs.existsSync(path.join(dirs.book, 'bible')), false);
});
