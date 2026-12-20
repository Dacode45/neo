'use strict';

// The editor's review files (review:* in main.js, and the same three in Pocket's
// bridge) against a temporary library. The cases under `devices` run on each, so
// the desktop and the iPad can't drift apart.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { fileURLToPath, pathToFileURL } = require('node:url');
const { createRequire } = require('node:module');
const { describe, test } = require('node:test');

const root = path.join(__dirname, '..');
const localRequire = createRequire(path.join(root, 'main.js'));
const BOOK = 'book-salt-roads';
const copy = (v) => (v === undefined ? v : JSON.parse(JSON.stringify(v))); // out of the vm's realm

function tempLibrary(t) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'neo-review-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const lib = path.join(tmp, 'NEO Library');
  fs.mkdirSync(path.join(lib, BOOK), { recursive: true });
  return lib;
}

// main.js as scripts/filesystem.test.js loads it. `cloud` is the set of files
// iCloud has taken off this computer; `arrivals` what it brings when asked.
function desktop(lib) {
  const handlers = new Map();
  const electron = {
    app: {
      commandLine: { appendSwitch() {} },
      getPath: () => os.tmpdir(),
      getLocale: () => 'en',
      requestSingleInstanceLock: () => true,
      whenReady: () => ({ then() {} }),
      on() {}
    },
    ipcMain: { on() {}, handle: (name, fn) => handlers.set(name, fn) },
    BrowserWindow: { getFocusedWindow: () => null, getAllWindows: () => [] },
    Menu: { buildFromTemplate: (items) => items, setApplicationMenu() {} },
    dialog: {},
    utilityProcess: { fork: () => ({ on() {}, postMessage() {} }) },
    screen: {}
  };
  const cloud = new Set();
  const arrivals = new Map();
  const context = vm.createContext({
    require: (name) => name === 'electron' ? electron : localRequire(name),
    __dirname: root,
    process: { platform: process.platform, on() {} },
    console,
    setTimeout,
    libraryRoot: lib,
    cloud,
    arrivals
  });
  vm.runInContext(fs.readFileSync(path.join(root, 'main.js'), 'utf8'), context, { filename: path.join(root, 'main.js') });
  vm.runInContext(`
    LIBRARY_DIR = libraryRoot;
    CLOUD_WAIT = 400;
    cloudOnlyAmong = (files) => new Set(files.filter((f) => cloud.has(f)));
    requestDownload = (files) => {
      for (const f of files) if (arrivals.has(f)) { fs.writeFileSync(f, arrivals.get(f)); cloud.delete(f); }
    };
  `, context);
  const call = async (name, ...args) => copy(await handlers.get(name)(null, ...args));
  return {
    cloud,
    arrivals,
    list: () => call('review:list', BOOK),
    read: (name) => call('review:read', BOOK, name),
    write: (name, ...rest) => call('review:write', BOOK, name, ...rest)
  };
}

// Pocket's bridge over the stand-in for Capacitor's Filesystem that
// scripts/pocket.e2e.js uses: as on Android, or as on an iPad (file:// URLs,
// an iCloud folder, `fetch` to bring files down)
function pocket(lib, { ios = false, fetch = () => {} } = {}) {
  const real = (o) => (o.directory ? path.join(path.dirname(lib), o.path) : fileURLToPath(o.path));
  const gone = () => new Error('File does not exist');
  const need = (o) => { const f = real(o); if (!fs.existsSync(f)) throw gone(); return f; };
  const info = (f) => { const s = fs.statSync(f); return { name: path.basename(f), type: s.isDirectory() ? 'directory' : 'file', size: s.size, mtime: s.mtimeMs }; };
  const Filesystem = {
    async readdir(o) { const d = need(o); return { files: fs.readdirSync(d).map((n) => info(path.join(d, n))) }; },
    async mkdir(o) { fs.mkdirSync(real(o), { recursive: !!o.recursive }); },
    async readFile(o) { return { data: fs.readFileSync(need(o), 'utf8') }; },
    async writeFile(o) { const f = real(o); if (o.recursive) fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, o.data); },
    async deleteFile(o) { fs.rmSync(need(o)); },
    async rename(o) { fs.renameSync(need({ path: o.from, directory: o.directory }), real({ path: o.to, directory: o.toDirectory })); },
    async stat(o) { return info(need(o)); }
  };
  const LibraryHome = {
    locate: async () => ({ path: pathToFileURL(lib).href, cloud: true }),
    fetch: async (o) => { if (o.path) fetch(fileURLToPath(o.path)); return { ready: true }; }
  };
  const window = {
    addEventListener() {},
    Capacitor: { getPlatform: () => (ios ? 'ios' : 'android'), Plugins: { Filesystem }, registerPlugin: () => LibraryHome }
  };
  const document = { addEventListener() {}, getElementById: () => null, createElement: () => ({ style: {}, addEventListener() {} }), body: { appendChild() {} }, documentElement: { style: {} } };
  vm.runInNewContext(fs.readFileSync(path.join(root, 'pocket', 'www', 'pocket-bridge.js'), 'utf8'), {
    window, document, navigator: { language: 'en-US' }, console, setTimeout, clearTimeout, localStorage: { getItem: () => null, setItem() {} }
  });
  return {
    list: async () => copy(await window.neo.reviewList(BOOK)),
    read: async (name) => copy(await window.neo.reviewRead(BOOK, name)),
    write: async (name, ...rest) => copy(await window.neo.reviewWrite(BOOK, name, ...rest))
  };
}

const put = (lib, name, text) => {
  const file = path.join(lib, BOOK, 'review', name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
  return file;
};

const devices = {
  desktop,
  'Pocket on Android': (lib) => pocket(lib),
  'Pocket on an iPad': (lib) => pocket(lib, { ios: true })
};

for (const [device, open] of Object.entries(devices)) {
  describe(`review files, ${device}`, () => {
    test('a book with no review lists nothing, and a missing file reads as null', async (t) => {
      const neo = open(tempLibrary(t));
      assert.deepEqual(await neo.list(), []);
      assert.equal(await neo.read('habits.csv'), null);
      assert.equal(await neo.read('read/ch-1.json'), null);
    });

    test('a write makes the folder, reads back whole, and leaves no .tmp', async (t) => {
      const lib = tempLibrary(t);
      const neo = open(lib);
      const text = 'id,name\nmaren,"Maren, ""the Gull""\nVöss"\n';
      assert.equal(await neo.write('habits.csv', text, null), true);
      assert.equal(await neo.read('habits.csv'), text);
      assert.deepEqual(fs.readdirSync(path.join(lib, BOOK, 'review')), ['habits.csv']);
    });

    test('the list names the csv, json and md files of the four folders, with their stamps', async (t) => {
      const lib = tempLibrary(t);
      const neo = open(lib);
      const names = ['brief.md', 'habits.csv', 'status.json', 'read/ch-1.json', 'proof/ch-1.json', 'past/ch-1-a1b2.json'];
      const want = {};
      for (const n of names) {
        const st = fs.statSync(put(lib, n, 'x' + n));
        want[n] = st.mtimeMs + ':' + st.size;
      }
      for (const n of ['habits.csv.bak', 'brief.md.bak', 'read/ch-2.json.tmp', 'status.json.tmp', 'notes.txt', 'other/x.json']) put(lib, n, 'no');
      const got = await neo.list();
      assert.equal(got.length, names.length);
      assert.deepEqual(Object.fromEntries(got.map((f) => [f.name, f.stamp])), want);
    });

    test("the script's files can be read and never written", async (t) => {
      const lib = tempLibrary(t);
      const neo = open(lib);
      for (const n of ['read/x.json', 'proof/x.json', 'past/x.json', 'status.json']) {
        const file = put(lib, n, '{"v":1}');
        assert.equal(await neo.read(n), '{"v":1}');
        await assert.rejects(neo.write(n, '{}', '{"v":1}'), n);
        assert.equal(fs.readFileSync(file, 'utf8'), '{"v":1}');
      }
    });

    test('every name the app owns is accepted, any other is refused and writes nothing', async (t) => {
      const lib = tempLibrary(t);
      const neo = open(lib);
      const own = ['brief.md', 'habits.csv', 'marks-a1b2c3.csv', 'ask-a1b2c3.json'];
      for (const n of own) assert.equal(await neo.write(n, 'x', null), true, n);
      for (const n of ['../brief.md', 'a/b/c.csv', 'read/../habits.csv', 'read\\x.json', 'read/habits.csv', 'past/brief.md', '/habits.csv', 'habits.csv\n', 'Habits.csv', 'habits.csv.bak', 'facts.csv', 'notes.md', 'marks-.csv', 'ask-A1B2C3.json', '', null, ['habits.csv']]) {
        await assert.rejects(neo.write(n, 'x', null), JSON.stringify(n));
      }
      for (const n of ['../brief.md', '../book.json', 'found/x.json', 'a/b/c.csv', 'read/../habits.csv', 'read\\x.json', 'chapters/x.json', 'habits.csv.bak', null, ['habits.csv']]) {
        await assert.rejects(neo.read(n), JSON.stringify(n));
      }
      assert.deepEqual(fs.readdirSync(path.join(lib, BOOK, 'review')).sort(), own.sort());
      assert.deepEqual(fs.readdirSync(path.join(lib, BOOK)), ['review']);
    });

    test("a stale write keeps the other device's rows as a .bak, once", async (t) => {
      const lib = tempLibrary(t);
      const neo = open(lib);
      await neo.write('habits.csv', 'base', null);
      const file = put(lib, 'habits.csv', 'theirs');
      assert.deepEqual(await neo.write('habits.csv', 'mine', 'base'), { kept: 'habits.csv.bak' });
      assert.equal(fs.readFileSync(file, 'utf8'), 'mine');
      assert.equal(fs.readFileSync(file + '.bak', 'utf8'), 'theirs');
      assert.equal(await neo.write('habits.csv', 'mine', 'base'), true, 'a retry');
      assert.equal(await neo.write('habits.csv', 'mine 2', 'mine'), true, 'a write from what is there');
      assert.equal(fs.existsSync(file + '.bak2'), false);
      put(lib, 'habits.csv', 'third');
      assert.deepEqual(await neo.write('habits.csv', 'mine 3', 'mine 2'), { kept: 'habits.csv.bak2' });
      assert.equal(fs.readFileSync(file + '.bak', 'utf8'), 'theirs', 'the first copy stays');
    });

    test('a file that arrived after the app read none is kept too, tags or not', async (t) => {
      const lib = tempLibrary(t);
      const neo = open(lib);
      const file = put(lib, 'brief.md', '<rule>');
      assert.deepEqual(await neo.write('brief.md', 'mine', null), { kept: 'brief.md.bak' });
      assert.equal(fs.readFileSync(file + '.bak', 'utf8'), '<rule>');
    });

    test('a write with no expected text compares nothing', async (t) => {
      const lib = tempLibrary(t);
      const neo = open(lib);
      await neo.write('ask-a1b2c3.json', '1');
      assert.equal(await neo.write('ask-a1b2c3.json', '2'), true);
      assert.deepEqual(fs.readdirSync(path.join(lib, BOOK, 'review')), ['ask-a1b2c3.json']);
    });

    test('two writes at once land in order, with no needless copy', async (t) => {
      const lib = tempLibrary(t);
      const neo = open(lib);
      await neo.write('habits.csv', '0', null);
      assert.deepEqual(await Promise.all([neo.write('habits.csv', '1', '0'), neo.write('habits.csv', '2', '1')]), [true, true]);
      assert.equal(await neo.read('habits.csv'), '2');
      assert.deepEqual(fs.readdirSync(path.join(lib, BOOK, 'review')), ['habits.csv']);
    });

    // ".habits.csv.icloud", as iOS and older macOS hold a file not here yet
    test('a file still in iCloud is listed, never reads as missing, and is never written over', async (t) => {
      const lib = tempLibrary(t);
      const neo = open(lib);
      const stub = put(lib, '.habits.csv.icloud', 'stub');
      assert.deepEqual((await neo.list()).map((f) => f.name), ['habits.csv']);
      await assert.rejects(neo.read('habits.csv'), (err) => err.code === 'ECLOUD');
      await assert.rejects(neo.write('habits.csv', 'mine', null), (err) => err.code === 'ECLOUD');
      await assert.rejects(neo.write('habits.csv', 'mine'), (err) => err.code === 'ECLOUD');
      assert.deepEqual(fs.readdirSync(path.dirname(stub)), ['.habits.csv.icloud']);
      // a refused write doesn't hold up the next one
      assert.equal(await neo.write('brief.md', 'x', null), true);
    });
  });
}

describe('review files in iCloud', () => {
  test('desktop: a placeholder is waited for, then read', async (t) => {
    const lib = tempLibrary(t);
    const neo = desktop(lib);
    const file = put(lib, 'read/ch-1.json', '\0\0');
    neo.cloud.add(file);
    neo.arrivals.set(file, '{"v":1}');
    assert.equal(await neo.read('read/ch-1.json'), '{"v":1}');
  });

  test('desktop: a placeholder that never comes is an error, and is not written over', async (t) => {
    const lib = tempLibrary(t);
    const neo = desktop(lib);
    const file = put(lib, 'habits.csv', '\0\0');
    neo.cloud.add(file);
    await assert.rejects(neo.read('habits.csv'), (err) => err.code === 'ECLOUD');
    await assert.rejects(neo.write('habits.csv', 'mine', 'base'), (err) => err.code === 'ECLOUD');
    assert.equal(fs.readFileSync(file, 'utf8'), '\0\0');
  });

  test('iPad: iCloud is asked first, and the file it brings is read and compared', async (t) => {
    const lib = tempLibrary(t);
    const stub = put(lib, '.habits.csv.icloud', 'stub');
    const neo = pocket(lib, {
      ios: true,
      fetch: (file) => {
        if (path.basename(file) !== 'habits.csv' || !fs.existsSync(stub)) return;
        fs.rmSync(stub);
        fs.writeFileSync(file, 'theirs');
      }
    });
    assert.deepEqual(await neo.write('habits.csv', 'mine', null), { kept: 'habits.csv.bak' });
    assert.equal(await neo.read('habits.csv'), 'mine');
  });

  test("Pocket: a swap cut short leaves the writer's words in the .tmp, and they are found", async (t) => {
    const lib = tempLibrary(t);
    const neo = pocket(lib);
    const file = path.join(lib, BOOK, 'review', 'habits.csv');
    put(lib, 'habits.csv.tmp', 'words');
    put(lib, 'read/ch-1.json.tmp', '{"v":'); // the script's, half written
    assert.deepEqual((await neo.list()).map((f) => f.name), ['habits.csv']);
    assert.equal(await neo.read('habits.csv'), 'words');
    assert.equal(await neo.read('read/ch-1.json'), null);
    assert.deepEqual(await neo.write('habits.csv', 'mine', 'older'), { kept: 'habits.csv.bak' });
    assert.equal(fs.readFileSync(file + '.bak', 'utf8'), 'words');
  });
});
