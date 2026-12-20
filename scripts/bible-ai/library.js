'use strict';

// Reads a NEO library folder for the PC script, and writes the script's own
// files. It can't change a chapter or a file of the writer's: writeBible
// refuses every other path.

const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const B = require('../../bible.js');

const fsp = fs.promises;
const READ_MS = 20000; // as long as iCloud reasonably takes for a chapter
const AT_ONCE = 8;
const ID = /^[\w-]+$/; // a chapter id that can be a file name in bible/, as NEO's bible:read has it
const OWN = /^bible\/(?:(?:found|checks)\/[\w-]+\.json|status\.json)$/;
// what a book's front and back pages are called (CHAPTER_KINDS in app/core.js); all else is story
const PAGES = new Set(['copyright', 'dedication', 'epigraph', 'contents', 'part', 'acknowledgments', 'about']);

/* ---------------- reading ---------------- */

// A file that is only in iCloud makes its reader wait, perhaps for ever. So
// a child process reads it, and only the child waits.
function readInChild(file, ms = READ_MS) {
  return new Promise((resolve, reject) => {
    let timer = null;
    const child = execFile(process.execPath, ['-e', 'process.stdout.write(require("fs").readFileSync(process.argv[1]))', file], { encoding: 'utf8', maxBuffer: 1 << 28, windowsHide: true }, (err, text) => {
      clearTimeout(timer);
      if (err) reject(err); else resolve(text);
    });
    timer = setTimeout(() => {
      child.kill();
      reject(Object.assign(new Error(`${path.basename(file)} did not come in ${ms / 1000} seconds (is it still in iCloud?)`), { kind: 'away' }));
    }, ms);
  });
}
const io = { read: readInChild }; // the tests put a slow reader here

async function stat(file) {
  try { return await fsp.stat(file); } catch (err) { if (err.code === 'ENOENT') return null; throw err; }
}

const stampOf = (s) => s.mtimeMs + ':' + s.size;
const texts = new Map(); // a file -> its stamp and text, so an unchanged file is read once
// { text, mtime }; text is null when there is no such file
async function readText(file) {
  const s = await stat(file);
  if (!s) { texts.delete(file); return { text: null, mtime: 0 }; }
  const stamp = stampOf(s);
  let kept = texts.get(file);
  if (!kept || kept.stamp !== stamp) {
    kept = { stamp, text: s.size ? await io.read(file) : '' };
    texts.set(file, kept);
  }
  return { text: kept.text, mtime: s.mtimeMs };
}

async function eachOf(items, work) {
  const todo = [...items];
  const worker = async () => { while (todo.length) await work(todo.shift()); };
  await Promise.all(Array.from({ length: AT_ONCE }, worker));
}

const namesIn = async (dir) => { try { return await fsp.readdir(dir); } catch { return []; } };
const parse = (text) => { try { return JSON.parse(String(text).replace(/^\ufeff/, '')); } catch { return null; } };

// the books that use the story bible: a bible/ folder says so
async function listBooks(lib) {
  const out = [];
  for (const d of await fsp.readdir(lib, { withFileTypes: true })) {
    if (d.isDirectory() && d.name.startsWith('book-') && await stat(path.join(lib, d.name, 'bible'))) out.push(d.name);
  }
  return out;
}

const bookDir = (lib, bookId) => {
  if (!/^book-[^/\\]+$/.test(bookId)) throw new Error('not a book folder: ' + bookId);
  return path.join(lib, bookId);
};

// One book as it stands on disk. `input` is what NeoBible.build takes. A
// chapter that iCloud keeps back is marked `away` and the rest still reads;
// any other file that stays away throws (kind 'away'), because work done
// without it could overwrite what it says.
async function readBook(lib, bookId) {
  const dir = bookDir(lib, bookId);
  const metaFile = await readText(path.join(dir, 'book.json'));
  const meta = parse(metaFile.text);
  if (!meta || !Array.isArray(meta.chapterOrder)) throw new Error('book.json does not read');
  const kinds = meta.chapterKinds || {};
  const order = meta.chapterOrder.filter((id) => ID.test(id) && !PAGES.has(kinds[id]));
  const book = { id: bookId, dir, meta, metaTime: metaFile.mtime, order, chapters: {}, found: {}, checks: {}, status: null, asks: [], writerTime: 0 };
  const tables = { entities: [], facts: [], rules: [], keys: [], times: [], questions: [] };
  const decisions = [];

  const work = order.map((id) => async () => {
    const file = path.join(dir, 'chapters', id + '.html');
    const tmp = await stat(file + '.tmp');
    const ch = book.chapters[id] = { html: null, mtime: 0, away: false, tmpTime: tmp ? tmp.mtimeMs : 0 };
    try {
      const { text, mtime } = await readText(file);
      Object.assign(ch, { html: text, mtime });
    } catch (err) {
      if (err.kind !== 'away') throw err;
      ch.away = true;
    }
  });
  const bible = path.join(dir, 'bible');
  for (const name of await namesIn(bible)) {
    const base = name.replace(/\.(?:csv|json)$/, '');
    if (Object.hasOwn(tables, base) && name.endsWith('.csv')) {
      work.push(async () => {
        const { text, mtime } = await readText(path.join(bible, name));
        tables[base] = B.parseCsv(text);
        if (base === 'facts' || base === 'rules') book.writerTime = Math.max(book.writerTime, mtime);
      });
    } else if (/^decisions-.*\.csv$/.test(name)) work.push(async () => { decisions.push(...B.parseCsv((await readText(path.join(bible, name))).text)); });
    else if (/^ask-.*\.json$/.test(name)) work.push(async () => { book.asks.push(await readText(path.join(bible, name))); });
    else if (name === 'status.json') work.push(async () => { book.status = parse((await readText(path.join(bible, name))).text); });
  }
  for (const kind of ['found', 'checks']) {
    for (const name of await namesIn(path.join(bible, kind))) {
      const id = name.replace(/\.json$/, '');
      if (id !== name && ID.test(id)) work.push(async () => { const o = parse((await readText(path.join(bible, kind, name))).text); if (o) book[kind][id] = o; });
    }
  }
  await eachOf(work, (job) => job());
  const chapters = Object.fromEntries(order.map((id) => [id, book.chapters[id].html || '']));
  book.input = { order, chapters, ...tables, decisions, found: book.found, checks: book.checks, status: null };
  return book;
}

/* ---------------- writing ---------------- */

const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

// whole or not at all: beside the real name, onto the disk, then swapped in
async function writeWhole(file, text) {
  const tmp = file + '.tmp';
  const fh = await fsp.open(tmp, 'w');
  try { await fh.writeFile(text); await fh.sync(); } finally { await fh.close(); }
  for (let tries = 1; ; tries++) {
    try { await fsp.rename(tmp, file); break; } catch (err) {
      // a sync tool can hold the old file for a moment
      if (tries === 5 || !['EPERM', 'EACCES', 'EBUSY'].includes(err.code)) throw err;
      await sleep(200 * tries);
    }
  }
  const s = await fsp.stat(file);
  texts.set(file, { stamp: stampOf(s), text }); // no need to read back what it just wrote
}

// the one way to a file that this script may change; `name` is a path inside the book
function ownFile(lib, bookId, name) {
  if (!OWN.test(name)) throw new Error('the script may not write ' + name);
  return path.join(bookDir(lib, bookId), name);
}
async function writeBible(lib, bookId, name, object) {
  const file = ownFile(lib, bookId, name);
  await fsp.mkdir(path.dirname(file), { recursive: true });
  await writeWhole(file, JSON.stringify(object, null, 1) + '\n');
}
const removeBible = (lib, bookId, name) => fsp.rm(ownFile(lib, bookId, name), { force: true });

module.exports = { io, readInChild, readText, listBooks, readBook, writeWhole, writeBible, removeBible };
