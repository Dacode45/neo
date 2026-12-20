# Story bible: build plan

Date: 2026-12-20. Design: [../specs/2026-12-20-story-bible-design.md](../specs/2026-12-20-story-bible-design.md). Read the design first, with its section 17, which wins where another section differs. This plan gives the work units, the files each unit owns, and the exact interfaces between them.

## Rules for every unit

- Read `AGENTS.md` and `CONTRIBUTING.md` in full before you write code. Their rules bind.
- Work on branch `story-bible`. Do not push. Do not open a pull request. The owner reviews first.
- Edit only the files your unit owns. If you need a change in another unit's file, stop and report it.
- Add no dependency.
- Put no name, text or plot from the owner's real manuscripts in code, tests or fixtures. Invent all fixture text. Do not copy fixtures from the `novel-studio` repository, because they use real names.
- Do not open or change `C:\Users\miaay\iCloudDrive`.
- Tests use `node:test`, as the files in `scripts/` do. A unit test file is `scripts/<name>.test.js`, so `npm test` finds it. An end-to-end file is `scripts/<name>.e2e.js`.
- Wrap each string the writer sees in `t()`. Then run `node scripts/i18n.js template`.
- Run `npm run lint` and `npm test` before you report. Both must pass.

## Order

```
Wave 1 (parallel):   A core      B disk access      C fixture book
Wave 2 (parallel):   D AI script     E screens     F import
Wave 3:              G measure
```

Units in one wave own different files and can run at the same time. Wave 2 starts when A, B and C pass their done checks. `main.js` belongs to B in wave 1 and to E in wave 2.

| Unit | Owns |
|---|---|
| A | `bible.js`, `scripts/bible-core.test.js` |
| B | `main.js` (handlers only), `preload.js`, `pocket/www/pocket-bridge.js`, `scripts/bible-files.test.js`, `scripts/preload-args.test.js` |
| C | `scripts/fixtures/bible/**` |
| D | `scripts/bible-ai/**`, `scripts/bible-ai.test.js`, `package.json` |
| E | `app/bible.js`, `app/core.js`, `app/nav.js`, `app/tabs.js`, `app/cards.js`, `app/menu.js`, `main.js` (`buildMenu` only), `index.html`, `pocket/www/index.html`, `styles.css`, `pocket/www/pocket.css`, `scripts/app-files.js`, `scripts/pocket-www.js`, `scripts/features.test.js`, `scripts/bible.e2e.js`, `locales/_template.json`, `AGENTS.md`, `whats-new.json` |
| F | `scripts/bible-import.js`, `scripts/bible-import.test.js`, `scripts/fixtures/bible-import/**` |
| G | no product files. It can change `scripts/bible-ai/prompts.js` |

---

## Unit A: the core (`bible.js`)

**Goal.** One file of plain JavaScript with no dependency that holds the whole fixed layer: text, CSV, the model, pattern facts, fixed rules, retrieval and the packet. It runs in the window, in Pocket and in Node.

**Shape.** Copy the wrapper of `manuscript.js`: an IIFE that sets `module.exports` in Node and `root.NeoBible` in a window. No DOM. No `fs`. No `Date.now()` inside the functions below, so tests are exact.

**Provides.** `NeoBible` with exactly these members.

```js
VERSION            // 1
SEED_KEYS          // [{ key, single: bool, mode, type }] for the keys in design section 5.3

// text
plain(html)        // -> { text, paras: [{ text, box: bool, start: int }] }
                   //    chapter HTML to plain text. Drops <p class="…ghost…"> paragraphs. box = a p.litrpg line.
                   //    Decodes &amp; &lt; &gt; &quot; &#39; &nbsp; and numeric entities. Paragraphs join with "\n".
norm(s)            // -> string. Curly quotes to straight, runs of white space to one space, trim, lower case.
hash(s)            // -> string. cyrb53 in base 36, the algorithm of textHash in app/saving.js, without the ":length" part.
rev(html)          // -> hash(norm(plain(html).text))
hasQuote(text, quote)   // -> bool. norm(text) includes norm(quote), and norm(quote) is not empty.

// csv (RFC 4180: quoted cells hold commas, quotes and line breaks)
parseCsv(text)     // -> [{ [column]: string }]. First row is the header. Empty text gives [].
toCsv(rows, columns)    // -> string with a header row and "\n" line ends.

// values
slug(name)         // -> "maren-voss"
normValue(value, keyDef)   // -> { text, num: number|null }. Number words to digits; durations to days; keyDef.values spellings.
keyDef(key, keysRows)      // -> { key, single, mode, type, synonyms: [], values: {} }. Looks up the part before ":"; unknown key -> single false.

// ids
fid(chapter, subject, key, value)   // -> "f" + hash(chapter + "|" + norm(subject) + "|" + key + "|" + norm(value))
rid(text)                           // -> "r" + hash(norm(text))
conflictKey(sideIdA, sideIdB)       // -> hash of the two ids in sorted order, joined with "|"

// model
build(input, cache)     // -> model. cache is an object the caller keeps between calls; pass {} the first time.
packet(model, chapterId, opts)   // opts: { cap = 40, perFact = 6, maxOwn = 150, maxRules = 12, maxMentions = 10, skip = 0 }
reread(chapterId, html, oldFound, newFound)   // -> newFound with carried-over facts and `removed`, as design section 17.2 says.
                   //    The caller passes pending orphan ids in oldFound.keepRemoved: [fid].
writerPacket(model, changed, opts)   // changed: { facts: [fid], rules: [rid] }. Same output as packet, own = those rows, chapter '_writer'.
mergeFound(chapter, passes)      // -> { entities, facts, rules }: joins the outputs of several extraction passes by fid; each fact gets passes: n.
```

`build` input:

```js
{
  order: ['<chapterId>', …],            // story chapters in book order
  chapters: { '<chapterId>': '<html>' },
  entities: [rows], facts: [rows], rules: [rows], keys: [rows], times: [rows], questions: [rows],   // parseCsv output
  decisions: [rows],                    // the rows of every decisions-*.csv, joined
  found: { '<chapterId>': {…} },        // parsed found files
  checks: { '<chapterId>': {…} },       // parsed check files
  status: {…} | null
}
```

`build` output (the model):

```js
{
  entities: [{ id, kind, name, aliases: [], note, source: 'writer'|'found', maybeSame: [id] }],
  names: { '<norm name>': '<entityId>' | null },        // null = the name fits two entities
  facts: [{ fid, chapter, pos, subject: '<entityId>'|null, subjectText, key, value, num, vtype, mode, how, by, truth,
            when, canon, quote, topics: [], source: 'writer'|'ai'|'pattern', stale: bool }],
  rules: [{ rid, text, topics: [], quote, chapter, source: 'writer'|'ai', dismissed: bool }],
  mentions: { '<chapterId>': { '<entityId>': count } },
  coverage: { '<chapterId>': 'unread'|'read'|'partial'|'checked'|'failed' },
  recheck: [{ fact, related: [fact] }],                 // stale facts with related facts of other chapters
  unnamed: [fact],                                      // facts with an unresolved subject
  conflicts: [{ key, level: 'certain'|'possible'|'weak', kind, a: side, b: side, why, confidence,
                source: 'rule'|'ai', aiSawNone: bool,
                decision: null | { verdict: 'intentional'|'not', reasonKind, reason, at } }],
  links: (text) => [{ target, shown, entityId|null }]   // [[Name]] and [[Name|shown]] in a text
}
side = { id, type: 'fact'|'rule'|'mention'|'removed', chapter, quote, label }
```

Rules for `build`:

- `pos` is the index of the quote in the chapter's normalized text, or -1.
- Order two facts by story time as design section 6 says: `times` when both chapters have one, else `order`, then `pos`.
- A found file whose `rev` differs from `rev(chapters[id])` still gives facts. Each one is stale unless `hasQuote` passes.
- A chapter id that is not in `order` gives no facts, no coverage entry and no conflict.
- One fact shows once when a pattern fact and an AI fact have the same chapter, entity, key and normalized value. Keep the AI fact.
- Apply rules R1 to R6 of design section 7.2, with the claim, plan and aiSawNone downgrades, and one conflict per contradiction. A conflict has `also: [chapterId]` for other chapters that hold the same values.
- `location`, `held_by` and `present` are `single: false` (section 17.1).
- `coverage._writer` is `checked` or `read`, from `checks._writer` (section 17.3). Omit it when the writer has no fact and no rule.
- An AI finding becomes a conflict only when both side ids exist in the model. `confidence < 0.5` gives level `weak`.
- `aiSawNone` is true for a rule conflict when one check file lists both side ids in `seen` and has no finding for the pair.
- A decision applies when its `key` equals the conflict key. The newest `at` wins. `reopen` clears it.
- Coverage follows design section 7.3. A check file is current when its `rev` equals the found file's `rev` and its `order` equals the hash of the present order of the chapters in `seen`.
- `cache` holds per-chapter work keyed by chapter id, rev and a hash of the entity names. A second `build` with one changed chapter does the text work for that chapter only.

`packet` output:

```js
{ own: [fact], removed: [fact], related: [fact], rules: [rule], mentions: [{ id, chapter, entity, quote, after: fid }],
  dropped: int, hash: '<hash of sorted side ids>', order: '<hash of the chapter order of the sides>',
  text: '<the user message for the judgment, in the layout below>' }
```

`removed` comes from `model` input `found[chapterId].removed`. Scores are in design section 8.1. `skip` drops the first `skip` related facts, for the second and third packet. One fact line in `text`:

```
<id> [<chapterId>] <subject name> | <key> = <value> | mode <mode>, <how>, by <by>, truth <truth>, when <when> | "<quote>"
```

The headings in `text`, in this order: `CHANGED CHAPTER <id>`, `REMOVED FROM THIS CHAPTER (in the old version, gone now)`, `RELATED FACTS FROM OTHER CHAPTERS`, `MENTIONS`, `WORLD RULES`.

**Consumes.** Nothing.

**Tests** (`scripts/bible-core.test.js`, with small invented inputs written in the test file):

1. `plain` drops ghost paragraphs, marks box lines, decodes entities.
2. `rev` is the same after a change of formatting only, and differs after a change of one word.
3. `parseCsv(toCsv(rows))` returns `rows` for cells with commas, quotes and line breaks.
4. `normValue`: "thirty-four" gives 34, "three weeks" gives 21 days, `gray` gives `grey` with the seed spellings.
5. Names: an alias resolves, an alias on two entities gives `null`, a rename keeps the id, "Brother Anselm" joins "Brother Anselm Okoro".
6. Pattern facts: a level in a box line, an age, an eye colour with a safe pronoun, no fact when two characters come before the pronoun.
7. One test per rule R1 to R6 that breaks it, and one that does not (a level that rises, a `becomes` between two states, a `before` fact after a death, a claim, a lie, a plan).
8. A key with `single` false, and an unknown key, break no rule.
9. A stale fact leaves the rules and appears in `recheck` with a related fact of another chapter.
10. A reordered `order` flips an R2 result with no other change.
11. A decision hides a conflict, a new value brings it back, `reopen` brings it back.
12. Coverage: each of the five states.
13. `packet`: the partner of a planted pair is in `related`, `dropped` counts facts past `cap`, a removed fact pulls in its dependant, `hash` is stable across runs.
14. `mergeFound` joins two passes and counts `passes`.
15. `reread`: a fact that the new read missed but whose quote is still there is kept. A cut quote gives `removed`. A pending orphan's removed fact survives a second reread. A fact stated again leaves `removed`.
16. A character in two places in two chapters gives no rule conflict. Four chapters with one value and one chapter with another give one R1 conflict with `also`.
17. A rule conflict that the AI saw and did not report is `possible`.
18. `writerPacket`: a new world rule pulls in a fact of an unchanged chapter that shares its topic.

**Done check.** `node --test scripts/bible-core.test.js` passes, and `node -e "const b=require('./bible.js'); console.log(b.VERSION, Object.keys(b).length)"` prints `1` and the member count.

---

## Unit B: disk access

**Goal.** Three operations on `book-…/bible/`, on the desktop and in Pocket, with the same behaviour.

**Provides.**

```js
window.neo.bibleList(bookId)                       // -> Promise<[{ name, stamp }]>
window.neo.bibleRead(bookId, name)                 // -> Promise<string | null>
window.neo.bibleWrite(bookId, name, text, expected)   // -> Promise<true | { kept: '<name>.bak' }>
```

- `name` is `<file>` or `found/<file>` or `checks/<file>`. Each part passes `libName()`.
- `bibleList` returns every `.csv` and `.json` file in `bible/`, `bible/found/` and `bible/checks/`. `stamp` is `mtimeMs + ':' + size`, as `chapter:stamps` gives. A missing folder gives `[]`. It reads no file content.
- `bibleRead` accepts a name that matches `/^((found|checks)\/)?[\w-]+\.(csv|json)$/`. A missing file gives `null`. A file still in iCloud waits with `afterLocal` and then throws `cloudError`, as `snapshot:read` does.
- `bibleWrite` accepts only a name that matches `/^(entities|facts|rules|keys|times|questions)\.csv$|^decisions-[a-z0-9]{4,12}\.csv$|^ask-[a-z0-9]{4,12}\.json$/`. Any other name throws. It creates `bible/` when needed. It refuses to write over an iCloud placeholder, as `aux:write` does. When `expected` is a string and the disk text differs from `expected` and from `text`, it keeps the disk text with `keepAuxBackup` and returns `{ kept }`. It writes with `writeFileDurable`.
- IPC names: `bible:list`, `bible:read`, `bible:write`.
- Pocket's bridge gives the same three with `listDir`, `fetchCloud`, `readText`, `writeText` and its own `keepAuxBackup`.

**Consumes.** Existing helpers in `main.js`: `bookDir`, `libName`, `writeFileDurable`, `afterLocal`, `isCloudOnly`, `requestDownload`, `cloudError`, `keepAuxBackup`, `readAuxFile`.

**Tests.**

- `scripts/bible-files.test.js`: load the handlers as `scripts/filesystem.test.js` loads `main.js`. Cases: list of an empty book, write then read, a refused name (`found/x.json`, `status.json`, `../x.csv`, `a/b/c.csv`), a write with a stale `expected` keeps a `.bak` and returns `{ kept }`, a second identical write adds no second `.bak`.
- `scripts/preload-args.test.js`: add a case that `bibleWrite` forwards all four arguments.
- Pocket: add the three methods to the stand-in checks that `scripts/pocket-page.test.js` style tests use, in `scripts/bible-files.test.js`, by loading `pocket-bridge.js` with the same stand-in for Capacitor's Filesystem that `scripts/pocket.e2e.js` uses.

**Done check.** `node --test scripts/bible-files.test.js scripts/preload-args.test.js` passes.

---

## Unit C: the fixture book

**Goal.** One invented book that every other unit tests against, with a gold list of planted contradictions and controls.

**Provides.** `scripts/fixtures/bible/`:

```
book.json                 { id, title, chapterOrder: [...], chapterKinds: {} }  with 12 or more story chapters
chapters/<id>.html        NEO chapter HTML: <p> paragraphs, some <p class="litrpg"> box lines, one <p class="ghost" …> paragraph
gold.json                 the planted items, format below
bible/entities.csv        6 or more writer rows
bible/rules.csv           2 writer rules
bible/found/<id>.json     a canned found file per chapter, in the format of design section 4.4, with rev = NeoBible.rev(chapter html)
expected-conflicts.json   the exact conflicts the fixed layer must give from the canned files: [{ level, kind, aChapter, bChapter, key }]
README.md                 how the book was made and how to change it
```

`gold.json`:

```json
{ "planted": [{ "id": "P1", "kind": "value", "a": { "chapter": "<id>", "quote": "<words in the chapter>" },
                "b": { "chapter": "<id>", "quote": "<words>" }, "rules": true }],
  "controls": [{ "id": "C1", "why": "a lie the text marks", "chapter": "<id>", "quote": "<words>" }] }
```

- At least 16 planted items: two or more for each of value, number (a drop), state, death, world rule, time or duration, place, who. `rules: true` marks an item that the fixed layer must catch with the canned found files.
- At least 12 controls: a marked lie, a level that rises, a flashback of a dead character, a figure of speech, an injury that heals, an alias, an object that returns, a plan, a claim that the story later confirms, a chapter with a `times.csv` entry, a rename, a near name that is a real second name.
- Chapters of 400 to 900 words. Plain prose. Every name is invented for this fixture.
- Every `quote` in `gold.json` and in the canned found files must pass `hasQuote`. A small script in the README checks this. Give its command.

**Consumes.** The file formats in design section 4. Unit A's `NeoBible.rev` for the canned revs. If A is not done, compute the revs last.

**Tests.** None of its own. Unit A's follow-up test in wave 2 (below) reads it.

**Done check.** `node -e` script from the README prints `quotes ok` for every quote, and `gold.json` parses with 16 or more planted and 12 or more controls.

**Follow-up, by the agent of unit A, when C is done:** add one test to `scripts/bible-core.test.js` that builds the model from the fixture and asserts that the conflicts equal `expected-conflicts.json` exactly, and that every planted item with `rules: true` is there.

---

## Unit D: the AI script

**Goal.** The PC script of design section 9. It reads changed chapters into found files, judges packets into check files, and reports its state. It never writes a chapter or a writer file.

**Files.**

```
scripts/bible-ai/watch.js      entry: watch | once | audit | status | stop | eval
scripts/bible-ai/claude.js     the CLI call
scripts/bible-ai/prompts.js    PROMPT_VERSION, the two system prompts, the two JSON schemas, the user-message builders
scripts/bible-ai/library.js    reads a library folder: books with bible/, book.json, chapter stamps, safe chapter read, bible files
scripts/bible-ai/eval.js       the measure of design section 12
scripts/bible-ai/start.cmd     starts watch with the config's library
scripts/bible-ai/README.md     start, stop, settings, the Startup shortcut, what the script can and cannot write
scripts/bible-ai.test.js
package.json                   scripts: bible:watch, bible:once, bible:audit, bible:status, bible:stop, bible:eval, bible:import
```

**Provides** (internal, but exact so tests can replace the CLI):

```js
// claude.js
runClaude({ system, prompt, schema, model, maxBudgetUsd, cwd, timeoutMs = 300000, bin = 'claude' })
  // -> Promise<{ output, costUsd, ms }>; rejects with err.kind = 'rate'|'schema'|'timeout'|'other'
  // args: -p --model <model> --tools "" --strict-mcp-config --safe-mode --disable-slash-commands
  //       --no-session-persistence --permission-prompts none --output-format json
  //       --max-budget-usd <n> --system-prompt <system> --json-schema <JSON>
  // prompt on stdin. output = parsed stdout .structured_output. cwd = a new empty temp folder.

// watch.js
readChapter({ lib, bookId, chapterId, model, passes, run = runClaude })   // -> found object, not yet written
judgeChapter({ lib, bookId, chapterId, model, maxPackets = 3, run = runClaude })   // -> checks object
tick({ lib, config, now, run })     // one poll: finds ready chapters, does the work, writes files. Returns what it did.
```

- Every step is as design sections 9.2 to 9.7 say. `tick` takes `now` as an argument so tests control time.
- The script calls `NeoBible.reread` before it writes a found file, and passes still-open orphan findings on to the new check file (section 17.2).
- It judges changed writer rows into `checks/_writer.json` (section 17.3).
- It builds the packet with `NeoBible.packet` and sends `packet.text`. A `need` answer gets one more call with the paragraphs appended under `PASSAGES`.
- It writes only `bible/found/<id>.json`, `bible/checks/<id>.json` and `bible/status.json`, each through `<name>.tmp` and a rename. One function does all writes and throws on any other path.
- `audit` follows design section 8.4.
- `eval` takes `--fixture` (default `scripts/fixtures/bible`) or `--chapters <folder of .txt or .md files>` with `--gold <file>`, and `--runs` (default 3). It works in a temp copy. It prints the values of design section 12.2 and writes a JSON report to `%LOCALAPPDATA%\neo-bible\eval\`.

**Consumes.** `NeoBible` from `require('../../bible.js')`: `plain`, `norm`, `rev`, `hasQuote`, `parseCsv`, `build`, `packet`, `writerPacket`, `reread`, `mergeFound`, `SEED_KEYS`. The file formats of design section 4. The fixture of unit C.

**Tests** (`scripts/bible-ai.test.js`, with `run` replaced by a function that returns canned output, no test calls the real CLI):

1. `runClaude` builds exactly the argument list above (replace `bin` with a small Node script that prints its arguments as the JSON result).
2. A quote that is not in the chapter is dropped and counted in `rejected`.
3. A finding with an id that is not in the packet is dropped.
4. `tick` skips a chapter whose stamp changed less than `quietMinutes` ago, and one with a `.tmp` beside it. An `ask-*.json` that names the chapter skips the wait.
5. A second `tick` with no change makes no call and writes no file.
6. A crash between the two passes (the second `run` throws) writes no found file. The next `tick` does the work.
7. Three failures mark the chapter `failed` in `status.json`. A new rev clears it.
8. `err.kind = 'rate'` pauses the queue for one hour.
9. `maxCallsPerDay` stops the queue.
10. A re-read chapter with a cut sentence gives `removed`, and the packet text has the removed fact.
11. A chapter that left `chapterOrder` gets one orphan judgment and no new found file.
15. An open orphan finding survives a second, unrelated edit of its chapter.
16. A new row in `rules.csv` causes one judgment into `checks/_writer.json`, and no chapter is read again.
12. The write function refuses `chapters/x.html` and `bible/entities.csv`.
13. A chapter read that times out is tried again, and the other chapters are still read.
14. The chapter tag token differs between two calls, and a chapter that holds the closing tag text cannot end the block.

**Done check.** `node --test scripts/bible-ai.test.js` passes. Then one real call: `npm run bible:once -- --library <a temp copy of the fixture as a library>` writes a found file and a check file for each chapter, and `npm run bible:status -- --library <same>` prints no failure.

---

## Unit E: the screens

**Goal.** The story bible in the Notes tab and the side block, on the desktop and in Pocket, as design sections 2 and 10 say.

**Provides.** In `app/bible.js`, under a banner `/*  STORY BIBLE  */`:

```js
bibleOn()                 // featureOn('bible') || the open book has a bible file
bibleLoad(force)          // -> Promise<model>. bibleList, read changed files only, NeoBible.build with a kept cache.
bibleNavRows(list)        // adds the Story Bible block to the notes left pane (called from renderNotesNav)
bibleIsPage(page)         // true for 'bible:conflicts', 'bible:kind:<kind>', 'bible:card:<id>', 'bible:rules', 'bible:questions'
renderBiblePage(page)     // draws the page into #bible-view and the right pane
bibleSideBlock()          // draws "In this chapter" under #side-cards; called when the caret's chapter changes
bibleCheckNow()           // Check Continuity: flush saves, write ask-<device>.json, bibleLoad(true), open the Conflicts page
bibleDecide(conflict, verdict, reasonKind, reason)   // adds a row to decisions-<device>.csv
bibleGoTo(side)           // opens the chapter and selects the quote
```

Changes in existing files, each as small as it can be:

- `app/core.js`: one `FEATURES` entry: `{ key: 'bible', label: tk('Story bible'), desc: tk('Characters, places and rules in the Notes tab, with a check for contradictions between chapters.'), pocket: true }`.
- `app/nav.js`: `renderNotesNav` calls `bibleNavRows(list)` first when `bibleOn()`. `notesPageOk` accepts a bible page. `renderNotesSide` adds **Links on this page**.
- `app/tabs.js`: in `switchTab`, a bible page shows `#bible-view` and hides `#aux-editor`. No aux file is read or written for it.
- `app/cards.js`: the side pane code calls `bibleSideBlock()` when the chapter under the caret changes. It does not call it on input.
- `app/menu.js` and `main.js` `buildMenu`: an item **Check Continuity** with `feature: 'bible'` that sends `{ type: 'bible-check' }`.
- `index.html` and `pocket/www/index.html`: `<script src="bible.js">` before `app/core.js`, `<script src="app/bible.js">` after `app/saving.js`, and `<div id="bible-view" hidden>` inside `#aux-paper`.
- `scripts/app-files.js`: `bible` after `saving`. `scripts/pocket-www.js`: copy `bible.js`.

Behaviour rules:

- Nothing in this unit runs on an `input` event in a chapter.
- All text from found files, check files and CSV files goes on the page with `textContent`.
- The device id is `localStorage['neo.bibleDevice']`, six random characters of `a-z0-9`, made once.
- A writer file is written at once after an edit, with the text last read as `expected`. On `{ kept }`, show a toast that names the `.bak` file.
- A card rename adds the old name to `aliases`.
- A deleted card or fact is not removed from the file at once: the row moves to Darlings as text first, with a toast that says so.
- The coverage line is always drawn. The "No conflicts" text follows design section 2.2.
- Controls stay hidden until hover or keyboard focus, as elsewhere in NEO.
- Link underlines use the CSS Highlight API. Nothing is saved into notes HTML.

**Consumes.** `NeoBible` (unit A). `window.neo.bibleList`, `bibleRead`, `bibleWrite` (unit B). The fixture (unit C). Existing window functions: `featureOn`, `renderNotesNav`, `openNotesPage`, `switchTab`, `flushAllSaves`, `toast`, `popMenu`, `chapterHTML`, `book`, `isStory`, `notesLabel`, `goToChapterTop`, `darlings`.

**Tests.**

- `scripts/features.test.js`: the new feature is in the list, and the menu item follows it.
- `scripts/bible.e2e.js` (a real NEO on a throwaway library that holds a copy of the fixture):
  1. With the feature off and no bible folder, the Notes tab shows no Story Bible block.
  2. With the fixture's bible folder, the block shows with the feature off.
  3. The Conflicts page lists the conflicts of `expected-conflicts.json` and a coverage line that names the unread chapters.
  4. Typing in a chapter changes nothing in the side block or the page. Moving the caret to another chapter updates the side block.
  5. Change an eye colour in one chapter, leave it, pick Check Continuity: a Certain conflict appears, and `ask-<device>.json` exists.
  6. **Not a conflict** hides the card, writes one row to `decisions-<device>.csv`, and the card stays hidden after a reload.
  7. Cut a sentence that a canned fact quotes: the fact appears in **To recheck** with a related fact of another chapter.
  8. Rename a card: the old name is an alias, and the facts stay on the card.
  9. **Go to** opens the chapter with the quote selected.
  10. A found file that holds `<img onerror>` text in a value shows as text.
- `npm run test:pocket` still passes, and Pocket's page loads `bible.js`.

**Done check.** `npm test`, `electron scripts/bible.e2e.js`, `npm run test:pocket`, `npm run lint` and `node scripts/i18n.js check fr` all pass. Add a **Story bible** section to `AGENTS.md` and an entry to `whats-new.json`.

---

## Unit F: the import

**Goal.** `node scripts/bible-import.js --from "<Novel Studio story folder>" --book "<NEO book folder>" [--map map.json] [--merge]` writes the writer files of design section 11.

**Provides.** The command, and `importBible({ from, book, map, merge })` that returns `{ files: { '<name>': '<csv text>' }, report: { entities, facts, questions, quotesMissing, skipped: [] } }` without a write, for tests. The command writes each file through `.tmp` and a rename, and prints the report.

**Consumes.** `NeoBible.parseCsv`, `toCsv`, `plain`, `hasQuote`, `slug`. The Novel Studio table columns, which are in `novel-studio/packages/novel_core/lib/src/schema.dart` (read it, do not copy its fixture).

**Tests** (`scripts/bible-import.test.js`, on an invented source in `scripts/fixtures/bible-import/`):

1. Each source table lands in the file that design section 11 names.
2. Chapters map by sequence. `--map` overrides.
3. A quote that the NEO chapter lacks still imports, and `quotesMissing` counts it.
4. A second run without `--merge` refuses. With `--merge` it adds only new ids.
5. A cell with a comma and a line break survives.

**Done check.** `node --test scripts/bible-import.test.js` passes.

---

## Unit G: measure

**Goal.** Numbers for design section 12.2, before the owner trusts the tool.

**Steps.**

1. Run `npm run bible:eval`. Record planted caught, false alarms, quotes rejected, single-pass facts, calls, and the rank of each gold partner in retrieval.
2. If a target is missed, change only `scripts/bible-ai/prompts.js` (and raise `PROMPT_VERSION`), then run again. Report each change and its effect. Stop after three rounds.
3. Run the real-flag eval on the owner's manuscript folder, local only. Write the gold file under `%LOCALAPPDATA%\neo-bible\eval\` from the flags that are contradictions between passages. Put no real text in the repository, the commit message or the report to the owner's public channels.
4. With the owner present, point `bible:once` at a copy of one real book inside the iCloud folder and confirm that an online-only chapter is read or skipped without a hang.

**Done check.** A short report to the owner: the table of step 1 for the fixture, the same table for the real flags, and a yes or no on each target.

---

## What each wave proves

- After wave 1: the fixed layer gives the exact expected conflicts from files on disk, with no screen and no AI.
- After wave 2: the writer sees conflicts in NEO on both devices, and the script fills found and check files on the PC.
- After wave 3: the catch rate and the false alarms are known on invented and real chapters.
