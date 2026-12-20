'use strict';

/* ================================================================== */
/*  STORY BIBLE                                                        */
/*  Cards and the continuity check, in the Notes tab. bible.js         */
/*  (NeoBible) finds the facts and the conflicts. This file reads      */
/*  book-…/bible/, draws the pages and saves what the writer types     */
/*  there. It runs when the caret comes to another chapter, when Notes */
/*  opens and on Check Continuity. Typing in a chapter never runs it.  */
/* ================================================================== */

const BIBLE_KINDS = [
  { kind: 'character', one: tk('Character'), many: tk('Characters'), add: tk('New character') },
  { kind: 'place', one: tk('Place'), many: tk('Places'), add: tk('New place') },
  { kind: 'skill', one: tk('Skill'), many: tk('Skills'), add: tk('New skill') },
  { kind: 'term', one: tk('Term'), many: tk('Terms'), add: tk('New term') }
];
const BIBLE_COLUMNS = {
  entities: ['id', 'kind', 'name', 'aliases', 'note', 'updated'],
  facts: ['id', 'subject', 'key', 'value', 'chapter', 'when', 'mode', 'by', 'truth', 'canon', 'quote', 'note', 'updated'],
  rules: ['id', 'text', 'topics', 'note', 'updated'],
  questions: ['id', 'chapter', 'topic', 'passages', 'status', 'decision', 'rationale'],
  decisions: ['key', 'verdict', 'reason_kind', 'reason', 'at', 'a', 'b', 'a_label', 'b_label']
};
// the built-in attributes as a writer reads them
const BIBLE_KEYS = {
  eye_colour: tk('eye colour'), hair_colour: tk('hair colour'), age: tk('age'), level: tk('level'), class: tk('class'),
  occupation: tk('occupation'), alive: tk('alive'), location: tk('location'), held_by: tk('held by'),
  holds: tk('holds'), owner: tk('owner'), injury: tk('injury'), handedness: tk('handedness'), height: tk('height'), rank: tk('rank'),
  made_by: tk('made by'), duration: tk('duration'), count: tk('count'), kin: tk('family'), ability: tk('ability'),
  species: tk('species'), sex: tk('sex'), born_in: tk('born in')
};
const BIBLE_REASONS = [['lie', tk('A lie')], ['disguise', tk('A disguise')], ['narrator', tk('An unreliable narrator')], ['other', tk('Something else')]];
const BIBLE_LINK = /\[\[[^[\]|\n]+(?:\|[^[\]\n]+)?\]\]/g;

// What this window holds of one book's bible. files: name -> { stamp, text, data }
const emptyBible = (id) => ({ id, files: {}, cache: {}, model: null, chapters: {}, order: [], away: 0, open: {} });
let bible = emptyBible('');

const bibleOn = () => !!book && (featureOn('bible') || (bible.id === book.id && Object.keys(bible.files).length > 0));
const bibleIsPage = (page) => /^bible:(?:conflicts|rules|questions|kind:(?:character|place|skill|term)|card:.+)$/.test(page);
const bibleModel = () => (book && bible.id === book.id ? bible.model : null);
const bibleRows = (name) => (bible.files[name] || {}).data || [];
const bibleEntity = (id) => bibleModel()?.entities.find((e) => e.id === id);
const bibleOpenConflicts = () => (bibleModel()?.conflicts || []).filter((c) => !c.decision && c.level !== 'weak');

// this device's own files carry its name, so two devices never write one file
function bibleDevice() {
  let id = localStorage.getItem('neo.bibleDevice');
  if (!/^[a-z0-9]{6}$/.test(id || '')) {
    id = Array.from({ length: 6 }, () => Math.floor(Math.random() * 36).toString(36)).join('');
    localStorage.setItem('neo.bibleDevice', id);
  }
  return id;
}
// (Map.groupBy needs a newer iOS than NEO Pocket asks for)
function bibleGroup(items, keyOf) {
  const groups = new Map();
  for (const it of items) groups.set(keyOf(it), [...(groups.get(keyOf(it)) || []), it]);
  return groups;
}

/* ---------- reading ---------- */

// Reads and writes go one at a time, so a read never puts back older rows
let bibleQueue = Promise.resolve();
function bibleInTurn(work) {
  const run = bibleQueue.then(work);
  bibleQueue = run.catch(() => {});
  return run;
}
function bibleLoad(force) {
  return bibleInTurn(() => bibleRefresh(force))
    .catch((err) => { window.neo.logError('bible read: ' + (err && err.message || err)); })
    .then(bibleModel);
}
function bibleParse(name, text) {
  if (name.endsWith('.csv')) return NeoBible.parseCsv(text);
  // half a file, or one a sync tool spoiled: the chapter shows as not read
  try { return JSON.parse(text); } catch { return null; }
}
// Reads the files whose stamps changed, then makes the model again if a file,
// a chapter or the order of the chapters did
async function bibleRefresh(force) {
  if (!book) return;
  const id = book.id;
  if (bible.id !== id) bible = emptyBible(id);
  const mine = bible;
  const on = bibleOn();
  let changed = !!force;
  const files = {};
  mine.away = 0;
  await Promise.all((await window.neo.bibleList(id)).map(async ({ name, stamp }) => {
    const old = mine.files[name];
    if (old && old.stamp === stamp) { files[name] = old; return; }
    try {
      const text = await window.neo.bibleRead(id, name);
      if (text === null) return;
      if (old && old.text === text) { files[name] = { ...old, stamp }; return; }
      files[name] = { stamp, text, data: bibleParse(name, text) };
      changed = true;
    } catch (err) {
      mine.away++; // still in iCloud: the next look finds it
      window.neo.logError('bible read ' + name + ': ' + (err && err.message || err));
      if (old) files[name] = old;
    }
  }));
  if (!book || book.id !== id) return;
  if (Object.keys(mine.files).some((name) => !files[name])) changed = true;
  mine.files = files;
  if (!bibleOn()) { mine.model = null; if (on) bibleRedraw(); return; }

  const order = book.chapterOrder.filter((c) => isStory(c));
  const chapters = Object.fromEntries(order.map((c) => [c, chapterHTML[c] || '']));
  if (!changed && mine.model && order.join('|') === mine.order.join('|') && order.every((c) => chapters[c] === mine.chapters[c])) return;
  const of = (dir) => Object.fromEntries(Object.keys(files).filter((n) => n.startsWith(dir) && files[n].data).map((n) => [n.slice(dir.length, -5), files[n].data]));
  mine.model = NeoBible.build({
    order, chapters, found: of('found/'), checks: of('checks/'),
    entities: bibleRows('entities.csv'), facts: bibleRows('facts.csv'), rules: bibleRows('rules.csv'),
    keys: bibleRows('keys.csv'), times: bibleRows('times.csv'), questions: bibleRows('questions.csv'),
    decisions: Object.keys(files).filter((n) => n.startsWith('decisions-')).flatMap(bibleRows),
    status: (files['status.json'] || {}).data || null
  }, mine.cache);
  mine.order = order;
  mine.chapters = chapters;
  bibleRedraw();
}
// another device or the script may have saved while NEO was in the
// background; the chapters are looked at first (refreshFromDisk)
window.addEventListener('focus', () => setTimeout(async () => {
  if (!book || currentTab !== 'notes' || !bibleIsPage(notesPage)) return;
  while (refreshing) await new Promise((resolve) => { setTimeout(resolve, 50); });
  bibleLoad();
}, 350));

/* ---------- writing ---------- */

const bibleToday = () => new Date().toISOString().slice(0, 10);
const bibleNewId = (letter) => letter + '-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);

async function bibleWriteTable(bookId, name, change, text) {
  // saved in another encoding, its accents are already gone from what NEO
  // read: writing it back would lose them for good
  if (text && text.includes('\ufffd')) {
    toast(t('{file} isn’t saved as UTF-8, so NEO won’t change it. Save it again as “CSV UTF-8” first.', { file: name }), 9000);
    return false;
  }
  const rows = NeoBible.parseCsv(text || '');
  const columns = [...new Set([...BIBLE_COLUMNS[name.replace(/[-.].*/, '')], ...Object.keys(rows[0] || {})])];
  const r = await window.neo.bibleWrite(bookId, name, NeoBible.toCsv(change(rows) || rows, columns), text);
  if (r && r.kept) toast(t('This table also changed on another device. That version is kept beside it as {file}.', { file: r.kept }), 8000);
  return true;
}
// One change to one table, made on the rows the disk holds now. `words` is
// what the writer typed: if it can't be saved, it goes to Darlings. `last`:
// NEO is closing and there is no time for a read.
async function bibleEdit(name, change, { words = '', last = false } = {}) {
  const bookId = book.id;
  const held = bible.id === bookId && bible.files[name];
  let saved = false;
  try {
    if (last) return await bibleWriteTable(bookId, name, change, held ? held.text : null);
    saved = await bibleInTurn(async () => bibleWriteTable(bookId, name, change, await window.neo.bibleRead(bookId, name)));
  } catch (err) {
    window.neo.logError('bible save ' + name + ': ' + (err && err.message || err));
    toast(t('NEO couldn’t save to the story bible. Try again in a moment.'), 8000);
  }
  if (!saved && words && book && book.id === bookId) {
    try {
      await bibleToDarlings(words);
      toast(t('NEO couldn’t save to the story bible. What you typed is in Darlings.'), 8000);
    } catch { /* the first toast says it is not saved */ }
  }
  await bibleLoad(!saved); // not saved: the page shows what the disk holds again
  return saved;
}
function bibleToDarlings(text) {
  darlings.unshift({
    id: 'd-' + Date.now().toString(36) + 'b', html: null, text, chapterId: null,
    chapterLabel: t('the story bible'), date: new Date().toISOString()
  });
  return writeSidecar(book.id, 'darlings', darlings);
}
// a row goes only once its words are safe in Darlings
async function bibleDelete(name, id, words) {
  try { await bibleToDarlings(words); } catch { toast(t('NEO couldn’t save to Darlings, so nothing was deleted')); return; }
  if (await bibleEdit(name, (rows) => rows.filter((r) => r.id !== id))) toast(t('Deleted. Its words are in Darlings.'));
}
// The writer's row for an entity. One that only chapters name gets its row
// with the writer's first change. change may return the other names to keep.
function bibleEditEntity(e, change, opts) {
  return bibleEdit('entities.csv', (rows) => {
    let row = rows.find((r) => r.id === e.id);
    if (!row) rows.push(row = { id: e.id, kind: e.kind, name: e.name, aliases: e.aliases.join('|'), note: e.note });
    const names = (row.aliases || '').split('|').map((a) => a.trim()).filter(Boolean);
    const aliases = change(row, names) || names;
    row.aliases = [...new Set(aliases.map((a) => a.replace(/\|/g, ' ').trim()).filter((a) => a && a !== row.name))].join('|');
    row.updated = bibleToday();
  }, opts);
}
const bibleAddName = (e, name) => bibleEditEntity(e, (row, names) => [...names, name], { words: name });
async function bibleNewCard(kind, name) {
  if (!name) return;
  const { model } = bible;
  const same = model.names[NeoBible.norm(name)];
  const slug = NeoBible.slug(name) || 'card';
  let id = same || slug;
  if (!same) {
    for (let n = 2; bibleEntity(id); n++) id = slug + '-' + n;
    if (!(await bibleEditEntity({ id, kind, name, aliases: [], note: '' }, () => null, { words: name }))) return;
  }
  bibleOpen('bible:card:' + id);
}

function bibleDecideRow(row) {
  return bibleEdit(`decisions-${bibleDevice()}.csv`, (rows) => { rows.push({ ...row, at: new Date().toISOString() }); }, { words: row.reason });
}
async function bibleDecide(c, verdict, reasonKind = '', reason = '') {
  const saved = await bibleDecideRow({ key: c.key, verdict, reason_kind: reasonKind, reason, a: c.a.id, b: c.b.id, a_label: c.a.label, b_label: c.b.label });
  if (saved && verdict !== 'reopen') toast(t('It’s under Decided, at the foot of the page.'));
  return saved;
}

// Check Continuity: NEO's own rules run now. The chapters the AI checker has
// not finished go into this device's ask file, so it takes them up at once.
async function bibleCheckNow() {
  if (!book || $('#editor-view').hidden) { toast(t('Open a book first')); return; }
  flushAllSaves();
  const bookId = book.id;
  bibleOpen('bible:conflicts');
  const model = await bibleLoad(true);
  if (!model) return;
  const chapters = Object.keys(model.coverage).filter((c) => c !== '_writer' && model.coverage[c] !== 'checked');
  if (chapters.length) {
    const ask = JSON.stringify({ v: 1, at: new Date().toISOString(), chapters }) + '\n';
    try { await window.neo.bibleWrite(bookId, `ask-${bibleDevice()}.json`, ask); } catch (err) {
      window.neo.logError('bible ask: ' + (err && err.message || err));
      toast(t('NEO couldn’t save to the story bible. Try again in a moment.'));
      return;
    }
  }
  toast(chapters.length ? t('NEO’s own rules ran on the whole book. The AI checker reads the rest when it next runs on your PC.') : t('NEO’s own rules ran on the whole book.'), 6000);
}

/* ---------- getting about ---------- */

// a bible page, from anywhere
function bibleOpen(page) {
  if (currentTab !== 'notes') switchTab('notes');
  openNotesPage(page);
}
const bibleChapter = (chId) => (book.chapterOrder.includes(chId) ? chapterHeading(chId) || stickyChapterLabel(chId) : t('a chapter that left the book'));

// where one of these runs of words stands in a chapter on the page, the
// first of them, read the way NeoBible reads it: any quotes, any spacing
function bibleFindWords(body, wanted) {
  const at = [];
  let text = '';
  const gap = () => { if (text && !text.endsWith(' ')) { text += ' '; at.push(at[at.length - 1]); } };
  const walk = document.createTreeWalker(body, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT,
    (n) => (n.nodeType === Node.ELEMENT_NODE && n.matches('.ghost, .ph-mark, .fn, .darling-anchor') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT));
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    if (n.nodeType === Node.ELEMENT_NODE) { if (n.matches('p, div, br')) gap(); continue; }
    for (let i = 0; i < n.data.length; i++) {
      if (/[\u200b\u2060\ufeff\u00ad]/.test(n.data[i])) continue;
      const c = NeoBible.norm(n.data[i]);
      if (!c) gap();
      for (let k = 0; k < c.length; k++) { text += c[k]; at.push([n, i]); }
    }
  }
  const letter = (c) => !!c && /[\p{L}\p{N}]/u.test(c);
  let best = null;
  for (const q of wanted.map(NeoBible.norm).filter(Boolean)) {
    for (let i = text.indexOf(q); i >= 0; i = text.indexOf(q, i + 1)) {
      if ((letter(q[0]) && letter(text[i - 1])) || (letter(q[q.length - 1]) && letter(text[i + q.length]))) continue;
      if (!best || i < best.from) best = { from: i, to: i + q.length - 1 };
      break;
    }
  }
  if (!best) return null;
  const r = document.createRange();
  r.setStart(...at[best.from]);
  r.setEnd(at[best.to][0], at[best.to][1] + 1);
  return r;
}
function bibleGoTo(side, names = []) {
  if (!book.chapterOrder.includes(side.chapter)) return;
  switchTab('manuscript');
  const body = document.querySelector(`.chapter[data-id="${CSS.escape(side.chapter)}"] .chapter-body`);
  const r = body && side.type !== 'removed' && bibleFindWords(body, [side.quote || '', ...names]);
  if (!r) {
    goToChapterTop(side.chapter);
    if (side.quote) toast(t('Those words aren’t in the chapter any more'));
    return;
  }
  body.focus({ preventScroll: true });
  const sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(r);
  currentChapterId = side.chapter;
  highlightNav();
  (r.startContainer.parentElement.closest('p') || body).scrollIntoView({ behavior: scrollBehavior(), block: 'center' });
}

/* ---------- the panes ---------- */

// the Story Bible's rows, atop the notes pages in the left pane
function bibleNavRows(list) {
  if (!bibleOn()) return;
  const model = bibleModel();
  const rows = [
    ['bible:conflicts', t('Conflicts'), bibleOpenConflicts().length],
    ...BIBLE_KINDS.map((k) => [`bible:kind:${k.kind}`, t(k.many), model ? model.entities.filter((e) => e.kind === k.kind).length : 0]),
    ['bible:rules', t('World rules'), model ? model.rules.filter((r) => !r.dismissed).length : 0]
  ];
  const asked = bibleRows('questions.csv');
  if (asked.length || notesPage === 'bible:questions') rows.push(['bible:questions', t('Open questions'), asked.filter(bibleIsOpen).length]);
  const card = /^bible:card:(.+)$/.exec(notesPage);
  const here = card ? `bible:kind:${(bibleEntity(card[1]) || {}).kind}` : notesPage;
  list.append(bibleEl('div', 'notes-part', t('Story Bible')), ...rows.map(([page, label, n]) => {
    const item = bibleEl('div', 'nav-item bible-item' + (page === here ? ' current' : ''));
    item.dataset.page = page;
    const row = bibleEl('div', 'n-row');
    row.append(bibleEl('span', 'n-label', label), bibleEl('span', 'n-words' + (page === 'bible:conflicts' ? ' sb-count' : ''), n ? fmtNum(n) : ''));
    item.append(row);
    item.addEventListener('click', () => {
      openNotesPage(page);
      if (IS_POCKET && $('#nav-pane').dataset.pinned !== '1') $('#nav-pane').classList.remove('open');
    });
    pressable(item);
    return item;
  }), bibleEl('div', 'notes-sep'));
}

// "In this chapter", under the cards beside the page. cards.js calls it on
// every move of the caret; only a move to another chapter does any work.
let bibleAt = '';
async function bibleSideBlock() {
  let at = window.getSelection().anchorNode;
  if (at && at.nodeType === Node.TEXT_NODE) at = at.parentElement;
  const under = at && at.closest && at.closest('.chapter');
  const chId = !book || currentTab !== 'manuscript' ? '' : under ? under.dataset.id : currentChapterId || '';
  const here = chId && book.id + '/' + chId;
  if (here === bibleAt) return;
  bibleAt = here;
  let box = $('#side-bible');
  if (!box) {
    box = bibleEl('div');
    box.id = 'side-bible';
    sideCardsBox().after(box);
  }
  const model = chId ? await bibleLoad() : null;
  if (here !== bibleAt) return; // the caret moved on
  box.textContent = '';
  if (!model) return;
  const count = model.mentions[chId] || {};
  const kinds = BIBLE_KINDS.map((k) => k.kind);
  const named = model.entities.filter((e) => count[e.id]).sort((a, b) => kinds.indexOf(a.kind) - kinds.indexOf(b.kind) || count[b.id] - count[a.id]);
  const open = bibleOpenConflicts().filter((c) => [c.a.chapter, c.b.chapter, ...c.also].includes(chId)).length;
  if (!named.length && !open) return;
  box.append(bibleEl('div', 'side-cards-title', t('In this chapter')));
  if (open) box.append(bibleButton('sb-side-open', t('Conflicts: {n}', { n: open }), () => bibleOpen('bible:conflicts')));
  const names = bibleEl('div', 'sb-names');
  for (const e of named) names.append(bibleButton('', e.name, () => bibleOpen('bible:card:' + e.id)));
  box.append(names);
}

// [[Name]] and [[Name|shown]] in a text: each target once, with its page
function bibleLinksIn(text) {
  const model = bibleModel();
  if (!model) return [];
  const { norm } = NeoBible;
  const titles = (p) => (p === 'book' ? [t('The Book')] : [chapterName(p), chapterHeading(p), (book.chapterTitles || {})[p] || '']);
  const out = new Map();
  for (const l of model.links(text)) {
    if (out.has(norm(l.target))) continue;
    const page = l.entityId ? 'bible:card:' + l.entityId
      : ['book', ...bible.order].find((p) => notesPageOk(p) && titles(p).some((n) => n && norm(n) === norm(l.target)));
    out.set(norm(l.target), { name: l.target, page });
  }
  return [...out.values()];
}
// The links of the page that is up get a screen underline (never saved) and
// a list in the right pane
function bibleLinks() {
  const ed = currentTab !== 'notes' || !bibleOn() ? null
    : notesPage.startsWith('bible:card:') ? $('#bible-view .sb-note') : $('#aux-editor').dataset.kind ? $('#aux-editor') : null;
  if (window.CSS && CSS.highlights) {
    const ranges = [];
    for (const run of ed ? textRuns(ed) : []) {
      const texts = run.map((n) => n.data);
      for (const link of new Set(texts.join('').match(BIBLE_LINK))) {
        for (const m of matchSpans(texts, link)) {
          const r = document.createRange();
          r.setStart(run[m.from[0]], m.from[1]);
          r.setEnd(run[m.to[0]], m.to[1]);
          ranges.push(r);
        }
      }
    }
    if (ranges.length) CSS.highlights.set('neo-bible-link', new Highlight(...ranges)); else CSS.highlights.delete('neo-bible-link');
  }
  const box = $('#bible-links');
  if (!box) return;
  const links = ed ? bibleLinksIn(ed.textContent) : [];
  box.textContent = '';
  if (!links.length) return;
  const label = bibleEl('div', 'ns-label');
  label.append(bibleEl('span', '', t('Links on this page')), bibleEl('span', '', fmtNum(links.length)));
  box.append(label);
  for (const l of links) box.append(l.page ? bibleButton('sb-link', l.name, () => openNotesPage(l.page)) : bibleEl('div', 'sb-link sb-nowhere', t('{name} (no card or page yet)', { name: l.name })));
}
// the list's place in the right pane (renderNotesSide)
function bibleLinksSide(list) {
  const box = bibleEl('div');
  box.id = 'bible-links';
  list.append(box);
  bibleLinks();
}

/* ---------- small parts of a page ---------- */

// everything read from a file goes on the page as text, never as HTML
function bibleEl(tag, cls = '', text = '') {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (text) el.textContent = text;
  return el;
}
function bibleButton(cls, text, fn) {
  const b = bibleEl('button', cls, text);
  b.type = 'button';
  b.addEventListener('click', fn);
  return b;
}
function bibleActions(...buttons) {
  const row = bibleEl('div', 'sb-actions sb-quiet');
  row.append(...buttons);
  return row;
}
const bibleKeyName = (key) => {
  const [base, more] = key.split(':');
  const name = BIBLE_KEYS[base] ? t(BIBLE_KEYS[base]) : base.replace(/_/g, ' ');
  return more ? `${name}, ${more.replace(/_/g, ' ')}` : name;
};
const bibleSubject = (f) => (bibleEntity(f.subject) || { name: f.subjectText }).name;
const bibleFact = (side) => ((side.type === 'fact' || side.type === 'removed') && bibleModel().facts.find((f) => f.fid === side.id.replace(/^x:/, ''))) || null;
const bibleQuote = (text) => `“${text.replace(/^["“”]+|["“”]+$/g, '')}”`;
// "in the scene" facts feed the rules; a card says the same under Appearances
const bibleListed = (f) => f.key !== 'present';

// "Chapter 3 — Salt Road", which goes to the words there
function bibleChapterButton(side, names) {
  const b = bibleButton('sb-ch', '', () => bibleGoTo(side, names));
  b.append(bibleEl('span', '', bibleChapter(side.chapter)), bibleEl('span', 'sb-go sb-quiet', t('Go to') + ' ↗'));
  b.disabled = !book.chapterOrder.includes(side.chapter);
  return b;
}

// Text typed on a page. One line is saved when the writer leaves it, a note
// also as it is written. The page is not drawn again around the caret.
let bibleUnsaved = null; // the open field's save, for when NEO closes
function bibleField(cls, text, label, save, { lines = false, hint = '' } = {}) {
  const f = bibleEl('div', 'sb-field ' + cls, text);
  f.contentEditable = 'plaintext-only';
  f.spellcheck = false;
  f.setAttribute('role', 'textbox');
  f.setAttribute('aria-label', label);
  if (lines) f.setAttribute('aria-multiline', 'true');
  f.dataset.ph = hint;
  let saved = text;
  let now = text;
  let timer = null;
  const commit = (last) => {
    clearTimeout(timer);
    if (now === saved) return;
    saved = now;
    save(now, { words: now, last });
  };
  f.addEventListener('input', () => {
    if (!f.textContent.trim()) f.textContent = '';
    now = lines ? f.innerText.trimEnd() : f.textContent.replace(/\s+/g, ' ').trim();
    if (!lines) return;
    clearTimeout(timer);
    timer = setTimeout(() => { commit(false); bibleLinks(); }, 800);
  });
  f.addEventListener('focus', () => { bibleUnsaved = commit; });
  f.addEventListener('blur', () => { bibleUnsaved = null; commit(false); bibleDrawLater(); });
  f.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.isComposing) return;
    if (e.key === 'Escape' || (e.key === 'Enter' && !lines)) { e.preventDefault(); f.blur(); }
  });
  return f;
}
window.addEventListener('beforeunload', () => { if (bibleUnsaved) bibleUnsaved(true); });

function bibleSection(title, count, note = '') {
  const s = bibleEl('section', 'sb-section');
  const h = bibleEl('h3', '', title);
  if (count) h.append(bibleEl('span', 'sb-n', fmtNum(count)));
  s.append(h);
  if (note) s.append(bibleEl('p', 'sb-soft', note));
  return s;
}
// a section that stays closed until the writer opens it
function bibleFold(id, title, count) {
  const d = bibleEl('details', 'sb-section');
  const s = bibleEl('summary', '', title);
  s.append(bibleEl('span', 'sb-n', fmtNum(count)));
  d.append(s);
  d.open = !!bible.open[id];
  d.addEventListener('toggle', () => { bible.open[id] = d.open; });
  return d;
}
function bibleInput(hint) {
  const i = bibleEl('input');
  i.type = 'text';
  i.placeholder = hint;
  i.setAttribute('aria-label', hint);
  i.spellcheck = false;
  return i;
}
// Enter saves, Esc puts the form away. submit returns false to stay open.
function bibleForm(form, fields, submit) {
  const ok = bibleEl('button', 'sb-ok', t('Save'));
  const close = () => { form.remove(); bibleDraw(); };
  const row = bibleEl('div', 'sb-actions');
  row.append(bibleButton('', t('Cancel'), close), ok);
  form.append(...fields, row);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (ok.disabled) return;
    ok.disabled = true;
    if ((await submit()) === false) { ok.disabled = false; return; }
    close();
  });
  form.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Escape') { e.preventDefault(); close(); }
  });
}

/* ---------- a conflict ---------- */

// what a broken rule says, in the interface's language (an AI finding
// brings its own sentence)
function bibleWhy(c) {
  const [f, g] = [bibleFact(c.a), bibleFact(c.b)];
  if (c.rule === 'R6') return t('“{b}” is one letter away from “{a}”.', { a: c.a.label, b: c.b.label });
  if (!c.rule || !f || !g) return c.why;
  const v = { a: f.value, b: g.value, name: bibleSubject(f) };
  if (f.canon === 'planned' || g.canon === 'planned') return t('The chapter and your plan differ: {a}, {b}.', v);
  if (c.rule === 'R1') return t('This doesn’t change in a story, but the book says {a}, then {b}.', v);
  if (c.rule === 'R2') return t('This only goes up, but it falls from {a} to {b}.', v);
  if (c.rule === 'R5' || f.key === 'alive') return t('{name} is dead, but a later scene says otherwise.', v);
  if (c.rule === 'R3') return t('{a} can’t be undone, but a later passage says {b}.', v);
  return t('It goes from {a} to {b}, and no sentence tells the change.', v);
}
function bibleConflictTitle(c) {
  const facts = [bibleFact(c.a), bibleFact(c.b)].filter(Boolean);
  if (facts.length === 2 && bibleSubject(facts[0]) === bibleSubject(facts[1])) {
    return [bibleSubject(facts[0]), facts[0].key === facts[1].key ? bibleKeyName(facts[0].key) : ''];
  }
  if (facts.length) return [[...new Set(facts.map(bibleSubject))].join(', '), [c.a, c.b].some((s) => s.type === 'rule') ? t('World rule') : ''];
  return [[...new Set([c.a, c.b].filter((s) => s.type !== 'rule').map((s) => s.label))].join(', ') || t('World rule'), ''];
}
function bibleSide(side) {
  const box = bibleEl('div', 'sb-side');
  const f = bibleFact(side);
  const rule = side.type === 'rule';
  if (side.chapter) box.append(bibleChapterButton(side));
  else {
    const b = bibleButton('sb-ch', '', () => openNotesPage(rule ? 'bible:rules' : 'bible:card:' + f.subject));
    b.append(bibleEl('span', '', rule ? t('World rule') : t('Your plan')), bibleEl('span', 'sb-go sb-quiet', t('Go to') + ' ↗'));
    b.disabled = !rule && !(f && f.subject);
    box.append(b);
  }
  if (rule) box.append(bibleEl('p', 'sb-words', side.label));
  if (side.quote) box.append(bibleEl('p', 'sb-words' + (side.type === 'removed' ? ' sb-cut' : ''), bibleQuote(side.quote)));
  else if (f) box.append(bibleEl('p', 'sb-words', f.value));
  const said = [side.type === 'removed' && t('no longer in the chapter'), f && f.when === 'before' && t('backstory'), f && f.when === 'after' && t('still to come'), f && f.by !== 'narrator' && t('{name} says so', { name: f.by })].filter(Boolean);
  if (said.length) box.append(bibleEl('p', 'sb-soft', said.join(' · ')));
  return box;
}
function bibleConflict(c) {
  const card = bibleEl('div', `sb-card sb-${c.level}`);
  card.dataset.key = c.key;
  const [name, what] = bibleConflictTitle(c);
  const head = bibleEl('div', 'sb-head');
  head.append(bibleEl('b', '', name), bibleEl('span', '', what));
  const pair = bibleEl('div', 'sb-pair');
  pair.append(bibleSide(c.a), bibleSide(c.b));
  card.append(head, bibleEl('p', 'sb-why', bibleWhy(c)), pair);
  const also = c.also.filter((id) => book.chapterOrder.includes(id));
  if (also.length) card.append(bibleEl('p', 'sb-soft', t('The same in {chapters}', { chapters: also.map((id) => chapterName(id)).join(', ') })));
  if (c.aiSawNone) card.append(bibleEl('p', 'sb-soft', t('A rule broke, but the AI saw no conflict here')));
  if (c.decision) {
    const kind = BIBLE_REASONS.find(([k]) => k === c.decision.reasonKind);
    const verdict = c.decision.verdict === 'intentional' ? t('Intentional') : t('Not a conflict');
    card.append(bibleEl('p', 'sb-soft', [verdict, kind && t(kind[1]), c.decision.reason].filter(Boolean).join(' · ')),
      bibleActions(bibleButton('', t('Reopen'), () => bibleDecide(c, 'reopen'))));
  } else {
    card.append(bibleActions(bibleButton('sb-intend', t('Intentional…'), () => bibleAskWhy(card, c)), bibleButton('sb-not', t('Not a conflict'), () => bibleDecide(c, 'not'))));
  }
  return card;
}
// Intentional…: which kind, and a note if the writer wants one
function bibleAskWhy(card, c) {
  const form = bibleEl('form', 'sb-form');
  const kind = bibleSelect(t('Why it’s intentional'), BIBLE_REASONS.map(([v, label]) => [v, t(label)]));
  const note = bibleInput(t('A note to yourself (optional)'));
  bibleForm(form, [kind, note], () => bibleDecide(c, 'intentional', kind.value, note.value.trim()));
  card.querySelector('.sb-actions').replaceWith(form);
  kind.focus();
}
function bibleSelect(label, options) {
  const s = bibleEl('select');
  s.setAttribute('aria-label', label);
  for (const [value, text] of options) { const o = bibleEl('option', '', text); o.value = value; s.append(o); }
  return s;
}

/* ---------- the Conflicts page ---------- */

// What was checked, always in words: no conflict shown is not a promise
function bibleCoverage() {
  const { coverage } = bibleModel();
  const story = Object.keys(coverage).filter((c) => c !== '_writer');
  const are = (state) => story.filter((c) => coverage[c] === state);
  const names = (ids) => ids.slice(0, 4).map((c) => stickyChapterLabel(c)).join(', ') + (ids.length > 4 ? ' ' + t('and {n} more', { n: ids.length - 4 }) : '');
  const read = (c) => (bible.files[`found/${c}.json`] || {}).data;
  const said = [t('{done} of {n} chapters checked.', { done: are('checked').length, n: story.length })];
  const say = (text, ids) => { if (ids.length) said.push(t(text, { names: names(ids) })); };
  say(tk('Changed since the AI read them: {names}.'), are('unread').filter(read));
  say(tk('Not read by the AI yet: {names}.'), are('unread').filter((c) => !read(c)));
  say(tk('Read, and waiting for a check: {names}.'), are('read'));
  say(tk('Checked in part: {names}.'), are('partial'));
  const errors = ((bible.files['status.json'] || {}).data || {}).chapters || {};
  for (const c of are('failed')) said.push(t('The AI checker gave up on {name}: {error}', { name: stickyChapterLabel(c), error: (errors[c] || {}).error || t('no reason given') }));
  if (coverage._writer && coverage._writer !== 'checked') said.push(t('Your own entries wait for a check.'));
  if (bible.away) said.push(t('Some of the story bible is still on its way from iCloud.'));
  const ran = Object.keys(bible.files).filter((n) => /^(?:found\/|checks\/|status)/.test(n)).map((n) => Date.parse((bible.files[n].data || {}).at)).filter(Number.isFinite);
  said.push(ran.length ? t('The AI checker last ran {when}.', { when: bibleAgo(Math.max(...ran)) }) : t('The AI checker has not run on this book.'));
  return said;
}
function bibleAgo(at) {
  const min = Math.max(0, (Date.now() - at) / 60000);
  const [n, unit] = min < 60 ? [min, 'minute'] : min < 1440 ? [min / 60, 'hour'] : [min / 1440, 'day'];
  return new Intl.RelativeTimeFormat(NeoI18n.getLocale(), { numeric: 'auto' }).format(-Math.round(n), unit);
}
function bibleConflictsPage(view) {
  const { conflicts, coverage, recheck, unnamed } = bibleModel();
  const said = bibleCoverage();
  const cover = bibleEl('p', 'sb-coverage');
  cover.append(bibleEl('b', '', said[0]), ' ' + said.slice(1).join(' '));
  view.append(cover, bibleActions(bibleButton('sb-check', t('Check Continuity'), bibleCheckNow)));

  const put = (into, items, draw) => { into.append(...items.map(draw)); view.append(into); };
  const open = (level) => conflicts.filter((c) => !c.decision && c.level === level);
  const [certain, possible, weak] = ['certain', 'possible', 'weak'].map(open);
  if (!certain.length && !possible.length) {
    const left = Object.keys(coverage).filter((c) => c !== '_writer' && coverage[c] !== 'checked').length;
    const none = left ? t('No conflicts found so far. Chapters not checked yet: {n}.', { n: left })
      : coverage._writer && coverage._writer !== 'checked' ? t('No conflicts found so far. Your own entries wait for a check.') : t('No conflicts');
    view.append(bibleEl('p', 'darlings-empty', none));
  }
  if (certain.length) put(bibleSection(t('Certain'), certain.length, t('Two passages that can’t both stand.')), certain, bibleConflict);
  if (possible.length) put(bibleSection(t('Possible'), possible.length, t('Worth a look. It may be what you meant.')), possible, bibleConflict);
  const again = recheck.filter((r) => bibleListed(r.fact));
  if (again.length) put(bibleSection(t('To recheck'), again.length, t('You changed or cut the words behind these facts. Other chapters may lean on them.')), again, (r) => bibleRecheck(r, again.length <= 5));
  if (weak.length) put(bibleFold('weak', t('Weak hints'), weak.length), weak, bibleConflict);
  const nobody = [...bibleGroup(unnamed.filter(bibleListed), (f) => NeoBible.norm(f.subjectText)).values()];
  if (nobody.length) put(bibleFold('unnamed', t('Needs a name'), nobody.length), nobody, bibleUnnamed);
  const decided = conflicts.filter((c) => c.decision);
  if (decided.length) put(bibleFold('decided', t('Decided'), decided.length), decided, bibleConflict);
}
function bibleRecheck({ fact, related }, open) {
  const card = bibleEl('details', 'sb-card sb-recheck');
  card.dataset.key = fact.fid;
  card.open = bible.open[fact.fid] ?? open;
  card.addEventListener('toggle', () => { bible.open[fact.fid] = card.open; });
  const head = bibleEl('summary', 'sb-head');
  head.append(bibleEl('b', '', bibleSubject(fact)), bibleEl('span', '', `${bibleKeyName(fact.key)}: ${fact.value}`));
  card.append(head, bibleSide({ id: 'x:' + fact.fid, type: 'removed', chapter: fact.chapter, quote: fact.quote }));
  const near = related.filter(bibleListed);
  card.append(bibleEl('p', 'sb-soft', near.length ? t('What other chapters say near it:') : t('No other chapter has a fact near it.')));
  for (const f of near) card.append(bibleFactLine(f, `${bibleSubject(f)}, ${bibleKeyName(f.key)}: ${f.value}`));
  return card;
}
// Facts about someone no card names: the writer says whose they are
function bibleUnnamed(facts) {
  const name = facts[0].subjectText;
  const card = bibleEl('div', 'sb-card sb-recheck');
  card.dataset.key = facts[0].fid;
  const head = bibleEl('div', 'sb-head');
  head.append(bibleEl('b', '', name));
  card.append(head, ...facts.map((f) => bibleFactLine(f, `${bibleKeyName(f.key)}: ${f.value}`)));
  const both = bible.model.entities.filter((e) => [e.name, ...e.aliases].some((n) => NeoBible.norm(n) === NeoBible.norm(name)));
  if (both.length > 1) {
    card.append(bibleEl('p', 'sb-soft', t('More than one card has this name. Take it off one of them.')), bibleActions(...both.map((e) => bibleButton('', e.name, () => openNotesPage('bible:card:' + e.id)))));
    return card;
  }
  card.append(bibleActions(bibleButton('sb-who', t('Who or what is this?'), async (e) => {
    const r = e.target.getBoundingClientRect();
    const cards = [...bible.model.entities].sort((a, b) => a.name.localeCompare(b.name));
    const pick = await popMenu(r.left, r.bottom, [...BIBLE_KINDS.map((k) => ({ label: t(k.add), value: k })), '-', ...cards.map((c) => ({ label: c.name, value: c }))], { title: name });
    if (!pick) return;
    if (pick.id) await bibleAddName(pick, name); else await bibleNewCard(pick.kind, name);
  })));
  return card;
}
function bibleFactLine(f, label) {
  const line = bibleEl('div', 'sb-fact');
  if (label) line.append(bibleEl('p', 'sb-label', label));
  if (f.quote) line.append(bibleEl('p', 'sb-words' + (f.stale ? ' sb-cut' : ''), bibleQuote(f.quote)));
  const meta = bibleEl('div', 'sb-meta');
  if (f.chapter) meta.append(bibleChapterButton(f));
  const tags = [
    f.source === 'writer' ? t('typed') : f.source === 'ai' ? t('AI') : t('pattern'),
    f.canon === 'planned' && t('your plan'), f.stale && t('sentence changed'), f.by !== 'narrator' && t('{name} says so', { name: f.by }),
    f.truth === 'lie' && t('a lie'), f.truth === 'figurative' && t('a figure of speech'),
    f.when === 'before' && t('backstory'), f.when === 'after' && t('still to come')
  ];
  meta.append(bibleEl('span', 'sb-tags', tags.filter(Boolean).join(' · ')));
  line.append(meta);
  return line;
}

/* ---------- cards ---------- */

function bibleKindPage(view, kind) {
  const { model } = bible;
  const { add } = BIBLE_KINDS.find((k) => k.kind === kind);
  const chapters = (e) => Object.values(model.mentions).filter((m) => m[e.id]).length;
  const cards = model.entities.filter((e) => e.kind === kind).map((e) => ({ e, n: chapters(e) })).sort((a, b) => b.n - a.n || a.e.name.localeCompare(b.e.name));
  if (!cards.length) view.append(bibleEl('p', 'darlings-empty', t('Nothing here yet.')));
  for (const { e, n } of cards) {
    const item = bibleEl('div', 'sb-row');
    item.dataset.key = e.id;
    const top = bibleEl('div', 'sb-row-top');
    const facts = model.facts.filter((f) => f.subject === e.id && bibleListed(f)).length;
    top.append(bibleButton('sb-name', e.name, () => openNotesPage('bible:card:' + e.id)),
      bibleEl('span', 'sb-tags', [facts && (facts === 1 ? t('1 fact') : t('{n} facts', { n: facts })), n && t('{n} chapters', { n })].filter(Boolean).join(' · ')));
    item.append(top);
    if (e.aliases.length) item.append(bibleEl('p', 'sb-soft', e.aliases.join(', ')));
    if (e.note.trim()) item.append(bibleEl('p', 'sb-first', e.note.trim().split('\n')[0]));
    const touched = bibleOpenConflicts().filter((c) => bibleTouches(c, e.id)).length;
    if (touched) item.append(bibleEl('p', 'sb-hot', t('Conflicts: {n}', { n: touched })));
    for (const other of e.maybeSame.map(bibleEntity).filter(Boolean)) {
      const same = bibleEl('p', 'sb-soft', t('Possibly the same as {name}', { name: other.name }) + ' ');
      same.append(bibleButton('sb-quiet sb-text', t('They are the same'), () => bibleAddName(other, e.name)));
      item.append(same);
    }
    view.append(item);
  }
  view.append(bibleButton('sb-add', '+ ' + t(add), async () => bibleNewCard(kind, await askInput(t(add), t('Name')))));
}
const bibleTouches = (c, id) => [c.a, c.b].some((s) => (bibleFact(s) || {}).subject === id || (s.type === 'mention' && (s.id === 'n:' + id || s.id.endsWith(':' + id))));

function bibleCardPage(view, id) {
  const { model } = bible;
  const e = bibleEntity(id);
  if (!e) { view.append(bibleEl('p', 'darlings-empty', t('This card isn’t in the story bible any more.'))); return; }
  // a comma separates the names, unless a name has one in it
  const mark = e.aliases.some((a) => a.includes(',')) ? ';' : ',';
  const rename = (name, o) => (name ? bibleEditEntity(e, (row, names) => { const was = row.name; row.name = name; return [...names, was]; }, o) : bibleLoad(true));
  view.append(
    bibleField('sb-title', e.name, t('Name'), rename),
    bibleField('sb-aka', e.aliases.join(mark + ' '), t('Other names'), (text, o) => bibleEditEntity(e, () => text.split(text.includes(';') ? ';' : mark), o), { hint: t('Other names, with a comma between them') }),
    bibleField('sb-note', e.note, t('Note'), (note, o) => bibleEditEntity(e, (row) => { row.note = note; }, o), { lines: true, hint: t('Notes. [[A name]] links to its card.') })
  );
  const conflicts = model.conflicts.filter((c) => !c.decision && bibleTouches(c, id));
  if (conflicts.length) { const s = bibleSection(t('Conflicts'), conflicts.length); s.append(...conflicts.map(bibleConflict)); view.append(s); }

  const facts = model.facts.filter((f) => f.subject === id && bibleListed(f));
  const list = bibleSection(t('Facts'), facts.length);
  for (const [key, all] of bibleGroup(facts, (f) => f.key)) {
    const group = bibleEl('div', 'sb-group');
    const values = bibleEl('div');
    for (const same of bibleGroup(all, (f) => NeoBible.norm(f.value)).values()) {
      values.append(bibleEl('p', 'sb-value', same[0].value));
      for (const f of same) {
        const line = bibleFactLine(f);
        const row = f.source === 'writer' && bibleRows('facts.csv').find((r) => NeoBible.fid((r.chapter || '').trim(), r.subject, r.key, r.value) === f.fid);
        if (row && row.id) {
          const words = [`${e.name}, ${bibleKeyName(key)}: ${f.value}`, f.quote && bibleQuote(f.quote), row.note].filter(Boolean).join('\n');
          line.querySelector('.sb-meta').append(bibleButton('sb-quiet sb-text', t('Delete'), () => bibleDelete('facts.csv', row.id, words)));
        }
        values.append(line);
      }
    }
    group.append(bibleEl('div', 'sb-key', bibleKeyName(key)), values);
    list.append(group);
  }
  const add = bibleButton('sb-add', '+ ' + t('Fact'), () => { add.replaceWith(bibleFactForm(e)); view.querySelector('.sb-form input').focus(); });
  list.append(add);
  view.append(list);

  // a list of places to go: [label, what a click does]
  const places = (title, all) => {
    if (!all.length) return;
    const s = bibleSection(title, all.length);
    const row = bibleEl('div', 'sb-names');
    row.append(...all.map(([label, go]) => bibleButton('', label, go)));
    s.append(row);
    view.append(s);
  };
  places(t('Appearances'), bible.order.filter((c) => (model.mentions[c] || {})[id])
    .map((c) => [`${stickyChapterLabel(c)} × ${fmtNum(model.mentions[c][id])}`, () => bibleGoTo({ chapter: c }, [e.name, ...e.aliases])]));
  const linksHere = (text) => model.links(text).some((l) => l.entityId === id);
  places(t('Linked from'), [
    ...['book', ...bible.order].filter((p) => linksHere(p === 'book' ? notesPeeksBook : notesPeeks[p] || '')).map((p) => [p === 'book' ? t('The Book') : notesLabel(p), () => openNotesPage(p)]),
    ...model.entities.filter((x) => x.id !== id && linksHere(x.note)).map((x) => [x.name, () => openNotesPage('bible:card:' + x.id)])
  ]);
  if (e.source === 'writer') {
    const words = [e.name, e.aliases.join(', '), e.note].filter(Boolean).join('\n');
    view.append(bibleActions(bibleButton('sb-delete', t('Delete card'), async () => { await bibleDelete('entities.csv', id, words); openNotesPage('bible:kind:' + e.kind); })));
  }
}
function bibleFactForm(e) {
  const form = bibleEl('form', 'sb-form');
  const key = bibleInput(t('What about it? (eye colour, level…)'));
  const known = bibleEl('datalist');
  known.id = 'bible-keys';
  const keys = [...new Set([...Object.keys(BIBLE_KEYS), ...bibleRows('keys.csv').map((r) => r.key), ...bible.model.facts.filter(bibleListed).map((f) => f.key)])].filter(Boolean);
  for (const k of keys) { const o = bibleEl('option'); o.value = bibleKeyName(k); known.append(o); }
  key.setAttribute('list', known.id);
  const value = bibleInput(t('Value (grey, 12…)'));
  const where = bibleSelect(t('Chapter'), ['', ...bible.order].map((c) => [c, c ? bibleChapter(c) : t('My plan, in no chapter yet')]));
  const quote = bibleInput(t('The words that say so, copied from the chapter'));
  quote.hidden = true;
  where.addEventListener('change', () => { quote.hidden = !where.value; });
  const wrong = bibleEl('p', 'sb-hot');
  wrong.setAttribute('role', 'alert');
  bibleForm(form, [key, known, value, where, quote, wrong], async () => {
    const chapter = where.value;
    const words = chapter ? quote.value.trim() : '';
    wrong.textContent = !key.value.trim() || !value.value.trim() ? t('A fact needs both parts: what it is about, and the value.')
      : words && !NeoBible.hasQuote(NeoBible.plain(chapterHTML[chapter]).text, words) ? t('Those words aren’t in that chapter. Copy them from it, or leave them out to keep the fact as your plan.') : '';
    if (wrong.textContent) return false;
    const typed = keys.find((k) => bibleKeyName(k) === key.value.trim()) || key.value;
    // the card becomes the writer's own with the first fact typed on it
    if (e.source !== 'writer' && !(await bibleEditEntity(e, () => null))) return false;
    return bibleEdit('facts.csv', (rows) => {
      rows.push({
        id: bibleNewId('f'), subject: e.id, key: NeoBible.keyDef(typed, bibleRows('keys.csv')).key, value: value.value.trim(),
        chapter, canon: words ? 'established' : 'planned', quote: words, updated: bibleToday()
      });
    });
  });
  return form;
}

/* ---------- world rules and questions ---------- */

// changes the row with this id, if the disk still has it
const bibleSetRow = (name, id, set, opts) => bibleEdit(name, (rows) => { Object.assign(rows.find((r) => r.id === id) || {}, set); }, opts);

function bibleRulesPage(view) {
  const { rules } = bible.model;
  const typed = bibleRows('rules.csv').filter((r) => (r.text || '').trim());
  const mine = bibleSection(t('Yours'), typed.length);
  for (const r of typed) {
    const card = bibleEl('div', 'sb-card');
    card.dataset.key = r.id;
    const set = (change, o) => bibleSetRow('rules.csv', r.id, { ...change, updated: bibleToday() }, o);
    card.append(bibleField('sb-words', r.text, t('World rule'), (text, o) => (text ? set({ text }, o) : bibleLoad(true)), { lines: true }),
      bibleField('sb-aka', (r.topics || '').split('|').join(', '), t('Topics'), (text, o) => set({ topics: text.split(/[,;|]/).map((s) => s.trim()).filter(Boolean).join('|') }, o), { hint: t('Topics, so the checker finds what it touches') }),
      bibleActions(bibleButton('', t('Delete'), () => bibleDelete('rules.csv', r.id, [r.text, r.note].filter(Boolean).join('\n')))));
    mine.append(card);
  }
  const add = bibleButton('sb-add', '+ ' + t('World rule'), () => {
    const form = bibleEl('form', 'sb-form');
    const text = bibleInput(t('One sentence: what is always so in this world'));
    bibleForm(form, [text], () => (text.value.trim() ? bibleEdit('rules.csv', (rows) => { rows.push({ id: bibleNewId('r'), text: text.value.trim(), updated: bibleToday() }); }) : false));
    add.replaceWith(form);
    text.focus();
  });
  mine.append(add);
  view.append(mine);

  const found = (r, ...buttons) => {
    const card = bibleEl('div', 'sb-card');
    card.dataset.key = r.rid;
    card.append(bibleEl('p', 'sb-words', r.text));
    if (r.quote) card.append(bibleEl('p', 'sb-soft', bibleQuote(r.quote)));
    card.append(bibleChapterButton(r), bibleActions(...buttons));
    return card;
  };
  const rule = (r, verdict) => bibleDecideRow({ key: r.rid, verdict, a: r.rid, a_label: r.text });
  const keep = (r) => bibleEdit('rules.csv', (rows) => { rows.push({ id: bibleNewId('r'), text: r.text, topics: r.topics.join('|'), updated: bibleToday() }); });
  const ai = rules.filter((r) => r.source === 'ai' && !r.dismissed);
  if (ai.length) {
    const s = bibleSection(t('Found in the chapters'), ai.length, t('Keep makes a rule yours.'));
    s.append(...ai.map((r) => found(r, bibleButton('sb-keep', t('Keep'), () => keep(r)), bibleButton('sb-not', t('Not a rule'), () => rule(r, 'not')))));
    view.append(s);
  }
  const no = rules.filter((r) => r.dismissed);
  if (no.length) {
    const d = bibleFold('norules', t('Not rules'), no.length);
    d.append(...no.map((r) => found(r, bibleButton('', t('Bring back'), () => rule(r, 'reopen')))));
    view.append(d);
  }
}

const BIBLE_STATUS = [['open', tk('Open')], ['fixed', tk('Fixed')], ['keep', tk('Keep as it is')]];
const bibleIsOpen = (q) => !['fixed', 'keep'].includes((q.status || '').trim().toLowerCase());
function bibleQuestionsPage(view) {
  const all = bibleRows('questions.csv');
  const draw = (q) => {
    const card = bibleEl('div', 'sb-card');
    card.dataset.key = q.id;
    const set = (field) => (text, o) => bibleSetRow('questions.csv', q.id, { [field]: text }, o);
    const status = bibleSelect(t('Status'), BIBLE_STATUS.map(([v, label]) => [v, t(label)]));
    status.value = bibleIsOpen(q) ? 'open' : q.status.trim().toLowerCase();
    status.addEventListener('change', () => { status.blur(); set('status')(status.value); });
    card.append(bibleField('sb-words', q.topic || '', t('Question'), set('topic'), { lines: true, hint: t('What do you still have to settle?') }));
    for (const text of [q.passages, q.rationale]) if (text) card.append(bibleEl('p', 'sb-soft sb-pre', text));
    card.append(bibleField('sb-aka', q.decision || '', t('What you decided'), set('decision'), { lines: true, hint: t('What you decided') }));
    const foot = bibleEl('div', 'sb-meta');
    if (book.chapterOrder.includes(q.chapter)) foot.append(bibleChapterButton({ chapter: q.chapter }));
    foot.append(status, bibleButton('sb-quiet sb-text', t('Delete'), () => bibleDelete('questions.csv', q.id, [q.topic, q.passages, q.decision, q.rationale].filter(Boolean).join('\n'))));
    card.append(foot);
    return card;
  };
  view.append(...all.filter(bibleIsOpen).map(draw));
  view.append(bibleButton('sb-add', '+ ' + t('Question'), async () => {
    const topic = await askInput(t('Open question'), t('What do you still have to settle?'));
    if (topic) bibleEdit('questions.csv', (rows) => { rows.push({ id: bibleNewId('q'), topic, status: 'open' }); }, { words: topic });
  }));
  const done = all.filter((q) => !bibleIsOpen(q));
  if (done.length) { const d = bibleFold('settled', t('Settled'), done.length); d.append(...done.map(draw)); view.append(d); }
}

/* ---------- drawing ---------- */

// The heading of a bible page, and the page above a card (notesHeading)
function bibleHeading(page) {
  const [, what, id] = /^bible:([^:]+):?(.*)$/.exec(page);
  const kind = BIBLE_KINDS.find((k) => k.kind === (what === 'kind' ? id : (bibleEntity(id) || {}).kind));
  if (what === 'card') return kind ? { title: t(kind.one), up: 'bible:kind:' + kind.kind, upLabel: t(kind.many) } : { title: t('Story Bible'), up: 'bible:conflicts', upLabel: t('Conflicts') };
  return { title: kind ? t(kind.many) : what === 'rules' ? t('World rules') : what === 'questions' ? t('Open questions') : t('Conflicts') };
}
// Puts the page up (switchTab), then looks at the disk. drawn runs once,
// when there is something to scroll.
async function renderBiblePage(drawn) {
  const held = bibleModel();
  bibleDraw();
  if (held) drawn();
  await bibleLoad();
  if (held || currentTab !== 'notes' || !bibleIsPage(notesPage)) return;
  if (!bibleModel()) $('#bible-view').replaceChildren(bibleEl('p', 'darlings-empty', t('NEO couldn’t read this page from disk')));
  drawn();
}
// Not while the writer is in a field or a form, nor between a click's press
// and its release: the button under the pointer would be gone
let biblePressed = false;
let bibleWaiting = false;
const bibleDrawLater = () => setTimeout(() => { if (bibleWaiting) bibleDraw(); });
$('#bible-view').addEventListener('pointerdown', () => { biblePressed = true; });
for (const up of ['pointerup', 'pointercancel']) {
  window.addEventListener(up, () => { if (biblePressed) setTimeout(() => { biblePressed = false; bibleDrawLater(); }); }, true);
}

function bibleDraw() {
  const view = $('#bible-view');
  if (!book || currentTab !== 'notes' || !bibleIsPage(notesPage)) return;
  const at = document.activeElement;
  const samePage = view.dataset.page === notesPage && view.dataset.book === book.id;
  if (samePage && (biblePressed || view.querySelector('.sb-form') || (view.contains(at) && at.matches('.sb-field, select')))) { bibleWaiting = true; return; }
  bibleWaiting = false;
  // the keyboard keeps its place: the same card, or the one that took it
  const cards = [...view.querySelectorAll('[data-key]')];
  const card = samePage && view.contains(at) && at.matches(':focus-visible') ? at.closest('[data-key]') : null;
  const place = card && { key: card.dataset.key, i: cards.indexOf(card), button: [...card.querySelectorAll('button')].indexOf(at) };
  const scroll = $('#paper-scroll').scrollTop;
  view.dataset.page = notesPage;
  view.dataset.book = book.id;
  view.textContent = '';
  notesHeading();
  if (!bibleModel()) return;
  const [, what, id] = /^bible:([^:]+):?(.*)$/.exec(notesPage);
  ({ conflicts: bibleConflictsPage, kind: bibleKindPage, card: bibleCardPage, rules: bibleRulesPage, questions: bibleQuestionsPage })[what](view, id);
  bibleLinks();
  if (!samePage) return;
  $('#paper-scroll').scrollTop = scroll;
  if (!place) return;
  const now = [...view.querySelectorAll('[data-key]')];
  const same = now.find((c) => c.dataset.key === place.key);
  const buttons = (same || now[Math.min(place.i, now.length - 1)] || view).querySelectorAll('button');
  (buttons[same ? place.button : 0] || buttons[0])?.focus({ preventScroll: !!same });
}
// the model changed: what shows it in the Notes tab follows
function bibleRedraw() {
  if (!book || currentTab !== 'notes') return;
  if (!document.activeElement || !document.activeElement.closest('#notes-nav')) renderNotesNav();
  if (bibleIsPage(notesPage)) bibleDraw(); else bibleLinks();
}
// Edit → Check Continuity (Pocket has no menu bar: the button on the page)
window.neo.onMenu((msg) => { if (msg.type === 'bible-check') bibleCheckNow(); });
