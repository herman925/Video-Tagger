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

  // Read and replace the bounded list in the same transaction so a save and
  // an open from different windows cannot silently discard each other's entry.
  async function entries(entry) {
    const db = await database;
    return new Promise((resolve, reject) => {
      const tx = db.transaction('history', entry ? 'readwrite' : 'readonly');
      const store = tx.objectStore('history');
      const read = store.get('recent');
      let rows;
      read.onsuccess = () => {
        rows = Array.isArray(read.result) ? read.result : [];
        if (entry) {
          rows = [entry, ...rows.filter(row => row.name !== entry.name)].slice(0, 8);
          try {
            store.put(rows, 'recent');
          } catch (error) {
            if (error.name !== 'DataCloneError' || !entry.handle) { tx.abort(); return; }
            // Some browsers support file pickers without persistent handles.
            rows[0] = {name:entry.name};
            store.put(rows, 'recent');
          }
        }
      };
      tx.oncomplete = () => resolve(rows);
      tx.onabort = () => reject(tx.error);
    });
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
    entries().then(render, unavailable);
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
      render(await entries(entry));
    } catch {
      unavailable();
    }
  };
}
