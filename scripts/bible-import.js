'use strict';

// Moves a story bible from Novel Studio into a NEO book, once, on the PC:
//
//   node scripts/bible-import.js --from "<story folder>" --book "<NEO book folder>" [--map map.json] [--merge]
//
// No AI. It only reads the story folder, and it writes three of the writer's
// tables: entities.csv, facts.csv and questions.csv. Whatever it leaves out
// is counted and named in the report. Section 11 of
// docs/superpowers/specs/2026-12-20-story-bible-design.md says what goes where.

const fs = require('node:fs');
const path = require('node:path');
const { parseArgs } = require('node:util');
const B = require('../bible.js');

const COLUMNS = {
  'entities.csv': ['id', 'kind', 'name', 'aliases', 'note', 'updated'],
  'facts.csv': ['id', 'subject', 'key', 'value', 'chapter', 'when', 'mode', 'by', 'truth', 'canon', 'quote', 'note', 'updated'],
  'questions.csv': ['id', 'chapter', 'topic', 'passages', 'status', 'decision', 'rationale']
};
// The columns that are used. A filled cell in any other column is counted in the report.
const USED = {
  chapters: ['id', 'book', 'sequence'],
  characters: ['id', 'name', 'aliases', 'tier', 'race', 'sex', 'age', 'classes', 'allegiance', 'role', 'appearance', 'status', 'relationships', 'source_chapter', 'canon'],
  locations: ['id', 'name', 'type', 'parent_id', 'position', 'contents', 'map_reference', 'open_question', 'source_chapter', 'canon'],
  skills: ['id', 'name', 'owner', 'effect', 'cost_limit', 'acquisition', 'source_chapter', 'canon'],
  terms: ['id', 'name', 'aliases', 'kind', 'definition', 'canon'],
  'levels-log': ['id', 'chapter', 'character', 'class', 'level_as_written', 'level', 'change', 'counts_as_current', 'context', 'source_chapter', 'quote', 'canon'],
  'inventory-log': ['id', 'chapter', 'owner', 'item', 'event_type', 'quantity', 'unit', 'transfer_id', 'context', 'source_chapter', 'quote', 'canon'],
  'skill-events': ['id', 'chapter', 'owner', 'skill', 'event_type', 'level', 'effect_change', 'source_chapter', 'quote', 'canon'],
  timeline: ['id', 'chapter', 'story_time', 'elapsed', 'location', 'participants', 'event', 'source_chapter', 'quote', 'canon'],
  'continuity-flags': ['id', 'chapter', 'topic', 'conflicting_passages', 'status', 'decision', 'rationale']
};
const PAGES = new Set(['copyright', 'dedication', 'epigraph', 'contents', 'part', 'acknowledgments', 'about']); // chapter kinds that hold no story (STORY_KINDS in app/core.js)

const bar = (s) => (s || '').split('|').map((x) => x.trim()).filter(Boolean);
const lines = (pairs) => pairs.filter(([, v]) => v).map(([label, v]) => `${label}: ${v}`).join('\n');
const snake = (s) => B.slug(s).replace(/-/g, '_');
const readText = (file) => {
  const text = fs.readFileSync(file, 'utf8');
  if (text.includes('\ufffd')) throw new Error(`${file} is not UTF-8. Save it again as "CSV UTF-8", then run the import.`);
  return text;
};

// The ways a Markdown passage can stand on a NEO page: as it was, with bold
// and italics read (NEO's own import), with no marks at all; and each with
// the dashes and dots NEO types.
function spellings(quote) {
  const read = quote.replace(/\\([\\*_])/g, '$1').replace(/\*\*(?=\S)([^*]*?\S)\*\*/g, '$1').replace(/\*(?=[^\s*])([^*]*?[^\s*])?\*/g, '$1')
    .replace(/(^|[^\p{L}\p{N}_])_(?=\S)([^_]*?\S)_(?![\p{L}\p{N}_])/gu, '$1$2');
  const bare = read.replace(/^\s*>\s?/gm, '').replace(/\*|~~/g, '');
  return [quote, read, bare].flatMap((q) => [q, q.replace(/\.\.\./g, '\u2026').replace(/--/g, '\u2014')]);
}

// Does the passage hold this value? Up to four words at a time, because in one
// piece "level forty and two of her men" reads as 42.
function states(quote, key, value) {
  const def = B.keyDef(key);
  const want = B.normValue(value, def).text;
  const words = quote.split(/[\s*~\u2014]+/);
  return words.some((_, i) => [1, 2, 3, 4].some((n) => B.normValue(words.slice(i, i + n).join(' '), def).text === want));
}

// { files: { '<name>': '<csv text>' }, report }. It writes nothing. With
// `merge`, a file holds the old text with the new rows after it, and a file
// that gets no new row is left out.
function importBible({ from, book, map = {}, merge = false }) {
  const dir = path.join(from, 'bible');
  if (!fs.existsSync(path.join(dir, 'chapters.csv'))) throw new Error(`No bible/chapters.csv in ${from}. --from must be a Novel Studio story folder.`);
  if (!fs.existsSync(path.join(book, 'book.json'))) throw new Error(`No book.json in ${book}. --book must be a NEO book folder.`);
  const old = {};
  for (const name of Object.keys(COLUMNS)) {
    const file = path.join(book, 'bible', name);
    if (fs.existsSync(file)) old[name] = readText(file);
    else if (fs.existsSync(path.join(book, 'bible', `.${name}.icloud`))) throw new Error(`iCloud has not downloaded ${file} yet.`);
  }
  if (!merge && Object.keys(old).length) throw new Error(`${path.join(book, 'bible')} already has ${Object.keys(old).join(', ')}. Use --merge to add only the rows that are new.`);

  const report = { entities: 0, facts: 0, questions: 0, quotesMissing: 0, skipped: [], already: 0, chapters: [], missing: [], asPlan: [], unknownIds: [], sameName: [], columns: {}, noTable: [] };
  const skip = (table, id, why) => report.skipped.push({ table, id, why });
  const leftOut = (table, column) => { const k = `${table}.${column}`; report.columns[k] = (report.columns[k] || 0) + 1; };

  /* ---------------- the source ---------------- */

  const tables = {};
  for (const [table, used] of Object.entries(USED)) {
    const file = path.join(dir, table + '.csv');
    if (!fs.existsSync(file)) report.noTable.push(table + '.csv');
    tables[table] = (fs.existsSync(file) ? B.parseCsv(readText(file).replace(/\r\n/g, '\n')) : []).filter((row, i) => {
      for (const c of Object.keys(row)) row[c] = row[c].trim();
      if (!Object.values(row).some(Boolean)) return false;
      if (!row.id) { skip(table, `row ${i + 1}`, 'it has no id'); return false; }
      // a quote in an entity table goes with the facts made from that row, if any
      for (const c of Object.keys(row)) if (row[c] && !used.includes(c) && !(c === 'quote' && used.includes('source_chapter'))) leftOut(table, c);
      return true;
    });
  }
  for (const name of fs.readdirSync(dir)) {
    const table = name.replace(/\.csv$/, '');
    if (USED[table] || !/\.(?:csv|json)$/.test(name) || name === 'schema.json') continue;
    if (name.endsWith('.json')) skip(name, 'the whole file', 'NEO has no place for it');
    else B.parseCsv(readText(path.join(dir, name))).forEach((r, i) => skip(table, r.id || `row ${i + 1}`, 'NEO has no table for it'));
  }

  /* ---------------- chapters ---------------- */

  const meta = JSON.parse(fs.readFileSync(path.join(book, 'book.json'), 'utf8'));
  const story = (meta.chapterOrder || []).filter((id) => !PAGES.has((meta.chapterKinds || {})[id]));
  const sources = [...tables.chapters].sort((a, b) => (a.book < b.book ? -1 : a.book > b.book ? 1 : Number(a.sequence) - Number(b.sequence)));
  for (const [id, to] of Object.entries(map)) {
    if (!sources.some((c) => c.id === id)) throw new Error(`The map names "${id}", which is not in chapters.csv.`);
    if (to && !story.includes(to)) throw new Error(`The map sends "${id}" to "${to}", which is not a story chapter of the NEO book.`);
  }
  const placed = new Map(); // Novel Studio chapter -> its line in the report
  const chapterOf = (id) => {
    if (!placed.has(id)) placed.set(id, { from: id, to: null, quotes: 0, missing: 0 });
    return placed.get(id);
  };
  sources.forEach((c, i) => { chapterOf(c.id).to = (Object.hasOwn(map, c.id) ? map[c.id] : story[i]) || null; });
  const texts = new Map();
  const textOf = (id) => {
    if (!texts.has(id)) texts.set(id, B.plain(fs.readFileSync(path.join(book, 'chapters', id + '.html'), 'utf8')).text);
    return texts.get(id);
  };

  /* ---------------- rows ---------------- */

  const updated = new Date().toISOString().slice(0, 10);
  // an id is unique in one Novel Studio table, but in NEO all of them share a file
  const unique = (used, table, id) => {
    let out = id;
    for (let n = 1; used.has(out); n++) out = `${table}-${id}${n > 1 ? '-' + n : ''}`;
    used.add(out);
    return out;
  };

  const entities = [];
  const entityIds = new Set();
  const known = new Map(); // '<table>|<id>' -> its NEO row
  const addEntity = (table, kind, r, note) => {
    const row = { id: unique(entityIds, table, r.id), kind, name: r.name || r.id, aliases: r.aliases, note: lines([...note, ['Canon', r.canon === 'planned' && 'planned, not in the text']]), updated };
    entities.push(row);
    if (!known.has(`${table}|${r.id}`)) known.set(`${table}|${r.id}`, row);
  };
  // the row an id means; an id that means nothing stays as it is, and NEO lists its facts under "Needs a name"
  const ref = (table, id, row) => {
    const e = known.get(`${table}|${id}`);
    if (!e) report.unknownIds.push({ id: row.id, names: id, table });
    return e || { id, name: id };
  };

  // An age or a sex nobody knows is no fact, so it stays in the note
  const isValue = (v) => v && !/^(?:unknown|unconfirmed|unstated|unclear|unspecified|undecided|tbd|n\/a|none|[?\u2013\u2014-]+)(?!\p{L})/iu.test(v);
  for (const r of tables.characters) {
    const unsure = (c) => !isValue(r[c]) && r[c];
    addEntity('characters', 'character', r, [['Role', r.role], ['Tier', r.tier], ['Species', unsure('race')], ['Sex', unsure('sex')], ['Age', unsure('age')], ['Allegiance', unsure('allegiance')],
      ['Classes', r.classes], ['Appearance', r.appearance], ['Status', r.status], ['Relationships', r.relationships]]);
  }
  const parent = (r) => (known.get(`locations|${r.parent_id}`) || { name: r.parent_id }).name;
  for (const r of tables.locations) addEntity('locations', 'place', r, [['Type', r.type], ['Position', r.position], ['Contents', r.contents], ['Map', r.map_reference], ['Open question', r.open_question]]);
  for (const r of tables.skills) addEntity('skills', 'skill', r, [['Owner', (known.get(`characters|${r.owner}`) || { name: r.owner }).name], ['Effect', r.effect], ['Limits', r.cost_limit], ['Acquired', r.acquisition]]);
  for (const r of tables.terms) addEntity('terms', 'term', r, [['Kind', r.kind], ['Definition', r.definition]]);

  const facts = [];
  const factIds = new Set();
  const about = new Map(); // fact id -> what the report says of it
  const addFact = (table, r, id, f, note = []) => {
    const place = r.source_chapter || r.chapter ? chapterOf(r.source_chapter || r.chapter) : { to: null };
    const row = { id: unique(factIds, table, id), chapter: place.to || '', when: 'now', canon: r.canon === 'planned' ? 'planned' : 'established', quote: r.quote, updated, ...f };
    const info = { place, quoted: !!(r.quote && place.to), missing: false, asPlan: false };
    if (info.quoted) {
      const there = spellings(r.quote).find((q) => B.hasQuote(textOf(place.to), q));
      if (there) row.quote = there; else info.missing = true;
    }
    if (row.canon === 'established') {
      // A row has one passage for all its columns. Where it does not say this
      // value, a fixed rule could call a conflict "certain" and show a passage
      // that proves nothing. As a plan, the fact can only give "possible".
      info.asPlan = !r.quote || !place.to || (B.keyDef(row.key).single && !states(r.quote, row.key, row.value));
      if (r.quote && place.to && info.asPlan) row.canon = 'planned';
    }
    const other = r.chapter && r.source_chapter && r.chapter !== r.source_chapter && r.chapter;
    row.note = lines([...note, ['Happens in', other && (chapterOf(other).to || other)], ['Novel Studio chapter', !place.to && place.from], ['Passage', info.asPlan && r.quote && place.to && 'it does not state this value']]);
    facts.push(row);
    about.set(row.id, info);
  };

  for (const r of tables.characters) {
    const { id: subject } = known.get(`characters|${r.id}`);
    for (const [column, key] of [['race', 'species'], ['sex', 'sex'], ['age', 'age'], ['allegiance', 'allegiance']]) if (isValue(r[column])) addFact('characters', r, `${r.id}-${key}`, { subject, key, value: r[column] });
  }
  for (const r of tables.locations) {
    if (!r.parent_id) continue;
    ref('locations', r.parent_id, r);
    addFact('locations', r, `${r.id}-location`, { subject: known.get(`locations|${r.id}`).id, key: 'location', value: parent(r) });
  }
  // many people can have one skill, so it is a fact about the person
  for (const r of tables.skills) if (r.owner) addFact('skills', r, `${r.id}-owner`, { subject: ref('characters', r.owner, r).id, key: 'ability', value: r.name || r.id });
  for (const r of tables.characters) if (r.quote && !['race', 'sex', 'age', 'allegiance'].some((c) => isValue(r[c]))) leftOut('characters', 'quote');
  for (const r of tables.locations) if (r.quote && !r.parent_id) leftOut('locations', 'quote');
  for (const r of tables.skills) if (r.quote && !r.owner) leftOut('skills', 'quote');

  for (const r of tables['levels-log']) {
    const value = r.level || r.level_as_written || r.change;
    if (!value || !r.character) { skip('levels-log', r.id, value ? 'it names no character' : 'it has no level and no change'); continue; }
    const key = r.level || r.level_as_written ? 'level' : 'level_change';
    addFact('levels-log', r, r.id, { subject: ref('characters', r.character, r).id, key: r.class ? `${key}:${snake(r.class)}` : key, value, when: r.counts_as_current === 'no' ? 'before' : 'now' },
      [['Context', r.context], ['Class', r.class], ['As written', r.level_as_written !== value && r.level_as_written], ['Change', r.change !== value && r.change]]);
  }
  for (const r of tables['inventory-log']) {
    if (!r.owner || !r.item) { skip('inventory-log', r.id, 'it names no owner or no item'); continue; }
    const item = ref('terms', r.item, r).name;
    const opening = r.event_type === 'opening';
    const one = opening && (!r.quantity || Number(r.quantity) === 1) && /^(?:items?)?$/i.test(r.unit || '');
    const amount = `${!opening && Number(r.quantity) > 0 && !/^\+/.test(r.quantity) ? '+' : ''}${r.quantity || 'unknown number'} ${r.unit || ''}`.trim();
    addFact('inventory-log', r, r.id, { subject: ref('characters', r.owner, r).id, key: opening ? 'holds' : 'inventory_change', value: one ? item : `${item} (${amount})` },
      [['Context', r.context], ['Event', !opening && r.event_type], ['Quantity', opening && !r.quantity && 'unknown'], ['Transfer', r.transfer_id]]);
  }
  for (const r of tables['skill-events']) {
    if (!r.owner || !r.skill) { skip('skill-events', r.id, 'it names no owner or no skill'); continue; }
    addFact('skill-events', r, r.id, { subject: ref('characters', r.owner, r).id, key: 'skill_event',
      value: `${ref('skills', r.skill, r).name}, ${r.event_type}${r.level ? ` at level ${r.level}` : ''}${r.effect_change ? `: ${r.effect_change}` : ''}` });
  }
  const EARLIER = /^(?:before|histor\w*|recalled|past)\b|\b(?:years?|months?|weeks?|days?) (?:before|earlier|ago)\b|\bbefore chapter\b/i;
  for (const r of tables.timeline) {
    const people = bar(r.participants).map((id) => ref('characters', id, r));
    const where = r.location && ref('locations', r.location, r);
    const subject = people[0] || where;
    if (!subject || !r.event) { skip('timeline', r.id, r.event ? 'it names no person and no place' : 'it has no event'); continue; }
    // a packet shows the AI the value and not the note, so the time, the place and the others go in the value
    const rest = [r.story_time, where && `at ${where.name}`, people.length > 1 && `with ${people.slice(1).map((e) => e.name).join(', ')}`].filter(Boolean).join('; ');
    addFact('timeline', r, r.id, { subject: subject.id, key: 'event', value: r.event + (rest ? ` (${rest})` : ''), when: EARLIER.test(r.story_time || '') ? 'before' : 'now' }, [['Elapsed', r.elapsed]]);
  }

  const questionIds = new Set();
  const questions = tables['continuity-flags'].map((r) => ({ ...r, id: unique(questionIds, 'continuity-flags', r.id), chapter: r.chapter && (chapterOf(r.chapter).to || r.chapter), passages: r.conflicting_passages }));

  /* ---------------- the files ---------------- */

  const files = {};
  for (const [name, rows] of [['entities.csv', entities], ['facts.csv', facts], ['questions.csv', questions]]) {
    let fresh = rows;
    if (old[name] && old[name].trim()) {
      const have = new Set(B.parseCsv(old[name]).map((r) => (r.id || '').trim()));
      fresh = rows.filter((r) => !have.has(r.id));
      const head = Object.keys(B.parseCsv(old[name].trimEnd() + '\nx').pop());
      const lost = COLUMNS[name].filter((c) => !head.includes(c));
      if (lost.length) throw new Error(`${name} in the NEO book has no column ${lost.join(', ')}. Add it to the first line, then run the import again.`);
      // the old bytes stay as they are: a spreadsheet's extra columns are the writer's
      if (fresh.length) files[name] = old[name].replace(/[\r\n]*$/, '\n') + B.toCsv(fresh, head).slice(B.toCsv([], head).length);
    } else files[name] = B.toCsv(rows, COLUMNS[name]);
    report[name.slice(0, -4)] = fresh.length;
    report.already += rows.length - fresh.length;
    if (name !== 'facts.csv') continue;
    for (const { id } of fresh) {
      const info = about.get(id);
      if (info.quoted) info.place.quotes++;
      if (info.missing) { info.place.missing++; report.missing.push(id); }
      if (info.asPlan) report.asPlan.push(id);
      if (info.place.from && !info.place.to) info.place.facts = (info.place.facts || 0) + 1;
    }
  }
  report.quotesMissing = report.missing.length;
  report.chapters = [...placed.values()];
  const named = new Map();
  for (const e of files['entities.csv'] || old['entities.csv'] ? B.parseCsv(files['entities.csv'] || old['entities.csv']) : []) {
    for (const n of [e.name, ...bar(e.aliases)].map(B.norm)) if (n) named.set(n, (named.get(n) || new Set()).add(e.id));
  }
  report.sameName = [...named].filter(([, ids]) => ids.size > 1).map(([name, ids]) => ({ name, ids: [...ids] }));
  return { files, report };
}

function describe(r) {
  const out = [`Added ${r.entities} entities, ${r.facts} facts, ${r.questions} questions.`];
  const say = (n, text, names = []) => { if (n) out.push('', `${n}: ${text}`, ...names.map((x) => '  ' + x)); };
  say(r.already, 'rows that were already in the NEO book. They did not change.');
  out.push('', 'Chapters:', ...r.chapters.map((c) => (c.to ? `  ${c.from} -> ${c.to}: ${c.quotes - c.missing} of ${c.quotes} passages found` : `  ${c.from} -> no NEO chapter. ${c.facts || 0} facts have no chapter. Use --map.`)));
  say(r.quotesMissing, 'facts whose passage is not in the NEO chapter. NEO shows "sentence changed".', r.missing);
  say(r.asPlan.length, 'facts with no passage that states them. NEO treats them as your plan.', r.asPlan);
  say(r.unknownIds.length, 'references to an id that is not in the source table. NEO shows a fact with no known subject under "Needs a name".', r.unknownIds.map((x) => `${x.id}: "${x.names}" is not in ${x.table}`));
  say(r.sameName.length, 'names that belong to more than one entity. NEO cannot tell which one a chapter means, until you change one.', r.sameName.map((x) => `${x.name}: ${x.ids.join(', ')}`));
  say(r.skipped.length, 'rows or files that are not in NEO.', r.skipped.map((x) => `${x.table}, ${x.id}: ${x.why}`));
  const columns = Object.entries(r.columns);
  say(columns.length, 'columns that are not in NEO.', columns.map(([name, n]) => `${name}: ${n} filled cells`));
  say(r.noTable.length, 'source tables that do not exist.', r.noTable);
  return out.join('\n');
}

function writeFiles(book, files) {
  fs.mkdirSync(path.join(book, 'bible'), { recursive: true });
  for (const [name, text] of Object.entries(files)) {
    const file = path.join(book, 'bible', name);
    fs.writeFileSync(file + '.tmp', text, { flush: true });
    fs.renameSync(file + '.tmp', file);
  }
}

function main() {
  const { values } = parseArgs({ options: { from: { type: 'string' }, book: { type: 'string' }, map: { type: 'string' }, merge: { type: 'boolean' } } });
  if (!values.from || !values.book) throw new Error('Usage: node scripts/bible-import.js --from "<Novel Studio story folder>" --book "<NEO book folder>" [--map map.json] [--merge]');
  const { files, report } = importBible({ ...values, map: values.map && JSON.parse(fs.readFileSync(values.map, 'utf8')) });
  writeFiles(values.book, files);
  console.log(describe(report));
}

if (require.main === module) {
  try { main(); } catch (err) { console.error(err.message); process.exitCode = 1; }
}

module.exports = { importBible };
