// Only filenames and explicitly granted browser handles belong in this origin's
// history. Never store session contents, recording paths, or native save paths.
function initRecentSessions(openRecent) {
  const toggle = document.getElementById('recent-toggle');
  const history = document.getElementById('recent-history');
  const list = document.getElementById('recent-list');
  const empty = document.getElementById('recent-empty');
  const count = document.getElementById('recent-count');
  const database = new Promise((resolve, reject) => {
    const request = indexedDB.open('video-tagger-recent-sessions', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('history');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

  async function historyRecord(update) {
    const db = await database;
    return new Promise((resolve, reject) => {
      const tx = db.transaction('history', update ? 'readwrite' : 'readonly');
      const store = tx.objectStore('history');
      const read = store.get('recent');
      let result, failure;
      read.onsuccess = () => {
        // Earlier profiles stored the eight rows directly.
        const stored = read.result;
        const record = Array.isArray(stored?.rows) ? stored : {revision:0, rows:Array.isArray(stored) ? stored : []};
        try {
          result = update ? update(record) : record;
          if (update && result) store.put(result, 'recent');
        } catch (error) {
          failure = error;
          tx.abort();
        }
      };
      tx.oncomplete = () => resolve(result);
      tx.onabort = () => reject(failure || tx.error);
    });
  }

  async function sameFile(row, entry) {
    if (!row.handle || !entry.handle) return !row.handle && !entry.handle && row.name === entry.name;
    try { return await row.handle.isSameEntry(entry.handle); }
    catch { return false; } // An inaccessible grant cannot establish identity.
  }
  async function remember(entry) {
    // Handle comparison yields outside IndexedDB. Retry if a different window
    // committed after our snapshot and before the conditional write.
    for (;;) {
      const {revision, rows} = await historyRecord();
      const matches = await Promise.all(rows.map(row => sameFile(row, entry)));
      const next = [entry, ...rows.filter((_, i) => !matches[i])].slice(0, 8);
      try {
        const saved = await historyRecord(current => current.revision === revision && {revision:revision + 1, rows:next});
        if (saved) return saved.rows;
      } catch (error) {
        if (!entry.handle || error.name !== 'DataCloneError') throw error;
        entry = {name:entry.name};
      }
    }
  }

  function render(rows) {
    list.replaceChildren();
    count.textContent = rows.length ? String(rows.length) : '';
    empty.hidden = rows.length > 0;
    ui.setText(empty, 'No recent sessions.');
    for (const row of rows) {
      const item = document.createElement('li');
      const name = document.createElement('bdi');
      name.textContent = row.name;
      const action = document.createElement('button');
      action.type = 'button';
      ui.setText(action, row.handle ? 'Resume' : 'Choose file…');
      ui.setAttr(action, 'aria-label', row.handle ? 'Resume {name}' : 'Choose {name}', {name: row.name});
      action.addEventListener('click', () => openRecent(row));
      item.append(name, action);
      list.append(item);
    }
  }
  function unavailable() {
    empty.hidden = false;
    ui.setText(empty, 'Recent sessions are unavailable. Choose a session file to resume.');
  }
  function refresh() {
    historyRecord().then(record => render(record.rows), unavailable);
  }
  toggle.addEventListener('click', () => {
    history.hidden = !history.hidden;
    toggle.setAttribute('aria-expanded', String(!history.hidden));
    if (!history.hidden) refresh();
  });
  refresh();

  return async function rememberSession(destination, handle) {
    const name = destination.split(/[\\/]/).pop();
    if (!name || /[\u0000-\u001f\u007f]/.test(name)) return;
    const entry = {name};
    if (handle?.kind === 'file' && handle.name === name) entry.handle = handle;
    try {
      render(await remember(entry));
    } catch {
      unavailable();
    }
  };
}
