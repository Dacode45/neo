'use strict';

/* ================================================================== */
/*  EDITOR'S REVIEW                                                    */
/*  A letter, a few passes and a list of small fixes for a chapter, in */
/*  the Notes tab. review.js (NeoReview) holds the rules: what a fix   */
/*  may change, and where it stands now. This file reads book-…/review/,*/
/*  draws the pages, and applies the fixes the writer accepts. An AI   */
/*  on the PC writes the reads; NEO starts none by itself. Typing runs */
/*  nothing here, but for the marks' own redraw while they are on.     */
/* ================================================================== */

const REVIEW_MARK_COLUMNS = ['key', 'kind', 'verdict', 'scope', 'reason_kind', 'reason', 'at', 'quote', 'label'];
const REVIEW_HABIT_COLUMNS = ['id', 'label', 'words', 'why', 'updated'];
const REVIEW_SKILLS = {
  opening: tk('Openings'), ending: tk('Endings'), clarity: tk('Clarity'), blocking: tk('Who stands where'), want: tk('What people want'),
  conflict: tk('Conflict'), cost: tk('Cost'), stakes: tk('Stakes'), voice: tk('Voice'), interior: tk('Thoughts and feelings'),
  dialogue: tk('Dialogue'), image: tk('Images'), detail: tk('Detail'), setup: tk('Setup'), pacing: tk('Pacing')
};
const REVIEW_AREAS = { opening: tk('Opening'), clarity: tk('Clarity'), scene: tk('Scene'), character: tk('Character'), prose: tk('Prose') };
const REVIEW_LEVELS = { story: tk('story'), scene: tk('scene'), sentence: tk('sentences') };
const REVIEW_REASONS = [['purpose', tk('It’s on purpose')], ['disagree', tk('I disagree')], ['later', tk('Not now')]];
const REVIEW_FIXES = {
  misspelling: tk('spelling'), soundalike: tk('sounds alike'), apostrophe: tk('apostrophe'), punct: tk('punctuation'),
  capital: tk('capital'), doubled: tk('doubled word'), join: tk('one word or two'), tone: tk('question or not')
};
const REVIEW_VERDICTS = { better: tk('Better than before'), worse: tk('It was better before'), same: tk('About the same'), unsure: tk('Not sure') };

// What this window holds of one book's review. said: what a fix that was
// left alone says on its row; at: the chapter the pages show.
const emptyReview = (id) => ({ id, files: {}, model: null, chapters: {}, sig: '', suggest: {}, words: '', away: 0, open: {}, said: new Map(), at: '' });
let review = emptyReview('');

const reviewOn = () => !!book && !isScript() && (featureOn('review') || (review.id === book.id && Object.keys(review.files).length > 0));
const reviewIsPage = (page) => /^review:(?:chapter:.+|proof|craft|brief)$/.test(page);
const reviewModel = () => (book && review.id === book.id ? review.model : null);
const reviewRows = (name) => (review.files[name] || {}).data || [];
const reviewStory = () => book.chapterOrder.filter((c) => isStory(c));
const reviewEnglish = () => /^en\b/.test(writingLanguage());
// the chapter the pages show: the one the writer was in, or turned to since
const reviewHere = () => [notesPage.replace(/^review:chapter:/, ''), review.at].find((c) => book.chapterOrder.includes(c) && isStory(c)) || reviewStory()[0] || '';
function reviewCaretChapter() {
  const n = window.getSelection().anchorNode;
  const el = n && (n.nodeType === Node.TEXT_NODE ? n.parentElement : n);
  const under = el && el.closest('#chapters .chapter');
  return under ? under.dataset.id : currentChapterId;
}

/* ---------- reading ---------- */

// The Notes tab opens: the pages follow the chapter the writer comes from
function reviewEnter() {
  if (review.id !== book.id) review = emptyReview(book.id);
  review.at = reviewCaretChapter();
  return reviewLoad();
}
async function reviewLoad(force) {
  if (bibleOn()) await bibleLoad(); // its names are the writer's own words
  return bibleInTurn(() => reviewRefresh(force))
    .catch((err) => { window.neo.logError('review read: ' + (err && err.message || err)); })
    .then(reviewModel);
}
// The words no fix may touch. A name only the AI found counts when it stands
// twice in the book: a slip it took for a name would be safe for ever.
function reviewOwn(chapters) {
  const typed = bibleOn() ? bibleRows('entities.csv').flatMap((r) => [r.name, ...(r.aliases || '').split('|')]) : [];
  const all = Object.values(chapters).join('\n');
  const found = (bibleModel() || { entities: [] }).entities.flatMap((e) => [e.name, ...e.aliases]).filter((n) => n && all.split(n).length > 2);
  return [...new Set([...(library.customWords || []), ...typed, ...found])].filter((w) => w && w.trim());
}
// The dictionary's answers for every word the guard will ask about
async function reviewAnswers(input) {
  const words = NeoReview.wordsToCheck(input);
  const known = words.length ? await window.neo.spellCheckWords(words) : {};
  const at = writingLanguage() + '|' + (library.customWords || []).length; // suggestions hold for one dictionary
  if (review.words !== at) { review.words = at; review.suggest = {}; }
  const { suggest } = review;
  await Promise.all(words.filter((w) => known[w] === false && !suggest[w]).map(async (w) => {
    const said = await window.neo.spellSuggest(w);
    if (said && said.length) suggest[w] = said;
  }));
  return { known, suggest: Object.fromEntries(words.filter((w) => known[w] === false).map((w) => [w, suggest[w] || []])) };
}
// Reads the files whose stamps changed, then makes the model again if a file,
// a chapter, the order or the writer's own words did
async function reviewRefresh(force) {
  if (!book) return;
  const id = book.id;
  if (review.id !== id) review = emptyReview(id);
  const mine = review;
  const on = reviewOn();
  const files = {};
  let changed = !!force;
  mine.away = 0;
  await Promise.all((await window.neo.reviewList(id)).map(async ({ name, stamp }) => {
    const old = mine.files[name];
    if (old && old.stamp === stamp) { files[name] = old; return; }
    try {
      const text = await window.neo.reviewRead(id, name);
      if (text === null) return;
      changed = changed || !old || old.text !== text;
      files[name] = { stamp, text, data: name.endsWith('.md') ? null : bibleParse(name, text) };
    } catch (err) {
      mine.away++; // still in iCloud: the next look finds it
      window.neo.logError('review read ' + name + ': ' + (err && err.message || err));
      if (old) files[name] = old;
    }
  }));
  if (!book || book.id !== id) return;
  if (Object.keys(mine.files).some((name) => !files[name])) changed = true;
  mine.files = files;
  if (!reviewOn()) { mine.model = null; if (on) reviewRedraw(); return; }

  const order = reviewStory();
  const chapters = Object.fromEntries(order.map((c) => [c, chapterHTML[c] || '']));
  const own = reviewOwn(chapters);
  const sig = [writingLanguage(), order.join('|'), ...own].join('\n');
  if (!changed && mine.model && sig === mine.sig && order.every((c) => chapters[c] === mine.chapters[c])) return;
  const of = (dir) => Object.fromEntries(Object.keys(files).filter((n) => n.startsWith(dir) && files[n].data).map((n) => [n.slice(dir.length, -5), files[n].data]));
  const named = (start) => Object.keys(files).filter((n) => n.startsWith(start)).map((n) => files[n].data);
  const input = {
    order, chapters, own, english: reviewEnglish(),
    read: of('read/'), proof: of('proof/'), past: Object.values(of('past/')),
    marks: named('marks-').flat(), habits: reviewRows('habits.csv'), brief: (files['brief.md'] || {}).text || '',
    asks: named('ask-').flatMap((a) => (a && Array.isArray(a.asks) ? a.asks : [])),
    status: (files['status.json'] || {}).data || null
  };
  Object.assign(input, await reviewAnswers(input));
  if (!book || book.id !== id) return;
  Object.assign(mine, { model: NeoReview.build(input), asks: input.asks, marks: input.marks, sig, chapters });
  reviewRedraw();
}
// another device or the script may have saved while NEO was in the background
window.addEventListener('focus', () => setTimeout(async () => {
  if (!book || currentTab !== 'notes' || !reviewIsPage(notesPage)) return;
  while (refreshing) await new Promise((resolve) => { setTimeout(resolve, 50); });
  reviewLoad();
}, 350));

/* ---------- writing ---------- */

// One change to one of the writer's files. change gets the text the disk
// holds and gives the new one. Words that can't be saved go to Darlings.
async function reviewEdit(name, change, { words = '', expected, last = false } = {}) {
  const bookId = book.id;
  const save = async (was) => {
    if (was && was.includes('\ufffd')) {
      toast(t('{file} isn’t saved as UTF-8, so NEO won’t change it. Save it again as “CSV UTF-8” first.', { file: name }), 9000);
      return false;
    }
    const r = await window.neo.reviewWrite(bookId, name, change(was || ''), was);
    if (r && r.kept) toast(t('This file also changed on another device. That version is kept beside it as {file}.', { file: r.kept }), 8000);
    return true;
  };
  let saved = false;
  try {
    if (last) return await save(expected); // NEO is closing: no time for a read
    saved = await bibleInTurn(async () => save(expected === undefined ? await window.neo.reviewRead(bookId, name) : expected));
  } catch (err) {
    window.neo.logError('review save ' + name + ': ' + (err && err.message || err));
    toast(t('NEO couldn’t save to the review. Try again in a moment.'), 8000);
  }
  if (!saved && words && book && book.id === bookId) {
    try {
      await reviewToDarlings(words);
      toast(t('NEO couldn’t save to the review. What you typed is in Darlings.'), 8000);
    } catch { /* the first toast says it is not saved */ }
  }
  await reviewLoad(!saved);
  return saved;
}
function reviewToDarlings(text) {
  darlings.unshift({
    id: 'd-' + Date.now().toString(36) + 'r', html: null, text, chapterId: null,
    chapterLabel: t('the editor’s review'), date: new Date().toISOString()
  });
  return writeSidecar(book.id, 'darlings', darlings);
}
const reviewEditRows = (name, columns, change, opts) => reviewEdit(name, (text) => {
  const rows = NeoBible.parseCsv(text);
  return NeoBible.toCsv(change(rows) || rows, [...new Set([...columns, ...Object.keys(rows[0] || {})])]);
}, opts);

// The writer's ruling: a row added to this device's own file
function reviewMark(key, kind, verdict, { scope = 'here', reasonKind = '', reason = '', quote = '', label = '' } = {}) {
  const row = { key, kind, verdict, scope, reason_kind: reasonKind, reason, at: new Date().toISOString(), quote, label };
  return reviewEditRows(`marks-${bibleDevice()}.csv`, REVIEW_MARK_COLUMNS, (rows) => { rows.push(row); }, { words: reason });
}
// the brief with one more line under its "Standing rules" heading
function reviewBriefWith(brief, rule) {
  const lines = brief.trimEnd().split(/\r?\n/);
  const at = lines.findIndex((l) => /^\s*(?:#+\s*)?standing rules\s*:?\s*$/i.test(l));
  if (at < 0) return [brief.trimEnd(), '## Standing rules', '- ' + rule].filter(Boolean).join('\n\n') + '\n';
  let end = lines.findIndex((l, i) => i > at && /^\s*#/.test(l));
  if (end < 0) end = lines.length;
  while (end > at + 1 && !lines[end - 1].trim()) end--;
  lines.splice(end, 0, ...(end === at + 1 ? [''] : []), '- ' + rule);
  return lines.join('\n') + '\n';
}

// Ask for a Review, a Proofread or a second read. The ask waits in this
// device's file until the script on the PC sees it.
async function reviewAsk(kind, chapterId, passId = '') {
  if (!book || $('#editor-view').hidden) { toast(t('Open a book first')); return; }
  if (isScript()) { toast(t('The editor’s review doesn’t read screenplays.')); return; }
  if (!book.chapterOrder.includes(chapterId) || !isStory(chapterId)) { toast(t('Put the cursor in a chapter first.')); return; }
  flushAllSaves();
  const ask = { chapter: chapterId, kind, pass: passId, at: new Date().toISOString() };
  const saved = await reviewEdit(`ask-${bibleDevice()}.json`, (text) => {
    const held = text ? bibleParse('.json', text) : null;
    const others = (held && Array.isArray(held.asks) ? held.asks : []).filter((a) => a && (a.chapter !== chapterId || a.kind !== kind || (a.pass || '') !== passId));
    return JSON.stringify({ v: 1, asks: [...others, ask] }, null, 1) + '\n';
  });
  if (!saved || !book) return;
  reviewOpen(kind === 'proof' ? 'review:proof' : 'review:chapter:' + chapterId, chapterId);
}

/* ---------- the one place that changes a chapter ---------- */

// A chapter on the page as NeoBible.plain reads its HTML, with the text node
// and offset of every character. at[i] is null between paragraphs and for a
// line break.
function reviewPageText(body) {
  const page = { text: '', at: [], paras: [] };
  for (const el of body.querySelectorAll('p')) {
    if (el.closest(UNCOUNTED)) continue;
    let text = '';
    const at = [];
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT,
      (n) => (n.nodeType === Node.ELEMENT_NODE && n.matches(UNCOUNTED) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT));
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      if (n.nodeType === Node.ELEMENT_NODE) { if (n.tagName === 'BR') { text += '\n'; at.push(null); } continue; }
      for (let i = 0; i < n.data.length; i++) {
        if (/[\u200b\u2060\ufeff\u00ad]/.test(n.data[i])) continue;
        text += n.data[i];
        at.push({ node: n, i });
      }
    }
    if (!text.trim()) continue;
    if (page.paras.length) { page.text += '\n'; page.at.push(null); }
    page.paras.push({ el, text, start: page.text.length, shut: el.matches('.litrpg, .poetry, .scene-break') || /^\s*\[.*\]\s*$/.test(text) });
    page.text += text;
    for (const spot of at) page.at.push(spot);
  }
  return page;
}

// Where a fix goes on this page: the node, the offset, what to cut and what
// to put. Or, as a string, why it can't be made.
function reviewPlace(page, fix, answers) {
  const at = NeoReview.locate(page.text, fix);
  if (at < 0) return 'changed';
  const para = page.paras.find((p) => at >= p.start && at + fix.before.length <= p.start + p.text.length);
  if (!para) return 'changed';
  const verdict = NeoReview.guard({ before: fix.before, after: fix.after, ...NeoReview.anchor(page.text, at, fix.before.length) }, {
    known: (w) => answers.known[w], suggest: (w) => answers.suggest[w], own: answers.own, english: answers.english,
    box: para.shut, inSpeech: NeoReview.inSpeech(para.text, at - para.start + NeoReview.span(fix.before, fix.after).at)
  });
  // what the writer said yes to is what goes in, and in the group it was shown in
  if (!verdict.ok || verdict.after !== fix.after || verdict.group !== fix.group) return 'refused';
  const { at: skip, cut, put } = NeoReview.span(fix.before, fix.after);
  const from = at + skip;
  // words put in go after the character before them, in its own text node
  const first = cut || from === para.start ? page.at[from] : page.at[from - 1];
  const last = cut ? page.at[from + cut - 1] : first;
  if (!first || !last || first.node !== last.node || (cut && last.i - first.i !== cut - 1)) return 'format';
  return { at, node: first.node, offset: cut || from === para.start ? first.i : first.i + 1, cut, put };
}

const reviewWhy = (why) => (why === 'changed' ? t('The sentence changed, so NEO left it alone.')
  : why === 'format' ? t('Italics or a mark in the text run through these words. Do this one by hand.')
    : why === 'refused' ? t('NEO can no longer tell that this changes only spelling or punctuation. Do this one by hand.')
      : t('NEO can’t change the chapter right now. Try again in a moment.'));

let reviewComposing = false; // an input method is mid-word
for (const type of ['compositionstart', 'compositionend']) document.addEventListener(type, () => { reviewComposing = type === 'compositionstart'; }, true);

// Puts accepted fixes into the chapters. NEO's only code that edits a
// manuscript for an AI, so it trusts nothing it was handed: each fix is
// found again on the page as it is now and goes through the guard again.
// Everything that waits comes first. From reading the page to the last change
// there is no await, so a word typed meanwhile can't move a fix.
async function reviewApply(fixes) {
  const bookId = book && book.id;
  const busy = () => !book || book.id !== bookId || isScript() || !!reading || reviewComposing;
  const none = (why) => {
    toast(reviewWhy(why), 6000);
    return { fixed: 0, skipped: fixes.map((fix) => ({ fix, why })) };
  };
  if (!fixes.length || busy()) return none('busy');
  flushAllSaves();
  while (refreshing) await new Promise((resolve) => { setTimeout(resolve, 50); });
  await refreshFromDisk();
  if (busy()) return none('busy');
  const group = fixes.length > 1;
  if (group) {
    try {
      if (!(await takeSnapshot('p'))) throw new Error('no snapshot before proofreading');
    } catch (err) {
      logSnap(err); // never change words that couldn't be kept
      toast(t('NEO couldn’t snapshot the book as it is now, so nothing was changed.'), 6000);
      return { fixed: 0, skipped: fixes.map((fix) => ({ fix, why: 'busy' })) };
    }
  }
  if (bibleOn()) await bibleLoad();
  if (busy()) return none('busy');
  const touched = [...new Set(fixes.map((f) => f.chapter))].filter((c) => book.chapterOrder.includes(c) && isStory(c));
  const english = reviewEnglish();
  const got = await reviewAnswers({
    order: touched, chapters: chapterHTML, english,
    proof: Object.fromEntries(touched.map((c) => [c, { fixes: fixes.filter((f) => f.chapter === c) }]))
  });
  if (busy()) return none('busy');

  // ---- no await from here to the last change ----
  const own = new Set(reviewOwn(chapterHTML).flatMap((name) => name.split(/[^\p{L}\p{M}\p{N}'’-]+/u)).map((w) => w.replace(/’/g, "'")));
  for (const m of reviewRulings()) if (m.verdict === 'keep' && m.key.startsWith('w:')) own.add(m.key.slice(2));
  const answers = { ...got, english, own: (w) => own.has(w) };
  const plan = [];
  const skipped = [];
  for (const chId of new Set(fixes.map((f) => f.chapter))) {
    const body = touched.includes(chId) && document.querySelector(`#chapters .chapter[data-id="${CSS.escape(chId)}"] .chapter-body`);
    const page = body && reviewPageText(body);
    const here = [];
    for (const fix of fixes.filter((f) => f.chapter === chId)) {
      const spot = page ? reviewPlace(page, fix, answers) : 'changed';
      // two fixes for the same words are two answers to one question
      const twice = typeof spot !== 'string' && here.some((o) => spot.at < o.at + o.fix.before.length && o.at < spot.at + fix.before.length);
      if (typeof spot === 'string' || twice) skipped.push({ fix, why: twice ? 'changed' : spot });
      else here.push({ ...spot, fix, body, chId });
    }
    plan.push(...here.sort((a, b) => b.at - a.at));
  }
  if (plan.length) {
    snapshotStructure('proofread');
    for (const { node, offset, cut, put } of plan) node.replaceData(offset, cut, put);
    breakRun++; // the engine never saw this change: ⌘Z goes to NEO's undo
    for (const { body, chId } of new Map(plan.map((p) => [p.chId, p])).values()) {
      syncChapter(body, chId);
      if (spellOn) scheduleSpellRescan(chId, body);
    }
  }
  // ---- the chapter is changed ----

  for (const { fix, why } of skipped) review.said.set(fix.id, { fix, why });
  const n = plan.length;
  // (a tablet with no keyboard has Put it back on the page)
  if (!n) toast(reviewWhy(skipped[0].why), 6000);
  else if (!group) toast(IS_POCKET ? t('Fixed.') : t('Fixed. {key} puts it back.', { key: KZ }));
  else {
    const said = { n, chapter: stickyChapterLabel(plan[0].chId), key: KZ };
    toast(IS_POCKET ? t('{n} fixed in {chapter}. A snapshot holds the chapter as it was.', said)
      : t('{n} fixed in {chapter}. {key} puts them back. A snapshot holds the chapter as it was.', said), 7000);
  }
  await reviewLoad();
  if (skipped.length) reviewRedraw(); // with no change to a chapter the load drew nothing
  return { fixed: n, skipped };
}

/* ---------- getting about ---------- */

function reviewOpen(page, chId = reviewHere()) {
  if (currentTab !== 'notes') switchTab('notes');
  review.at = chId;
  openNotesPage(page);
  reviewDraw(); // the page may be up already, on another chapter
}
function reviewSelect(chId, range) {
  switchTab('manuscript');
  if (!range) { goToChapterTop(chId); return; }
  const body = range.startContainer.parentElement.closest('.chapter-body');
  body.focus({ preventScroll: true });
  const sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(range);
  currentChapterId = chId;
  highlightNav();
  (range.startContainer.parentElement.closest('p') || body).scrollIntoView({ behavior: scrollBehavior(), block: 'center' });
}
// The words at this place of the chapter's plain text, as the model counted
// it. A chapter that changed since opens at its top: no guess.
function reviewGoTo(chapterId, at, length) {
  if (!book.chapterOrder.includes(chapterId)) return;
  const body = document.querySelector(`#chapters .chapter[data-id="${CSS.escape(chapterId)}"] .chapter-body`);
  const page = body && review.chapters[chapterId] === chapterHTML[chapterId] ? reviewPageText(body) : null;
  const [from, to] = page ? [page.at[at], page.at[at + length - 1]] : [];
  let range = null;
  if (from && to) {
    range = document.createRange();
    range.setStart(from.node, from.i);
    range.setEnd(to.node, to.i + 1);
  }
  reviewSelect(chapterId, range);
}
const reviewGoButton = (chapterId, at, length) => bibleButton('sb-text sb-quiet', t('Go to') + ' ↗', () => reviewGoTo(chapterId, at, length));

/* ---------- review marks in the manuscript ---------- */

// The pass in work, while View → Review Marks is on. Kept nowhere: the marks
// are off when a book opens.
const REVIEW_REST = { on: false, book: '', chapter: '', pass: '', note: '', drawn: '', ranges: [] };
let reviewWork = { ...REVIEW_REST };
const reviewPass = (chId, passId) => (((reviewModel() || {}).chapters || {})[chId] || { passes: [] }).passes.find((p) => p.id === passId);

function reviewMarksOff() {
  clearTimeout(saveTimers.reviewMarks);
  reviewWork = { ...REVIEW_REST };
  if (window.CSS && CSS.highlights) CSS.highlights.delete('neo-review');
  reviewSideBlock();
}
async function reviewMarksToggle() {
  if (reviewWork.on) { reviewMarksOff(); toast(t('Review marks off')); return; }
  if (!book || $('#editor-view').hidden) { toast(t('Open a book first')); return; }
  const chId = currentTab === 'manuscript' ? reviewCaretChapter() : reviewHere();
  const model = await reviewLoad();
  const pass = model && model.chapters[chId] && model.chapters[chId].passes.find((p) => p.state === 'open' && !p.ready);
  if (!pass) { toast(t('This chapter has no open pass to mark.')); return; }
  reviewWorkOn(chId, pass.id, false);
  toast(t('Review marks on: {title}', { title: pass.title }));
}
function reviewWorkOn(chId, passId, go = true) {
  reviewWork = { ...REVIEW_REST, on: true, book: book.id, chapter: chId, pass: passId };
  if (currentTab !== 'manuscript') switchTab('manuscript');
  reviewMarksDraw();
  if (go) {
    const first = reviewWork.ranges[0];
    reviewSelect(chId, first && first.range);
    if (!IS_POCKET) $('#side-pane').classList.add('open'); // it goes when the pointer leaves it
  }
  reviewSideBlock(true);
}
// One faint line under each passage of the pass, a screen highlight only
function reviewMarksDraw() {
  if (!reviewWork.on || !window.CSS || !CSS.highlights) return;
  const pass = reviewPass(reviewWork.chapter, reviewWork.pass);
  const body = pass && document.querySelector(`#chapters .chapter[data-id="${CSS.escape(reviewWork.chapter)}"] .chapter-body`);
  const { paras } = body ? reviewPageText(body) : { paras: [] };
  const ranges = [];
  for (const n of body ? pass.notes : []) {
    if (n.state === 'ruled') continue;
    const home = paras.find((p) => p.text === n.para); // a quote can stand twice
    const range = (home && bibleFindWords(home.el, [n.quote])) || bibleFindWords(body, [n.quote]);
    if (range) ranges.push({ id: n.id, range });
  }
  reviewWork.ranges = ranges.sort((a, b) => a.range.compareBoundaryPoints(Range.START_TO_START, b.range));
  CSS.highlights.set('neo-review', new Highlight(...ranges.map((r) => r.range)));
}
// While the marks are on, a pause in the typing lets a rewritten passage lose its line
$('#chapters').addEventListener('input', () => {
  if (!reviewWork.on) return;
  clearTimeout(saveTimers.reviewMarks);
  saveTimers.reviewMarks = setTimeout(reviewMarksDraw, 600);
});

// The pass at the top of the side pane, with the note for the passage that
// holds the caret. cards.js calls it as the caret moves; the note changes only
// when the caret comes to another marked passage.
function reviewSideBlock(force) {
  const box = $('#review-side');
  const pass = reviewWork.on && reviewWork.book === (book || {}).id ? reviewPass(reviewWork.chapter, reviewWork.pass) : null;
  box.hidden = !pass;
  if (!pass) { box.textContent = ''; reviewWork.drawn = ''; return; }
  const sel = window.getSelection();
  const here = sel.rangeCount && reviewWork.ranges.find(({ range }) => range.isPointInRange(sel.anchorNode, sel.anchorOffset));
  if (here) reviewWork.note = here.id;
  const now = pass.id + '|' + reviewWork.note;
  if (!force && now === reviewWork.drawn) return;
  reviewWork.drawn = now;
  const note = pass.notes.find((n) => n.id === reviewWork.note);
  const step = (by) => () => {
    const { ranges } = reviewWork;
    if (!ranges.length) return;
    const i = ranges.findIndex((r) => r.id === reviewWork.note);
    reviewSelect(reviewWork.chapter, ranges[i < 0 ? 0 : (i + by + ranges.length) % ranges.length].range);
    reviewSideBlock();
  };
  const acts = bibleEl('div', 'rv-steps sb-quiet');
  acts.append(bibleButton('rv-prev', '‹ ' + t('Previous'), step(-1)), bibleButton('rv-next', t('Next') + ' ›', step(1)), bibleButton('rv-off', t('Marks off'), reviewMarksOff));
  box.replaceChildren(bibleEl('div', 'side-cards-title', t('Review')), bibleEl('p', 'rv-side-title', pass.title), bibleEl('p', 'rv-side-rule', pass.rule),
    ...(note ? [bibleEl('p', 'rv-side-note', note.note)] : []), acts);
}

// The chapters were drawn again (an undo, another device's text): the marks
// and a review page follow. A book that opens or closes has no marks.
new MutationObserver((seen) => {
  if (seen.some((m) => m.type === 'attributes') || !book || (reviewWork.on && reviewWork.book !== book.id)) { if (reviewWork.on) reviewMarksOff(); return; }
  reviewMarksDraw();
  if (currentTab === 'notes' && reviewIsPage(notesPage)) reviewLoad();
}).observe($('#chapters'), { childList: true });
new MutationObserver(() => { if (reviewWork.on) reviewMarksOff(); }).observe($('#editor-view'), { attributes: true, attributeFilter: ['hidden'] });

/* ---------- the left pane ---------- */

// the Review rows, under the Story Bible's
function reviewNavRows(list) {
  if (!reviewOn()) return;
  const waiting = (reviewModel() || { fixes: [] }).fixes.length;
  const rows = [['review:chapter:' + reviewHere(), t('Review')], ['review:proof', t('Proofread'), waiting], ['review:craft', t('Craft sheet')], ['review:brief', t('For my editor')]];
  list.append(bibleEl('div', 'notes-part', t('Editor’s review')), ...rows.map(([page, label, n]) => {
    const on = page === notesPage || (page.startsWith('review:chapter:') && notesPage.startsWith('review:chapter:'));
    const item = bibleEl('div', 'nav-item bible-item review-item' + (on ? ' current' : ''));
    item.dataset.page = page;
    const row = bibleEl('div', 'n-row');
    row.append(bibleEl('span', 'n-label', label), bibleEl('span', 'n-words', n ? fmtNum(n) : ''));
    item.append(row);
    item.addEventListener('click', () => {
      openNotesPage(page);
      if (IS_POCKET && $('#nav-pane').dataset.pinned !== '1') $('#nav-pane').classList.remove('open');
    });
    pressable(item);
    return item;
  }), bibleEl('div', 'notes-sep'));
}

/* ---------- small parts of a page ---------- */

const reviewDay = (at) => NeoI18n.fmtDate(at, { day: 'numeric', month: 'long' });
const reviewWords = (n) => (n === 1 ? t('1 word') : t('{n} words', { n }));
const reviewChanged = (n) => (n === null ? t('The chapter may have changed since.') : n ? t('You changed {words} since.', { words: reviewWords(n) }) : t('It hasn’t changed since.'));

// ‹ the chapter before · this one · the chapter after ›
function reviewChapterLinks(here, go) {
  const order = reviewStory();
  const i = order.indexOf(here);
  const row = bibleEl('div', 'rv-chapters');
  const to = (chId, text) => (chId ? bibleButton('sb-text', text(stickyChapterLabel(chId)), () => go(chId)) : bibleEl('span'));
  row.append(to(order[i - 1], (n) => '‹ ' + n), bibleEl('b', '', bibleChapter(here)), to(order[i + 1], (n) => n + ' ›'));
  return row;
}
// an ask that waits, or a read that failed: what the page says, or ''
function reviewWaits(state, askedAt, chId) {
  if (state === 'asked') {
    const ran = Date.parse(((review.files['status.json'] || {}).data || {}).at);
    return t('Asked {when}. Your PC reads this chapter when the script runs.', { when: snapWhen(Date.parse(askedAt)) })
      + ' ' + (ran ? t('The script last ran {when}.', { when: bibleAgo(ran) }) : t('The script has not run on this book.'));
  }
  if (state !== 'failed') return '';
  const fail = ((((review.files['status.json'] || {}).data || {}).chapters || {})[chId] || {}).error;
  return t('The last try failed: {error}', { error: fail || t('no reason given') });
}
function reviewCover(first, ...more) {
  const p = bibleEl('p', 'sb-coverage');
  if (review.away) more.push(t('Some of the review is still on its way from iCloud.'));
  p.append(bibleEl('b', '', first), ' ' + more.filter(Boolean).join(' '));
  return p;
}
// the newest ruling for each key, as NeoReview reads them
function reviewRulings() {
  const last = new Map();
  for (const m of [...(review.marks || [])].sort((a, b) => (Date.parse(a.at) || 0) - (Date.parse(b.at) || 0))) if (m.key) last.set(m.key, m);
  return [...last.values()].filter((m) => m.verdict !== 'reopen');
}
// what the writer ruled out, with a way back
function reviewSetAside(view, title, kinds) {
  const rows = reviewRulings().filter((m) => kinds.includes(m.kind));
  if (!rows.length) return;
  const d = bibleFold('aside:' + title, title, rows.length);
  d.open = !!review.open['aside:' + title];
  d.addEventListener('toggle', () => { review.open['aside:' + title] = d.open; });
  for (const m of rows) {
    const row = bibleEl('div', 'rv-row');
    row.dataset.key = m.key;
    row.append(bibleEl('p', 'sb-words', m.label || m.quote || m.key));
    const acts = bibleEl('div', 'rv-acts sb-quiet');
    acts.append(bibleButton('', t('Bring back'), () => reviewMark(m.key, m.kind, 'reopen', { label: m.label })));
    row.append(acts);
    d.append(row);
  }
  view.append(d);
}

/* ---------- the review of a chapter ---------- */

function reviewChapterPage(view, chId) {
  const c = reviewModel().chapters[chId];
  view.append(reviewChapterLinks(chId, (id) => openNotesPage('review:chapter:' + id)));
  if (!c) { view.append(bibleEl('p', 'darlings-empty', t('This chapter isn’t in the book any more.'))); return; }
  const wait = reviewWaits(c.state, c.askedAt, chId);
  view.append(c.readAt
    ? reviewCover(c.wordsThen ? t('Read on {day} at {words}.', { day: reviewDay(c.readAt), words: reviewWords(c.wordsThen) }) : t('Read on {day}.', { day: reviewDay(c.readAt) }), reviewChanged(c.wordsChanged), wait)
    : reviewCover(wait || t('No one has read this chapter yet.')));
  if (c.state !== 'asked') view.append(bibleActions(bibleButton('rv-ask', t('Ask for a Review'), () => reviewAsk('review', chId))));
  if (!c.readAt) return;

  const letter = bibleEl('div', 'rv-letter');
  letter.append(...c.letter.split(/\n+/).filter(Boolean).map((p) => bibleEl('p', '', p)));
  view.append(letter);
  if (c.passes.length) {
    const s = bibleSection(t('Passes'), 0, t('One trip through the chapter for each, in this order.'));
    const first = c.passes.find((p) => p.state === 'open');
    s.append(...c.passes.map((p) => reviewPassCard(chId, p, p === first)));
    view.append(s);
  }
  if (c.keepers.length) {
    const s = bibleSection(t('Keep'), 0, t('These lines work. Do it again.'));
    s.append(...c.keepers.map((k) => reviewKeeper(k)));
    view.append(s);
  }
  if (c.grades.length || c.mechanics) view.append(reviewStands(c));
  if (c.unsure.length) {
    const s = bibleSection(t('Not judged'));
    s.append(...c.unsure.map((u) => bibleEl('p', 'sb-soft', u)));
    view.append(s);
  }
}
function reviewKeeper(k, chapter = false) {
  const row = bibleEl('div', 'rv-keeper');
  row.dataset.key = k.id;
  row.append(bibleEl('p', 'sb-words', bibleQuote(k.quote)), bibleEl('p', 'sb-soft', k.why));
  const meta = bibleEl('div', 'sb-meta');
  if (chapter) meta.append(bibleEl('span', 'sb-tags', stickyChapterLabel(k.chapter)));
  meta.append(k.at >= 0 ? reviewGoButton(k.chapter, k.at, k.quote.trim().length) : bibleEl('span', 'sb-tags', t('no longer in the chapter')));
  row.append(meta);
  return row;
}
function reviewStands(c) {
  const s = bibleSection(t('Where it stands'), 0, t('A grade moves one step between two reads of the same words. The passes say more.'));
  const table = bibleEl('div', 'rv-grades');
  const put = (area, grade, more) => table.append(bibleEl('span', '', area), bibleEl('b', '', grade), bibleEl('span', 'sb-soft', more.filter(Boolean).join(' · ')));
  const moved = { up: t('better than the last read'), down: t('lower than the last read'), same: t('about the same as the last read') };
  for (const g of c.grades) put(t(REVIEW_AREAS[g.area] || g.area), g.mid, [g.low !== g.high && t('{low} to {high}', g), g.reason, moved[g.moved]]);
  if (c.mechanics) put(t('Mechanics'), fmtNum(c.mechanics.per1000), [t('slips in 1,000 words, at the last proofread')]);
  s.append(table);
  return s;
}

function reviewPassCard(chId, p, first) {
  const card = bibleEl('details', 'sb-card rv-pass rv-' + p.state);
  card.dataset.key = p.id;
  // a pass that is done folds, and the next one opens
  const held = `${p.id}|${p.state}|${first}`;
  card.open = review.open[held] ?? first;
  card.addEventListener('toggle', () => { review.open[held] = card.open; });
  const head = bibleEl('summary', 'sb-head');
  const state = { done: t('done'), ruled: t('not for this book'), later: t('not now') }[p.state];
  head.append(bibleEl('b', '', p.title), bibleEl('span', '', state || t(REVIEW_LEVELS[p.level] || p.level)));
  card.append(head, bibleEl('p', 'rv-why', p.why), bibleEl('p', 'rv-rule', p.rule));
  if (p.second) card.append(bibleEl('p', 'rv-second', [t('Second read: {verdict}.', { verdict: t(REVIEW_VERDICTS[p.second.verdict] || p.second.verdict) }), p.second.why].join(' ')));
  card.append(...p.notes.map((n) => reviewNote(chId, p, n)));
  if (p.model) { const m = bibleEl('div', 'rv-model'); m.append(bibleEl('p', 'sb-label', t('You did this here')), reviewKeeper(p.model, p.model.chapter !== chId)); card.append(m); }
  if (p.try) {
    const box = bibleEl('div', 'rv-try');
    const copy = bibleEl('div', 'sb-meta');
    copy.append(bibleButton('sb-text sb-quiet', notesPageOk(chId) ? t('Copy to this chapter’s notes') : t('Copy to the book’s notes'), () => reviewCopy(chId, p.try)));
    box.append(bibleEl('p', 'sb-label', t('Try')), bibleEl('p', '', p.try), copy);
    card.append(box);
  }
  if (p.demo) {
    const d = bibleEl('details', 'rv-demo');
    d.append(bibleEl('summary', '', t('A demonstration, not a replacement')), bibleEl('p', 'sb-words', p.demo));
    card.append(d);
  }
  const acts = bibleEl('div', 'sb-actions');
  if (p.state === 'open' || p.state === 'later') {
    if (p.notes.some((n) => n.state === 'open')) acts.append(bibleButton('rv-work', t('Work on this'), () => reviewWorkOn(chId, p.id)));
    const asked = (review.asks || []).filter((a) => a.kind === 'second' && a.chapter === chId && a.pass === p.id && !(p.second && Date.parse(p.second.at) >= Date.parse(a.at)))[0];
    if (asked) card.append(bibleEl('p', 'sb-soft', t('You asked for a second read {when}.', { when: snapWhen(Date.parse(asked.at)) })));
    else if (p.ready) acts.append(bibleButton('rv-second-ask', t('Ask for a second read'), () => reviewAsk('second', chId, p.id)));
    acts.append(bibleButton('rv-done', t('Done'), () => reviewMark(p.id, 'pass', 'done', { label: p.title })), bibleButton('rv-not', t('Not for this book…'), () => reviewAskWhy(acts, p)));
  } else acts.append(bibleButton('rv-reopen', t('Reopen'), () => reviewMark(p.id, 'pass', 'reopen', { label: p.title })));
  card.append(acts);
  return card;
}
function reviewNote(chId, p, n) {
  const row = bibleEl('div', 'rv-note rv-' + n.state);
  row.dataset.key = n.id;
  if (n.state === 'rewritten') {
    const pair = bibleEl('div', 'sb-pair');
    const side = (label, text) => { const s = bibleEl('div'); s.append(bibleEl('p', 'sb-soft', label), bibleEl('p', 'sb-words', text)); pair.append(s); };
    side(t('It was'), n.para || n.quote);
    if (n.now) side(t('It is now'), n.now);
    row.append(bibleEl('p', 'sb-label', n.now ? t('Rewritten') : t('This passage is gone.')), bibleEl('p', 'sb-soft', n.note), pair);
    return row;
  }
  row.append(bibleEl('p', 'sb-words', bibleQuote(n.quote)), bibleEl('p', 'rv-say', n.note));
  const meta = bibleEl('div', 'sb-meta');
  if (n.at >= 0) meta.append(reviewGoButton(chId, n.at, n.quote.trim().length));
  if (n.state === 'open' && p.state !== 'done') meta.append(bibleButton('sb-text sb-quiet rv-purpose', t('This one is on purpose'), () => reviewMark(n.id, 'note', 'not', { reasonKind: 'purpose', quote: n.quote, label: p.title })));
  if (n.state === 'ruled' && p.state !== 'ruled') meta.append(bibleEl('span', 'sb-tags', t('on purpose')), bibleButton('sb-text sb-quiet', t('Reopen'), () => reviewMark(n.id, 'note', 'reopen', { label: p.title })));
  row.append(meta);
  return row;
}
// Not for this book…: why, a note if the writer wants one, and how far it goes.
// The form stands before the buttons, which step aside while it is there.
function reviewAskWhy(acts, p) {
  const form = bibleEl('form', 'sb-form');
  const kind = bibleSelect(t('Why not?'), REVIEW_REASONS.map(([v, label]) => [v, t(label)]));
  const note = bibleInput(t('A note to your editor (optional)'));
  const book_ = bibleEl('label', 'rv-tick');
  const tick = bibleEl('input');
  tick.type = 'checkbox';
  book_.append(tick, bibleEl('span', '', t('For the whole book: add it to the rules in For my editor')));
  kind.addEventListener('change', () => { book_.hidden = kind.value === 'later'; });
  bibleForm(form, [kind, note, book_], async () => {
    const reason = note.value.trim();
    const whole = tick.checked && kind.value !== 'later';
    const saved = await reviewMark(p.id, 'pass', 'not', {
      scope: whole ? 'book' : 'here', reasonKind: kind.value, reason, label: p.title, quote: p.notes.map((n) => n.quote.replace(/\|/g, ' ')).join('|')
    });
    if (!saved) return false;
    if (whole) await reviewEdit('brief.md', (text) => reviewBriefWith(text, [t('Leave this alone: {title}.', { title: p.title }), reason].filter(Boolean).join(' ')));
    setTimeout(reviewDraw); // once the form is gone
    return true;
  });
  acts.before(form);
  kind.focus();
}
async function reviewCopy(chId, text) {
  openNotesPage(notesPageOk(chId) ? chId : 'book');
  const ed = $('#aux-editor');
  for (let i = 0; i < 100 && !(ed.dataset.kind && ed.dataset.kind === notesKind(notesPage)); i++) await new Promise((resolve) => { setTimeout(resolve, 50); });
  copyToNotes(text);
}

/* ---------- the proofread ---------- */

// the sentences around some words of a chapter: [before, after] them
function reviewAround(chId, at, length) {
  const { text, paras } = NeoBible.plain(review.chapters[chId]);
  const para = paras.find((p) => at >= p.start && at < p.start + p.text.length);
  if (!para) return ['', ''];
  const [from, to] = [at - para.start, at - para.start + length];
  let [a, b] = [0, para.text.length];
  if (window.Intl && Intl.Segmenter) {
    const all = [...new Intl.Segmenter(writingLanguage(), { granularity: 'sentence' }).segment(para.text)].map((s) => [s.index, s.index + s.segment.length]);
    a = Math.max(...all.map(([s]) => s).filter((s) => s <= from));
    b = Math.min(...all.map(([, e]) => e).filter((e) => e >= to));
  }
  return [text.slice(para.start + a, at).trimStart(), text.slice(at + length, para.start + b).trimEnd()];
}
// One at a time, in the order of the clicks. A second click on the same fix
// while it waits is the same click.
const reviewTaking = new Set();
let reviewTurn = Promise.resolve();
function reviewTake(fixes) {
  const now = fixes.filter((f) => !reviewTaking.has(f.id));
  if (!now.length) return;
  for (const f of now) reviewTaking.add(f.id);
  reviewTurn = reviewTurn.then(() => reviewApply(now))
    .catch((err) => { window.neo.logError('review fix: ' + (err && err.message || err)); })
    .then(() => { for (const f of now) reviewTaking.delete(f.id); });
}
function reviewFixRow(f) {
  const said = review.said.get(f.id);
  const gone = said && said.why === 'changed';
  const row = bibleEl('div', 'rv-row rv-fix');
  row.dataset.key = f.id;
  row.tabIndex = 0;
  row.setAttribute('role', 'group');
  row.setAttribute('aria-label', t('“{before}” becomes “{after}”', f));
  const [pre, post] = gone ? ['', ''] : reviewAround(f.chapter, f.at, f.before.length);
  const was = bibleEl('del', 'rv-old', f.before);
  was.setAttribute('aria-label', t('now: {words}', { words: f.before }));
  const now = bibleEl('ins', 'rv-new', f.after);
  now.setAttribute('aria-label', t('fixed: {words}', { words: f.after }));
  const line = bibleEl('p', 'sb-words');
  line.append(pre, was, ' ', now, post);
  const side = bibleEl('div', 'rv-acts sb-quiet');
  if (!said) side.append(bibleButton('rv-take', t('Fix'), () => reviewTake([f])));
  if (!gone) side.append(bibleButton('rv-keep', t('Keep mine'), () => reviewKeep(f)), bibleButton('rv-go', t('Go to') + ' ↗', () => reviewGoTo(f.chapter, f.at, f.before.length)));
  row.append(line, bibleEl('p', said ? 'rv-said' : 'sb-soft', said ? reviewWhy(said.why) : [REVIEW_FIXES[f.kind] && t(REVIEW_FIXES[f.kind]), f.why].filter(Boolean).join(' · ')), side);
  // Enter takes the fix and goes on to the next row; a key held down takes one
  row.addEventListener('keydown', (e) => {
    if (e.target !== row || e.key !== 'Enter' || e.metaKey || e.ctrlKey || e.altKey) return;
    e.preventDefault();
    if (!e.repeat && !said) reviewTake([f]);
  });
  return row;
}
async function reviewKeep(f) {
  const key = NeoReview.keepKey(f, f.kind);
  const word = key.startsWith('w:');
  if (await reviewMark(key, 'fix', 'keep', { scope: word ? 'book' : 'here', quote: f.before, label: `${f.before} → ${f.after}` }) && word) {
    toast(t('“{word}” is your word now, in the whole book.', { word: f.before }));
  }
}
function reviewHandRow(r) {
  const row = bibleEl('div', 'rv-row rv-hand');
  row.dataset.key = r.id;
  const [pre, post] = r.at < 0 ? ['', ''] : reviewAround(r.chapter, r.at, r.quote.length);
  const line = bibleEl('p', 'sb-words');
  line.append(pre, bibleEl('mark', '', r.quote), post);
  const side = bibleEl('div', 'rv-acts sb-quiet');
  if (r.at >= 0) side.append(bibleButton('rv-go', t('Go to') + ' ↗', () => reviewGoTo(r.chapter, r.at, r.quote.length)));
  side.append(bibleButton('rv-did', t('Done'), () => reviewMark(r.id, 'hand', 'done', { quote: r.quote, label: r.quote })));
  row.append(line, bibleEl('p', 'sb-soft', r.source === 'fixed' ? t('The quotation marks here don’t pair. That is right when the speech runs on into the next paragraph.') : r.why), side);
  return row;
}
function reviewProofPage(view) {
  const { fixes, byHand, skipped, proofState } = reviewModel();
  const chId = reviewHere();
  const turn = (id) => { review.at = id; renderNotesNav(); reviewDraw(); $('#paper-scroll').scrollTop = 0; };
  view.append(reviewChapterLinks(chId, turn));
  const state = proofState[chId];
  if (!state) return;
  // a fix that no longer fits keeps its row until the page is left, to say why
  const left = [...review.said.values()].map((s) => s.fix).filter((f) => f.chapter === chId && !fixes.some((x) => x.id === f.id));
  const mine = fixes.filter((f) => f.chapter === chId);
  const hand = byHand.filter((r) => r.chapter === chId);
  const wait = reviewWaits(state.state, state.askedAt, chId);
  view.append(reviewCover(
    state.readAt ? t('{chapter}, proofread on {day}.', { chapter: stickyChapterLabel(chId), day: reviewDay(state.readAt) }) : wait || t('The AI has not proofread this chapter. NEO’s own checks ran.'),
    state.readAt && reviewChanged(state.wordsChanged), state.readAt && wait,
    mine.length === 1 ? t('1 fix is ready.') : t('{n} fixes are ready.', { n: mine.length }),
    hand.length === 1 ? t('1 is for you to make by hand.') : hand.length ? t('{n} are for you to make by hand.', { n: hand.length }) : ''
  ));
  const top = [];
  if (state.state !== 'asked') top.push(bibleButton('rv-ask', t('Ask for a Proofread'), () => reviewAsk('proof', chId)));
  const last = undoStack[undoStack.length - 1];
  if (IS_POCKET && last && last.label === 'proofread') top.push(bibleButton('rv-back', t('Put it back'), () => structuralUndo()));
  if (top.length) view.append(bibleActions(...top));

  const group = (id, title, note) => {
    const rows = [...mine, ...left].filter((f) => f.group === id).sort((a, b) => a.at - b.at);
    if (!rows.length) return;
    const s = bibleSection(title, rows.length, note);
    const ready = rows.filter((f) => !review.said.has(f.id));
    if (id === 'sure' && ready.length > 1) {
      const all = bibleEl('div', 'sb-actions');
      all.append(bibleButton('rv-all', t('Fix these {n}', { n: ready.length }), () => reviewTake(ready)));
      s.append(all);
    }
    s.append(...rows.map(reviewFixRow));
    view.append(s);
  };
  group('sure', t('Sure'), t('The dictionary has no such word, and gives this one back.'));
  group('check', t('Check each'), t('Probably slips. Read each one in its sentence.'));
  group('call', t('Your call'), t('A flat question can be what you meant.'));
  if (hand.length) {
    const s = bibleSection(t('By hand'), hand.length, t('These need a word changed, added or cut, so only you can make them.'));
    s.append(...hand.sort((a, b) => a.at - b.at).map(reviewHandRow));
    view.append(s);
  }
  if (!mine.length && !left.length && !hand.length) view.append(bibleEl('p', 'darlings-empty', t('Nothing to fix here.')));
  if (skipped[chId]) view.append(bibleEl('p', 'sb-soft rv-skipped', skipped[chId] === 1 ? t('1 fix no longer fits, because the sentence changed.') : t('{n} fixes no longer fit, because the sentence changed.', { n: skipped[chId] })));
  const others = reviewStory().filter((c) => c !== chId && fixes.some((f) => f.chapter === c));
  if (others.length) {
    const s = bibleSection(t('Other chapters'));
    const row = bibleEl('div', 'sb-names');
    row.append(...others.map((c) => bibleButton('', `${stickyChapterLabel(c)} × ${fmtNum(fixes.filter((f) => f.chapter === c).length)}`, () => turn(c))));
    s.append(row);
    view.append(s);
  }
  reviewSetAside(view, t('Kept as you wrote them'), ['fix', 'hand']);
}

/* ---------- the craft sheet and the brief ---------- */

const reviewSplit = (text) => [...new Set(text.toLowerCase().split(/[,;|\n]/).map((w) => w.replace(/\s+/g, ' ').trim()).filter(Boolean))];
// The writer's row for a habit. One that the reviewer named gets its row with
// the writer's first change, under the same id.
const reviewSetHabit = (h, set, opts) => reviewEditRows('habits.csv', REVIEW_HABIT_COLUMNS, (rows) => {
  let row = rows.find((r) => r.id === h.id);
  if (!row) rows.push(row = { id: h.id, label: h.label, words: h.words.join('|'), why: h.why });
  Object.assign(row, set, { updated: bibleToday() });
}, opts);
function reviewCraftPage(view) {
  const { keepers, habits } = reviewModel();
  const keep = bibleSection(t('Keep doing'), 0, t('Lines of yours that work, by what they do well.'));
  const skills = [...new Set([...NeoReview.SKILLS, ...Object.keys(keepers)])].filter((s) => keepers[s]);
  for (const skill of skills) keep.append(bibleEl('h4', 'rv-skill', t(REVIEW_SKILLS[skill] || skill)), ...keepers[skill].map((k) => reviewKeeper(k, true)));
  if (!skills.length) keep.append(bibleEl('p', 'darlings-empty', t('A review puts your best lines here.')));
  view.append(keep);

  const watch = bibleSection(t('Watch'), 0, t('How often in 1,000 words, chapter by chapter. NEO counts these itself.'));
  const order = reviewStory();
  for (const h of habits) {
    const card = bibleEl('div', 'sb-card rv-habit');
    card.dataset.key = h.id;
    const counts = bibleEl('p', 'rv-counts');
    counts.append(...order.map((c) => {
      const { n, per1000 } = h.counts[c];
      const one = bibleEl('span', n ? '' : 'rv-zero');
      one.append(bibleEl('span', '', t('Ch {n}', { n: chapterMark(c) })), bibleEl('b', '', fmtNum(per1000)));
      one.title = `${stickyChapterLabel(c)} × ${fmtNum(n)}`;
      return one;
    }));
    const save = (field, of) => (text, o) => (text.trim() ? reviewSetHabit(h, { [field]: of(text) }, { words: o.words }) : reviewLoad(true));
    card.append(
      bibleField('rv-habit-name', h.label, t('Habit'), save('label', (x) => x)),
      bibleField('sb-aka', h.words.join(', '), t('Words to count'), save('words', (x) => reviewSplit(x).join('|'))),
      counts, bibleEl('p', 'sb-soft', h.why),
      bibleActions(h.source === 'writer'
        ? bibleButton('rv-delete', t('Delete'), () => reviewDeleteHabit(h))
        : bibleButton('rv-nothabit', t('Not a habit'), () => reviewMark(h.id, 'habit', 'not', { scope: 'book', quote: h.words.join('|'), label: h.label })))
    );
    watch.append(card);
  }
  const add = bibleButton('sb-add', '+ ' + t('Habit'), () => {
    const form = bibleEl('form', 'sb-form');
    const words = bibleInput(t('Words to count, with a comma between them'));
    const label = bibleInput(t('A name for it (optional)'));
    bibleForm(form, [words, label], async () => {
      const list = reviewSplit(words.value);
      if (!list.length) return false;
      const id = NeoReview.ids.habit(list);
      const saved = await reviewSetHabit({ id, label: '', words: list, why: '' }, { label: label.value.trim() || list[0], words: list.join('|') }, { words: words.value });
      setTimeout(reviewDraw);
      return saved;
    });
    add.replaceWith(form);
    words.focus();
  });
  watch.append(add);
  view.append(watch);
  reviewSetAside(view, t('Not habits'), ['habit']);
}
// a row goes only once its words are safe in Darlings
async function reviewDeleteHabit(h) {
  try { await reviewToDarlings([h.label, h.words.join(', '), h.why].filter(Boolean).join('\n')); } catch { toast(t('NEO couldn’t save to Darlings, so nothing was deleted')); return; }
  if (await reviewEditRows('habits.csv', REVIEW_HABIT_COLUMNS, (rows) => rows.filter((r) => (r.id || NeoReview.ids.habit((r.words || '').split('|'))) !== h.id))) toast(t('Deleted. Its words are in Darlings.'));
}
function reviewBriefPage(view) {
  // what the page showed is what it replaces: a change from another device in
  // between is kept as a .bak
  let was = (review.files['brief.md'] || { text: null }).text;
  view.append(bibleEl('p', 'sb-soft', t('The reviewer and the proofreader read this before every chapter. Under “Standing rules” they must do as you say.')),
    bibleField('rv-brief', (was || '').trimEnd(), t('For my editor'), (text, o) => {
      const expected = was;
      was = text + '\n';
      return reviewEdit('brief.md', () => text + '\n', { ...o, expected });
    }, { lines: true, hint: t('What is this book trying to do? Where do you want help? What should nobody touch?') }));
}

/* ---------- drawing ---------- */

const reviewHeading = (page) => ({ title: page === 'review:proof' ? t('Proofread') : page === 'review:craft' ? t('Craft sheet') : page === 'review:brief' ? t('For my editor') : t('Review') });

// Puts the page up (switchTab), then looks at the disk. drawn runs once,
// when there is something to scroll.
async function renderReviewPage(drawn) {
  const held = reviewModel();
  review.said.clear();
  if (notesPage.startsWith('review:chapter:')) review.at = notesPage.slice('review:chapter:'.length);
  reviewDraw();
  if (held) drawn();
  await reviewLoad();
  if (held || currentTab !== 'notes' || !reviewIsPage(notesPage)) return;
  if (!reviewModel()) $('#review-view').replaceChildren(bibleEl('p', 'darlings-empty', t('NEO couldn’t read this page from disk')));
  drawn();
}
// Not while the writer is in a field or a form, nor between a click's press
// and its release: the button under the pointer would be gone
let reviewPressed = false;
let reviewWaiting = false;
const reviewDrawLater = () => setTimeout(() => { if (reviewWaiting) reviewDraw(); });
$('#review-view').addEventListener('pointerdown', () => { reviewPressed = true; });
$('#review-view').addEventListener('focusout', reviewDrawLater);
for (const up of ['pointerup', 'pointercancel']) {
  window.addEventListener(up, () => { if (reviewPressed) setTimeout(() => { reviewPressed = false; reviewDrawLater(); }); }, true);
}
function reviewDraw() {
  const view = $('#review-view');
  if (!book || currentTab !== 'notes' || !reviewIsPage(notesPage)) return;
  const at = document.activeElement;
  const page = notesPage === 'review:proof' ? notesPage + reviewHere() : notesPage;
  const samePage = view.dataset.page === page && view.dataset.book === book.id;
  if (samePage && (reviewPressed || view.querySelector('.sb-form') || (view.contains(at) && at.matches('.sb-field, select')))) { reviewWaiting = true; return; }
  reviewWaiting = false;
  // the keyboard keeps its place: the same row, or the one that took it
  const rows = [...view.querySelectorAll('[data-key]')];
  const row = samePage && view.contains(at) && at.matches(':focus-visible') ? at.closest('[data-key]') : null;
  const place = row && { key: row.dataset.key, i: rows.indexOf(row), whole: row === at, button: [...row.querySelectorAll('button, summary')].indexOf(at) };
  const scroll = $('#paper-scroll').scrollTop;
  view.dataset.page = page;
  view.dataset.book = book.id;
  view.textContent = '';
  notesHeading();
  if (!reviewModel()) return;
  if (notesPage.startsWith('review:chapter:')) reviewChapterPage(view, review.at);
  else ({ 'review:proof': reviewProofPage, 'review:craft': reviewCraftPage, 'review:brief': reviewBriefPage })[notesPage](view);
  if (!samePage) return;
  $('#paper-scroll').scrollTop = scroll;
  if (!place) return;
  const now = [...view.querySelectorAll('[data-key]')];
  const same = now.find((c) => c.dataset.key === place.key);
  const next = same || now[Math.min(place.i, now.length - 1)] || view;
  const buttons = next.querySelectorAll('button, summary');
  const to = place.whole && next.tabIndex === 0 ? next : buttons[same ? place.button : 0] || buttons[0];
  if (to) to.focus({ preventScroll: !!same });
}
// the model changed: what shows it follows
function reviewRedraw() {
  if (!book) return;
  if (reviewWork.on) { reviewMarksDraw(); reviewSideBlock(true); }
  if (currentTab !== 'notes') return;
  if (!document.activeElement || !document.activeElement.closest('#notes-nav')) renderNotesNav();
  if (reviewIsPage(notesPage)) reviewDraw();
}
// Edit → Ask for a Review, Ask for a Proofread; View → Review Marks. (Pocket
// has no menu bar: the buttons on the pages.)
window.neo.onMenu((msg) => {
  if (msg.type === 'review-ask') reviewAsk(msg.kind, book && currentTab === 'notes' ? reviewHere() : reviewCaretChapter());
  if (msg.type === 'review-marks') reviewMarksToggle();
});
