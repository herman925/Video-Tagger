import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

const read = path => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const core = read('js/core/main.js');
const saveScript = read('js/tagging/save.js');
const expected = {
  videoSource: 'recording.mp4', vid: 'UNIT',
  tags: [{ start: 1.234, end: 5.678, label: 'Topic', languages: ['English'], remarks: '試 notes' }],
};

function workbench({ showSaveFilePicker, saveSession, rejectDownload } = {}) {
  const window = Object.assign(new EventTarget(), {
    _timelineTags: structuredClone(expected.tags),
    currentVideoSource: expected.videoSource, currentVID: ' UNIT ', LANGUAGE_OPTIONS: ['English'],
    showSaveFilePicker,
  });
  if (saveSession) window.__TAURI__ = { core: { invoke(command, args) {
    assert.equal(command, 'save_session_json');
    return saveSession(args);
  } } };
  const statusText = { nodeType: 3, data: '' };
  const status = { firstChild: statusText, childNodes: [statusText], get textContent() { return statusText.data; } };
  const handlers = {};
  const button = id => ({ addEventListener: (type, callback) => { handlers[id] = callback; } });
  const vidInput = { value: '' };
  const ids = { 'save-btn': button('save'), 'load-btn': button('load'), 'session-save-status': status, 'vid-input': vidInput };
  const downloads = [];
  let fileToLoad;
  const document = Object.assign(new EventTarget(), {
    documentElement: { lang: 'en' },
    getElementById: id => ids[id],
    createElement: tag => ({
      addEventListener(type, fn) { this[`on${type}`] = fn; },
      click() {
        if (tag === 'a') {
          if (rejectDownload) throw Error('Blocked');
          downloads.push(this.download);
        } else if (tag === 'input') {
          this.onchange({ target: { files: [fileToLoad] } });
        }
      },
      remove() {},
    }),
    body: { appendChild() {} },
  });
  const alerts = [];
  const context = vm.createContext({ window, document, URL, Blob, setTimeout, Node: { TEXT_NODE: 3 }, alert: msg => alerts.push(msg),
    FileReader: class { readAsText(file) { this.onload({ target: { result: file } }); } },
  });
  vm.runInContext(`${read('js/core/namespace.js')}\n${read('js/core/messages.js')}\n${read('js/core/i18n.js')}\n${core}\n${saveScript}\ninitSaveLoad();`, context);
  window.markDirty();
  return { window, status, downloads, alerts, save: handlers.save,
    load(text) { fileToLoad = text; handlers.load(); },
    dirty() {
      const event = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    },
  };
}

function deferred() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
}

test('a browser-managed download reports only a request and leaves tags unsaved', async () => {
  const app = workbench();
  await app.save();
  assert.equal(app.downloads.length, 1);
  assert.match(app.downloads[0], /^\d{8}_UNIT\.json$/);
  assert.ok(app.status.textContent.includes(app.downloads[0]));
  assert.match(app.status.textContent, /Downloads/i);
  assert.doesNotMatch(app.status.textContent, /\bsaved\b/i);
  assert.equal(app.dirty(), true);
});

test('a thrown browser download request leaves tags unsaved and reports failure', async () => {
  const app = workbench({ rejectDownload: true });
  await app.save();
  assert.equal(app.dirty(), true);
  assert.match(app.status.textContent, /could not/i);
});

test('a picker save confirms only after closing the writable and its JSON can reopen', async () => {
  let text;
  const closing = deferred();
  const attemptedClose = deferred();
  const app = workbench({ showSaveFilePicker: async () => ({ name: 'renamed.json', async createWritable() {
    return { async write(data) { text = data; }, async close() { attemptedClose.resolve(); await closing.promise; } };
  } }) });
  const saving = app.save();
  assert.deepEqual(app.downloads, []);
  await attemptedClose.promise;
  assert.equal(app.dirty(), true);
  assert.doesNotMatch(app.status.textContent, /\bsaved\b/i);
  closing.resolve();
  await saving;
  assert.equal(app.dirty(), false);
  assert.match(app.status.textContent, /saved.*renamed\.json/i);
  assert.deepEqual(JSON.parse(text), expected);
  const fresh = workbench();
  fresh.load(text);
  assert.deepEqual(JSON.parse(JSON.stringify(fresh.window._timelineTags)), expected.tags);
  assert.equal(fresh.window.currentVID, 'UNIT');
  assert.equal(fresh.window.currentVideoSource, 'recording.mp4');
  assert.equal(fresh.dirty(), false);
});

for (const [name, picker, feedback] of [
  ['cancellation', async () => { throw Object.assign(Error('Dismissed'), { name: 'AbortError' }); }, /canceled/i],
  ['picker rejection', async () => { throw Object.assign(Error('Rejected'), { name: 'SecurityError' }); }, /could not/i],
  ['write failure', async () => ({ async createWritable() { return { async write() { throw Error('Disk full'); }, async abort() {} }; } }), /could not/i],
  ['close failure', async () => ({ async createWritable() { return { async write() {}, async close() { throw Error('Disk full'); }, async abort() {} }; } }), /could not/i],
]) {
  test(`a save picker ${name} does not fall back or clear unsaved changes`, async () => {
    const app = workbench({ showSaveFilePicker: picker });
    await app.save();
    assert.equal(app.dirty(), true);
    assert.deepEqual(app.downloads, []);
    assert.match(app.status.textContent, feedback);
  });
}

test('an in-flight save does not mark a subsequent edit as saved', async () => {
  const closing = deferred();
  const app = workbench({ showSaveFilePicker: async () => ({ name: 'snapshot.json', async createWritable() {
    return { async write() {}, close: () => closing.promise };
  } }) });
  const saving = app.save();
  assert.deepEqual(app.downloads, []);
  app.window._timelineTags[0].remarks = 'newer edit';
  app.window.markDirty();
  closing.resolve();
  await saving;
  assert.equal(app.dirty(), true);
  assert.match(app.status.textContent, /snapshot\.json.*newer.*unsaved/i);
});

test('an in-flight save cannot change the state or feedback of a subsequently loaded session', async () => {
  const closing = deferred();
  const app = workbench({ showSaveFilePicker: async () => ({ name: 'snapshot.json', async createWritable() {
    return { async write() {}, close: () => closing.promise };
  } }) });
  const saving = app.save();
  assert.deepEqual(app.downloads, []);
  app.load(JSON.stringify({ videoSource: 'second.mp4', vid: 'SECOND', tags: [] }));
  app.window.markDirty();
  closing.resolve();
  await saving;
  assert.equal(app.window.currentVID, 'SECOND');
  assert.equal(app.dirty(), true);
  assert.equal(app.status.textContent, '');
});

for (const [name, write, feedback, dirty] of [
  ['completion', async ({ text }) => {
    assert.deepEqual(JSON.parse(text), expected);
    return 'D:\\Chosen Folder\\actual.json';
  }, /saved.*D:\\Chosen Folder\\actual\.json/i, false],
  ['no file selected', async () => null, /no file.*(selected|saved)/i, true],
  ['writer failure', async () => { throw 'Check free space'; }, /could not.*check free space/i, true],
]) {
  test(`Windows JSON save handles native ${name} without using the browser download`, async () => {
    const app = workbench({ saveSession: write });
    await app.save();
    assert.deepEqual(app.downloads, []);
    assert.equal(app.dirty(), dirty);
    assert.match(app.status.textContent, feedback);
  });
}
