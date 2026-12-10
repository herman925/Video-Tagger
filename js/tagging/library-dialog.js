// Library edits do not touch the interval draft or the media controller.
window.VideoTagger.tagging.initLibraryDialog = function ({snapshot, refresh, change, returnToPicker, compare, reportError}) {
  const lib = window.VideoTagger.tagging.library;
  const id = name => document.getElementById('library-' + name);
  const modal = document.getElementById('manage-tags-modal');
  const form = id('form'), input = id('input'), status = id('status');
  const controls = id('controls');
  const removal = id('removal');
  let menu, renaming, archived = false, composing = false, view = 0;
  let returnToOrigin = returnToPicker;
  let notifyOrigin, retryOnOpen = false;

  function closeMenu(restoreFocus = false) {
    if (!menu) return;
    menu.panel.hidden = true;
    menu.trigger.setAttribute('aria-expanded', 'false');
    if (restoreFocus) menu.trigger.focus();
    menu = undefined;
  }
  function toggleMenu(trigger, panel) {
    const opening = panel.hidden;
    closeMenu();
    if (!opening) return;
    form.hidden = id('starters').hidden = true;
    menu = {trigger, panel};
    trigger.setAttribute('aria-expanded', 'true');
    panel.hidden = false;
    panel.querySelector('button').focus();
  }
  function resetTools() {
    closeMenu();
    form.hidden = id('starters').hidden = true;
    status.replaceChildren();
    input.value = '';
    input.removeAttribute('aria-invalid');
    renaming = undefined;
  }
  function showStarters() {
    resetTools();
    id('starters').hidden = false;
    (id('starters').querySelector('button:enabled') || id('add')).focus();
  }
  function edit(label) {
    resetTools();
    renaming = label;
    input.value = label ?? '';
    form.hidden = false;
    input.focus();
    input.select();
  }
  function action(key, callback) {
    const button = document.createElement('button');
    button.type = 'button';
    ui.setText(button, key);
    button.addEventListener('click', callback);
    return button;
  }
  function confirmRemoval(label, fromArchive, trigger) {
    resetTools();
    // Return focus here on cancellation, not to a button in the now-closed row menu.
    trigger.focus({preventScroll:true});
    ui.setText(id('removal-title'), 'Remove “{label}” from the library?', {label});
    id('remove').onclick = () => {
      removal.close();
      apply(state => lib.remove(state, label, fromArchive), 'Tag removed from the library.');
    };
    removal.showModal();
  }
  function render() {
    const state = snapshot();
    const labels = archived ? state.archived : state.tags;
    id('back').hidden = !archived;
    id('add').hidden = id('more').hidden = archived;
    id('archived').disabled = !state.archived.length;
    ui.setText(id('title'), archived ? 'Archived tags' : 'Manage tags');
    id('empty').hidden = labels.length > 0;
    ui.setText(id('empty'), archived ? 'No archived tags.' : 'No reusable tags yet.');
    id('empty-starter').hidden = archived || labels.length > 0;
    id('general').disabled = state.packs.includes('general');
    id('legacy').disabled = state.packs.includes('legacy');
    const focused = document.activeElement;
    for (const pack of Object.keys(lib.classStarters)) id(pack).disabled = state.packs.includes(pack);
    id('start-blank').hidden = archived || state.tags.length > 0 || state.archived.length > 0;
    if (id('starters').contains(focused) && (focused.disabled || focused.hidden)) id('add').focus();
    const list = id('list');
    const remaining = new Set(labels);
    const rows = new Map();
    for (const row of [...list.children]) {
      if (remaining.has(row.dataset.label) && row.dataset.archived === String(archived)) {
        rows.set(row.dataset.label, row);
      } else {
        if (row.contains(document.activeElement)) (archived ? id('back') : id('add')).focus();
        if (menu && row.contains(menu.trigger)) closeMenu();
        row.remove();
      }
    }
    let next = list.firstElementChild;
    for (const label of [...labels].sort(compare)) {
      const row = rows.get(label) || createRow(label);
      if (row !== next) list.insertBefore(row, next);
      next = row.nextElementSibling;
    }
  }
  function createRow(label) {
    const row = document.createElement('li');
    row.dataset.label = label;
    row.dataset.archived = String(archived);
    const name = document.createElement('span');
    name.className = 'library-name';
    name.dir = 'auto';
    name.textContent = label;
    row.append(name);
    if (archived) {
      const actions = document.createElement('div');
      actions.className = 'library-archived-actions';
      const remove = action('Remove from library', () => confirmRemoval(label, true, remove));
      actions.append(action('Restore', () => apply(state => lib.restore(state, label), 'Tag restored.')), remove);
      row.append(actions);
    } else {
      const panel = document.createElement('div');
      panel.className = 'library-actions';
      panel.hidden = true;
      const trigger = action('⋯', () => toggleMenu(trigger, panel));
      trigger.className = 'library-row-more';
      ui.setAttr(trigger, 'aria-label', 'More actions for {label}', {label});
      trigger.setAttribute('aria-expanded', 'false');
      panel.append(action('Rename', () => edit(label)), action('Archive', () => apply(state => lib.archive(state, label), 'Tag archived.')),
        action('Remove from library', () => confirmRemoval(label, false, trigger)));
      row.append(trigger, panel);
    }
    return row;
  }
  async function apply(editState, success, prepare) {
    if (controls.disabled) return;
    ui.setText(status, 'Updating tags…');
    status.focus({preventScroll:true});
    controls.disabled = true;
    let failure;
    try {
      const data = prepare && await prepare();
      await change(state => editState(state, data));
      resetTools();
      render();
      ui.setText(status, success);
    } catch (error) {
      failure = error;
      retryOnOpen = modal.hidden;
      reportError(status, error);
      if (!form.hidden) input.setAttribute('aria-invalid', 'true');
    } finally {
      controls.disabled = false;
      if (modal.hidden) notifyOrigin?.(failure);
      else if (document.activeElement === status) {
        const defaultFocus = archived ? id('back') : id('add');
        (form.hidden ? defaultFocus : input).focus({preventScroll:true});
      }
    }
  }
  id('add').onclick = () => edit();
  id('cancel').onclick = () => { resetTools(); id('add').focus(); };
  id('cancel-removal').onclick = () => removal.close();
  input.addEventListener('compositionstart', () => { composing = true; });
  input.addEventListener('compositionend', () => { composing = false; });
  form.onsubmit = event => {
    event.preventDefault();
    if (composing) return;
    const label = input.value, previous = renaming;
    apply(state => previous === undefined ? lib.create(state, label) : lib.rename(state, previous, label), 'Tag saved.');
  };
  id('more').onclick = event => toggleMenu(event.currentTarget, id('menu'));
  for (const button of modal.querySelectorAll('[data-starters]')) button.onclick = showStarters;
  id('general').onclick = () => apply(state => lib.add(state, lib.general, 'general'), 'Starter tags loaded.');
  for (const [pack, labels] of Object.entries(lib.classStarters)) {
    id(pack).onclick = () => apply(state => lib.add(state, labels, pack), 'Starter tags loaded.');
  }
  id('start-blank').onclick = close;
  id('legacy').onclick = () => apply((state, labels) => lib.add(state, labels, 'legacy'), 'Starter tags loaded.', async () => {
    const response = await fetch('data/preset_tags.txt');
    if (!response.ok) throw Error('Could not read the bundled tags.');
    const labels = (await response.text()).split(/\r?\n/).filter(Boolean);
    if (!labels.length) throw Error('Could not read the bundled tags.');
    return labels;
  });
  id('import').onclick = () => { resetTools(); id('more').focus(); id('file').click(); };
  id('file').onchange = async event => {
    const [file] = event.target.files;
    event.target.value = '';
    if (!file) return;
    await apply((state, labels) => lib.add(state, labels), 'Tag pack imported.', async () => {
      if (file.size > lib.maxBytes) throw Error('Tag packs must be 64 KiB or smaller.');
      const bytes = await file.arrayBuffer();
      let text;
      try { text = new TextDecoder('utf-8', {fatal:true}).decode(bytes); }
      catch { throw Error('Tag packs must contain valid UTF-8 text.'); }
      return lib.parsePack(text);
    });
  };
  id('archived').onclick = () => { resetTools(); archived = true; render(); id('back').focus(); };
  id('back').onclick = () => { resetTools(); archived = false; render(); id('more').focus(); };
  function close() {
    ++view;
    // Keep a pending edit intact and deliver its result to the view that opened the manager.
    if (!controls.disabled) resetTools();
    modal.hidden = true;
    notifyOrigin = returnToOrigin();
  }
  for (const button of modal.querySelectorAll('[data-library-close]')) button.onclick = close;
  modal.addEventListener('click', event => {
    if (menu && event.target !== menu.trigger && !menu.panel.contains(event.target)) closeMenu();
  });
  modal.addEventListener('keydown', event => {
    if (event.isComposing || event.keyCode === 229) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      if (controls.disabled) close();
      else if (menu) closeMenu(true);
      else if (!form.hidden || !id('starters').hidden) { resetTools(); id('add').focus(); }
      else close();
    }
  });
  return async function open(startWithPacks = false, onClose = returnToPicker) {
    const started = ++view;
    returnToOrigin = onClose;
    modal.hidden = false;
    if (controls.disabled || retryOnOpen) {
      retryOnOpen = false;
      (controls.disabled || form.hidden ? status : input).focus({preventScroll:true});
      return;
    }
    archived = false;
    resetTools();
    render();
    if (startWithPacks) showStarters();
    else id('add').focus();
    try {
      await refresh();
      if (view !== started) return;
      render();
    } catch (error) { if (view === started) reportError(status, error); }
  };
};
