// Reusable tags live in the local profile. Session rows contain literal labels.
(function () {
  'use strict';
  const key = label => label.trim().normalize('NFKC').toLowerCase().normalize('NFC');
  const reserved = new Set(['9999', ...SPREADSHEET_COLUMNS.recording,
    ...SPREADSHEET_COLUMNS.languages, SPREADSHEET_COLUMNS.remarks].map(key));
  const general = ['Question', 'Response', 'Transition', 'Follow-up', 'Clarification', 'Encouragement'];
  // Teachstone: The CLASS System (K–3 age-level chart) and 2nd Edition Crosswalk (Pre-K–Third headings).
  // These are labels only. Chinese terms are drafts; the edition prefix is part of the saved label.
  const classStarters = {
    "class-2008-k3": [
      "正向課堂氛圍 — Positive Climate",
      "負向課堂氛圍 — Negative Climate",
      "教師敏感度 — Teacher Sensitivity",
      "重視學生觀點 — Regard for Student Perspectives (RSP)",
      "行為管理 — Behavior Management",
      "課堂運作效率 — Productivity",
      "教學活動形式 — Instructional Learning Formats",
      "概念發展 — Concept Development",
      "回饋品質 — Quality of Feedback",
      "語言示範 — Language Modeling",
    ].map(label => "CLASS 2008 K–3 譯名草稿：" + label),
    "class-2e-prek3": [
      "正向課堂氛圍 — Positive Climate",
      "負向課堂氛圍 — Negative Climate",
      "教育者敏感度 — Educator Sensitivity",
      "重視兒童觀點 — Regard for Child Perspectives",
      "行為管理 — Behavior Management",
      "課堂運作效率 — Productivity",
      "教學活動形式 — Instructional Learning Formats",
      "概念發展 — Concept Development",
      "回饋品質 — Quality of Feedback",
      "語言示範 — Language Modeling",
    ].map(label => "CLASS 2nd Edition Pre-K–3rd 譯名草稿：" + label),
  };
  const maxBytes = 65536;
  const invalidPack = 'Choose a version 1 tag pack with 1–256 tag names.';
  const duplicate = 'A tag with that name already exists. Choose it from the list.';
  const empty = () => ({tags: [], archived: [], packs: []});

  function sessionNameProblem(label) {
    if (typeof label !== 'string' || !key(label)) return 'Enter a tag name.';
    if (reserved.has(key(label))) return 'That name is reserved. Choose a different tag name.';
    if (/[,;"\u0000-\u001f\u007f-\u009f\u2028\u2029]/.test(label) || /^[=+@-]/.test(key(label))) {
      return 'For CSV export, avoid commas, semicolons, quotes and control characters, and don’t start with =, +, @ or -.';
    }
    return '';
  }

  function problem(label) {
    return sessionNameProblem(label) || (Array.from(label.trim()).length > 120 ? 'Use at most 120 characters per tag.' : '');
  }
  function valid(label, check) {
    const error = check(label);
    if (error) throw Error(error);
    return label.trim();
  }
  function parsePack(text) {
    if (new TextEncoder().encode(text).length > maxBytes) throw Error('Tag packs must be 64 KiB or smaller.');
    let pack;
    try { pack = JSON.parse(text); } catch { throw Error(invalidPack); }
    if (pack?.version !== 1 || !Array.isArray(pack.tags) || !pack.tags.length || pack.tags.length > 256) {
      throw Error(invalidPack);
    }
    return pack.tags.map(label => valid(label, problem));
  }
  function add(state, labels, pack) {
    if (pack && state.packs.includes(pack)) return;
    const known = new Set([...state.tags, ...state.archived].map(key));
    for (const label of labels.map(label => valid(label, problem))) {
      if (!known.has(key(label))) state.tags.push(label);
      known.add(key(label));
    }
    if (pack) state.packs.push(pack);
  }
  function position(list, label) {
    const index = list.indexOf(label);
    if (index < 0) throw Error('This tag has changed. Reopen Manage tags.');
    return index;
  }
  function rename(state, previous, next) {
    const label = valid(next, problem);
    const index = position(state.tags, previous);
    if ([...state.tags, ...state.archived].some(value => value !== previous && key(value) === key(label))) throw Error(duplicate);
    state.tags[index] = label;
  }
  function archive(state, label) {
    state.tags.splice(position(state.tags, label), 1);
    state.archived.push(label);
  }
  function restore(state, label) {
    state.archived.splice(position(state.archived, label), 1);
    state.tags.push(label);
  }
  function remove(state, label, archived) {
    // Remove only the chosen library entry; do not change starter pack history.
    const list = archived ? state.archived : state.tags;
    list.splice(position(list, label), 1);
  }
  function create(state, raw, {fromSession = false} = {}) {
    const label = valid(raw, fromSession ? sessionNameProblem : problem);
    if (state.archived.some(value => key(value) === key(label))) throw Error('Restore this tag from Archived tags.');
    if (state.tags.some(value => key(value) === key(label))) throw Error(duplicate);
    state.tags.push(label);
  }

  // All windows read and modify the same record within a single IndexedDB transaction.
  // Publish a new snapshot only on commit, including for multi-label imports.
  let connection;
  function open() {
    if (!connection) connection = new Promise((resolve, reject) => {
      const request = indexedDB.open('video-tagger-library', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('library');
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => { db.close(); connection = undefined; };
        resolve(db);
      };
    }).catch(error => { connection = undefined; throw error; });
    return connection;
  }

  async function transaction(change) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('library', change ? 'readwrite' : 'readonly');
      const store = tx.objectStore('library');
      const request = store.get('tags');
      let state, failure;
      request.onsuccess = () => {
        try {
          state = request.result === undefined ? empty() : request.result;
          if (![state.tags, state.archived, state.packs].every(Array.isArray) ||
              [...state.tags, ...state.archived].some(label => sessionNameProblem(label))) throw Error('The saved tag library is invalid.');
          if (change) { change(state); store.put(state, 'tags'); }
        } catch (error) { failure = error; tx.abort(); }
      };
      tx.oncomplete = () => resolve(state);
      tx.onabort = () => reject(failure || tx.error || Error('The tag library operation was interrupted.'));
    });
  }

  window.VideoTagger.tagging.library = {key, problem, sessionNameProblem, general, classStarters, empty, maxBytes, parsePack,
    add, create, rename, archive, restore, remove, transaction};
})();
